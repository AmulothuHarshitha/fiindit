"""Private Owner-Finder Match Chat and explicit location coordination service."""

from datetime import datetime, timezone
from typing import Dict, List, Tuple
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models.chat import MatchConversation, MatchMessage
from app.models.item import Item
from app.models.match import Match
from app.models.recovery_point import RecoveryPoint
from app.models.user import User
from app.schemas.chat import (
    ChatLocationSource,
    ChatMessageCreateRequest,
    ChatMessageResponse,
    ChatMessageType,
    ChatReadReceiptResponse,
    ChatRecoveryPointRef,
    MatchConversationResponse,
    UnreadChatCountResponse,
)
from app.schemas.match import MatchStatus
from app.services import notification_service, recovery_service
from app.services.realtime_service import realtime_broker
from app.utils.exceptions import AppHTTPException


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _authorize_chat_participant(
    db: Session, match_id: int, current_user: User
) -> Tuple[Match, Item, Item, str]:
    """Strictly allow ONLY the exact lost-item Owner and found-item Finder of the match."""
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
            message="Only the lost-item owner and found-item finder for this match can access private match chat.",
        )

    if match.status in {MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value}:
        raise AppHTTPException(
            status_code=409,
            error_code="MATCH_REJECTED",
            message="Chat is unavailable for rejected matches.",
        )

    role = "owner" if is_owner else "finder"
    return match, lost_item, found_item, role


def _get_or_create_conversation(
    db: Session, match: Match, lost_item: Item, found_item: Item
) -> MatchConversation:
    conv = db.scalar(
        select(MatchConversation).where(MatchConversation.match_id == match.id)
    )
    if conv is None:
        conv = MatchConversation(
            match_id=match.id,
            owner_id=lost_item.owner_id,
            finder_id=found_item.owner_id,
        )
        db.add(conv)
        db.commit()
        db.refresh(conv)
    return conv


def _to_message_response(
    msg: MatchMessage, current_user_id: int, participant_names: Dict[int, str]
) -> ChatMessageResponse:
    maps_url = recovery_service.build_google_maps_url(
        msg.shared_latitude, msg.shared_longitude
    )
    return ChatMessageResponse(
        id=msg.id,
        conversation_id=msg.conversation_id,
        match_id=msg.match_id,
        sender_id=msg.sender_id,
        sender_name=participant_names.get(msg.sender_id, f"User #{msg.sender_id}"),
        sender_role=msg.sender_role,
        is_own_message=(msg.sender_id == current_user_id),
        message_type=msg.message_type,
        content=msg.content,
        shared_latitude=msg.shared_latitude if maps_url else None,
        shared_longitude=msg.shared_longitude if maps_url else None,
        shared_location_label=msg.shared_location_label,
        location_source=msg.location_source,
        google_maps_url=maps_url,
        recovery_point_id=msg.recovery_point_id,
        is_read=bool(msg.is_read),
        read_at=_ensure_utc(msg.read_at) if msg.read_at else None,
        created_at=_ensure_utc(msg.created_at),
    )


def get_match_conversation(
    db: Session, match_id: int, current_user: User
) -> MatchConversationResponse:
    match, lost_item, found_item, role = _authorize_chat_participant(
        db, match_id, current_user
    )
    conv = _get_or_create_conversation(db, match, lost_item, found_item)

    owner_user = db.get(User, lost_item.owner_id)
    finder_user = db.get(User, found_item.owner_id)
    owner_name = owner_user.full_name if owner_user else f"Owner #{lost_item.owner_id}"
    finder_name = finder_user.full_name if finder_user else f"Finder #{found_item.owner_id}"
    participant_names = {
        lost_item.owner_id: owner_name,
        found_item.owner_id: finder_name,
    }

    rows = list(
        db.scalars(
            select(MatchMessage)
            .where(MatchMessage.conversation_id == conv.id)
            .order_by(MatchMessage.id.asc())
        ).all()
    )
    unread = sum(1 for m in rows if not m.is_read and m.sender_id != current_user.id)

    rp_ref = None
    if match.selected_recovery_point is not None:
        rp = match.selected_recovery_point
        rp_ref = ChatRecoveryPointRef(
            id=rp.id,
            name=rp.name,
            location=rp.location,
            landmark=rp.landmark,
            latitude=rp.latitude,
            longitude=rp.longitude,
            google_maps_url=recovery_service.build_google_maps_url(
                rp.latitude, rp.longitude
            ),
            mutually_agreed=bool(
                match.owner_recovery_agreed and match.finder_recovery_agreed
            ),
            is_participant_proposed=False,
        )
    elif (
        match.custom_handover_name
        and match.custom_handover_address
        and match.custom_handover_status != "rejected"
        and match.custom_handover_latitude is not None
        and match.custom_handover_longitude is not None
    ):
        rp_ref = ChatRecoveryPointRef(
            id=0,
            name=match.custom_handover_name,
            location=match.custom_handover_address,
            landmark=match.custom_handover_landmark,
            latitude=match.custom_handover_latitude,
            longitude=match.custom_handover_longitude,
            google_maps_url=recovery_service.build_google_maps_url(
                match.custom_handover_latitude, match.custom_handover_longitude
            ),
            mutually_agreed=bool(
                match.owner_recovery_agreed
                and match.finder_recovery_agreed
                and match.custom_handover_status == "accepted"
            ),
            is_participant_proposed=True,
        )

    return MatchConversationResponse(
        conversation_id=conv.id,
        match_id=match.id,
        lost_item_id=lost_item.id,
        lost_item_name=lost_item.item_name,
        found_item_id=found_item.id,
        found_item_name=found_item.item_name,
        user_role=role,
        owner_name=owner_name,
        finder_name=finder_name,
        unread_count=unread,
        recovery_point=rp_ref,
        messages=[
            _to_message_response(m, current_user.id, participant_names) for m in rows
        ],
        created_at=_ensure_utc(conv.created_at),
        updated_at=_ensure_utc(conv.updated_at),
    )


def send_chat_message(
    db: Session,
    match_id: int,
    current_user: User,
    payload: ChatMessageCreateRequest,
) -> ChatMessageResponse:
    match, lost_item, found_item, role = _authorize_chat_participant(
        db, match_id, current_user
    )
    conv = _get_or_create_conversation(db, match, lost_item, found_item)

    shared_lat = payload.latitude
    shared_lon = payload.longitude
    shared_label = payload.location_label
    loc_source = payload.location_source.value if payload.location_source else None
    consent_granted = bool(payload.explicit_location_consent)
    content = payload.content
    rp_id = payload.recovery_point_id

    if payload.message_type == ChatMessageType.RECOVERY_POINT:
        point = db.get(RecoveryPoint, payload.recovery_point_id)
        if point is None or not point.is_active:
            raise AppHTTPException(
                status_code=404,
                error_code="RECOVERY_POINT_NOT_FOUND",
                message="Recovery point not found or inactive.",
            )
        rp_id = point.id
        shared_lat = point.latitude
        shared_lon = point.longitude
        shared_label = f"{point.name} — {point.location}"
        loc_source = ChatLocationSource.RECOVERY_POINT.value
        consent_granted = True
        if not content:
            landmark_part = f" (Landmark: {point.landmark})" if point.landmark else ""
            content = f"Handover recovery point map link: {point.name}, {point.location}{landmark_part}"
    elif payload.message_type == ChatMessageType.LOCATION:
        if not content:
            content = (
                f"Shared location: {shared_label}"
                if shared_label
                else "Shared an explicit meeting coordinate on the map."
            )
        if not loc_source:
            loc_source = ChatLocationSource.MANUAL_MAP.value

    now = datetime.now(timezone.utc)
    msg = MatchMessage(
        conversation_id=conv.id,
        match_id=match.id,
        sender_id=current_user.id,
        sender_role=role,
        message_type=payload.message_type.value,
        content=content,
        shared_latitude=shared_lat,
        shared_longitude=shared_lon,
        shared_location_label=shared_label,
        location_source=loc_source,
        location_consent_granted=consent_granted,
        recovery_point_id=rp_id,
        is_read=False,
        created_at=now,
    )
    conv.updated_at = now
    db.add(msg)
    db.add(conv)
    db.commit()
    db.refresh(msg)

    owner_user = db.get(User, lost_item.owner_id)
    finder_user = db.get(User, found_item.owner_id)
    owner_name = owner_user.full_name if owner_user else f"Owner #{lost_item.owner_id}"
    finder_name = finder_user.full_name if finder_user else f"Finder #{found_item.owner_id}"
    participant_names = {
        lost_item.owner_id: owner_name,
        found_item.owner_id: finder_name,
    }

    # Notify counterparty privately without exposing phone/email/secrets/raw message text in public summaries
    other_user_id = found_item.owner_id if role == "owner" else lost_item.owner_id
    if other_user_id != current_user.id:
        sender_label = "Item Owner" if role == "owner" else "Finder"
        notification_service.create_notification(
            db=db,
            user_id=other_user_id,
            title=f"New Message in Match #{match.id}",
            message=(
                f"{participant_names[current_user.id]} ({sender_label}) sent you a "
                f"private handover message for Match #{match.id}. Open Chat to reply."
            ),
            notification_type="chat_message",
            related_match_id=match.id,
        )

    realtime_broker.publish_chat_message_update(
        match_id=match.id,
        participant_user_ids=[lost_item.owner_id, found_item.owner_id],
        action="message_sent",
    )

    return _to_message_response(msg, current_user.id, participant_names)


def mark_conversation_read(
    db: Session, match_id: int, current_user: User
) -> ChatReadReceiptResponse:
    match, lost_item, found_item, _ = _authorize_chat_participant(
        db, match_id, current_user
    )
    conv = _get_or_create_conversation(db, match, lost_item, found_item)
    now = datetime.now(timezone.utc)
    result = db.execute(
        update(MatchMessage)
        .where(
            MatchMessage.conversation_id == conv.id,
            MatchMessage.sender_id != current_user.id,
            MatchMessage.is_read.is_(False),
        )
        .values(is_read=True, read_at=now)
    )
    db.commit()
    marked = int(result.rowcount or 0)
    if marked > 0:
        realtime_broker.publish_chat_message_update(
            match_id=match.id,
            participant_user_ids=[lost_item.owner_id, found_item.owner_id],
            action="messages_read",
        )
    return ChatReadReceiptResponse(match_id=match.id, marked_read=marked)


def get_unread_chat_summary(
    db: Session, current_user: User
) -> UnreadChatCountResponse:
    rows = db.execute(
        select(MatchMessage.match_id, func.count(MatchMessage.id))
        .join(
            MatchConversation,
            MatchMessage.conversation_id == MatchConversation.id,
        )
        .where(
            (MatchConversation.owner_id == current_user.id)
            | (MatchConversation.finder_id == current_user.id),
            MatchMessage.sender_id != current_user.id,
            MatchMessage.is_read.is_(False),
        )
        .group_by(MatchMessage.match_id)
    ).all()

    by_match: Dict[int, int] = {int(mid): int(cnt) for mid, cnt in rows}
    total = sum(by_match.values())
    return UnreadChatCountResponse(unread_count=total, by_match=by_match)
