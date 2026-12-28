"""Lost and Found Item schemas reusing Phase 1 ItemAttributes and PrivateFeature."""

import math
from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from core.schemas import ItemAttributes, PrivateFeature


class ItemReportType(str, Enum):
    LOST = "lost"
    FOUND = "found"


class ItemStatus(str, Enum):
    ACTIVE = "active"
    MATCHED = "matched"
    RETURNED = "returned"
    CLOSED = "closed"


class LocationCategory(str, Enum):
    COLLEGE = "College"
    BUS = "Bus"
    RAILWAY_STATION = "Railway Station"
    PUBLIC_PLACE = "Public Place"
    OTHER = "Other"


def _normalize_location_category(value: Any) -> Any:
    if value is None or isinstance(value, LocationCategory):
        return value
    if isinstance(value, str):
        cleaned = value.strip()
        if not cleaned:
            return None
        lookup = {cat.value.lower(): cat for cat in LocationCategory}
        if cleaned.lower() in lookup:
            return lookup[cleaned.lower()]
    return value


def _validate_coordinate_pair(
    latitude: Optional[float], longitude: Optional[float]
) -> None:
    if latitude is not None and not math.isfinite(latitude):
        raise ValueError("Latitude must be a finite number.")
    if longitude is not None and not math.isfinite(longitude):
        raise ValueError("Longitude must be a finite number.")
    if (latitude is None) != (longitude is None):
        raise ValueError("Both latitude and longitude must be provided together.")
    if latitude is not None and longitude is not None:
        if latitude == 0.0 and longitude == 0.0:
            raise ValueError("Coordinates (0, 0) are not a valid location.")
        if latitude == 0.0 or longitude == 0.0:
            raise ValueError(
                f"Coordinates ({latitude:g}, {longitude:g}) appear to be an accidental default coordinate."
            )


class ItemUpdateRequest(BaseModel):
    item_name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    category: Optional[str] = Field(default=None, max_length=80)
    description: Optional[str] = Field(default=None, min_length=3, max_length=4000)
    color: Optional[str] = Field(default=None, max_length=60)
    brand: Optional[str] = Field(default=None, max_length=80)
    identifying_features: Optional[ItemAttributes] = None
    location: Optional[str] = Field(default=None, max_length=255)
    location_category: Optional[LocationCategory] = None
    location_description: Optional[str] = Field(default=None, max_length=1000)
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    event_time: Optional[datetime] = None

    @field_validator("location_category", mode="before")
    @classmethod
    def normalize_loc_cat(cls, value: Any) -> Any:
        return _normalize_location_category(value)

    @model_validator(mode="after")
    def validate_coords(self) -> "ItemUpdateRequest":
        _validate_coordinate_pair(self.latitude, self.longitude)
        return self


class ItemResponse(BaseModel):
    """Safe item response (never leaks private_challenge_records)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_id: int
    report_type: ItemReportType
    item_name: str
    category: Optional[str] = None
    description: str
    color: Optional[str] = None
    brand: Optional[str] = None
    identifying_features: Dict[str, Any] = Field(default_factory=dict)
    has_image: bool = False
    image_url: Optional[str] = None
    has_private_verification: bool = False
    location: Optional[str] = None
    location_category: Optional[str] = None
    location_description: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    reported_at: datetime
    event_time: Optional[datetime] = None
    status: ItemStatus
    created_at: datetime
    updated_at: datetime


class AdminItemStatusUpdate(BaseModel):
    status: ItemStatus


class ItemCreateParsed(BaseModel):
    """Internal validated container parsed from multipart/form-data."""

    item_name: str = Field(..., min_length=2, max_length=150)
    category: Optional[str] = Field(default=None, max_length=80)
    description: str = Field(..., min_length=3, max_length=4000)
    color: Optional[str] = Field(default=None, max_length=60)
    brand: Optional[str] = Field(default=None, max_length=80)
    identifying_features: ItemAttributes = Field(default_factory=ItemAttributes)
    private_features: List[PrivateFeature] = Field(default_factory=list)
    location: Optional[str] = Field(default=None, max_length=255)
    location_category: Optional[LocationCategory] = None
    location_description: Optional[str] = Field(default=None, max_length=1000)
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    event_time: Optional[datetime] = None

    @field_validator("location_category", mode="before")
    @classmethod
    def normalize_loc_cat(cls, value: Any) -> Any:
        return _normalize_location_category(value)

    @model_validator(mode="after")
    def validate_coords(self) -> "ItemCreateParsed":
        _validate_coordinate_pair(self.latitude, self.longitude)
        return self
