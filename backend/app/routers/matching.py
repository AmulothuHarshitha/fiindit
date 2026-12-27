"""AI Matching and Adaptive Search routes."""

from typing import Optional
from fastapi import APIRouter, Depends, Query
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_ai_service, get_current_user
from app.models.user import User
from app.schemas.match import (
    ExpandSearchRequest,
    ExpandSearchResponse,
    LostItemInboxSummaryResponse,
    LostItemMatchInboxDetailResponse,
    MatchItemSummary,
    MatchSearchResponse,
    MyMatchesResponse,
)
from app.services import matching_service
from app.services.ai_agent_service import AIAgentService

router = APIRouter(prefix="/matching", tags=["AI Matching"])


@router.post(
    "/search/{lost_item_id}",
    response_model=MatchSearchResponse,
    summary="Run Phase 1 AI OrchestratorAgent matching for a lost item",
)
async def search_matches(
    lost_item_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
    settings: Settings = Depends(get_settings),
) -> MatchSearchResponse:
    return await matching_service.search_matches_for_lost_item(
        db=db,
        ai_service=ai_service,
        settings=settings,
        lost_item_id=lost_item_id,
        current_user=current_user,
    )


@router.post(
    "/expand-search/{lost_item_id}",
    response_model=ExpandSearchResponse,
    summary="Run Phase 1 AdaptiveSearchAgent to progressively expand search radius and time",
)
async def expand_search(
    lost_item_id: int,
    payload: ExpandSearchRequest = ExpandSearchRequest(),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
    settings: Settings = Depends(get_settings),
) -> ExpandSearchResponse:
    return await matching_service.expand_search_for_lost_item(
        db=db,
        ai_service=ai_service,
        settings=settings,
        lost_item_id=lost_item_id,
        current_user=current_user,
        request=payload,
    )


@router.get(
    "/my-matches",
    response_model=MyMatchesResponse,
    summary="List persisted potential matches for the authenticated user's lost and found reports",
)
def get_my_matches(
    lost_item_id: Optional[int] = Query(default=None, ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
    settings: Settings = Depends(get_settings),
) -> MyMatchesResponse:
    return matching_service.list_my_matches(
        db=db,
        ai_service=ai_service,
        settings=settings,
        current_user=current_user,
        lost_item_id=lost_item_id,
    )


@router.get(
    "/matches/{match_id}",
    response_model=MatchItemSummary,
    summary="Retrieve a persisted match with privacy-safe approximate location context",
)
def get_match_detail(
    match_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
    settings: Settings = Depends(get_settings),
) -> MatchItemSummary:
    return matching_service.get_match_detail(
        db=db,
        ai_service=ai_service,
        settings=settings,
        match_id=match_id,
        current_user=current_user,
    )


@router.get(
    "/inbox",
    response_model=LostItemInboxSummaryResponse,
    summary="List the authenticated owner's lost items grouped with match and chat counts",
)
def get_lost_item_inbox_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
    settings: Settings = Depends(get_settings),
) -> LostItemInboxSummaryResponse:
    return matching_service.list_lost_item_inbox_overview(
        db=db,
        ai_service=ai_service,
        settings=settings,
        current_user=current_user,
    )


@router.get(
    "/inbox/{lost_item_id}",
    response_model=LostItemMatchInboxDetailResponse,
    summary="List paginated, filtered, sorted potential Finder matches for one owned lost item",
)
def get_lost_item_inbox_detail(
    lost_item_id: int,
    filter_by: str = Query(
        default="all",
        pattern="^(all|high|medium|low|contacted|uncontacted|verified|returned)$",
    ),
    sort_by: str = Query(
        default="score_desc",
        pattern="^(score_desc|recent_found|oldest_found)$",
    ),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
    settings: Settings = Depends(get_settings),
) -> LostItemMatchInboxDetailResponse:
    return matching_service.get_lost_item_match_inbox(
        db=db,
        ai_service=ai_service,
        settings=settings,
        lost_item_id=lost_item_id,
        current_user=current_user,
        filter_by=filter_by,
        sort_by=sort_by,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/inbox/{lost_item_id}/matches/{match_id}/found-image",
    summary="Download matched found-item photograph authorized strictly for the lost-item owner",
)
def get_inbox_candidate_found_image(
    lost_item_id: int,
    match_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    img_path = matching_service.get_inbox_candidate_found_image_path(
        db=db,
        settings=settings,
        lost_item_id=lost_item_id,
        match_id=match_id,
        current_user=current_user,
    )
    return FileResponse(
        path=str(img_path),
        headers={
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
            "Expires": "0",
        },
    )
