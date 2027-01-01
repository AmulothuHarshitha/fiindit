"""AI Matching and Adaptive Search service integrating Phase 1 OrchestratorAgent and AdaptiveSearchAgent."""

from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings
from app.models.chat import MatchMessage
from app.models.item import Item
from app.models.journey import Journey
from app.models.match import Match
from app.models.notification import Notification
from app.models.user import User
from app.schemas.item import ItemReportType, ItemStatus
from app.schemas.match import (
    ApproximateLocationInfo,
    ExpandSearchRequest,
    ExpandSearchResponse,
    FoundItemMatchNotice,
    FoundItemPreview,
    LostItemInboxOverview,
    LostItemInboxSummaryResponse,
    LostItemMatchInboxDetailResponse,
    LostItemPreview,
    MatchItemSummary,
    MatchLocationContext,
    MatchSearchResponse,
    MatchSignals,
    MatchStatus,
    MyMatchesResponse,
    PotentialFinderCandidate,
)
from app.services import item_service, notification_service, recovery_service
from app.services.ai_agent_service import AIAgentService
from app.utils.exceptions import AppHTTPException
from app.utils.file_validation import resolve_stored_image_path
from app.utils.pagination import build_pagination_meta
from core.category_rules import are_categories_compatible
from core.logger import get_logger
from core.scoring import classify_candidate, evaluate_location_time_compatibility
from core.schemas import (
    AdaptiveSearchInput,
    CandidateTier,
    ItemAttributes,
    ItemReport,
    JourneyEvent,
    LocationTimeEvaluation,
    NotificationType,
    OrchestratorInput,
    ReportType,
    RouteDefinition,
)

logger = get_logger("findit.backend.matching_service")


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def are_items_category_compatible(lost_item: Item, found_item: Item) -> Tuple[bool, str]:
    """Enforce canonical category & item-type compatibility between two ORM Item rows."""
    lost_attrs = lost_item.identifying_features if isinstance(lost_item.identifying_features, dict) else {}
    found_attrs = found_item.identifying_features if isinstance(found_item.identifying_features, dict) else {}
    return are_categories_compatible(
        lost_category=lost_item.category or lost_attrs.get("category"),
        found_category=found_item.category or found_attrs.get("category"),
        lost_item_type=lost_attrs.get("item_type"),
        found_item_type=found_attrs.get("item_type"),
        lost_name=lost_item.item_name,
        found_name=found_item.item_name,
        lost_description=lost_item.description,
        found_description=found_item.description,
    )


def reject_incompatible_matches(db: Session) -> int:
    """Safely mark existing category-incompatible matches as rejected without deleting history."""
    rows = list(
        db.scalars(
            select(Match).where(
                Match.status.notin_(
                    [MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value]
                )
            )
        ).all()
    )
    if not rows:
        return 0

    rejected_count = 0
    affected_item_ids: set = set()
    rejected_match_ids: List[int] = []

    for match_row in rows:
        if match_row.owner_handover_confirmed and match_row.finder_handover_confirmed:
            continue
        lost_item = db.get(Item, match_row.lost_item_id)
        found_item = db.get(Item, match_row.found_item_id)
        if lost_item is None or found_item is None:
            continue
        compat, reason = are_items_category_compatible(lost_item, found_item)
        if compat:
            continue

        match_row.status = MatchStatus.REJECTED.value
        suffix = f" [Rejected due to incompatible item categories: {reason}]"
        if suffix not in (match_row.explanation or ""):
            match_row.explanation = ((match_row.explanation or "").strip() + suffix).strip()
        db.add(match_row)
        rejected_count += 1
        rejected_match_ids.append(match_row.id)
        affected_item_ids.add(lost_item.id)
        affected_item_ids.add(found_item.id)

    if rejected_count == 0:
        return 0

    db.flush()

    if rejected_match_ids:
        unread_notifs = list(
            db.scalars(
                select(Notification).where(
                    Notification.related_match_id.in_(rejected_match_ids),
                    Notification.is_read.is_(False),
                )
            ).all()
        )
        for notif in unread_notifs:
            notif.is_read = True
            db.add(notif)

    # Restore items stuck in 'matched' state if no valid compatible non-rejected matches remain
    for item_id in affected_item_ids:
        item_obj = db.get(Item, item_id)
        if item_obj is None or item_obj.status != ItemStatus.MATCHED.value:
            continue
        remaining = list(
            db.scalars(
                select(Match).where(
                    (
                        (Match.lost_item_id == item_id)
                        | (Match.found_item_id == item_id)
                    ),
                    Match.status.notin_(
                        [MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value]
                    ),
                )
            ).all()
        )
        has_valid_remaining = False
        for m_other in remaining:
            l_i = db.get(Item, m_other.lost_item_id)
            f_i = db.get(Item, m_other.found_item_id)
            if l_i is not None and f_i is not None and are_items_category_compatible(l_i, f_i)[0]:
                has_valid_remaining = True
                break
        if not has_valid_remaining:
            item_obj.status = ItemStatus.ACTIVE.value
            db.add(item_obj)

    db.commit()
    return rejected_count


def _to_phase1_item(
    db: Session,
    item: Item,
    settings: Settings,
    warnings: List[str],
    include_journeys: bool = False,
) -> tuple:
    raw_attrs = dict(item.identifying_features or {})
    if item.category and not raw_attrs.get("category"):
        raw_attrs["category"] = item.category
    if item.item_name and not raw_attrs.get("item_type"):
        raw_attrs["item_type"] = item.item_name.strip()
    if item.color and not raw_attrs.get("colour"):
        raw_attrs["colour"] = item.color
    if item.brand and not raw_attrs.get("brand"):
        raw_attrs["brand"] = item.brand
    attrs = ItemAttributes.model_validate(raw_attrs)

    resolved_img: Optional[str] = None
    if item.image_path:
        try:
            resolved_img = str(
                resolve_stored_image_path(item.image_path, settings.upload_path)
            )
        except AppHTTPException:
            warnings.append(
                f"Attached image for item #{item.id} was missing on disk; image signal skipped."
            )

    journey_events: List[JourneyEvent] = []
    routes: List[RouteDefinition] = []
    if include_journeys:
        journeys = db.scalars(
            select(Journey).where(Journey.item_id == item.id).order_by(Journey.id)
        ).all()
        for j in journeys:
            for ev_raw in j.visited_locations or []:
                try:
                    ev = JourneyEvent.model_validate(ev_raw)
                    ev.timestamp = _ensure_utc(ev.timestamp)
                    journey_events.append(ev)
                except Exception:
                    pass
            if isinstance(j.route_details, dict) and isinstance(
                j.route_details.get("routes"), list
            ):
                for r_raw in j.route_details["routes"]:
                    try:
                        routes.append(RouteDefinition.model_validate(r_raw))
                    except Exception:
                        pass

    report = ItemReport(
        report_id=str(item.id),
        report_type=ReportType(item.report_type),
        reporter_contact_id=str(item.owner_id),
        item_category=item.category,
        item_name=item.item_name,
        description=item.description,
        image_path=resolved_img,
        attributes=attrs,
        location=item.location,
        location_category=item.location_category,
        location_description=item.location_description,
        latitude=item.latitude,
        longitude=item.longitude,
        reported_at=_ensure_utc(item.event_time or item.reported_at),
        journey_details=journey_events,
    )
    return report, routes


def _round_coord(val: Optional[float], decimals: int = 3) -> Optional[float]:
    if val is None:
        return None
    return round(float(val), decimals)


def _build_location_context(
    lost_item: Item,
    found_item: Item,
    lt_eval: Optional[LocationTimeEvaluation],
    viewer_role: str = "owner",
) -> MatchLocationContext:
    hide_lost_exact = viewer_role == "finder"
    hide_found_exact = viewer_role == "owner"

    lost_info = ApproximateLocationInfo(
        location_name=lost_item.location,
        location_category=lost_item.location_category,
        location_description=None if hide_lost_exact else lost_item.location_description,
        approximate_latitude=(
            _round_coord(lost_item.latitude, 3)
            if hide_lost_exact
            else lost_item.latitude
        ),
        approximate_longitude=(
            _round_coord(lost_item.longitude, 3)
            if hide_lost_exact
            else lost_item.longitude
        ),
        event_time=_ensure_utc(lost_item.event_time or lost_item.reported_at),
        is_approximate=hide_lost_exact,
    )
    # Counterparty coordinates are coarsened (~110m at 3 decimal places) and private notes omitted
    found_info = ApproximateLocationInfo(
        location_name=found_item.location,
        location_category=found_item.location_category,
        location_description=None if hide_found_exact else found_item.location_description,
        approximate_latitude=(
            _round_coord(found_item.latitude, 3)
            if hide_found_exact
            else found_item.latitude
        ),
        approximate_longitude=(
            _round_coord(found_item.longitude, 3)
            if hide_found_exact
            else found_item.longitude
        ),
        event_time=_ensure_utc(found_item.event_time or found_item.reported_at),
        is_approximate=hide_found_exact,
    )
    return MatchLocationContext(
        lost_location=lost_info,
        found_location=found_info,
        distance_km=lt_eval.distance_km if lt_eval else None,
        time_delta_hours=lt_eval.time_delta_hours if lt_eval else None,
        location_relation=lt_eval.location_relation if lt_eval else "unavailable",
        time_relation=lt_eval.time_relation if lt_eval else "unavailable",
        evaluation_note=lt_eval.explanation if lt_eval else "",
    )


def _build_lost_item_preview(
    lost_item: Item, settings: Settings, include_image_url: bool = True
) -> LostItemPreview:
    return LostItemPreview(
        id=lost_item.id,
        item_name=lost_item.item_name,
        category=lost_item.category,
        color=lost_item.color,
        description=lost_item.description,
        has_image=bool(lost_item.image_path),
        image_url=(
            item_service.build_versioned_image_url(lost_item, settings)
            if include_image_url
            else None
        ),
    )


def _build_found_item_preview(
    found_item: Item,
    settings: Optional[Settings] = None,
    include_image_url: bool = False,
) -> FoundItemPreview:
    return FoundItemPreview(
        id=found_item.id,
        item_name=found_item.item_name,
        category=found_item.category,
        color=found_item.color,
        description=found_item.description,
        location=found_item.location,
        location_category=found_item.location_category,
        event_time=_ensure_utc(found_item.event_time or found_item.reported_at),
        has_image=bool(found_item.image_path),
        image_url=(
            item_service.build_versioned_image_url(found_item, settings)
            if include_image_url and settings is not None
            else None
        ),
    )


def _is_qualifying_auto_match(
    cand, min_score: float, lost_item: Optional[Item] = None, found_item: Optional[Item] = None
) -> bool:
    """Only auto-persist/auto-notify candidates meeting score thresholds without category conflict."""
    if lost_item is not None and found_item is not None:
        if not are_items_category_compatible(lost_item, found_item)[0]:
            return False
    if cand.overall_score < min_score:
        return False
    conflicts = (
        cand.discrimination_result.conflicting_attributes
        if cand.discrimination_result is not None
        else []
    )
    if any("category" in c.lower() for c in conflicts):
        return False
    return cand.candidate_tier != CandidateTier.WEAK_CANDIDATE


def _persist_candidate_and_notify(
    db: Session,
    ai_service: AIAgentService,
    lost_item: Item,
    lost_owner_name: Optional[str],
    found_db: Item,
    cand,
    should_notify: bool,
) -> Match:
    explanation_text = (
        cand.explanation.summary_text
        if cand.explanation is not None
        else "No explanation generated."
    )
    initial_status = (
        MatchStatus.UNDER_REVIEW.value
        if cand.candidate_tier == CandidateTier.MANUAL_REVIEW
        else MatchStatus.SUGGESTED.value
    )

    match_row = db.scalar(
        select(Match).where(
            Match.lost_item_id == lost_item.id,
            Match.found_item_id == found_db.id,
        )
    )
    is_new_match = match_row is None
    if match_row is None:
        match_row = Match(
            lost_item_id=lost_item.id,
            found_item_id=found_db.id,
            overall_score=cand.overall_score,
            image_score=cand.signal_breakdown.image_similarity,
            semantic_score=cand.signal_breakdown.semantic_similarity,
            attribute_score=cand.signal_breakdown.attribute_compatibility,
            journey_score=cand.signal_breakdown.journey_compatibility,
            location_time_score=cand.signal_breakdown.location_time_compatibility,
            evidence_coverage=cand.signal_breakdown.evidence_coverage,
            explanation=explanation_text,
            status=initial_status,
        )
        db.add(match_row)
        try:
            db.commit()
            db.refresh(match_row)
        except IntegrityError:
            db.rollback()
            existing = db.scalar(
                select(Match).where(
                    Match.lost_item_id == lost_item.id,
                    Match.found_item_id == found_db.id,
                )
            )
            if existing is None:
                raise
            match_row = existing
            is_new_match = False
    else:
        match_row.overall_score = cand.overall_score
        match_row.image_score = cand.signal_breakdown.image_similarity
        match_row.semantic_score = cand.signal_breakdown.semantic_similarity
        match_row.attribute_score = cand.signal_breakdown.attribute_compatibility
        match_row.journey_score = cand.signal_breakdown.journey_compatibility
        match_row.location_time_score = cand.signal_breakdown.location_time_compatibility
        match_row.evidence_coverage = cand.signal_breakdown.evidence_coverage
        match_row.explanation = explanation_text
        if match_row.status not in {
            MatchStatus.VERIFIED.value,
            MatchStatus.REJECTED.value,
            MatchStatus.MANUAL_APPROVED.value,
            MatchStatus.MANUAL_REJECTED.value,
        }:
            match_row.status = initial_status
        db.add(match_row)
        db.flush()

    smart_min = ai_service.agent_config.scoring_thresholds.possible_candidate
    if (
        is_new_match
        and should_notify
        and cand.overall_score >= smart_min
        and lost_item.owner_id != found_db.owner_id
    ):
        try:
            notification_service.create_smart_match_alert(
                db=db,
                ai_service=ai_service,
                match_row=match_row,
                lost_item=lost_item,
                found_item=found_db,
            )
        except Exception as exc:
            db.rollback()
            logger.warning(
                "Smart match alert delivery failed safely for match #%s (lost #%s): %s",
                match_row.id,
                lost_item.id,
                exc.__class__.__name__,
            )
    return match_row


async def search_matches_for_lost_item(
    db: Session,
    ai_service: AIAgentService,
    settings: Settings,
    lost_item_id: int,
    current_user: User,
) -> MatchSearchResponse:
    lost_item = db.get(Item, lost_item_id)
    if lost_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Lost item report not found.",
        )
    if lost_item.owner_id != current_user.id and current_user.role != "admin":
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="You are not authorized to run matching for this lost item.",
        )
    if lost_item.report_type != ItemReportType.LOST.value:
        raise AppHTTPException(
            status_code=400,
            error_code="INVALID_ITEM_TYPE",
            message="Matching search can only be initiated for a lost-item report.",
        )

    found_items = db.scalars(
        select(Item).where(
            Item.report_type == ItemReportType.FOUND.value,
            Item.status == ItemStatus.ACTIVE.value,
            Item.id != lost_item.id,
            Item.owner_id != lost_item.owner_id,
        )
    ).all()

    if not found_items:
        return MatchSearchResponse(
            lost_item_id=lost_item.id,
            matches=[],
            warnings=[],
            message="No active found-item reports are currently available to match against.",
        )

    warnings: List[str] = []
    compatible_found: List[Item] = []
    skipped_incompatible = 0
    for f_item in found_items:
        compat, _ = are_items_category_compatible(lost_item, f_item)
        if compat:
            compatible_found.append(f_item)
        else:
            skipped_incompatible += 1

    if skipped_incompatible > 0:
        warnings.append(
            f"Excluded {skipped_incompatible} active found-item report(s) due to incompatible item category."
        )

    if not compatible_found:
        return MatchSearchResponse(
            lost_item_id=lost_item.id,
            matches=[],
            warnings=warnings,
            message=(
                f"No category-compatible found-item reports match '{lost_item.category or lost_item.item_name}'."
            ),
        )

    lost_report, routes = _to_phase1_item(
        db, lost_item, settings, warnings, include_journeys=True
    )
    found_reports: List[ItemReport] = []
    found_map: Dict[str, Item] = {}
    for f_item in compatible_found:
        rep, _ = _to_phase1_item(db, f_item, settings, warnings, include_journeys=False)
        found_reports.append(rep)
        found_map[rep.report_id] = f_item

    orch_out = await ai_service.run_orchestrator(
        OrchestratorInput(
            lost_report=lost_report,
            found_reports=found_reports,
            routes=routes,
            use_adaptive_search=True,
            generate_notifications=True,
        )
    )
    warnings.extend(orch_out.warnings)

    notify_found_ids = {
        str(ev.found_report_id)
        for ev in orch_out.notifications
        if ev.found_report_id is not None
    }

    lost_owner = db.get(User, lost_item.owner_id)
    lost_owner_name = lost_owner.full_name if lost_owner else current_user.full_name

    summaries: List[MatchItemSummary] = []
    for cand in orch_out.ranked_matches:
        found_db = found_map[cand.found_report.report_id]
        if not are_items_category_compatible(lost_item, found_db)[0]:
            continue
        match_row = _persist_candidate_and_notify(
            db=db,
            ai_service=ai_service,
            lost_item=lost_item,
            lost_owner_name=lost_owner_name,
            found_db=found_db,
            cand=cand,
            should_notify=(cand.found_report.report_id in notify_found_ids),
        )

        summaries.append(
            MatchItemSummary(
                match_id=match_row.id,
                lost_item_id=lost_item.id,
                found_item_id=found_db.id,
                overall_score=match_row.overall_score,
                evidence_coverage=match_row.evidence_coverage,
                signals=MatchSignals(
                    image=match_row.image_score,
                    semantic=match_row.semantic_score,
                    attributes=match_row.attribute_score,
                    journey=match_row.journey_score,
                    location_time=match_row.location_time_score,
                ),
                missing_signals=cand.signal_breakdown.missing_signals,
                conflicting_attributes=(
                    cand.discrimination_result.conflicting_attributes
                    if cand.discrimination_result
                    else []
                ),
                candidate_tier=cand.candidate_tier.value,
                explanation=match_row.explanation,
                location_context=_build_location_context(
                    lost_item, found_db, cand.location_time
                ),
                lost_item_preview=_build_lost_item_preview(lost_item, settings),
                found_item_preview=_build_found_item_preview(found_db),
                status=MatchStatus(match_row.status),
                created_at=match_row.created_at,
            )
        )

    db.commit()
    return MatchSearchResponse(
        lost_item_id=lost_item.id,
        matches=summaries,
        warnings=warnings,
        message=(
            f"Evaluated {len(summaries)} active found-item report(s) using Phase 1 AI agents."
            if summaries
            else "No matching candidates qualified."
        ),
    )


async def expand_search_for_lost_item(
    db: Session,
    ai_service: AIAgentService,
    settings: Settings,
    lost_item_id: int,
    current_user: User,
    request: ExpandSearchRequest,
) -> ExpandSearchResponse:
    lost_item = db.get(Item, lost_item_id)
    if lost_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Lost item report not found.",
        )
    if lost_item.owner_id != current_user.id and current_user.role != "admin":
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="You are not authorized to expand search for this lost item.",
        )
    if lost_item.report_type != ItemReportType.LOST.value:
        raise AppHTTPException(
            status_code=400,
            error_code="INVALID_ITEM_TYPE",
            message="Adaptive search expansion applies only to lost-item reports.",
        )

    if (
        not lost_item.location
        and (lost_item.latitude is None or lost_item.longitude is None)
    ):
        # Check journey locations before rejecting
        has_journey = db.scalar(
            select(Journey.id).where(Journey.item_id == lost_item.id)
        )
        if has_journey is None:
            raise AppHTTPException(
                status_code=400,
                error_code="MISSING_LOCATION",
                message="Lost item needs a location, coordinates, or journey for adaptive search.",
            )

    found_items = db.scalars(
        select(Item).where(
            Item.report_type == ItemReportType.FOUND.value,
            Item.status == ItemStatus.ACTIVE.value,
            Item.id != lost_item.id,
            Item.owner_id != lost_item.owner_id,
        )
    ).all()

    warnings: List[str] = []
    lost_report, journey_routes = _to_phase1_item(
        db, lost_item, settings, warnings, include_journeys=True
    )
    pool_reports = [
        _to_phase1_item(db, f_item, settings, warnings, include_journeys=False)[0]
        for f_item in found_items
        if are_items_category_compatible(lost_item, f_item)[0]
    ]

    routes = list(request.routes) or journey_routes
    out = await ai_service.run_adaptive_search(
        AdaptiveSearchInput(
            lost_report=lost_report,
            candidate_pool=pool_reports,
            routes=routes,
            initial_radius_km=request.initial_radius_km,
            initial_time_window_hours=request.initial_time_window_hours,
            max_levels=request.max_levels,
            min_candidates_desired=request.min_candidates_desired,
        )
    )

    candidate_ids = [int(rep.report_id) for rep in out.candidate_reports]
    return ExpandSearchResponse(
        lost_item_id=lost_item.id,
        search_level=out.search_level,
        radius_km=out.radius_km,
        time_window_hours=out.time_window_hours,
        locations_searched=out.locations_searched,
        candidate_item_ids=candidate_ids,
        expansion_history=out.expansion_history,
        expansion_reason=out.expansion_reason,
    )


def get_match_detail(
    db: Session,
    ai_service: AIAgentService,
    settings: Settings,
    match_id: int,
    current_user: User,
) -> MatchItemSummary:
    match_row = db.get(Match, match_id)
    if match_row is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )

    lost_item = db.get(Item, match_row.lost_item_id)
    found_item = db.get(Item, match_row.found_item_id)
    if lost_item is None or found_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Associated item report could not be found.",
        )

    is_owner = lost_item.owner_id == current_user.id
    is_finder = found_item.owner_id == current_user.id
    is_admin = current_user.role == "admin"
    if not is_owner and not is_finder and not is_admin:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="You are not authorized to inspect this match.",
        )

    viewer_role = "owner" if is_owner else ("finder" if is_finder else "admin")

    warnings: List[str] = []
    lost_rep, routes = _to_phase1_item(
        db, lost_item, settings, warnings, include_journeys=True
    )
    found_rep, _ = _to_phase1_item(
        db, found_item, settings, warnings, include_journeys=False
    )
    lt_eval = evaluate_location_time_compatibility(
        lost_report=lost_rep,
        found_report=found_rep,
        routes=routes,
    )
    tier = classify_candidate(
        overall_score=match_row.overall_score,
        evidence_coverage=match_row.evidence_coverage,
        conflicting_attributes_count=0,
        thresholds=ai_service.agent_config.scoring_thresholds,
    )

    cat_compat, cat_reason = are_items_category_compatible(lost_item, found_item)
    conflicting_attrs = [] if cat_compat else [cat_reason]

    return MatchItemSummary(
        match_id=match_row.id,
        lost_item_id=match_row.lost_item_id,
        found_item_id=match_row.found_item_id,
        viewer_role=viewer_role,
        overall_score=match_row.overall_score,
        evidence_coverage=match_row.evidence_coverage,
        signals=MatchSignals(
            image=match_row.image_score,
            semantic=match_row.semantic_score,
            attributes=match_row.attribute_score,
            journey=match_row.journey_score,
            location_time=match_row.location_time_score,
        ),
        missing_signals=[],
        conflicting_attributes=conflicting_attrs,
        candidate_tier=tier.value,
        explanation=match_row.explanation,
        location_context=_build_location_context(
            lost_item, found_item, lt_eval, viewer_role=viewer_role
        ),
        handover=recovery_service.build_match_handover_summary(
            db,
            match_row,
            lost_item,
            found_item,
            include_private_proposal=(is_owner or is_finder),
        ),
        lost_item_preview=_build_lost_item_preview(
            lost_item, settings, include_image_url=(is_owner or is_admin)
        ),
        found_item_preview=_build_found_item_preview(
            found_item, settings=settings, include_image_url=(is_finder or is_admin)
        ),
        status=MatchStatus(match_row.status),
        created_at=match_row.created_at,
    )


async def run_matching_for_lost_item_auto(
    db: Session,
    ai_service: AIAgentService,
    settings: Settings,
    lost_item: Item,
) -> List[Match]:
    """Automatically match a newly submitted LOST report against active FOUND reports from other users."""
    if (
        lost_item.report_type != ItemReportType.LOST.value
        or lost_item.status != ItemStatus.ACTIVE.value
    ):
        return []

    found_items = [
        fi
        for fi in db.scalars(
            select(Item).where(
                Item.report_type == ItemReportType.FOUND.value,
                Item.status == ItemStatus.ACTIVE.value,
                Item.id != lost_item.id,
                Item.owner_id != lost_item.owner_id,
            )
        ).all()
        if are_items_category_compatible(lost_item, fi)[0]
    ]
    if not found_items:
        return []

    warnings: List[str] = []
    lost_report, routes = _to_phase1_item(
        db, lost_item, settings, warnings, include_journeys=True
    )
    found_reports: List[ItemReport] = []
    found_map: Dict[str, Item] = {}
    for f_item in found_items:
        rep, _ = _to_phase1_item(db, f_item, settings, warnings, include_journeys=False)
        found_reports.append(rep)
        found_map[rep.report_id] = f_item

    try:
        orch_out = await ai_service.run_orchestrator(
            OrchestratorInput(
                lost_report=lost_report,
                found_reports=found_reports,
                routes=routes,
                use_adaptive_search=True,
                generate_notifications=True,
            )
        )
    except AppHTTPException as exc:
        logger.warning(
            "Auto-matching skipped for lost item #%s (%s: %s)",
            lost_item.id,
            exc.error_code,
            exc.message,
        )
        return []

    min_score = ai_service.agent_config.scoring_thresholds.notification_min_score
    lost_owner = db.get(User, lost_item.owner_id)
    lost_owner_name = lost_owner.full_name if lost_owner else None

    persisted: List[Match] = []
    for cand in orch_out.ranked_matches:
        found_db = found_map[cand.found_report.report_id]
        if not _is_qualifying_auto_match(cand, min_score, lost_item=lost_item, found_item=found_db):
            continue
        match_row = _persist_candidate_and_notify(
            db=db,
            ai_service=ai_service,
            lost_item=lost_item,
            lost_owner_name=lost_owner_name,
            found_db=found_db,
            cand=cand,
            should_notify=True,
        )
        persisted.append(match_row)

    if persisted:
        db.commit()
    return persisted


async def run_matching_for_found_item_auto(
    db: Session,
    ai_service: AIAgentService,
    settings: Settings,
    found_item: Item,
) -> List[Match]:
    """Automatically match a newly submitted FOUND report against active LOST reports from other users."""
    if (
        found_item.report_type != ItemReportType.FOUND.value
        or found_item.status != ItemStatus.ACTIVE.value
    ):
        return []

    lost_items = [
        li
        for li in db.scalars(
            select(Item)
            .where(
                Item.report_type == ItemReportType.LOST.value,
                Item.status == ItemStatus.ACTIVE.value,
                Item.id != found_item.id,
                Item.owner_id != found_item.owner_id,
            )
            .order_by(Item.created_at.desc())
        ).all()
        if are_items_category_compatible(li, found_item)[0]
    ]
    if not lost_items:
        return []

    warnings: List[str] = []
    found_rep, _ = _to_phase1_item(
        db, found_item, settings, warnings, include_journeys=False
    )
    min_score = ai_service.agent_config.scoring_thresholds.notification_min_score
    persisted: List[Match] = []

    for lost_item in lost_items:
        lost_rep, routes = _to_phase1_item(
            db, lost_item, settings, warnings, include_journeys=True
        )
        try:
            orch_out = await ai_service.run_orchestrator(
                OrchestratorInput(
                    lost_report=lost_rep,
                    found_reports=[found_rep],
                    routes=routes,
                    use_adaptive_search=True,
                    generate_notifications=True,
                )
            )
        except AppHTTPException as exc:
            logger.warning(
                "Auto-matching stopped for found item #%s (%s: %s)",
                found_item.id,
                exc.error_code,
                exc.message,
            )
            break

        lost_owner = db.get(User, lost_item.owner_id)
        lost_owner_name = lost_owner.full_name if lost_owner else None

        for cand in orch_out.ranked_matches:
            if not _is_qualifying_auto_match(
                cand, min_score, lost_item=lost_item, found_item=found_item
            ):
                continue
            match_row = _persist_candidate_and_notify(
                db=db,
                ai_service=ai_service,
                lost_item=lost_item,
                lost_owner_name=lost_owner_name,
                found_db=found_item,
                cand=cand,
                should_notify=True,
            )
            persisted.append(match_row)

    if persisted:
        db.commit()
    return persisted


def list_my_matches(
    db: Session,
    ai_service: AIAgentService,
    settings: Settings,
    current_user: User,
    lost_item_id: Optional[int] = None,
) -> MyMatchesResponse:
    """Return persisted qualifying matches for the authenticated user's lost items and safe status notices for found items."""
    min_score = ai_service.agent_config.scoring_thresholds.notification_min_score

    lost_query = (
        select(Match, Item)
        .join(Item, Match.lost_item_id == Item.id)
        .where(
            Item.owner_id == current_user.id,
            Match.status.notin_(
                [MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value]
            ),
        )
        .order_by(Match.overall_score.desc(), Match.created_at.desc())
    )
    if lost_item_id is not None:
        lost_query = lost_query.where(Match.lost_item_id == lost_item_id)

    lost_rows = db.execute(lost_query).all()
    lost_matches: List[MatchItemSummary] = []
    warnings: List[str] = []

    for match_row, lost_item in lost_rows:
        if (
            match_row.overall_score < min_score
            and match_row.status
            not in {MatchStatus.VERIFIED.value, MatchStatus.MANUAL_APPROVED.value}
        ):
            continue
        found_item = db.get(Item, match_row.found_item_id)
        if found_item is None or found_item.owner_id == current_user.id:
            continue
        if not are_items_category_compatible(lost_item, found_item)[0]:
            continue

        lost_rep, routes = _to_phase1_item(
            db, lost_item, settings, warnings, include_journeys=True
        )
        found_rep, _ = _to_phase1_item(
            db, found_item, settings, warnings, include_journeys=False
        )
        lt_eval = evaluate_location_time_compatibility(
            lost_report=lost_rep,
            found_report=found_rep,
            routes=routes,
        )
        tier = classify_candidate(
            overall_score=match_row.overall_score,
            evidence_coverage=match_row.evidence_coverage,
            conflicting_attributes_count=0,
            thresholds=ai_service.agent_config.scoring_thresholds,
        )
        lost_matches.append(
            MatchItemSummary(
                match_id=match_row.id,
                lost_item_id=match_row.lost_item_id,
                found_item_id=match_row.found_item_id,
                overall_score=match_row.overall_score,
                evidence_coverage=match_row.evidence_coverage,
                signals=MatchSignals(
                    image=match_row.image_score,
                    semantic=match_row.semantic_score,
                    attributes=match_row.attribute_score,
                    journey=match_row.journey_score,
                    location_time=match_row.location_time_score,
                ),
                missing_signals=[],
                conflicting_attributes=[],
                candidate_tier=tier.value,
                explanation=match_row.explanation,
                location_context=_build_location_context(lost_item, found_item, lt_eval),
                handover=recovery_service.build_match_handover_summary(
                    db, match_row, lost_item, found_item
                ),
                lost_item_preview=_build_lost_item_preview(lost_item, settings),
                found_item_preview=_build_found_item_preview(found_item),
                status=MatchStatus(match_row.status),
                created_at=match_row.created_at,
            )
        )

    found_rows = db.execute(
        select(Match, Item)
        .join(Item, Match.found_item_id == Item.id)
        .where(
            Item.owner_id == current_user.id,
            Match.status.notin_(
                [MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value]
            ),
        )
        .order_by(Match.created_at.desc())
    ).all()
    found_matches: List[FoundItemMatchNotice] = []
    for match_row, found_item in found_rows:
        if (
            match_row.overall_score < min_score
            and match_row.status
            not in {MatchStatus.VERIFIED.value, MatchStatus.MANUAL_APPROVED.value}
        ):
            continue
        lost_item = db.get(Item, match_row.lost_item_id)
        if lost_item is None or lost_item.owner_id == current_user.id:
            continue
        if not are_items_category_compatible(lost_item, found_item)[0]:
            continue
        owner_user = db.get(User, lost_item.owner_id)
        owner_display_name = (
            owner_user.full_name if owner_user else f"Owner #{lost_item.owner_id}"
        )
        if match_row.status == MatchStatus.VERIFIED.value:
            status_msg = "Owner ownership verification passed. Coordinate safe recovery."
        elif match_row.status == MatchStatus.MANUAL_APPROVED.value:
            status_msg = (
                "Administrator manually approved this locked match for supervised recovery "
                "review (not cryptographically verified)."
            )
        else:
            status_msg = "A lost-item owner has been matched with your found report and notified."
        found_matches.append(
            FoundItemMatchNotice(
                match_id=match_row.id,
                found_item_id=found_item.id,
                found_item_name=found_item.item_name,
                lost_item_id=lost_item.id,
                lost_item_name=lost_item.item_name,
                owner_display_name=owner_display_name,
                lost_item_category=lost_item.category,
                overall_score=match_row.overall_score,
                status=MatchStatus(match_row.status),
                handover_status=recovery_service._compute_handover_status(match_row),
                owner_handover_confirmed=bool(match_row.owner_handover_confirmed),
                finder_handover_confirmed=bool(match_row.finder_handover_confirmed),
                handover_completed=bool(
                    match_row.owner_handover_confirmed
                    and match_row.finder_handover_confirmed
                ),
                created_at=match_row.created_at,
                message=status_msg,
            )
        )

    found_matches.sort(
        key=lambda fn: (
            0
            if fn.status in {MatchStatus.VERIFIED, MatchStatus.MANUAL_APPROVED}
            else 1,
            -fn.overall_score,
            -fn.created_at.timestamp(),
        )
    )

    return MyMatchesResponse(lost_matches=lost_matches, found_matches=found_matches)


def _classify_inbox_priority(
    overall_score: float, ai_service: AIAgentService
) -> tuple:
    thresholds = ai_service.agent_config.scoring_thresholds
    if overall_score >= thresholds.strong_candidate:
        return "high", "High Match"
    if overall_score >= thresholds.possible_candidate:
        return "medium", "Medium Match"
    return "low", "Low Match"


def _compute_chat_stats_for_matches(
    db: Session, match_ids: List[int], owner_user_id: int
) -> Dict[int, Dict[str, int]]:
    stats: Dict[int, Dict[str, int]] = {
        mid: {"total": 0, "owner_sent": 0, "unread": 0} for mid in match_ids
    }
    if not match_ids:
        return stats
    msg_rows = db.scalars(
        select(MatchMessage).where(MatchMessage.match_id.in_(match_ids))
    ).all()
    for msg in msg_rows:
        bucket = stats.setdefault(
            msg.match_id, {"total": 0, "owner_sent": 0, "unread": 0}
        )
        bucket["total"] += 1
        if msg.sender_id == owner_user_id:
            bucket["owner_sent"] += 1
        elif not msg.is_read:
            bucket["unread"] += 1
    return stats


def _build_lost_item_overview(
    lost_item: Item,
    match_rows: List[Match],
    chat_stats: Dict[int, Dict[str, int]],
    ai_service: AIAgentService,
    settings: Settings,
) -> LostItemInboxOverview:
    highest: Optional[float] = None
    contacted = 0
    pending = 0
    unread_total = 0
    high_cnt = 0
    medium_cnt = 0
    low_cnt = 0

    for m in match_rows:
        if highest is None or m.overall_score > highest:
            highest = m.overall_score
        p_level, _ = _classify_inbox_priority(m.overall_score, ai_service)
        if p_level == "high":
            high_cnt += 1
        elif p_level == "medium":
            medium_cnt += 1
        else:
            low_cnt += 1

        st = chat_stats.get(m.id, {"total": 0, "owner_sent": 0, "unread": 0})
        has_contacted = st["owner_sent"] > 0
        if has_contacted:
            contacted += 1
        unread_total += st["unread"]

        is_returned = bool(
            lost_item.status == ItemStatus.RETURNED.value
            or (m.owner_handover_confirmed and m.finder_handover_confirmed)
        )
        if not is_returned and (not has_contacted or st["unread"] > 0):
            pending += 1

    return LostItemInboxOverview(
        lost_item_id=lost_item.id,
        item_name=lost_item.item_name,
        category=lost_item.category,
        color=lost_item.color,
        item_status=ItemStatus(lost_item.status),
        has_image=bool(lost_item.image_path),
        image_url=item_service.build_versioned_image_url(lost_item, settings),
        total_matches=len(match_rows),
        highest_score=highest,
        contacted_finders=contacted,
        pending_conversations=pending,
        unread_messages=unread_total,
        high_matches=high_cnt,
        medium_matches=medium_cnt,
        low_matches=low_cnt,
        reported_at=_ensure_utc(lost_item.event_time or lost_item.reported_at),
    )


def list_lost_item_inbox_overview(
    db: Session,
    ai_service: AIAgentService,
    settings: Settings,
    current_user: User,
) -> LostItemInboxSummaryResponse:
    """Group all persisted matches under each of the authenticated owner's lost items."""
    lost_items = list(
        db.scalars(
            select(Item)
            .where(
                Item.owner_id == current_user.id,
                Item.report_type == ItemReportType.LOST.value,
            )
            .order_by(Item.reported_at.desc(), Item.id.desc())
        ).all()
    )
    if not lost_items:
        return LostItemInboxSummaryResponse(items=[])

    lost_ids = [li.id for li in lost_items]
    all_matches = list(
        db.scalars(
            select(Match)
            .where(
                Match.lost_item_id.in_(lost_ids),
                Match.status.notin_(
                    [MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value]
                ),
            )
            .order_by(Match.overall_score.desc(), Match.id.desc())
        ).all()
    )

    found_ids = list({m.found_item_id for m in all_matches})
    found_map: Dict[int, Item] = {}
    if found_ids:
        for fi in db.scalars(select(Item).where(Item.id.in_(found_ids))).all():
            found_map[fi.id] = fi

    matches_by_lost: Dict[int, List[Match]] = {lid: [] for lid in lost_ids}
    valid_match_ids: List[int] = []
    for m in all_matches:
        fi = found_map.get(m.found_item_id)
        if fi is None or fi.owner_id == current_user.id:
            continue
        li = next((x for x in lost_items if x.id == m.lost_item_id), None)
        if li is None or not are_items_category_compatible(li, fi)[0]:
            continue
        matches_by_lost[m.lost_item_id].append(m)
        valid_match_ids.append(m.id)

    chat_stats = _compute_chat_stats_for_matches(db, valid_match_ids, current_user.id)

    overviews = [
        _build_lost_item_overview(
            lost_item=li,
            match_rows=matches_by_lost[li.id],
            chat_stats=chat_stats,
            ai_service=ai_service,
            settings=settings,
        )
        for li in lost_items
    ]
    overviews.sort(
        key=lambda o: (
            -(o.total_matches > 0),
            -(o.highest_score if o.highest_score is not None else -1.0),
            -o.lost_item_id,
        )
    )
    return LostItemInboxSummaryResponse(items=overviews)


def get_lost_item_match_inbox(
    db: Session,
    ai_service: AIAgentService,
    settings: Settings,
    lost_item_id: int,
    current_user: User,
    filter_by: str = "all",
    sort_by: str = "score_desc",
    page: int = 1,
    page_size: int = 20,
) -> LostItemMatchInboxDetailResponse:
    """Return paginated, filtered, sorted Potential Finder candidates for a single lost item (Owner only)."""
    lost_item = db.get(Item, lost_item_id)
    if lost_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Lost item report not found.",
        )
    if lost_item.report_type != ItemReportType.LOST.value:
        raise AppHTTPException(
            status_code=400,
            error_code="INVALID_ITEM_TYPE",
            message="Match inbox is available only for lost-item reports.",
        )
    if lost_item.owner_id != current_user.id:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the lost-item owner can access this Lost Item Match Inbox.",
        )

    all_matches = list(
        db.scalars(
            select(Match)
            .where(
                Match.lost_item_id == lost_item.id,
                Match.status.notin_(
                    [MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value]
                ),
            )
            .order_by(Match.overall_score.desc(), Match.id.desc())
        ).all()
    )

    found_ids = [m.found_item_id for m in all_matches]
    found_map: Dict[int, Item] = {}
    finder_user_ids: List[int] = []
    if found_ids:
        for fi in db.scalars(select(Item).where(Item.id.in_(found_ids))).all():
            found_map[fi.id] = fi
            finder_user_ids.append(fi.owner_id)

    user_map: Dict[int, User] = {}
    if finder_user_ids:
        for u in db.scalars(select(User).where(User.id.in_(list(set(finder_user_ids))))).all():
            user_map[u.id] = u

    valid_matches: List[Match] = []
    for m in all_matches:
        fi = found_map.get(m.found_item_id)
        if fi is None or fi.owner_id == current_user.id:
            continue
        if not are_items_category_compatible(lost_item, fi)[0]:
            continue
        valid_matches.append(m)

    chat_stats = _compute_chat_stats_for_matches(
        db, [m.id for m in valid_matches], current_user.id
    )
    overview = _build_lost_item_overview(
        lost_item=lost_item,
        match_rows=valid_matches,
        chat_stats=chat_stats,
        ai_service=ai_service,
        settings=settings,
    )

    candidates: List[PotentialFinderCandidate] = []
    for m in valid_matches:
        fi = found_map[m.found_item_id]
        finder = user_map.get(fi.owner_id)
        finder_name = finder.full_name if finder else f"Finder #{fi.owner_id}"
        p_level, p_label = _classify_inbox_priority(m.overall_score, ai_service)
        st = chat_stats.get(m.id, {"total": 0, "owner_sent": 0, "unread": 0})
        owner_contacted = st["owner_sent"] > 0
        verification_completed = m.status in {
            MatchStatus.VERIFIED.value,
            MatchStatus.MANUAL_APPROVED.value,
        }
        is_returned = bool(
            lost_item.status == ItemStatus.RETURNED.value
            or fi.status == ItemStatus.RETURNED.value
            or (m.owner_handover_confirmed and m.finder_handover_confirmed)
        )

        img_url: Optional[str] = None
        if fi.image_path:
            img_version = Path(fi.image_path).stem
            img_url = f"{settings.api_v1_prefix}/matching/inbox/{lost_item.id}/matches/{m.id}/found-image?v={img_version}"

        candidates.append(
            PotentialFinderCandidate(
                match_id=m.id,
                lost_item_id=lost_item.id,
                found_item_id=fi.id,
                found_item_name=fi.item_name,
                found_item_description=fi.description,
                found_item_category=fi.category,
                found_item_color=fi.color,
                has_found_image=bool(fi.image_path),
                found_item_image_url=img_url,
                finder_display_name=finder_name,
                overall_score=m.overall_score,
                priority_level=p_level,
                priority_label=p_label,
                explanation=m.explanation,
                found_location=fi.location,
                found_location_category=fi.location_category,
                found_reported_at=_ensure_utc(fi.event_time or fi.reported_at),
                match_status=MatchStatus(m.status),
                found_item_status=ItemStatus(fi.status),
                owner_contacted=owner_contacted,
                message_count=st["total"],
                unread_count=st["unread"],
                verification_completed=verification_completed,
                is_returned=is_returned,
                created_at=_ensure_utc(m.created_at),
            )
        )

    f_key = (filter_by or "all").strip().lower()
    if f_key == "high":
        candidates = [c for c in candidates if c.priority_level == "high"]
    elif f_key == "medium":
        candidates = [c for c in candidates if c.priority_level == "medium"]
    elif f_key == "low":
        candidates = [c for c in candidates if c.priority_level == "low"]
    elif f_key == "contacted":
        candidates = [c for c in candidates if c.owner_contacted]
    elif f_key == "uncontacted":
        candidates = [c for c in candidates if not c.owner_contacted]
    elif f_key == "verified":
        candidates = [c for c in candidates if c.verification_completed]
    elif f_key == "returned":
        candidates = [c for c in candidates if c.is_returned]

    s_key = (sort_by or "score_desc").strip().lower()
    if s_key == "recent_found":
        candidates.sort(
            key=lambda c: (-c.found_reported_at.timestamp(), -c.overall_score, -c.match_id)
        )
    elif s_key == "oldest_found":
        candidates.sort(
            key=lambda c: (c.found_reported_at.timestamp(), -c.overall_score, -c.match_id)
        )
    else:
        candidates.sort(
            key=lambda c: (-c.overall_score, -c.found_reported_at.timestamp(), -c.match_id)
        )

    total_items = len(candidates)
    start = (page - 1) * page_size
    paged = candidates[start : start + page_size]

    return LostItemMatchInboxDetailResponse(
        lost_item=overview,
        candidates=paged,
        meta=build_pagination_meta(page=page, page_size=page_size, total_items=total_items),
    )


def get_inbox_candidate_found_image_path(
    db: Session,
    settings: Settings,
    lost_item_id: int,
    match_id: int,
    current_user: User,
) -> Path:
    """Strictly serve a matched found item's image ONLY to the lost-item owner for an active match."""
    lost_item = db.get(Item, lost_item_id)
    match = db.get(Match, match_id)
    if lost_item is None or match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Lost item or match record not found.",
        )
    if lost_item.owner_id != current_user.id:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the lost-item owner can view matched candidate images.",
        )
    if match.lost_item_id != lost_item.id or match.status in {
        MatchStatus.REJECTED.value,
        MatchStatus.MANUAL_REJECTED.value,
    }:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Candidate match is not active for this lost item.",
        )
    found_item = db.get(Item, match.found_item_id)
    if found_item is None or not found_item.image_path:
        raise AppHTTPException(
            status_code=404,
            error_code="IMAGE_NOT_FOUND",
            message="No photograph uploaded for this found item.",
        )
    if not are_items_category_compatible(lost_item, found_item)[0]:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Candidate match is not active for this lost item.",
        )
    return resolve_stored_image_path(found_item.image_path, settings.upload_path)
