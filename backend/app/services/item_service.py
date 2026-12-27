"""Lost and Found Item CRUD, authorization, and private-feature hashing service."""

import secrets
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from agents.ownership_verification_agent import (
    OwnershipVerificationAgent,
    _hash_answer,
    _normalize_answer,
)
from app.config import Settings
from app.models.item import Item
from app.models.user import User
from app.schemas.item import (
    ItemCreateParsed,
    ItemReportType,
    ItemResponse,
    ItemStatus,
    ItemUpdateRequest,
)
from app.services import notification_service
from app.utils.exceptions import AppHTTPException
from app.utils.file_validation import resolve_stored_image_path
from core.schemas import ItemAttributes, PrivateFeature


def _hash_private_features(features: List[PrivateFeature]) -> Optional[List[Dict[str, Any]]]:
    if not features:
        return None
    records: List[Dict[str, Any]] = []
    iterations = 120000
    for idx, feat in enumerate(features):
        norm = _normalize_answer(feat.answer)
        if not norm:
            raise AppHTTPException(
                status_code=422,
                error_code="INVALID_PRIVATE_FEATURE",
                message=f"Private feature '{feat.feature_id}' cannot have an empty answer.",
            )
        salt = secrets.token_bytes(16)
        ans_hash = _hash_answer(norm, salt, iterations)
        q_text = OwnershipVerificationAgent._build_question_text(feat, idx)
        records.append(
            {
                "question_id": feat.feature_id or f"q_{idx + 1}",
                "question_text": q_text,
                "salt_hex": salt.hex(),
                "answer_hash_hex": ans_hash,
                "iterations": iterations,
            }
        )
    return records


def build_versioned_image_url(item: Item, settings: Settings) -> Optional[str]:
    """Return an authorized image endpoint URL with a unique per-upload version token."""
    if not item.image_path:
        return None
    version_token = Path(item.image_path).stem
    return f"{settings.api_v1_prefix}/items/{item.id}/image?v={version_token}"


def to_item_response(item: Item, settings: Settings) -> ItemResponse:
    has_img = bool(item.image_path)
    return ItemResponse(
        id=item.id,
        owner_id=item.owner_id,
        report_type=ItemReportType(item.report_type),
        item_name=item.item_name,
        category=item.category,
        description=item.description,
        color=item.color,
        brand=item.brand,
        identifying_features=item.identifying_features or {},
        has_image=has_img,
        image_url=build_versioned_image_url(item, settings),
        has_private_verification=bool(item.private_challenge_records),
        location=item.location,
        location_category=item.location_category,
        location_description=item.location_description,
        latitude=item.latitude,
        longitude=item.longitude,
        reported_at=item.reported_at,
        event_time=item.event_time,
        status=ItemStatus(item.status),
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def create_item(
    db: Session,
    owner: User,
    report_type: ItemReportType,
    payload: ItemCreateParsed,
    stored_image_filename: Optional[str],
) -> Item:
    attrs_dict = payload.identifying_features.model_dump()
    if payload.category and not attrs_dict.get("category"):
        attrs_dict["category"] = payload.category
    if payload.color and not attrs_dict.get("colour"):
        attrs_dict["colour"] = payload.color
    if payload.brand and not attrs_dict.get("brand"):
        attrs_dict["brand"] = payload.brand

    private_records: Optional[List[Dict[str, Any]]] = None
    if report_type == ItemReportType.LOST and payload.private_features:
        private_records = _hash_private_features(payload.private_features)

    item = Item(
        owner_id=owner.id,
        report_type=report_type.value,
        item_name=payload.item_name.strip(),
        category=payload.category.strip() if payload.category else attrs_dict.get("category"),
        description=payload.description.strip(),
        color=payload.color.strip() if payload.color else attrs_dict.get("colour"),
        brand=payload.brand.strip() if payload.brand else attrs_dict.get("brand"),
        identifying_features=attrs_dict,
        private_challenge_records=private_records,
        image_path=stored_image_filename,
        location=payload.location.strip() if payload.location else None,
        location_category=payload.location_category.value
        if payload.location_category
        else None,
        location_description=payload.location_description.strip()
        if payload.location_description
        else None,
        latitude=payload.latitude,
        longitude=payload.longitude,
        event_time=payload.event_time,
        status=ItemStatus.ACTIVE.value,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


def list_user_items(
    db: Session,
    user: User,
    report_type: Optional[ItemReportType] = None,
    category: Optional[str] = None,
    status: Optional[ItemStatus] = None,
    page: int = 1,
    page_size: int = 20,
) -> Tuple[List[Item], int]:
    stmt = select(Item).where(Item.owner_id == user.id)
    count_stmt = select(func.count(Item.id)).where(Item.owner_id == user.id)

    if report_type is not None:
        stmt = stmt.where(Item.report_type == report_type.value)
        count_stmt = count_stmt.where(Item.report_type == report_type.value)
    if category is not None and category.strip():
        stmt = stmt.where(Item.category == category.strip())
        count_stmt = count_stmt.where(Item.category == category.strip())
    if status is not None:
        stmt = stmt.where(Item.status == status.value)
        count_stmt = count_stmt.where(Item.status == status.value)

    total = int(db.scalar(count_stmt) or 0)
    offset = (page - 1) * page_size
    rows = db.scalars(
        stmt.order_by(desc(Item.created_at), desc(Item.id))
        .offset(offset)
        .limit(page_size)
    ).all()
    return list(rows), total


def get_authorized_item(db: Session, item_id: int, user: User) -> Item:
    item = db.get(Item, item_id)
    if item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Item report not found.",
        )
    if item.owner_id != user.id and user.role != "admin":
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="You are not authorized to access this item report.",
        )
    return item


def update_item(
    db: Session, item_id: int, user: User, payload: ItemUpdateRequest
) -> Item:
    item = get_authorized_item(db, item_id, user)
    if item.owner_id != user.id:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the item report owner can update this report.",
        )
    if payload.item_name is not None:
        item.item_name = payload.item_name.strip()
    if payload.category is not None:
        item.category = payload.category.strip() or None
    if payload.description is not None:
        item.description = payload.description.strip()
    if payload.color is not None:
        item.color = payload.color.strip() or None
    if payload.brand is not None:
        item.brand = payload.brand.strip() or None
    if payload.identifying_features is not None:
        item.identifying_features = payload.identifying_features.model_dump()
    if payload.location is not None:
        item.location = payload.location.strip() or None
    if payload.location_category is not None:
        item.location_category = payload.location_category.value
    if payload.location_description is not None:
        item.location_description = payload.location_description.strip() or None
    if payload.latitude is not None:
        item.latitude = payload.latitude
    if payload.longitude is not None:
        item.longitude = payload.longitude
    if payload.event_time is not None:
        item.event_time = payload.event_time

    db.add(item)
    db.commit()
    db.refresh(item)
    return item


def delete_or_close_item(db: Session, item_id: int, user: User, settings: Settings) -> str:
    item = get_authorized_item(db, item_id, user)
    if item.owner_id != user.id and user.role != "admin":
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="You are not authorized to delete this item report.",
        )

    if item.status in {ItemStatus.MATCHED.value, ItemStatus.RETURNED.value}:
        item.status = ItemStatus.CLOSED.value
        db.add(item)
        db.commit()
        return "Item report closed safely because it has linked match or recovery history."

    # Remove uploaded image from disk if present
    if item.image_path:
        try:
            img_path = resolve_stored_image_path(item.image_path, settings.upload_path)
            if img_path.exists():
                img_path.unlink()
        except AppHTTPException:
            pass

    db.delete(item)
    db.commit()
    return "Item report deleted successfully."


def close_item(db: Session, item_id: int, user: User) -> Item:
    item = get_authorized_item(db, item_id, user)
    if item.owner_id != user.id and user.role != "admin":
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="You are not authorized to close this item report.",
        )
    item.status = ItemStatus.CLOSED.value
    db.add(item)
    db.commit()
    db.refresh(item)

    notification_service.create_notification(
        db=db,
        user_id=item.owner_id,
        title="Item Report Closed",
        message=f"Your {item.report_type} item report '{item.item_name}' (#{item.id}) has been closed.",
        notification_type="item_status_updated",
        related_item_id=item.id,
    )
    return item
