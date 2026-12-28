"""Recovery point management and safe QR code generation service."""

import io
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse
import qrcode
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.config import Settings, is_local_or_private_origin
from app.models.item import Item
from app.models.match import Match
from app.models.notification import Notification
from app.models.recovery_point import RecoveryPoint
from app.models.user import User
from app.schemas.item import ItemStatus
from app.schemas.match import (
    ApproximateLocationInfo,
    HandoverParticipantInfo,
    MatchHandoverSummary,
    MatchStatus,
    ParticipantHandoverProposalSummary,
)
from app.schemas.notification import HandoverNotificationDetails
from app.schemas.recovery_point import (
    MatchHandoverContextResponse,
    MatchHandoverScheduleRequest,
    MatchRecoverySelectionRequest,
    ParticipantHandoverProposalRequest,
    ParticipantHandoverResponseRequest,
    QRCodeGenerateResponse,
    RecoveryPointCreateRequest,
    RecoveryPointResponse,
    RecoveryPointUpdateRequest,
)
from app.services import item_service, notification_service
from app.services.realtime_service import realtime_broker
from app.utils.exceptions import AppHTTPException
from core.category_rules import are_categories_compatible


def list_active_recovery_points(db: Session) -> List[RecoveryPoint]:
    return list(
        db.scalars(
            select(RecoveryPoint)
            .where(RecoveryPoint.is_active.is_(True))
            .order_by(RecoveryPoint.id)
        ).all()
    )


def get_recovery_point(db: Session, point_id: int) -> RecoveryPoint:
    point = db.get(RecoveryPoint, point_id)
    if point is None:
        raise AppHTTPException(
            status_code=404,
            error_code="RECOVERY_POINT_NOT_FOUND",
            message="Recovery point not found.",
        )
    return point


def create_recovery_point(
    db: Session, payload: RecoveryPointCreateRequest
) -> RecoveryPoint:
    existing = db.scalar(
        select(RecoveryPoint).where(RecoveryPoint.name == payload.name.strip())
    )
    if existing is not None:
        raise AppHTTPException(
            status_code=409,
            error_code="DUPLICATE_RECOVERY_POINT",
            message="A recovery point with this name already exists.",
        )

    point = RecoveryPoint(
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        location=payload.location.strip(),
        landmark=payload.landmark.strip() if payload.landmark else None,
        latitude=payload.latitude,
        longitude=payload.longitude,
        is_active=payload.is_active,
        is_synthetic_demo=payload.is_synthetic_demo,
    )
    db.add(point)
    db.commit()
    db.refresh(point)
    return point


def update_recovery_point(
    db: Session, point_id: int, payload: RecoveryPointUpdateRequest
) -> RecoveryPoint:
    point = get_recovery_point(db, point_id)
    if payload.name is not None:
        cleaned_name = payload.name.strip()
        if len(cleaned_name) < 2:
            raise AppHTTPException(
                status_code=422,
                error_code="VALIDATION_ERROR",
                message="Recovery point name must be at least 2 characters.",
            )
        conflict = db.scalar(
            select(RecoveryPoint).where(
                RecoveryPoint.name == cleaned_name,
                RecoveryPoint.id != point_id,
            )
        )
        if conflict is not None:
            raise AppHTTPException(
                status_code=409,
                error_code="DUPLICATE_RECOVERY_POINT",
                message="Another recovery point with this name already exists.",
            )
        point.name = cleaned_name
    if payload.location is not None:
        cleaned_loc = payload.location.strip()
        if len(cleaned_loc) < 2:
            raise AppHTTPException(
                status_code=422,
                error_code="VALIDATION_ERROR",
                message="Recovery point location must be at least 2 characters.",
            )
        point.location = cleaned_loc
    if payload.description is not None:
        point.description = payload.description.strip() or None
    if payload.landmark is not None:
        point.landmark = payload.landmark.strip() or None
    if payload.latitude is not None and payload.longitude is not None:
        point.latitude = payload.latitude
        point.longitude = payload.longitude
    if payload.is_active is not None:
        point.is_active = payload.is_active
    if payload.is_synthetic_demo is not None:
        point.is_synthetic_demo = payload.is_synthetic_demo

    db.add(point)
    db.commit()
    db.refresh(point)
    return point


def _is_match_categories_compatible(lost_item: Item, found_item: Item) -> Tuple[bool, str]:
    l_attrs = lost_item.identifying_features if isinstance(lost_item.identifying_features, dict) else {}
    f_attrs = found_item.identifying_features if isinstance(found_item.identifying_features, dict) else {}
    return are_categories_compatible(
        lost_category=lost_item.category or l_attrs.get("category"),
        found_category=found_item.category or f_attrs.get("category"),
        lost_item_type=l_attrs.get("item_type"),
        found_item_type=f_attrs.get("item_type"),
        lost_name=lost_item.item_name,
        found_name=found_item.item_name,
        lost_description=lost_item.description,
        found_description=found_item.description,
    )


def _ensure_handover_categories_compatible(lost_item: Item, found_item: Item) -> None:
    compat, reason = _is_match_categories_compatible(lost_item, found_item)
    if not compat:
        raise AppHTTPException(
            status_code=409,
            error_code="INCOMPATIBLE_MATCH_CATEGORIES",
            message=f"Handover blocked due to incompatible item categories: {reason}",
        )


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _round_optional(val: Optional[float], decimals: int = 3) -> Optional[float]:
    return round(val, decimals) if val is not None else None


def _has_valid_saved_coordinates(
    latitude: Optional[float], longitude: Optional[float]
) -> bool:
    if latitude is None or longitude is None:
        return False
    if not (math.isfinite(latitude) and math.isfinite(longitude)):
        return False
    if not (-90.0 <= latitude <= 90.0 and -180.0 <= longitude <= 180.0):
        return False
    if latitude == 0.0 or longitude == 0.0:
        return False
    return True


def to_recovery_point_response(
    point: RecoveryPoint, settings: Settings
) -> RecoveryPointResponse:
    res = RecoveryPointResponse.model_validate(point)
    res.qr_destination_url = build_qr_destination_url(point.id, settings)
    coords_valid = _has_valid_saved_coordinates(point.latitude, point.longitude)
    res.has_valid_coordinates = coords_valid
    if not point.is_active:
        res.selection_status = "inactive"
        res.unavailable_reason = "This recovery point is currently marked inactive."
    elif not coords_valid:
        res.selection_status = "invalid_coordinates"
        res.unavailable_reason = (
            f"Invalid saved coordinates ({point.latitude:g}, {point.longitude:g}). "
            "Accidental defaults like (0, 0) or (0, 12) must be corrected by an administrator "
            "before participants can select this handover point."
        )
    else:
        res.selection_status = "eligible"
        res.unavailable_reason = None
    return res


def _build_custom_handover_proposal(
    match: Match, lost_item: Item, found_item: Item
) -> Optional[ParticipantHandoverProposalSummary]:
    if not match.custom_handover_name or not match.custom_handover_address:
        return None
    if match.custom_handover_latitude is None or match.custom_handover_longitude is None:
        return None
    proposed_role: Optional[str] = None
    if match.recovery_proposed_by_user_id == lost_item.owner_id:
        proposed_role = "owner"
    elif match.recovery_proposed_by_user_id == found_item.owner_id:
        proposed_role = "finder"
    rejected_role: Optional[str] = None
    if match.custom_handover_rejected_by_user_id == lost_item.owner_id:
        rejected_role = "owner"
    elif match.custom_handover_rejected_by_user_id == found_item.owner_id:
        rejected_role = "finder"
    return ParticipantHandoverProposalSummary(
        place_name=match.custom_handover_name,
        address=match.custom_handover_address,
        landmark=match.custom_handover_landmark,
        latitude=match.custom_handover_latitude,
        longitude=match.custom_handover_longitude,
        google_maps_url=build_google_maps_url(
            match.custom_handover_latitude, match.custom_handover_longitude
        ),
        status=match.custom_handover_status or "pending",
        proposed_by_role=proposed_role,
        rejected_by_role=rejected_role,
        rejection_reason=match.custom_handover_rejection_reason,
        is_participant_proposed=True,
    )


def _resolve_active_handover_location_tuple(match: Match) -> Optional[tuple]:
    """Return (rp_id_or_None, name, address, landmark, lat, lon, is_demo, source) for active location."""
    if match.selected_recovery_point is not None:
        rp = match.selected_recovery_point
        return (
            rp.id,
            rp.name,
            rp.location,
            _resolve_landmark(rp),
            rp.latitude,
            rp.longitude,
            rp.is_synthetic_demo,
            "admin_recovery_point",
        )
    if (
        match.custom_handover_name
        and match.custom_handover_address
        and match.custom_handover_status != "rejected"
    ):
        return (
            None,
            match.custom_handover_name,
            match.custom_handover_address,
            (match.custom_handover_landmark or match.custom_handover_address).strip(),
            match.custom_handover_latitude,
            match.custom_handover_longitude,
            False,
            "participant_proposed",
        )
    return None


def _is_handover_mutually_agreed(match: Match) -> bool:
    if not (match.owner_recovery_agreed and match.finder_recovery_agreed):
        return False
    if match.selected_recovery_point_id is not None:
        return True
    return bool(
        match.custom_handover_name is not None
        and match.custom_handover_status == "accepted"
    )


def _compute_handover_status(match: Match) -> str:
    if match.selected_recovery_point_id is None and not match.custom_handover_name:
        return "not_selected"
    if match.selected_recovery_point_id is None and match.custom_handover_status == "rejected":
        return "proposal_rejected"
    if match.owner_handover_confirmed and match.finder_handover_confirmed:
        return "completed"
    if match.owner_handover_confirmed or match.finder_handover_confirmed:
        return "partially_confirmed"
    if _is_handover_mutually_agreed(match):
        return "ready_for_handover"
    return "proposed"


def _build_participants(
    db: Session, match: Match, lost_item: Item, found_item: Item
) -> tuple:
    owner_user = db.get(User, lost_item.owner_id)
    finder_user = db.get(User, found_item.owner_id)
    # Expose safe display names and roles ONLY; never expose phone numbers, emails, or verification secrets.
    owner_info = HandoverParticipantInfo(
        role="owner",
        role_label="Item Owner",
        display_name=owner_user.full_name if owner_user else f"Owner #{lost_item.owner_id}",
        responsibility="Receives the item at the agreed handover location",
        point_agreed=bool(match.owner_recovery_agreed),
        handover_confirmed=bool(match.owner_handover_confirmed),
        handover_confirmed_at=_ensure_utc(match.owner_handover_confirmed_at),
    )
    finder_info = HandoverParticipantInfo(
        role="finder",
        role_label="Finder",
        display_name=finder_user.full_name if finder_user else f"Finder #{found_item.owner_id}",
        responsibility="Brings the found item to the agreed handover location",
        point_agreed=bool(match.finder_recovery_agreed),
        handover_confirmed=bool(match.finder_handover_confirmed),
        handover_confirmed_at=_ensure_utc(match.finder_handover_confirmed_at),
    )
    return owner_info, finder_info


def build_google_maps_url(
    latitude: Optional[float], longitude: Optional[float]
) -> Optional[str]:
    """Return a Google Maps directions URL only for valid non-null, non-zero coordinates."""
    if latitude is None or longitude is None:
        return None
    if not (math.isfinite(latitude) and math.isfinite(longitude)):
        return None
    if not (-90.0 <= latitude <= 90.0 and -180.0 <= longitude <= 180.0):
        return None
    if latitude == 0.0 or longitude == 0.0:
        return None
    return f"https://www.google.com/maps/dir/?api=1&destination={latitude},{longitude}"


def _resolve_landmark(point: RecoveryPoint) -> str:
    return (point.landmark or point.description or point.location).strip()


def _send_confirmed_handover_notifications(
    db: Session,
    match: Match,
    lost_item: Item,
    found_item: Item,
    point: Optional[RecoveryPoint],
    owner_info: HandoverParticipantInfo,
    finder_info: HandoverParticipantInfo,
    settings: Settings,
    notification_type: str = "handover_location_confirmed",
) -> None:
    """Create personalized in-app notifications with exact handover details for both Owner and Finder."""
    if point is not None:
        rp_id: Optional[int] = point.id
        loc_name = point.name
        loc_address = point.location
        landmark = _resolve_landmark(point)
        loc_lat = point.latitude
        loc_lon = point.longitude
        is_demo = point.is_synthetic_demo
        loc_source = "admin_recovery_point"
        source_tag = ""
        event_ref = f"rp{point.id}"
    else:
        rp_id = None
        loc_name = match.custom_handover_name or "Agreed Handover Location"
        loc_address = match.custom_handover_address or ""
        landmark = (match.custom_handover_landmark or loc_address).strip()
        loc_lat = match.custom_handover_latitude
        loc_lon = match.custom_handover_longitude
        is_demo = False
        loc_source = "participant_proposed"
        source_tag = " (Participant-Proposed Location)"
        event_ref = "custom"

    maps_url = build_google_maps_url(loc_lat, loc_lon)
    notif_lat = loc_lat if maps_url else None
    notif_lon = loc_lon if maps_url else None
    schedule_confirmed = bool(
        match.scheduled_handover_at is not None
        and match.owner_schedule_agreed
        and match.finder_schedule_agreed
    )
    confirmed_dt = (
        _ensure_utc(match.scheduled_handover_at) if schedule_confirmed else None
    )
    nav_line = (
        "Open Google Maps to navigate to this location."
        if maps_url
        else "Google Maps navigation is unavailable because coordinates are missing."
    )

    sched_key = confirmed_dt.isoformat() if confirmed_dt else "unscheduled"
    owner_prev_count = int(
        db.scalar(
            select(func.count(Notification.id)).where(
                Notification.user_id == lost_item.owner_id,
                Notification.related_match_id == match.id,
                Notification.notification_type == notification_type,
            )
        )
        or 0
    )
    finder_prev_count = int(
        db.scalar(
            select(func.count(Notification.id)).where(
                Notification.user_id == found_item.owner_id,
                Notification.related_match_id == match.id,
                Notification.notification_type == notification_type,
            )
        )
        or 0
    )

    title = (
        f"Handover Schedule Updated — Match #{match.id}"
        if notification_type == "handover_schedule_updated"
        else f"Handover Location Confirmed — Match #{match.id}"
    )

    owner_msg = (
        "Your item recovery handover location is confirmed. Please visit:\n\n"
        f"📍 {loc_name}{source_tag}\n"
        f"Address: {loc_address}\n"
        f"Landmark: {landmark}\n\n"
        f"{nav_line}"
    )
    finder_msg = (
        "Your handover location is confirmed. Please bring the found item to:\n\n"
        f"📍 {loc_name}{source_tag}\n"
        f"Address: {loc_address}\n"
        f"Landmark: {landmark}\n\n"
        f"{nav_line}"
    )

    owner_extra = HandoverNotificationDetails(
        match_id=match.id,
        item_id=lost_item.id,
        item_name=lost_item.item_name,
        has_item_image=bool(lost_item.image_path),
        item_image_url=item_service.build_versioned_image_url(lost_item, settings),
        recovery_point_id=rp_id,
        recovery_point_name=loc_name,
        address=loc_address,
        landmark=landmark,
        latitude=notif_lat,
        longitude=notif_lon,
        google_maps_url=maps_url,
        location_source=loc_source,
        owner_name=owner_info.display_name,
        owner_role=owner_info.role_label,
        finder_name=finder_info.display_name,
        finder_role=finder_info.role_label,
        recipient_role="owner",
        handover_scheduled_at=confirmed_dt,
        schedule_confirmed=schedule_confirmed,
        is_synthetic_demo=is_demo,
    ).model_dump(mode="json")

    finder_extra = HandoverNotificationDetails(
        match_id=match.id,
        item_id=found_item.id,
        item_name=found_item.item_name,
        has_item_image=bool(found_item.image_path),
        item_image_url=item_service.build_versioned_image_url(found_item, settings),
        recovery_point_id=rp_id,
        recovery_point_name=loc_name,
        address=loc_address,
        landmark=landmark,
        latitude=notif_lat,
        longitude=notif_lon,
        google_maps_url=maps_url,
        location_source=loc_source,
        owner_name=owner_info.display_name,
        owner_role=owner_info.role_label,
        finder_name=finder_info.display_name,
        finder_role=finder_info.role_label,
        recipient_role="finder",
        handover_scheduled_at=confirmed_dt,
        schedule_confirmed=schedule_confirmed,
        is_synthetic_demo=is_demo,
    ).model_dump(mode="json")

    notification_service.create_notification(
        db=db,
        user_id=lost_item.owner_id,
        title=title,
        message=owner_msg,
        notification_type=notification_type,
        related_item_id=lost_item.id,
        related_match_id=match.id,
        extra_data=owner_extra,
        event_key=f"{notification_type}:m{match.id}:u{lost_item.owner_id}:{event_ref}:s{sched_key}:n{owner_prev_count}",
    )
    if found_item.owner_id != lost_item.owner_id:
        notification_service.create_notification(
            db=db,
            user_id=found_item.owner_id,
            title=title,
            message=finder_msg,
            notification_type=notification_type,
            related_item_id=found_item.id,
            related_match_id=match.id,
            extra_data=finder_extra,
            event_key=f"{notification_type}:m{match.id}:u{found_item.owner_id}:{event_ref}:s{sched_key}:n{finder_prev_count}",
        )


def build_match_handover_summary(
    db: Session,
    match: Match,
    lost_item: Item,
    found_item: Item,
    include_private_proposal: bool = True,
) -> Optional[MatchHandoverSummary]:
    custom_proposal = (
        _build_custom_handover_proposal(match, lost_item, found_item)
        if include_private_proposal
        else None
    )
    if match.selected_recovery_point is None and custom_proposal is None:
        return None
    rp = match.selected_recovery_point
    proposed_role: Optional[str] = None
    if match.recovery_proposed_by_user_id == lost_item.owner_id:
        proposed_role = "owner"
    elif match.recovery_proposed_by_user_id == found_item.owner_id:
        proposed_role = "finder"
    elif match.recovery_proposed_by_user_id is not None:
        proposed_role = "admin"
    sched_role: Optional[str] = None
    if match.schedule_proposed_by_user_id == lost_item.owner_id:
        sched_role = "owner"
    elif match.schedule_proposed_by_user_id == found_item.owner_id:
        sched_role = "finder"
    owner_info, finder_info = _build_participants(db, match, lost_item, found_item)
    sched_confirmed = bool(
        match.scheduled_handover_at is not None
        and match.owner_schedule_agreed
        and match.finder_schedule_agreed
    )
    mutually_agreed = _is_handover_mutually_agreed(match)

    if rp is not None:
        return MatchHandoverSummary(
            handover_location_source="admin_recovery_point",
            selected_recovery_point_id=rp.id,
            recovery_point_name=rp.name,
            recovery_point_location=rp.location,
            recovery_point_landmark=_resolve_landmark(rp),
            recovery_point_latitude=rp.latitude,
            recovery_point_longitude=rp.longitude,
            google_maps_url=build_google_maps_url(rp.latitude, rp.longitude),
            is_synthetic_demo=rp.is_synthetic_demo,
            custom_handover_proposal=None,
            proposed_by_role=proposed_role,
            owner_agreed=bool(match.owner_recovery_agreed),
            finder_agreed=bool(match.finder_recovery_agreed),
            mutually_agreed=mutually_agreed,
            scheduled_handover_at=_ensure_utc(match.scheduled_handover_at),
            schedule_proposed_by_role=sched_role,
            owner_schedule_agreed=bool(match.owner_schedule_agreed),
            finder_schedule_agreed=bool(match.finder_schedule_agreed),
            schedule_confirmed=sched_confirmed,
            handover_status=_compute_handover_status(match),
            owner_participant=owner_info,
            finder_participant=finder_info,
            owner_handover_confirmed=bool(match.owner_handover_confirmed),
            finder_handover_confirmed=bool(match.finder_handover_confirmed),
            owner_handover_confirmed_at=_ensure_utc(match.owner_handover_confirmed_at),
            finder_handover_confirmed_at=_ensure_utc(match.finder_handover_confirmed_at),
            handover_completed=bool(
                match.owner_handover_confirmed and match.finder_handover_confirmed
            ),
        )

    assert custom_proposal is not None
    is_rejected = custom_proposal.status == "rejected"
    return MatchHandoverSummary(
        handover_location_source="participant_proposed",
        selected_recovery_point_id=None,
        recovery_point_name=None if is_rejected else custom_proposal.place_name,
        recovery_point_location=None if is_rejected else custom_proposal.address,
        recovery_point_landmark=None if is_rejected else custom_proposal.landmark,
        recovery_point_latitude=None if is_rejected else custom_proposal.latitude,
        recovery_point_longitude=None if is_rejected else custom_proposal.longitude,
        google_maps_url=None if is_rejected else custom_proposal.google_maps_url,
        is_synthetic_demo=False,
        custom_handover_proposal=custom_proposal,
        proposed_by_role=proposed_role,
        owner_agreed=bool(match.owner_recovery_agreed),
        finder_agreed=bool(match.finder_recovery_agreed),
        mutually_agreed=mutually_agreed,
        scheduled_handover_at=_ensure_utc(match.scheduled_handover_at),
        schedule_proposed_by_role=sched_role,
        owner_schedule_agreed=bool(match.owner_schedule_agreed),
        finder_schedule_agreed=bool(match.finder_schedule_agreed),
        schedule_confirmed=sched_confirmed,
        handover_status=_compute_handover_status(match),
        owner_participant=owner_info,
        finder_participant=finder_info,
        owner_handover_confirmed=bool(match.owner_handover_confirmed),
        finder_handover_confirmed=bool(match.finder_handover_confirmed),
        owner_handover_confirmed_at=_ensure_utc(match.owner_handover_confirmed_at),
        finder_handover_confirmed_at=_ensure_utc(match.finder_handover_confirmed_at),
        handover_completed=bool(
            match.owner_handover_confirmed and match.finder_handover_confirmed
        ),
    )


def _to_handover_context_response(
    db: Session,
    match: Match,
    lost_item: Item,
    found_item: Item,
    current_user: User,
    settings: Settings,
) -> MatchHandoverContextResponse:
    is_owner = lost_item.owner_id == current_user.id
    is_finder = found_item.owner_id == current_user.id
    user_role = "owner" if is_owner else ("finder" if is_finder else "admin")
    owner_info, finder_info = _build_participants(db, match, lost_item, found_item)

    lost_loc = ApproximateLocationInfo(
        location_name=lost_item.location,
        location_category=lost_item.location_category,
        location_description=lost_item.location_description if is_owner else None,
        approximate_latitude=(
            lost_item.latitude
            if is_owner
            else _round_optional(lost_item.latitude, 3)
        ),
        approximate_longitude=(
            lost_item.longitude
            if is_owner
            else _round_optional(lost_item.longitude, 3)
        ),
        event_time=_ensure_utc(lost_item.event_time or lost_item.reported_at),
        is_approximate=not is_owner,
    )
    found_loc = ApproximateLocationInfo(
        location_name=found_item.location,
        location_category=found_item.location_category,
        location_description=found_item.location_description if is_finder else None,
        approximate_latitude=(
            found_item.latitude
            if is_finder
            else _round_optional(found_item.latitude, 3)
        ),
        approximate_longitude=(
            found_item.longitude
            if is_finder
            else _round_optional(found_item.longitude, 3)
        ),
        event_time=_ensure_utc(found_item.event_time or found_item.reported_at),
        is_approximate=not is_finder,
    )

    selected_rp = (
        to_recovery_point_response(match.selected_recovery_point, settings)
        if match.selected_recovery_point is not None
        else None
    )
    # Participant-proposed locations are private to the two participants of this match only.
    custom_proposal = (
        _build_custom_handover_proposal(match, lost_item, found_item)
        if (is_owner or is_finder) and selected_rp is None
        else None
    )
    handover_source: Optional[str] = (
        "admin_recovery_point"
        if selected_rp is not None
        else ("participant_proposed" if custom_proposal is not None else None)
    )
    maps_url = (
        build_google_maps_url(selected_rp.latitude, selected_rp.longitude)
        if selected_rp is not None
        else (
            custom_proposal.google_maps_url
            if custom_proposal is not None and custom_proposal.status != "rejected"
            else None
        )
    )
    proposed_role: Optional[str] = None
    if match.recovery_proposed_by_user_id == lost_item.owner_id:
        proposed_role = "owner"
    elif match.recovery_proposed_by_user_id == found_item.owner_id:
        proposed_role = "finder"

    sched_role: Optional[str] = None
    if match.schedule_proposed_by_user_id == lost_item.owner_id:
        sched_role = "owner"
    elif match.schedule_proposed_by_user_id == found_item.owner_id:
        sched_role = "finder"

    sched_confirmed = bool(
        match.scheduled_handover_at is not None
        and match.owner_schedule_agreed
        and match.finder_schedule_agreed
    )

    return MatchHandoverContextResponse(
        match_id=match.id,
        lost_item_id=lost_item.id,
        lost_item_name=lost_item.item_name,
        found_item_id=found_item.id,
        found_item_name=found_item.item_name,
        match_status=match.status,
        overall_score=match.overall_score,
        user_role=user_role,
        lost_location=lost_loc,
        found_location=found_loc,
        handover_location_source=handover_source,
        selected_recovery_point=selected_rp,
        custom_handover_proposal=custom_proposal,
        google_maps_url=maps_url,
        proposed_by_role=proposed_role,
        owner_agreed=bool(match.owner_recovery_agreed),
        finder_agreed=bool(match.finder_recovery_agreed),
        mutually_agreed=_is_handover_mutually_agreed(match),
        scheduled_handover_at=_ensure_utc(match.scheduled_handover_at),
        schedule_proposed_by_role=sched_role,
        owner_schedule_agreed=bool(match.owner_schedule_agreed),
        finder_schedule_agreed=bool(match.finder_schedule_agreed),
        schedule_confirmed=sched_confirmed,
        handover_status=_compute_handover_status(match),
        owner_participant=owner_info,
        finder_participant=finder_info,
        owner_handover_confirmed=bool(match.owner_handover_confirmed),
        finder_handover_confirmed=bool(match.finder_handover_confirmed),
        owner_handover_confirmed_at=_ensure_utc(match.owner_handover_confirmed_at),
        finder_handover_confirmed_at=_ensure_utc(match.finder_handover_confirmed_at),
        handover_completed=bool(
            match.owner_handover_confirmed and match.finder_handover_confirmed
        ),
    )


def list_user_handover_contexts(
    db: Session,
    current_user: User,
    settings: Settings,
    recovery_point_id: Optional[int] = None,
) -> List[MatchHandoverContextResponse]:
    """List handover location contexts (actual lost vs actual found vs selected recovery point) for authenticated match participants."""
    query = select(Match).where(
        Match.status.notin_(
            [MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value]
        )
    )
    if recovery_point_id is not None:
        query = query.where(Match.selected_recovery_point_id == recovery_point_id)
    rows = db.scalars(query.order_by(desc(Match.id))).all()
    results: List[MatchHandoverContextResponse] = []
    for m in rows:
        lost_item = db.get(Item, m.lost_item_id)
        found_item = db.get(Item, m.found_item_id)
        if lost_item is None or found_item is None:
            continue
        if not _is_match_categories_compatible(lost_item, found_item)[0]:
            continue
        if (
            lost_item.owner_id != current_user.id
            and found_item.owner_id != current_user.id
            and current_user.role != "admin"
        ):
            continue
        results.append(
            _to_handover_context_response(
                db=db,
                match=m,
                lost_item=lost_item,
                found_item=found_item,
                current_user=current_user,
                settings=settings,
            )
        )
    results.sort(
        key=lambda ctx: (
            0
            if ctx.match_status in {MatchStatus.VERIFIED.value, MatchStatus.MANUAL_APPROVED.value}
            else 1,
            0 if ctx.mutually_agreed else 1,
            -ctx.overall_score,
            -ctx.match_id,
        )
    )
    return results


def get_match_handover_context(
    db: Session,
    match_id: int,
    current_user: User,
    settings: Settings,
) -> MatchHandoverContextResponse:
    match = db.get(Match, match_id)
    if match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )
    lost_item = db.get(Item, match.lost_item_id)
    found_item = db.get(Item, match.found_item_id)
    if lost_item is None or found_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Associated item report not found.",
        )
    if (
        lost_item.owner_id != current_user.id
        and found_item.owner_id != current_user.id
        and current_user.role != "admin"
    ):
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only authenticated match participants can view handover details.",
        )
    return _to_handover_context_response(
        db=db,
        match=match,
        lost_item=lost_item,
        found_item=found_item,
        current_user=current_user,
        settings=settings,
    )


def select_match_recovery_point(
    db: Session,
    match_id: int,
    current_user: User,
    payload: MatchRecoverySelectionRequest,
    settings: Settings,
) -> MatchHandoverContextResponse:
    """Allow match owner and finder to propose or mutually agree on a safe recovery point."""
    match = db.get(Match, match_id)
    if match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )

    lost_item = db.get(Item, match.lost_item_id)
    found_item = db.get(Item, match.found_item_id)
    if lost_item is None or found_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Associated item report not found.",
        )

    is_owner = lost_item.owner_id == current_user.id
    is_finder = found_item.owner_id == current_user.id
    if not is_owner and not is_finder and current_user.role != "admin":
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the lost-item owner or found-item finder can select a handover point for this match.",
        )

    if match.status in {MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value}:
        raise AppHTTPException(
            status_code=409,
            error_code="MATCH_REJECTED",
            message="Cannot select a handover point for a rejected match.",
        )

    _ensure_handover_categories_compatible(lost_item, found_item)

    if match.owner_handover_confirmed and match.finder_handover_confirmed:
        raise AppHTTPException(
            status_code=409,
            error_code="HANDOVER_ALREADY_COMPLETED",
            message="Handover has already been completed and confirmed by both participants.",
        )

    point = get_recovery_point(db, payload.recovery_point_id)
    if not point.is_active:
        raise AppHTTPException(
            status_code=400,
            error_code="INACTIVE_RECOVERY_POINT",
            message="Cannot select an inactive recovery point.",
        )

    was_mutually_agreed = bool(
        match.selected_recovery_point_id is not None
        and match.owner_recovery_agreed
        and match.finder_recovery_agreed
    )
    was_schedule_confirmed = bool(
        match.scheduled_handover_at is not None
        and match.owner_schedule_agreed
        and match.finder_schedule_agreed
    )

    is_same_selection = match.selected_recovery_point_id == point.id
    if not is_same_selection:
        match.selected_recovery_point_id = point.id
        match.custom_handover_name = None
        match.custom_handover_address = None
        match.custom_handover_landmark = None
        match.custom_handover_latitude = None
        match.custom_handover_longitude = None
        match.custom_handover_status = None
        match.custom_handover_rejected_by_user_id = None
        match.custom_handover_rejection_reason = None
        match.recovery_proposed_by_user_id = current_user.id
        match.owner_recovery_agreed = is_owner
        match.finder_recovery_agreed = is_finder
        match.owner_handover_confirmed = False
        match.finder_handover_confirmed = False
        match.owner_handover_confirmed_at = None
        match.finder_handover_confirmed_at = None
    else:
        if is_owner:
            match.owner_recovery_agreed = True
        if is_finder:
            match.finder_recovery_agreed = True

    schedule_changed = False
    if payload.scheduled_handover_at is not None:
        new_dt = _ensure_utc(payload.scheduled_handover_at)
        old_dt = _ensure_utc(match.scheduled_handover_at)
        if old_dt != new_dt:
            match.scheduled_handover_at = new_dt
            match.schedule_proposed_by_user_id = current_user.id
            match.owner_schedule_agreed = is_owner
            match.finder_schedule_agreed = is_finder
            schedule_changed = True
        else:
            if is_owner:
                match.owner_schedule_agreed = True
            if is_finder:
                match.finder_schedule_agreed = True

    db.add(match)
    db.commit()
    db.refresh(match)

    realtime_broker.publish_handover_update(
        match_id=match.id,
        participant_user_ids=[lost_item.owner_id, found_item.owner_id],
        action="recovery_point_updated",
    )

    mutually_agreed = bool(
        match.owner_recovery_agreed and match.finder_recovery_agreed
    )
    schedule_confirmed = bool(
        match.scheduled_handover_at is not None
        and match.owner_schedule_agreed
        and match.finder_schedule_agreed
    )
    owner_info, finder_info = _build_participants(db, match, lost_item, found_item)
    other_user_id = found_item.owner_id if is_owner else lost_item.owner_id

    if mutually_agreed and not was_mutually_agreed:
        # Both participants now mutually agreed on the recovery point -> notify BOTH Owner and Finder
        _send_confirmed_handover_notifications(
            db=db,
            match=match,
            lost_item=lost_item,
            found_item=found_item,
            point=point,
            owner_info=owner_info,
            finder_info=finder_info,
            settings=settings,
            notification_type="handover_location_confirmed",
        )
    elif mutually_agreed and (
        (schedule_confirmed and not was_schedule_confirmed) or schedule_changed
    ):
        if schedule_confirmed:
            _send_confirmed_handover_notifications(
                db=db,
                match=match,
                lost_item=lost_item,
                found_item=found_item,
                point=point,
                owner_info=owner_info,
                finder_info=finder_info,
                settings=settings,
                notification_type="handover_schedule_updated",
            )
        elif other_user_id != current_user.id:
            proposer = "Item Owner" if is_owner else "Finder"
            notification_service.create_notification(
                db=db,
                user_id=other_user_id,
                title=f"Handover Schedule Proposed — Match #{match.id}",
                message=(
                    f"The {proposer} proposed a handover time at {point.name}. "
                    "This schedule is not confirmed yet until you agree."
                ),
                notification_type="recovery_updated",
                related_match_id=match.id,
            )
    elif not mutually_agreed and other_user_id != current_user.id:
        proposer = "Item Owner" if is_owner else "Finder"
        notification_service.create_notification(
            db=db,
            user_id=other_user_id,
            title=f"Recovery Point Proposed — Match #{match.id}",
            message=(
                f"The {proposer} proposed '{point.name}' ({point.location}) as a safe "
                f"handover point for Match #{match.id}. Open Recovery Points to confirm."
            ),
            notification_type="recovery_updated",
            related_match_id=match.id,
        )

    return _to_handover_context_response(
        db=db,
        match=match,
        lost_item=lost_item,
        found_item=found_item,
        current_user=current_user,
        settings=settings,
    )


def propose_participant_handover_location(
    db: Session,
    match_id: int,
    current_user: User,
    payload: ParticipantHandoverProposalRequest,
    settings: Settings,
) -> MatchHandoverContextResponse:
    """Allow ONLY the match Owner or Finder to propose a new match-scoped handover location."""
    match = db.get(Match, match_id)
    if match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )

    lost_item = db.get(Item, match.lost_item_id)
    found_item = db.get(Item, match.found_item_id)
    if lost_item is None or found_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Associated item report not found.",
        )

    is_owner = lost_item.owner_id == current_user.id
    is_finder = found_item.owner_id == current_user.id
    if not is_owner and not is_finder:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the lost-item owner or found-item finder of this match can propose a private handover location.",
        )

    if match.status in {MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value}:
        raise AppHTTPException(
            status_code=409,
            error_code="MATCH_REJECTED",
            message="Cannot propose a handover location for a rejected match.",
        )

    _ensure_handover_categories_compatible(lost_item, found_item)

    if match.owner_handover_confirmed and match.finder_handover_confirmed:
        raise AppHTTPException(
            status_code=409,
            error_code="HANDOVER_ALREADY_COMPLETED",
            message="Handover has already been completed and confirmed by both participants.",
        )

    match.selected_recovery_point_id = None
    match.custom_handover_name = payload.place_name
    match.custom_handover_address = payload.address
    match.custom_handover_landmark = payload.landmark
    match.custom_handover_latitude = payload.latitude
    match.custom_handover_longitude = payload.longitude
    match.custom_handover_status = "pending"
    match.custom_handover_rejected_by_user_id = None
    match.custom_handover_rejection_reason = None
    match.recovery_proposed_by_user_id = current_user.id
    match.owner_recovery_agreed = is_owner
    match.finder_recovery_agreed = is_finder
    match.owner_handover_confirmed = False
    match.finder_handover_confirmed = False
    match.owner_handover_confirmed_at = None
    match.finder_handover_confirmed_at = None

    if payload.scheduled_handover_at is not None:
        new_dt = _ensure_utc(payload.scheduled_handover_at)
        match.scheduled_handover_at = new_dt
        match.schedule_proposed_by_user_id = current_user.id
        match.owner_schedule_agreed = is_owner
        match.finder_schedule_agreed = is_finder

    db.add(match)
    db.commit()
    db.refresh(match)

    realtime_broker.publish_handover_update(
        match_id=match.id,
        participant_user_ids=[lost_item.owner_id, found_item.owner_id],
        action="participant_location_proposed",
    )

    other_user_id = found_item.owner_id if is_owner else lost_item.owner_id
    if other_user_id != current_user.id:
        proposer = "Item Owner" if is_owner else "Finder"
        notification_service.create_notification(
            db=db,
            user_id=other_user_id,
            title=f"New Handover Location Proposed — Match #{match.id}",
            message=(
                f"The {proposer} proposed '{match.custom_handover_name}' "
                f"({match.custom_handover_address}) as a participant-proposed meeting location "
                f"for Match #{match.id}. Open Recovery Points to accept, reject, or suggest an alternative."
            ),
            notification_type="recovery_updated",
            related_match_id=match.id,
        )

    return _to_handover_context_response(
        db=db,
        match=match,
        lost_item=lost_item,
        found_item=found_item,
        current_user=current_user,
        settings=settings,
    )


def respond_participant_handover_proposal(
    db: Session,
    match_id: int,
    current_user: User,
    payload: ParticipantHandoverResponseRequest,
    settings: Settings,
) -> MatchHandoverContextResponse:
    """Allow ONLY the counterparty participant of the match to explicitly accept or reject a proposed handover location."""
    match = db.get(Match, match_id)
    if match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )

    lost_item = db.get(Item, match.lost_item_id)
    found_item = db.get(Item, match.found_item_id)
    if lost_item is None or found_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Associated item report not found.",
        )

    is_owner = lost_item.owner_id == current_user.id
    is_finder = found_item.owner_id == current_user.id
    if not is_owner and not is_finder:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the lost-item owner or found-item finder of this match can respond to private handover proposals.",
        )

    _ensure_handover_categories_compatible(lost_item, found_item)

    if match.owner_handover_confirmed and match.finder_handover_confirmed:
        raise AppHTTPException(
            status_code=409,
            error_code="HANDOVER_ALREADY_COMPLETED",
            message="Handover has already been completed.",
        )

    if (
        match.selected_recovery_point_id is not None
        or not match.custom_handover_name
        or match.custom_handover_status != "pending"
    ):
        raise AppHTTPException(
            status_code=409,
            error_code="NO_PENDING_PROPOSAL",
            message="There is no pending participant-proposed handover location to respond to.",
        )

    if match.recovery_proposed_by_user_id == current_user.id:
        raise AppHTTPException(
            status_code=409,
            error_code="COUNTERPARTY_RESPONSE_REQUIRED",
            message="Waiting for the other match participant to explicitly accept or reject your proposal.",
        )

    other_user_id = found_item.owner_id if is_owner else lost_item.owner_id
    responder = "Item Owner" if is_owner else "Finder"

    if payload.decision == "accept":
        match.owner_recovery_agreed = True
        match.finder_recovery_agreed = True
        match.custom_handover_status = "accepted"
        match.custom_handover_rejected_by_user_id = None
        match.custom_handover_rejection_reason = None
        db.add(match)
        db.commit()
        db.refresh(match)

        realtime_broker.publish_handover_update(
            match_id=match.id,
            participant_user_ids=[lost_item.owner_id, found_item.owner_id],
            action="participant_location_accepted",
        )
        owner_info, finder_info = _build_participants(db, match, lost_item, found_item)
        _send_confirmed_handover_notifications(
            db=db,
            match=match,
            lost_item=lost_item,
            found_item=found_item,
            point=None,
            owner_info=owner_info,
            finder_info=finder_info,
            settings=settings,
            notification_type="handover_location_confirmed",
        )
    else:
        match.owner_recovery_agreed = False
        match.finder_recovery_agreed = False
        match.custom_handover_status = "rejected"
        match.custom_handover_rejected_by_user_id = current_user.id
        match.custom_handover_rejection_reason = payload.reason
        db.add(match)
        db.commit()
        db.refresh(match)

        realtime_broker.publish_handover_update(
            match_id=match.id,
            participant_user_ids=[lost_item.owner_id, found_item.owner_id],
            action="participant_location_rejected",
        )
        if other_user_id != current_user.id:
            reason_suffix = f" Reason: {payload.reason}" if payload.reason else ""
            notification_service.create_notification(
                db=db,
                user_id=other_user_id,
                title=f"Handover Location Declined — Match #{match.id}",
                message=(
                    f"The {responder} declined the proposed meeting location '{match.custom_handover_name}' "
                    f"({match.custom_handover_address}).{reason_suffix} You can propose an alternative location."
                ),
                notification_type="recovery_updated",
                related_match_id=match.id,
            )

    return _to_handover_context_response(
        db=db,
        match=match,
        lost_item=lost_item,
        found_item=found_item,
        current_user=current_user,
        settings=settings,
    )


def propose_or_confirm_schedule(
    db: Session,
    match_id: int,
    current_user: User,
    payload: MatchHandoverScheduleRequest,
    settings: Settings,
) -> MatchHandoverContextResponse:
    """Propose, update, or mutually confirm the handover date/time for a match."""
    match = db.get(Match, match_id)
    if match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )

    lost_item = db.get(Item, match.lost_item_id)
    found_item = db.get(Item, match.found_item_id)
    if lost_item is None or found_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Associated item report not found.",
        )

    is_owner = lost_item.owner_id == current_user.id
    is_finder = found_item.owner_id == current_user.id
    if not is_owner and not is_finder:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the lost-item owner or found-item finder can coordinate handover schedule.",
        )

    _ensure_handover_categories_compatible(lost_item, found_item)

    active_loc = _resolve_active_handover_location_tuple(match)
    if active_loc is None:
        raise AppHTTPException(
            status_code=409,
            error_code="HANDOVER_POINT_NOT_SELECTED",
            message="Select or propose a handover location before scheduling a handover time.",
        )

    if match.owner_handover_confirmed and match.finder_handover_confirmed:
        raise AppHTTPException(
            status_code=409,
            error_code="HANDOVER_ALREADY_COMPLETED",
            message="Handover has already been completed.",
        )

    was_schedule_confirmed = bool(
        match.scheduled_handover_at is not None
        and match.owner_schedule_agreed
        and match.finder_schedule_agreed
    )
    new_dt = _ensure_utc(payload.scheduled_handover_at)
    old_dt = _ensure_utc(match.scheduled_handover_at)

    if old_dt != new_dt:
        match.scheduled_handover_at = new_dt
        match.schedule_proposed_by_user_id = current_user.id
        match.owner_schedule_agreed = is_owner
        match.finder_schedule_agreed = is_finder
    else:
        if is_owner:
            match.owner_schedule_agreed = True
        if is_finder:
            match.finder_schedule_agreed = True

    db.add(match)
    db.commit()
    db.refresh(match)

    realtime_broker.publish_handover_update(
        match_id=match.id,
        participant_user_ids=[lost_item.owner_id, found_item.owner_id],
        action="schedule_updated",
    )

    point = match.selected_recovery_point
    loc_label = active_loc[1]
    mutually_agreed_point = _is_handover_mutually_agreed(match)
    schedule_confirmed = bool(
        match.scheduled_handover_at is not None
        and match.owner_schedule_agreed
        and match.finder_schedule_agreed
    )
    other_user_id = found_item.owner_id if is_owner else lost_item.owner_id
    proposer = "Item Owner" if is_owner else "Finder"

    if schedule_confirmed and not was_schedule_confirmed and mutually_agreed_point:
        owner_info, finder_info = _build_participants(db, match, lost_item, found_item)
        _send_confirmed_handover_notifications(
            db=db,
            match=match,
            lost_item=lost_item,
            found_item=found_item,
            point=point,
            owner_info=owner_info,
            finder_info=finder_info,
            settings=settings,
            notification_type="handover_schedule_updated",
        )
    elif old_dt != new_dt and other_user_id != current_user.id:
        # Unconfirmed schedule change: notify participants without marking time confirmed
        notification_service.create_notification(
            db=db,
            user_id=other_user_id,
            title=f"Handover Schedule Proposed — Match #{match.id}",
            message=(
                f"The {proposer} proposed a handover schedule change at {loc_label}. "
                "Please review and confirm — unconfirmed dates are not yet final."
            ),
            notification_type="recovery_updated",
            related_match_id=match.id,
        )

    return _to_handover_context_response(
        db=db,
        match=match,
        lost_item=lost_item,
        found_item=found_item,
        current_user=current_user,
        settings=settings,
    )


def confirm_match_handover(
    db: Session,
    match_id: int,
    current_user: User,
    settings: Settings,
) -> MatchHandoverContextResponse:
    """Explicit participant handover confirmation (requires mutual handover point agreement first)."""
    match = db.get(Match, match_id)
    if match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )

    lost_item = db.get(Item, match.lost_item_id)
    found_item = db.get(Item, match.found_item_id)
    if lost_item is None or found_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Associated item report not found.",
        )

    is_owner = lost_item.owner_id == current_user.id
    is_finder = found_item.owner_id == current_user.id
    if not is_owner and not is_finder:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the match's Item Owner or Finder can explicitly confirm handover.",
        )

    if match.status in {MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value}:
        raise AppHTTPException(
            status_code=409,
            error_code="MATCH_REJECTED",
            message="Cannot confirm handover on a rejected match.",
        )

    _ensure_handover_categories_compatible(lost_item, found_item)

    if match.status not in {
        MatchStatus.VERIFIED.value,
        MatchStatus.MANUAL_APPROVED.value,
    }:
        raise AppHTTPException(
            status_code=409,
            error_code="VERIFICATION_REQUIRED_FOR_HANDOVER",
            message=(
                "Handover confirmation requires completed ownership verification "
                "(or administrator manual review approval) before items can be marked returned."
            ),
        )

    if not _is_handover_mutually_agreed(match):
        raise AppHTTPException(
            status_code=409,
            error_code="HANDOVER_POINT_NOT_AGREED",
            message="Both Finder and Item Owner must mutually agree on a handover location before confirming handover.",
        )

    now = datetime.now(timezone.utc)
    if is_owner:
        match.owner_handover_confirmed = True
        match.owner_handover_confirmed_at = match.owner_handover_confirmed_at or now
    if is_finder:
        match.finder_handover_confirmed = True
        match.finder_handover_confirmed_at = match.finder_handover_confirmed_at or now

    completed = bool(
        match.owner_handover_confirmed and match.finder_handover_confirmed
    )
    if completed:
        lost_item.status = ItemStatus.RETURNED.value
        found_item.status = ItemStatus.RETURNED.value
        db.add(lost_item)
        db.add(found_item)

    db.add(match)
    db.commit()
    db.refresh(match)

    realtime_broker.publish_handover_update(
        match_id=match.id,
        participant_user_ids=[lost_item.owner_id, found_item.owner_id],
        action="handover_confirmed",
    )

    active_loc = _resolve_active_handover_location_tuple(match)
    point_label = active_loc[1] if active_loc else "the agreed handover location"
    other_user_id = found_item.owner_id if is_owner else lost_item.owner_id
    if other_user_id != current_user.id:
        if completed:
            notification_service.create_notification(
                db=db,
                user_id=other_user_id,
                title=f"Item Handover Completed — Match #{match.id}",
                message=(
                    f"Both participants explicitly confirmed handover at {point_label} for Match #{match.id}. "
                    "Both reports are now marked returned."
                ),
                notification_type="recovery_updated",
                related_match_id=match.id,
            )
        elif is_finder:
            notification_service.create_notification(
                db=db,
                user_id=other_user_id,
                title=f"Finder Brought Item to Handover Point — Match #{match.id}",
                message=(
                    f"The Finder confirmed bringing the found item to {point_label} for Match #{match.id}. "
                    "Please confirm receipt explicitly once you receive the item."
                ),
                notification_type="recovery_updated",
                related_match_id=match.id,
            )
        else:
            notification_service.create_notification(
                db=db,
                user_id=other_user_id,
                title=f"Item Owner Confirmed Receipt — Match #{match.id}",
                message=(
                    f"The Item Owner confirmed receiving the item at {point_label} for Match #{match.id}. "
                    "Please confirm your Finder handover step to complete recovery."
                ),
                notification_type="recovery_updated",
                related_match_id=match.id,
            )

    return _to_handover_context_response(
        db=db,
        match=match,
        lost_item=lost_item,
        found_item=found_item,
        current_user=current_user,
        settings=settings,
    )


def build_qr_destination_url(
    point_id: int,
    settings: Settings,
    base_url_override: Optional[str] = None,
) -> str:
    """Build a safe HTTP/HTTPS destination URL for a recovery point QR code.

    In production, rejects http://, localhost, and private LAN IP origins so scanned QR codes
    always resolve to the deployed HTTPS public frontend domain.
    """
    configured = settings.vite_public_app_url or settings.frontend_base_url or "http://localhost:5173"
    if (
        settings.frontend_base_url
        and settings.frontend_base_url.strip().rstrip("/") != "http://localhost:5173"
    ):
        configured = settings.frontend_base_url
    raw_base = (base_url_override or configured).strip()
    parsed = urlparse(raw_base)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
        raise AppHTTPException(
            status_code=400,
            error_code="INVALID_QR_BASE_URL",
            message="QR base URL must be a valid http:// or https:// origin.",
        )
    if settings.app_env.lower() == "production":
        if parsed.scheme.lower() != "https":
            raise AppHTTPException(
                status_code=400,
                error_code="INVALID_QR_BASE_URL",
                message="Production QR codes must use an https:// public frontend domain.",
            )
        if is_local_or_private_origin(raw_base):
            raise AppHTTPException(
                status_code=400,
                error_code="INVALID_QR_BASE_URL",
                message="Production QR codes cannot use localhost or private LAN IP addresses.",
            )
    normalized_base = f"{parsed.scheme.lower()}://{parsed.netloc}{parsed.path.rstrip('/')}"
    return f"{normalized_base}/recovery-points/{point_id}"


def generate_qr_png_bytes(destination_url: str) -> bytes:
    """Render QR PNG bytes encoding the recovery point destination URL."""
    qr_img = qrcode.make(destination_url)
    buf = io.BytesIO()
    qr_img.save(buf, format="PNG")
    return buf.getvalue()


def generate_recovery_point_qr(
    db: Session,
    point_id: int,
    settings: Settings,
    base_url_override: Optional[str] = None,
) -> QRCodeGenerateResponse:
    point = get_recovery_point(db, point_id)

    # Canonical non-PII identifier plus real HTTP web destination for camera/mobile QR scanners
    qr_payload = f"findit://recovery-points/{point.id}"
    destination_url = build_qr_destination_url(
        point_id=point.id,
        settings=settings,
        base_url_override=base_url_override,
    )
    qr_dir: Path = settings.qr_path
    qr_dir.mkdir(parents=True, exist_ok=True)
    filename = f"recovery_point_{point.id}.png"
    dest_path = (qr_dir / filename).resolve()

    dest_path.write_bytes(generate_qr_png_bytes(destination_url))

    relative_path = f"qr_codes/{filename}"
    point.qr_code_path = relative_path
    db.add(point)
    db.commit()
    db.refresh(point)

    return QRCodeGenerateResponse(
        recovery_point_id=point.id,
        qr_payload=qr_payload,
        qr_destination_url=destination_url,
        qr_code_path=relative_path,
        message=(
            "QR code generated pointing to the recovery point page (no user PII; "
            "scanning does not auto-verify item ownership)."
        ),
    )
