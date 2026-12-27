"""Journey management and Phase 1 JourneyReconstructionAgent integration."""

from datetime import datetime, timezone
from typing import List, Optional
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.item import Item
from app.models.journey import Journey
from app.models.user import User
from app.schemas.item import ItemReportType, ItemStatus
from app.schemas.journey import (
    JourneyAnalysisResponse,
    JourneyAnalyzeRequest,
    JourneyCreateRequest,
    JourneyUpdateRequest,
)
from app.services.ai_agent_service import AIAgentService
from app.utils.exceptions import AppHTTPException
from core.schemas import (
    ItemAttributes,
    ItemReport,
    JourneyEvent,
    JourneyReconstructionInput,
    ProcessingStatus,
    ReportType,
    RouteDefinition,
)


def create_journey(
    db: Session, user: User, payload: JourneyCreateRequest
) -> Journey:
    item = db.get(Item, payload.item_id)
    if item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Associated item report not found.",
        )
    if item.owner_id != user.id:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="You can only attach journeys to your own item reports.",
        )
    if item.report_type != ItemReportType.LOST.value:
        raise AppHTTPException(
            status_code=400,
            error_code="INVALID_ITEM_TYPE",
            message="Journeys can only be attached to lost-item reports.",
        )

    journey = Journey(
        user_id=user.id,
        item_id=item.id,
        journey_name=payload.journey_name.strip(),
        start_location=payload.start_location.strip(),
        destination=payload.destination.strip(),
        visited_locations=[ev.model_dump(mode="json") for ev in payload.visited_locations],
        approximate_times=payload.approximate_times,
        route_details=payload.route_details,
    )
    db.add(journey)
    db.commit()
    db.refresh(journey)
    return journey


def get_authorized_journey(db: Session, journey_id: int, user: User) -> Journey:
    journey = db.get(Journey, journey_id)
    if journey is None:
        raise AppHTTPException(
            status_code=404,
            error_code="JOURNEY_NOT_FOUND",
            message="Journey not found.",
        )
    if journey.user_id != user.id and user.role != "admin":
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="You are not authorized to access this journey.",
        )
    return journey


def update_journey(
    db: Session, journey_id: int, user: User, payload: JourneyUpdateRequest
) -> Journey:
    journey = get_authorized_journey(db, journey_id, user)
    if journey.user_id != user.id:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the journey owner can update it.",
        )

    if payload.journey_name is not None:
        journey.journey_name = payload.journey_name.strip()
    if payload.start_location is not None:
        journey.start_location = payload.start_location.strip()
    if payload.destination is not None:
        journey.destination = payload.destination.strip()
    if payload.visited_locations is not None:
        journey.visited_locations = [
            ev.model_dump(mode="json") for ev in payload.visited_locations
        ]
    if payload.approximate_times is not None:
        journey.approximate_times = payload.approximate_times
    if payload.route_details is not None:
        journey.route_details = payload.route_details

    db.add(journey)
    db.commit()
    db.refresh(journey)
    return journey


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _db_found_item_to_phase1(item: Item) -> ItemReport:
    attrs = ItemAttributes.model_validate(item.identifying_features or {})
    return ItemReport(
        report_id=str(item.id),
        report_type=ReportType.FOUND,
        item_category=item.category,
        description=item.description,
        attributes=attrs,
        location=item.location,
        latitude=item.latitude,
        longitude=item.longitude,
        reported_at=_ensure_utc(item.event_time or item.reported_at),
    )


async def analyze_journey(
    db: Session,
    ai_service: AIAgentService,
    journey_id: int,
    user: User,
    payload: JourneyAnalyzeRequest,
) -> JourneyAnalysisResponse:
    journey = get_authorized_journey(db, journey_id, user)
    item = db.get(Item, journey.item_id)

    events: List[JourneyEvent] = []
    for ev in journey.visited_locations or []:
        parsed = JourneyEvent.model_validate(ev)
        parsed.timestamp = _ensure_utc(parsed.timestamp)
        events.append(parsed)

    active_found = db.scalars(
        select(Item).where(
            Item.report_type == ItemReportType.FOUND.value,
            Item.status == ItemStatus.ACTIVE.value,
            Item.owner_id != user.id,
        )
    ).all()
    found_reports = [_db_found_item_to_phase1(f) for f in active_found]

    routes: List[RouteDefinition] = list(payload.routes)
    if not routes and isinstance(journey.route_details, dict):
        stored_routes = journey.route_details.get("routes")
        if isinstance(stored_routes, list):
            for r in stored_routes:
                try:
                    routes.append(RouteDefinition.model_validate(r))
                except Exception:
                    pass

    out = await ai_service.run_journey_reconstruction(
        JourneyReconstructionInput(
            journey_events=events,
            found_reports=found_reports,
            routes=routes,
            loss_discovered_at=_ensure_utc(item.event_time or item.reported_at) if item else None,
        )
    )
    if out.status == ProcessingStatus.FAILED and out.error:
        raise AppHTTPException(
            status_code=400,
            error_code=out.error.error_code,
            message=out.error.error_message,
        )

    return JourneyAnalysisResponse(
        journey_id=journey.id,
        item_id=journey.item_id,
        is_sequence_valid=out.is_sequence_valid,
        validation_warnings=out.validation_warnings,
        last_confirmed_possession_location=out.last_confirmed_possession_location,
        last_confirmed_possession_time=out.last_confirmed_possession_time,
        sorted_timeline=out.sorted_timeline,
        candidate_loss_segments=out.candidate_loss_segments,
        report_journey_scores=out.report_journey_scores,
        explanation=out.explanation,
    )
