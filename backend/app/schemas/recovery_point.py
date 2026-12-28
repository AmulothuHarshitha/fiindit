"""Recovery Point, coordinate validation, handover selection, and QR Code schemas."""

import math
from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.match import (
    ApproximateLocationInfo,
    HandoverParticipantInfo,
    ParticipantHandoverProposalSummary,
)


def _validate_coordinates_pair(lat: float, lon: float) -> None:
    if not (math.isfinite(lat) and math.isfinite(lon)):
        raise ValueError("Latitude and longitude must be finite numbers.")
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
        raise ValueError("Coordinates out of valid geographic bounds.")
    if lat == 0.0 and lon == 0.0:
        raise ValueError(
            "Coordinates (0, 0) are not a valid recovery point location; enter accurate coordinates."
        )
    if lat == 0.0 or lon == 0.0:
        raise ValueError(
            f"Coordinates ({lat:g}, {lon:g}) appear to be an accidental default coordinate; "
            "enter accurate non-zero coordinates or select the location on the map."
        )


class RecoveryPointCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = Field(default=None, max_length=1000)
    location: str = Field(..., min_length=2, max_length=255)
    landmark: Optional[str] = Field(default=None, max_length=255)
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    is_active: bool = True
    is_synthetic_demo: bool = True

    @model_validator(mode="after")
    def validate_coords(self) -> "RecoveryPointCreateRequest":
        self.name = self.name.strip()
        self.location = self.location.strip()
        if self.landmark is not None:
            self.landmark = self.landmark.strip() or None
        if len(self.name) < 2 or len(self.location) < 2:
            raise ValueError("Name and location must be at least 2 non-whitespace characters.")
        _validate_coordinates_pair(self.latitude, self.longitude)
        return self


class RecoveryPointUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    description: Optional[str] = Field(default=None, max_length=1000)
    location: Optional[str] = Field(default=None, min_length=2, max_length=255)
    landmark: Optional[str] = Field(default=None, max_length=255)
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    is_active: Optional[bool] = None
    is_synthetic_demo: Optional[bool] = None

    @model_validator(mode="after")
    def validate_partial_coords(self) -> "RecoveryPointUpdateRequest":
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Both latitude and longitude must be provided together.")
        if self.latitude is not None and self.longitude is not None:
            _validate_coordinates_pair(self.latitude, self.longitude)
        return self


class RecoveryPointResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: Optional[str] = None
    location: str
    landmark: Optional[str] = None
    latitude: float
    longitude: float
    qr_code_path: Optional[str] = None
    qr_destination_url: Optional[str] = None
    is_active: bool
    is_synthetic_demo: bool
    has_valid_coordinates: bool = True
    selection_status: str = "eligible"
    unavailable_reason: Optional[str] = None
    created_at: datetime


class MatchRecoverySelectionRequest(BaseModel):
    recovery_point_id: int = Field(..., ge=1)
    scheduled_handover_at: Optional[datetime] = None


class MatchHandoverScheduleRequest(BaseModel):
    scheduled_handover_at: datetime


class ParticipantHandoverProposalRequest(BaseModel):
    """Private match-scoped handover meeting location proposed by Owner or Finder."""

    place_name: str = Field(..., min_length=2, max_length=150)
    address: str = Field(..., min_length=2, max_length=255)
    landmark: Optional[str] = Field(default=None, max_length=255)
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    scheduled_handover_at: Optional[datetime] = None

    @model_validator(mode="after")
    def validate_proposal(self) -> "ParticipantHandoverProposalRequest":
        self.place_name = self.place_name.strip()
        self.address = self.address.strip()
        if self.landmark is not None:
            self.landmark = self.landmark.strip() or None
        if len(self.place_name) < 2 or len(self.address) < 2:
            raise ValueError(
                "Place name and address must be at least 2 non-whitespace characters."
            )
        _validate_coordinates_pair(self.latitude, self.longitude)
        return self


class ParticipantHandoverResponseRequest(BaseModel):
    decision: Literal["accept", "reject"]
    reason: Optional[str] = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def clean_reason(self) -> "ParticipantHandoverResponseRequest":
        if self.reason is not None:
            self.reason = self.reason.strip() or None
        return self


class MatchHandoverContextResponse(BaseModel):
    """Clearly distinguishes lost location, found location, and selected handover point."""

    match_id: int
    lost_item_id: int
    lost_item_name: str
    found_item_id: int
    found_item_name: str
    match_status: str
    overall_score: float
    user_role: str
    lost_location: ApproximateLocationInfo
    found_location: ApproximateLocationInfo
    handover_location_source: Optional[str] = None
    selected_recovery_point: Optional[RecoveryPointResponse] = None
    custom_handover_proposal: Optional[ParticipantHandoverProposalSummary] = None
    google_maps_url: Optional[str] = None
    proposed_by_role: Optional[str] = None
    owner_agreed: bool = False
    finder_agreed: bool = False
    mutually_agreed: bool = False
    scheduled_handover_at: Optional[datetime] = None
    schedule_proposed_by_role: Optional[str] = None
    owner_schedule_agreed: bool = False
    finder_schedule_agreed: bool = False
    schedule_confirmed: bool = False
    handover_status: str = "not_selected"
    owner_participant: Optional[HandoverParticipantInfo] = None
    finder_participant: Optional[HandoverParticipantInfo] = None
    owner_handover_confirmed: bool = False
    finder_handover_confirmed: bool = False
    owner_handover_confirmed_at: Optional[datetime] = None
    finder_handover_confirmed_at: Optional[datetime] = None
    handover_completed: bool = False
    qr_scan_notice: str = (
        "QR code displays public recovery desk details only. Explicit confirmation from "
        "both Finder and Item Owner is required to complete handover."
    )


class QRCodeGenerateResponse(BaseModel):
    recovery_point_id: int
    qr_payload: str
    qr_destination_url: str
    qr_code_path: str
    message: str
