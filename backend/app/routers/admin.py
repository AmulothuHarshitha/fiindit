"""Admin-only dashboard, user listing, and item moderation routes."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import require_admin
from app.models.item import Item
from app.models.match import Match
from app.models.user import User
from app.models.verification import Verification, VerificationAdminReview
from app.schemas.admin import (
    AdminDashboardResponse,
    AdminLockedVerificationItem,
    AdminLockedVerificationReviewRequest,
    AdminLockedVerificationReviewResponse,
)
from app.schemas.item import AdminItemStatusUpdate, ItemReportType, ItemResponse, ItemStatus
from app.schemas.match import MatchStatus
from app.schemas.user import UserResponse
from app.services import item_service, notification_service, verification_service
from core.schemas import VerificationStatus
from app.utils.exceptions import AppHTTPException
from app.utils.pagination import PaginatedResponse, build_pagination_meta

router = APIRouter(prefix="/admin", tags=["Admin"])


@router.get(
    "/dashboard",
    response_model=AdminDashboardResponse,
    summary="Get platform summary metrics (admin only)",
)
def dashboard(
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminDashboardResponse:
    total_users = int(db.scalar(select(func.count(User.id))) or 0)
    lost_reports = int(
        db.scalar(
            select(func.count(Item.id)).where(Item.report_type == ItemReportType.LOST.value)
        )
        or 0
    )
    found_reports = int(
        db.scalar(
            select(func.count(Item.id)).where(Item.report_type == ItemReportType.FOUND.value)
        )
        or 0
    )
    potential_matches = int(db.scalar(select(func.count(Match.id))) or 0)
    verified_recoveries = int(
        db.scalar(
            select(func.count(Match.id)).where(Match.status == MatchStatus.VERIFIED.value)
        )
        or 0
    )
    active_reports = int(
        db.scalar(select(func.count(Item.id)).where(Item.status == ItemStatus.ACTIVE.value))
        or 0
    )
    locked_verifications = int(
        db.scalar(
            select(func.count(Verification.id)).where(
                Verification.status == VerificationStatus.LOCKED.value
            )
        )
        or 0
    )
    manual_review_decisions = int(
        db.scalar(select(func.count(VerificationAdminReview.id))) or 0
    )
    return AdminDashboardResponse(
        total_users=total_users,
        lost_reports=lost_reports,
        found_reports=found_reports,
        potential_matches=potential_matches,
        verified_recoveries=verified_recoveries,
        active_reports=active_reports,
        locked_verifications=locked_verifications,
        manual_review_decisions=manual_review_decisions,
    )


@router.get(
    "/verifications/locked",
    response_model=PaginatedResponse[AdminLockedVerificationItem],
    summary="List locked ownership verification sessions for administrator review (no secrets)",
)
def admin_list_locked_verifications(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> PaginatedResponse[AdminLockedVerificationItem]:
    return verification_service.list_locked_verifications_for_admin(
        db=db, page=page, page_size=page_size
    )


@router.post(
    "/verifications/{match_id}/review",
    response_model=AdminLockedVerificationReviewResponse,
    summary="Record an audited manual review decision for a locked verification match (admin only)",
)
def admin_review_locked_verification(
    match_id: int,
    payload: AdminLockedVerificationReviewRequest,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminLockedVerificationReviewResponse:
    return verification_service.record_locked_verification_review(
        db=db,
        match_id=match_id,
        admin_user=admin_user,
        request=payload,
    )


@router.get(
    "/items",
    response_model=PaginatedResponse[ItemResponse],
    summary="List all item reports across users (admin only)",
)
def admin_list_items(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PaginatedResponse[ItemResponse]:
    total = int(db.scalar(select(func.count(Item.id))) or 0)
    offset = (page - 1) * page_size
    rows = db.scalars(
        select(Item).order_by(desc(Item.created_at), desc(Item.id)).offset(offset).limit(page_size)
    ).all()
    return PaginatedResponse[ItemResponse](
        items=[item_service.to_item_response(r, settings) for r in rows],
        meta=build_pagination_meta(page=page, page_size=page_size, total_items=total),
    )


@router.get(
    "/users",
    response_model=PaginatedResponse[UserResponse],
    summary="List registered users without sensitive fields (admin only)",
)
def admin_list_users(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> PaginatedResponse[UserResponse]:
    total = int(db.scalar(select(func.count(User.id))) or 0)
    offset = (page - 1) * page_size
    rows = db.scalars(
        select(User).order_by(desc(User.created_at), desc(User.id)).offset(offset).limit(page_size)
    ).all()
    return PaginatedResponse[UserResponse](
        items=[UserResponse.model_validate(u) for u in rows],
        meta=build_pagination_meta(page=page, page_size=page_size, total_items=total),
    )


@router.patch(
    "/items/{item_id}/status",
    response_model=ItemResponse,
    summary="Moderate or update an item's status (admin only)",
)
def admin_update_item_status(
    item_id: int,
    payload: AdminItemStatusUpdate,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ItemResponse:
    item = db.get(Item, item_id)
    if item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Item report not found.",
        )
    item.status = payload.status.value
    db.add(item)
    db.commit()
    db.refresh(item)

    notification_service.create_notification(
        db=db,
        user_id=item.owner_id,
        title="Item Status Updated",
        message=f"Item '{item.item_name}' (#{item.id}) status changed to '{item.status}'.",
        notification_type="recovery_updated" if item.status == "returned" else "item_status_updated",
        related_item_id=item.id,
    )
    return item_service.to_item_response(item, settings)
