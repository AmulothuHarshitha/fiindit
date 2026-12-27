"""Journey CRUD and Phase 1 JourneyReconstructionAgent analysis routes."""

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies import get_ai_service, get_current_user
from app.models.user import User
from app.schemas.journey import (
    JourneyAnalysisResponse,
    JourneyAnalyzeRequest,
    JourneyCreateRequest,
    JourneyResponse,
    JourneyUpdateRequest,
)
from app.services import journey_service
from app.services.ai_agent_service import AIAgentService

router = APIRouter(prefix="/journeys", tags=["Journeys"])


@router.post(
    "",
    response_model=JourneyResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a journey timeline for an owned lost item",
)
def create_journey(
    payload: JourneyCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JourneyResponse:
    journey = journey_service.create_journey(db=db, user=current_user, payload=payload)
    return JourneyResponse.model_validate(journey)


@router.get(
    "/{journey_id}",
    response_model=JourneyResponse,
    summary="Get an authorized journey by ID",
)
def get_journey(
    journey_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JourneyResponse:
    journey = journey_service.get_authorized_journey(
        db=db, journey_id=journey_id, user=current_user
    )
    return JourneyResponse.model_validate(journey)


@router.put(
    "/{journey_id}",
    response_model=JourneyResponse,
    summary="Update an owned journey",
)
def update_journey(
    journey_id: int,
    payload: JourneyUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JourneyResponse:
    journey = journey_service.update_journey(
        db=db, journey_id=journey_id, user=current_user, payload=payload
    )
    return JourneyResponse.model_validate(journey)


@router.post(
    "/{journey_id}/analyze",
    response_model=JourneyAnalysisResponse,
    summary="Analyze journey loss segments using Phase 1 JourneyReconstructionAgent",
)
async def analyze_journey(
    journey_id: int,
    payload: JourneyAnalyzeRequest = JourneyAnalyzeRequest(),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
) -> JourneyAnalysisResponse:
    return await journey_service.analyze_journey(
        db=db,
        ai_service=ai_service,
        journey_id=journey_id,
        user=current_user,
        payload=payload,
    )
