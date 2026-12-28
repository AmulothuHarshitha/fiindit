"""Private Match Chat and Location Coordination API schemas."""

from datetime import datetime
from enum import Enum
import math
import re
from typing import Dict, List, Optional
from pydantic import BaseModel, Field, field_validator, model_validator


def sanitize_chat_text(raw: str) -> str:
    """Remove null bytes, unsafe control chars, and raw HTML tag brackets cleanly."""
    cleaned = raw.replace("\x00", "")
    cleaned = re.sub(r"[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]", "", cleaned)
    cleaned = cleaned.replace("<", "").replace(">", "")
    return cleaned.strip()


class ChatMessageType(str, Enum):
    TEXT = "text"
    LOCATION = "location"
    RECOVERY_POINT = "recovery_point"


class ChatLocationSource(str, Enum):
    GPS_EXPLICIT = "gps_explicit"
    MANUAL_MAP = "manual_map"
    RECOVERY_POINT = "recovery_point"


class ChatMessageCreateRequest(BaseModel):
    message_type: ChatMessageType = ChatMessageType.TEXT
    content: str = Field(default="", max_length=1000)
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    location_label: Optional[str] = Field(default=None, max_length=255)
    location_source: Optional[ChatLocationSource] = None
    explicit_location_consent: bool = False
    recovery_point_id: Optional[int] = Field(default=None, ge=1)

    @field_validator("content")
    @classmethod
    def sanitize_content(cls, v: str) -> str:
        sanitized = sanitize_chat_text(v)
        if len(sanitized) > 1000:
            raise ValueError("Message content cannot exceed 1000 characters.")
        return sanitized

    @field_validator("location_label")
    @classmethod
    def sanitize_label(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = sanitize_chat_text(v)
        return cleaned or None

    @model_validator(mode="after")
    def validate_message_requirements(self) -> "ChatMessageCreateRequest":
        has_lat = self.latitude is not None
        has_lon = self.longitude is not None
        if has_lat != has_lon:
            raise ValueError("Both latitude and longitude are required when sharing a location.")

        if has_lat and has_lon:
            if not (math.isfinite(self.latitude) and math.isfinite(self.longitude)):
                raise ValueError("Shared coordinates must be finite numbers.")
            if self.latitude == 0.0 and self.longitude == 0.0:
                raise ValueError("Invalid coordinates (0, 0).")
            if not self.explicit_location_consent:
                raise ValueError(
                    "Explicit user consent is required before sharing GPS or map coordinates."
                )

        if self.message_type == ChatMessageType.TEXT and not self.content:
            raise ValueError("Message content cannot be empty.")

        if self.message_type == ChatMessageType.LOCATION:
            if not (has_lat and has_lon):
                raise ValueError("Location messages require valid latitude and longitude.")
            if not self.explicit_location_consent:
                raise ValueError(
                    "Explicit user consent is required before sharing GPS or map coordinates."
                )

        if self.message_type == ChatMessageType.RECOVERY_POINT and not self.recovery_point_id:
            raise ValueError("recovery_point_id is required for recovery_point messages.")

        return self


class ChatRecoveryPointRef(BaseModel):
    id: int
    name: str
    location: str
    landmark: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    google_maps_url: Optional[str] = None
    mutually_agreed: bool = False
    is_participant_proposed: bool = False


class ChatMessageResponse(BaseModel):
    id: int
    conversation_id: int
    match_id: int
    sender_id: int
    sender_name: str
    sender_role: str
    is_own_message: bool
    message_type: str
    content: str
    shared_latitude: Optional[float] = None
    shared_longitude: Optional[float] = None
    shared_location_label: Optional[str] = None
    location_source: Optional[str] = None
    google_maps_url: Optional[str] = None
    recovery_point_id: Optional[int] = None
    is_read: bool
    read_at: Optional[datetime] = None
    created_at: datetime


class MatchConversationResponse(BaseModel):
    conversation_id: int
    match_id: int
    lost_item_id: int
    lost_item_name: str
    found_item_id: int
    found_item_name: str
    user_role: str
    owner_name: str
    finder_name: str
    unread_count: int
    recovery_point: Optional[ChatRecoveryPointRef] = None
    messages: List[ChatMessageResponse] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class ChatReadReceiptResponse(BaseModel):
    match_id: int
    marked_read: int


class UnreadChatCountResponse(BaseModel):
    unread_count: int
    by_match: Dict[int, int] = Field(default_factory=dict)
