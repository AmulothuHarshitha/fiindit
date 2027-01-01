"""Matching and Adaptive Search API schemas."""

from datetime import datetime
from enum import Enum
from typing import List, Optional
from pydantic import BaseModel, Field

from app.schemas.item import ItemStatus
from app.utils.pagination import PaginationMeta
from core.schemas import RouteDefinition, SearchExpansionStep


class MatchStatus(str, Enum):
    SUGGESTED = "suggested"
    UNDER_REVIEW = "under_review"
    VERIFIED = "verified"
    REJECTED = "rejected"
    MANUAL_APPROVED = "manual_approved"
    MANUAL_REJECTED = "manual_rejected"


class MatchSignals(BaseModel):
    image: Optional[float] = None
    semantic: Optional[float] = None
    attributes: Optional[float] = None
    journey: Optional[float] = None
    location_time: Optional[float] = None


class ApproximateLocationInfo(BaseModel):
    """Privacy-safe item location metadata (never exposes home addresses or live user GPS)."""

    location_name: Optional[str] = None
    location_category: Optional[str] = None
    location_description: Optional[str] = None
    approximate_latitude: Optional[float] = None
    approximate_longitude: Optional[float] = None
    event_time: Optional[datetime] = None
    is_approximate: bool = True


class MatchLocationContext(BaseModel):
    lost_location: Optional[ApproximateLocationInfo] = None
    found_location: Optional[ApproximateLocationInfo] = None
    distance_km: Optional[float] = None
    time_delta_hours: Optional[float] = None
    location_relation: str = "unavailable"
    time_relation: str = "unavailable"
    evaluation_note: str = ""


class LostItemPreview(BaseModel):
    """Authorized owner/admin summary for the exact lost_item_id in a match."""

    id: int
    item_name: str
    category: Optional[str] = None
    color: Optional[str] = None
    description: str
    has_image: bool = False
    image_url: Optional[str] = None


class FoundItemPreview(BaseModel):
    """Privacy-safe found item preview (finder sees own image_url; owner never receives finder's private photo URL)."""

    id: int
    item_name: str
    category: Optional[str] = None
    color: Optional[str] = None
    description: str
    location: Optional[str] = None
    location_category: Optional[str] = None
    event_time: Optional[datetime] = None
    has_image: bool = False
    image_url: Optional[str] = None


class HandoverParticipantInfo(BaseModel):
    """Privacy-safe participant role and responsibility summary (no phone, email, or verification secrets)."""

    role: str
    role_label: str
    display_name: str
    responsibility: str
    point_agreed: bool = False
    handover_confirmed: bool = False
    handover_confirmed_at: Optional[datetime] = None


class ParticipantHandoverProposalSummary(BaseModel):
    """Private match-scoped meeting location proposed by Owner or Finder (distinct from public admin desks)."""

    place_name: str
    address: str
    landmark: Optional[str] = None
    latitude: float
    longitude: float
    google_maps_url: Optional[str] = None
    status: str = "pending"
    proposed_by_role: Optional[str] = None
    rejected_by_role: Optional[str] = None
    rejection_reason: Optional[str] = None
    is_participant_proposed: bool = True


class MatchHandoverSummary(BaseModel):
    """Selected safe handover point, participant responsibilities, and explicit handover status."""

    handover_location_source: Optional[str] = None
    selected_recovery_point_id: Optional[int] = None
    recovery_point_name: Optional[str] = None
    recovery_point_location: Optional[str] = None
    recovery_point_landmark: Optional[str] = None
    recovery_point_latitude: Optional[float] = None
    recovery_point_longitude: Optional[float] = None
    google_maps_url: Optional[str] = None
    is_synthetic_demo: bool = True
    custom_handover_proposal: Optional[ParticipantHandoverProposalSummary] = None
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


class MatchItemSummary(BaseModel):
    match_id: int
    lost_item_id: int
    found_item_id: int
    viewer_role: str = "owner"
    overall_score: float = Field(..., ge=0.0, le=1.0)
    evidence_coverage: float = Field(..., ge=0.0, le=1.0)
    signals: MatchSignals
    missing_signals: List[str] = Field(default_factory=list)
    conflicting_attributes: List[str] = Field(default_factory=list)
    candidate_tier: str
    explanation: str
    location_context: Optional[MatchLocationContext] = None
    handover: Optional[MatchHandoverSummary] = None
    lost_item_preview: Optional[LostItemPreview] = None
    found_item_preview: Optional[FoundItemPreview] = None
    status: MatchStatus
    created_at: datetime


class FoundItemMatchNotice(BaseModel):
    """Privacy-safe status notice for a finder whose found item matched a lost report."""

    match_id: int
    found_item_id: int
    found_item_name: str
    lost_item_id: Optional[int] = None
    lost_item_name: Optional[str] = None
    owner_display_name: Optional[str] = None
    lost_item_category: Optional[str] = None
    overall_score: float = Field(..., ge=0.0, le=1.0)
    status: MatchStatus
    handover_status: str = "not_selected"
    owner_handover_confirmed: bool = False
    finder_handover_confirmed: bool = False
    handover_completed: bool = False
    created_at: datetime
    message: str


class MyMatchesResponse(BaseModel):
    lost_matches: List[MatchItemSummary] = Field(default_factory=list)
    found_matches: List[FoundItemMatchNotice] = Field(default_factory=list)


class MatchSearchResponse(BaseModel):
    lost_item_id: int
    matches: List[MatchItemSummary] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    message: str
    ownership_note: str = (
        "Match score ranks candidate similarity only and never proves ownership. "
        "Visual similarity does not prove identical physical ownership."
    )


class ExpandSearchRequest(BaseModel):
    initial_radius_km: float = Field(default=1.0, gt=0.0, le=100.0)
    initial_time_window_hours: float = Field(default=2.0, gt=0.0, le=720.0)
    max_levels: int = Field(default=4, ge=1, le=6)
    min_candidates_desired: int = Field(default=1, ge=1, le=50)
    routes: List[RouteDefinition] = Field(default_factory=list)


class ExpandSearchResponse(BaseModel):
    lost_item_id: int
    search_level: int
    radius_km: float
    time_window_hours: float
    locations_searched: List[str] = Field(default_factory=list)
    candidate_item_ids: List[int] = Field(default_factory=list)
    expansion_history: List[SearchExpansionStep] = Field(default_factory=list)
    expansion_reason: str


class LostItemInboxOverview(BaseModel):
    lost_item_id: int
    item_name: str
    category: Optional[str] = None
    color: Optional[str] = None
    item_status: ItemStatus
    has_image: bool = False
    image_url: Optional[str] = None
    total_matches: int = 0
    highest_score: Optional[float] = None
    contacted_finders: int = 0
    pending_conversations: int = 0
    unread_messages: int = 0
    high_matches: int = 0
    medium_matches: int = 0
    low_matches: int = 0
    reported_at: datetime


class LostItemInboxSummaryResponse(BaseModel):
    items: List[LostItemInboxOverview] = Field(default_factory=list)


class PotentialFinderCandidate(BaseModel):
    """Privacy-safe found item match candidate grouped under one lost item."""

    match_id: int
    lost_item_id: int
    found_item_id: int
    found_item_name: str
    found_item_description: str
    found_item_category: Optional[str] = None
    found_item_color: Optional[str] = None
    has_found_image: bool = False
    found_item_image_url: Optional[str] = None
    finder_display_name: str
    overall_score: float = Field(..., ge=0.0, le=1.0)
    priority_level: str
    priority_label: str
    explanation: str
    found_location: Optional[str] = None
    found_location_category: Optional[str] = None
    found_reported_at: datetime
    match_status: MatchStatus
    found_item_status: ItemStatus
    owner_contacted: bool = False
    message_count: int = 0
    unread_count: int = 0
    verification_completed: bool = False
    is_returned: bool = False
    created_at: datetime


class LostItemMatchInboxDetailResponse(BaseModel):
    lost_item: LostItemInboxOverview
    candidates: List[PotentialFinderCandidate] = Field(default_factory=list)
    meta: PaginationMeta
    score_disclaimer: str = (
        "AI match scores measure similarity only and are never proof of legal ownership. "
        "Contacting a finder does not approve ownership or mark an item as returned."
    )
