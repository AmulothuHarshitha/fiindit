"""Persistent notification service integrating Phase 1 NotificationAgent."""

from typing import Any, Dict, Optional
from sqlalchemy import desc, func, select, update
from sqlalchemy.orm import Session

from app.models.item import Item
from app.models.match import Match
from app.models.notification import Notification
from app.schemas.notification import (
    NotificationListResponse,
    NotificationResponse,
    SmartMatchAlertDetails,
)
from app.services.ai_agent_service import AIAgentService
from app.services.realtime_service import realtime_broker
from app.utils.exceptions import AppHTTPException
from core.category_rules import are_categories_compatible
from core.schemas import (
    CandidateTier,
    NotificationInput,
    NotificationType,
    VerificationStatus,
)


def create_notification(
    db: Session,
    user_id: int,
    title: str,
    message: str,
    notification_type: str,
    related_item_id: Optional[int] = None,
    related_match_id: Optional[int] = None,
    extra_data: Optional[Dict[str, Any]] = None,
    event_key: Optional[str] = None,
) -> Notification:
    if event_key:
        existing = db.scalar(
            select(Notification).where(
                Notification.user_id == user_id,
                Notification.event_key == event_key,
            )
        )
        if existing is not None:
            return existing

    notif = Notification(
        user_id=user_id,
        title=title,
        message=message,
        notification_type=notification_type,
        related_item_id=related_item_id,
        related_match_id=related_match_id,
        extra_data=extra_data,
        event_key=event_key,
        is_read=False,
    )
    db.add(notif)
    db.commit()
    db.refresh(notif)
    realtime_broker.publish_notification_update(
        user_id=user_id,
        notification_type=notification_type,
        match_id=related_match_id,
        action="created",
    )
    return notif


def create_agent_formatted_notification(
    db: Session,
    ai_service: AIAgentService,
    user_id: int,
    user_name: Optional[str],
    agent_notification_type: NotificationType,
    db_notification_type: str,
    lost_item_id: Optional[int] = None,
    found_item_id: Optional[int] = None,
    match_id: Optional[int] = None,
    match_score: Optional[float] = None,
    candidate_tier: Optional[CandidateTier] = None,
    explanation_summary: Optional[str] = None,
    verification_status: Optional[VerificationStatus] = None,
) -> Notification:
    ai_service.notification_agent.reset_deduplication()
    out = ai_service.generate_notification_event(
        NotificationInput(
            notification_type=agent_notification_type,
            recipient_id=str(user_id),
            recipient_name=user_name,
            lost_report_id=str(lost_item_id) if lost_item_id is not None else None,
            found_report_id=str(found_item_id) if found_item_id is not None else None,
            match_score=match_score,
            candidate_tier=candidate_tier,
            explanation_summary=explanation_summary,
            verification_status=verification_status,
        )
    )
    title = out.event.title if out.event else "FindIt AI Update"
    message = out.event.message if out.event else "Your item status has been updated."
    return create_notification(
        db=db,
        user_id=user_id,
        title=title,
        message=message,
        notification_type=db_notification_type,
        related_item_id=lost_item_id,
        related_match_id=match_id,
    )


def create_smart_match_alert(
    db: Session,
    ai_service: AIAgentService,
    match_row: Match,
    lost_item: Item,
    found_item: Item,
) -> Optional[Notification]:
    """Create a deduplicated, privacy-safe Smart Match Alert for the Lost Item Owner."""
    thresholds = ai_service.agent_config.scoring_thresholds
    score = float(match_row.overall_score)
    if score < thresholds.possible_candidate:
        return None
    if lost_item.owner_id == found_item.owner_id:
        return None
    l_attrs = lost_item.identifying_features if isinstance(lost_item.identifying_features, dict) else {}
    f_attrs = found_item.identifying_features if isinstance(found_item.identifying_features, dict) else {}
    if not are_categories_compatible(
        lost_category=lost_item.category or l_attrs.get("category"),
        found_category=found_item.category or f_attrs.get("category"),
        lost_item_type=l_attrs.get("item_type"),
        found_item_type=f_attrs.get("item_type"),
        lost_name=lost_item.item_name,
        found_name=found_item.item_name,
        lost_description=lost_item.description,
        found_description=found_item.description,
    )[0]:
        return None

    event_key = f"smart_match_alert:m{match_row.id}:u{lost_item.owner_id}"
    existing = db.scalar(
        select(Notification).where(
            Notification.user_id == lost_item.owner_id,
            (Notification.event_key == event_key)
            | (
                (Notification.notification_type == "potential_match")
                & (Notification.related_match_id == match_row.id)
            ),
        )
    )
    if existing is not None:
        return existing

    is_high = score >= thresholds.strong_candidate
    priority_level = "high" if is_high else "medium"
    priority_label = "High" if is_high else "Medium"
    pct = int(round(score * 100))

    found_desc = (found_item.description or "").strip()[:240]
    found_loc = (
        found_item.location.strip()
        if found_item.location and found_item.location.strip()
        else None
    )

    title = "Possible Match Found!"
    message = (
        f'A newly reported found item may match your lost item "{lost_item.item_name}". '
        f"AI similarity: {pct}%. Priority: {priority_label.upper()}. "
        "Open your Lost Item Inbox to inspect the match."
    )

    details = SmartMatchAlertDetails(
        match_id=match_row.id,
        lost_item_id=lost_item.id,
        lost_item_name=lost_item.item_name,
        found_item_id=found_item.id,
        similarity_score=round(score, 4),
        similarity_percent=pct,
        match_priority=priority_level,
        priority_label=priority_label,
        found_description=found_desc,
        found_location=found_loc,
        created_at=match_row.created_at,
        inbox_path=f"/inbox/{lost_item.id}",
        match_path=f"/matches/{match_row.id}",
    )

    return create_notification(
        db=db,
        user_id=lost_item.owner_id,
        title=title,
        message=message,
        notification_type="potential_match",
        related_item_id=lost_item.id,
        related_match_id=match_row.id,
        extra_data=details.model_dump(mode="json"),
        event_key=event_key,
    )


def _is_incompatible_match_notification(
    db: Session, notif: Notification, compat_cache: Dict[int, bool]
) -> bool:
    """Exclude alerts tied to category-incompatible matches from active notifications."""
    match_id = notif.related_match_id
    if match_id is None:
        return False
    if match_id in compat_cache:
        return not compat_cache[match_id]

    match_obj = db.get(Match, match_id)
    if match_obj is None:
        compat_cache[match_id] = True
        return False

    lost_item = db.get(Item, match_obj.lost_item_id)
    found_item = db.get(Item, match_obj.found_item_id)
    if lost_item is None or found_item is None:
        compat_cache[match_id] = True
        return False

    l_attrs = lost_item.identifying_features if isinstance(lost_item.identifying_features, dict) else {}
    f_attrs = found_item.identifying_features if isinstance(found_item.identifying_features, dict) else {}
    is_compat = are_categories_compatible(
        lost_category=lost_item.category or l_attrs.get("category"),
        found_category=found_item.category or f_attrs.get("category"),
        lost_item_type=l_attrs.get("item_type"),
        found_item_type=f_attrs.get("item_type"),
        lost_name=lost_item.item_name,
        found_name=found_item.item_name,
        lost_description=lost_item.description,
        found_description=found_item.description,
    )[0]
    compat_cache[match_id] = is_compat
    return not is_compat


def list_user_notifications(
    db: Session, user_id: int, limit: int = 50, offset: int = 0
) -> NotificationListResponse:
    all_rows = db.scalars(
        select(Notification)
        .where(Notification.user_id == user_id)
        .order_by(desc(Notification.created_at), desc(Notification.id))
    ).all()
    compat_cache: Dict[int, bool] = {}
    filtered = [
        r
        for r in all_rows
        if not _is_incompatible_match_notification(db, r, compat_cache)
    ]
    unread = sum(1 for r in filtered if not r.is_read)
    paged = filtered[offset : offset + limit]
    return NotificationListResponse(
        items=[NotificationResponse.model_validate(r) for r in paged],
        unread_count=unread,
    )


def get_unread_count(db: Session, user_id: int) -> int:
    unread_rows = db.scalars(
        select(Notification).where(
            Notification.user_id == user_id,
            Notification.is_read.is_(False),
        )
    ).all()
    compat_cache: Dict[int, bool] = {}
    return sum(
        1
        for r in unread_rows
        if not _is_incompatible_match_notification(db, r, compat_cache)
    )


def mark_notification_read(
    db: Session, notification_id: int, user_id: int
) -> Notification:
    notif = db.get(Notification, notification_id)
    if notif is None:
        raise AppHTTPException(
            status_code=404,
            error_code="NOTIFICATION_NOT_FOUND",
            message="Notification not found.",
        )
    if notif.user_id != user_id:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="You do not have permission to access this notification.",
        )
    notif.is_read = True
    db.add(notif)
    db.commit()
    db.refresh(notif)
    realtime_broker.publish_notification_update(
        user_id=user_id,
        notification_type=notif.notification_type,
        match_id=notif.related_match_id,
        action="read",
    )
    return notif


def mark_all_notifications_read(db: Session, user_id: int) -> int:
    result = db.execute(
        update(Notification)
        .where(Notification.user_id == user_id, Notification.is_read.is_(False))
        .values(is_read=True)
    )
    db.commit()
    updated = int(result.rowcount or 0)
    if updated > 0:
        realtime_broker.publish_notification_update(
            user_id=user_id,
            action="read_all",
        )
    return updated
