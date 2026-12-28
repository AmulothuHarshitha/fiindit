"""Recovery Point and QR Code routes."""

from pathlib import Path
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, Response, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.dependencies import get_current_user, require_admin
from app.models.user import User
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
from app.services import recovery_service
from app.utils.exceptions import AppHTTPException
from app.utils.file_validation import resolve_stored_image_path

router = APIRouter(prefix="/recovery-points", tags=["Recovery Points"])


def _to_response(point, settings: Settings) -> RecoveryPointResponse:
    return recovery_service.to_recovery_point_response(point, settings)


@router.get(
    "",
    response_model=List[RecoveryPointResponse],
    summary="List active recovery points",
)
def list_recovery_points(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> List[RecoveryPointResponse]:
    points = recovery_service.list_active_recovery_points(db=db)
    return [_to_response(p, settings) for p in points]


@router.get(
    "/matches/handover-contexts",
    response_model=List[MatchHandoverContextResponse],
    summary="List match handover contexts for authenticated participants only",
)
def list_handover_contexts(
    recovery_point_id: Optional[int] = Query(default=None, ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> List[MatchHandoverContextResponse]:
    return recovery_service.list_user_handover_contexts(
        db=db,
        current_user=current_user,
        settings=settings,
        recovery_point_id=recovery_point_id,
    )


@router.get(
    "/matches/{match_id}/handover",
    response_model=MatchHandoverContextResponse,
    summary="Get private handover coordination details for an authenticated match participant",
)
def get_match_handover(
    match_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MatchHandoverContextResponse:
    return recovery_service.get_match_handover_context(
        db=db, match_id=match_id, current_user=current_user, settings=settings
    )


@router.post(
    "/matches/{match_id}/select",
    response_model=MatchHandoverContextResponse,
    summary="Propose or mutually confirm a safe handover point for a match (owner or finder)",
)
def select_match_handover_point(
    match_id: int,
    payload: MatchRecoverySelectionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MatchHandoverContextResponse:
    return recovery_service.select_match_recovery_point(
        db=db,
        match_id=match_id,
        current_user=current_user,
        payload=payload,
        settings=settings,
    )


@router.post(
    "/matches/{match_id}/propose-location",
    response_model=MatchHandoverContextResponse,
    summary="Propose a private match-scoped handover location using validated OpenStreetMap coordinates (owner or finder only)",
)
def propose_participant_location(
    match_id: int,
    payload: ParticipantHandoverProposalRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MatchHandoverContextResponse:
    return recovery_service.propose_participant_handover_location(
        db=db,
        match_id=match_id,
        current_user=current_user,
        payload=payload,
        settings=settings,
    )


@router.post(
    "/matches/{match_id}/respond-proposal",
    response_model=MatchHandoverContextResponse,
    summary="Explicitly accept or reject a counterparty-proposed handover location (owner or finder only)",
)
def respond_participant_location(
    match_id: int,
    payload: ParticipantHandoverResponseRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MatchHandoverContextResponse:
    return recovery_service.respond_participant_handover_proposal(
        db=db,
        match_id=match_id,
        current_user=current_user,
        payload=payload,
        settings=settings,
    )


@router.post(
    "/matches/{match_id}/schedule",
    response_model=MatchHandoverContextResponse,
    summary="Propose or mutually confirm the handover date/time for a match (owner or finder)",
)
def update_match_handover_schedule(
    match_id: int,
    payload: MatchHandoverScheduleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MatchHandoverContextResponse:
    return recovery_service.propose_or_confirm_schedule(
        db=db,
        match_id=match_id,
        current_user=current_user,
        payload=payload,
        settings=settings,
    )


@router.post(
    "/matches/{match_id}/confirm-handover",
    response_model=MatchHandoverContextResponse,
    summary="Explicitly confirm Finder drop-off or Owner receipt at the agreed handover point",
)
def confirm_match_handover(
    match_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MatchHandoverContextResponse:
    return recovery_service.confirm_match_handover(
        db=db, match_id=match_id, current_user=current_user, settings=settings
    )


@router.get(
    "/{point_id}",
    response_model=RecoveryPointResponse,
    summary="View public recovery desk information by ID (QR destination — never exposes PII or private verification answers)",
)
def get_recovery_point(
    point_id: int,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> RecoveryPointResponse:
    point = recovery_service.get_recovery_point(db=db, point_id=point_id)
    return _to_response(point, settings)


@router.post(
    "",
    response_model=RecoveryPointResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a recovery point with validated coordinates (admin only)",
)
def create_recovery_point(
    payload: RecoveryPointCreateRequest,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> RecoveryPointResponse:
    point = recovery_service.create_recovery_point(db=db, payload=payload)
    return _to_response(point, settings)


@router.put(
    "/{point_id}",
    response_model=RecoveryPointResponse,
    summary="Update a recovery point name, location, or coordinates (admin only)",
)
def update_recovery_point(
    point_id: int,
    payload: RecoveryPointUpdateRequest,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> RecoveryPointResponse:
    point = recovery_service.update_recovery_point(
        db=db, point_id=point_id, payload=payload
    )
    return _to_response(point, settings)


@router.post(
    "/{point_id}/generate-qr",
    response_model=QRCodeGenerateResponse,
    summary="Generate a non-PII QR code for a recovery point (admin only)",
)
def generate_qr(
    point_id: int,
    base_url: Optional[str] = Query(default=None),
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> QRCodeGenerateResponse:
    return recovery_service.generate_recovery_point_qr(
        db=db, point_id=point_id, settings=settings, base_url_override=base_url
    )


@router.get(
    "/{point_id}/qr",
    summary="Download the generated non-PII PNG QR image for a recovery point",
)
def get_recovery_point_qr(
    point_id: int,
    base_url: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    point = recovery_service.get_recovery_point(db=db, point_id=point_id)
    if base_url:
        dest = recovery_service.build_qr_destination_url(
            point_id=point.id, settings=settings, base_url_override=base_url
        )
        return Response(
            content=recovery_service.generate_qr_png_bytes(dest),
            media_type="image/png",
        )
    if not point.qr_code_path:
        raise AppHTTPException(
            status_code=404,
            error_code="QR_NOT_FOUND",
            message="QR code has not been generated for this recovery point yet.",
        )
    filename = Path(point.qr_code_path).name
    qr_file = resolve_stored_image_path(filename, settings.qr_path)
    return FileResponse(path=str(qr_file), media_type="image/png")
