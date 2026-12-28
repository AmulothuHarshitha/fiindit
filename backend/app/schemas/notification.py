"""Notification schemas."""

from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict


class HandoverNotificationDetails(BaseModel):
    """Structured handover location & participant metadata attached to handover notifications."""

    match_id: int
    item_id: int
    item_name: str
    has_item_image: bool = False
    item_image_url: Optional[str] = None
    recovery_point_id: Optional[int] = None
    recovery_point_name: str
    address: str
    landmark: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    google_maps_url: Optional[str] = None
    location_source: str = "admin_recovery_point"
    owner_name: str
    owner_role: str = "Item Owner"
    finder_name: str
    finder_role: str = "Finder"
    recipient_role: str
    handover_scheduled_at: Optional[datetime] = None
    schedule_confirmed: bool = False
    is_synthetic_demo: bool = True


class SmartMatchAlertDetails(BaseModel):
    """Privacy-safe structured metadata for Smart Match Alerts sent to the Lost Item Owner."""

    alert_kind: str = "smart_match"
    match_id: int
    lost_item_id: int
    lost_item_name: str
    found_item_id: int
    similarity_score: float
    similarity_percent: int
    match_priority: str
    priority_label: str
    found_description: str
    found_location: Optional[str] = None
    created_at: datetime
    inbox_path: str
    match_path: str


class NotificationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    title: str
    message: str
    notification_type: str
    related_item_id: Optional[int] = None
    related_match_id: Optional[int] = None
    extra_data: Optional[Dict[str, Any]] = None
    is_read: bool
    created_at: datetime


class NotificationListResponse(BaseModel):
    items: List[NotificationResponse]
    unread_count: int


class UnreadCountResponse(BaseModel):
    unread_count: int
