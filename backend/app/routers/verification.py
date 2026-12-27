"""Ownership Verification routes integrating Phase 1 OwnershipVerificationAgent."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import (
    get_ai_service,
    get_current_user,
    rate_limit_verification,
)
from app.models.user import User
from app.schemas.verification import (
    VerificationAnswerRequest,
    VerificationChallengeSetupRequest,
    VerificationContextResponse,
    VerificationRecoveryRequest,
    VerificationResponse,
    VerificationStartRequest,
)
from app.services import verification_service
from app.services.ai_agent_service import AIAgentService

router = APIRouter(prefix="/verification", tags=["Ownership Verification"])


@router.get(
    "/{match_id}/context",
    response_model=VerificationContextResponse,
    summary="Inspect role-safe verification challenge state and session status for a match",
)
def get_verification_context(
    match_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VerificationContextResponse:
    return verification_service.get_verification_context(
        db=db, match_id=match_id, current_user=current_user
    )


@router.post(
    "/{match_id}/setup",
    response_model=VerificationResponse,
    dependencies=[Depends(rate_limit_verification)],
    summary="Configure private challenge on lost item (when unset) and start verification",
)
def setup_challenge_and_start(
    match_id: int,
    payload: VerificationChallengeSetupRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
) -> VerificationResponse:
    return verification_service.setup_challenge_and_start(
        db=db,
        ai_service=ai_service,
        match_id=match_id,
        current_user=current_user,
        request=payload,
    )


@router.post(
    "/{match_id}/start",
    response_model=VerificationResponse,
    dependencies=[Depends(rate_limit_verification)],
    summary="Start private ownership verification for a match (lost item owner only)",
)
def start_verification(
    match_id: int,
    payload: VerificationStartRequest = VerificationStartRequest(),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
) -> VerificationResponse:
    return verification_service.start_verification(
        db=db,
        ai_service=ai_service,
        match_id=match_id,
        current_user=current_user,
        request=payload,
    )


@router.post(
    "/{match_id}/recover",
    response_model=VerificationResponse,
    dependencies=[Depends(rate_limit_verification)],
    summary="Start a fresh PBKDF2 verification session for a previously locked match without deleting history",
)
def recover_locked_verification(
    match_id: int,
    payload: VerificationRecoveryRequest = VerificationRecoveryRequest(),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
) -> VerificationResponse:
    return verification_service.recover_locked_verification(
        db=db,
        ai_service=ai_service,
        match_id=match_id,
        current_user=current_user,
        request=payload,
    )


@router.post(
    "/{match_id}/answer",
    response_model=VerificationResponse,
    dependencies=[Depends(rate_limit_verification)],
    summary="Submit private ownership answers (rate-limited with progressive cooldown)",
)
def answer_verification(
    match_id: int,
    payload: VerificationAnswerRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ai_service: AIAgentService = Depends(get_ai_service),
    settings: Settings = Depends(get_settings),
) -> VerificationResponse:
    return verification_service.answer_verification(
        db=db,
        ai_service=ai_service,
        settings=settings,
        match_id=match_id,
        current_user=current_user,
        request=payload,
    )


@router.get(
    "/{match_id}/status",
    response_model=VerificationResponse,
    summary="Check verification status (private answers never exposed)",
)
def get_verification_status(
    match_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VerificationResponse:
    return verification_service.get_verification_status(
        db=db, match_id=match_id, current_user=current_user
    )
