"""Typed Pydantic contracts shared across all FindIt AI Phase 1 agents."""

from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, field_validator


class ReportType(str, Enum):
    LOST = "lost"
    FOUND = "found"


class ProcessingStatus(str, Enum):
    SUCCESS = "success"
    PARTIAL = "partial"
    FAILED = "failed"
    SKIPPED = "skipped"


class CandidateTier(str, Enum):
    STRONG_CANDIDATE = "strong_candidate"
    POSSIBLE_CANDIDATE = "possible_candidate"
    WEAK_CANDIDATE = "weak_candidate"
    MANUAL_REVIEW = "manual_review"


class VerificationStatus(str, Enum):
    PENDING = "pending"
    VERIFIED = "verified"
    FAILED = "failed"
    EXPIRED = "expired"
    LOCKED = "locked"


class NotificationType(str, Enum):
    POTENTIAL_MATCH = "potential_match"
    VERIFICATION_UPDATE = "verification_update"
    RECOVERED_UPDATE = "recovered_update"


class AgentErrorResponse(BaseModel):
    """Standardized error payload returned or attached by agents."""

    agent: str
    status: ProcessingStatus = ProcessingStatus.FAILED
    error_code: str
    error_message: str
    details: Dict[str, Any] = Field(default_factory=dict)


class ItemAttributes(BaseModel):
    """Structured physical and identifying attributes of an item."""

    category: Optional[str] = None
    item_type: Optional[str] = None
    colour: Optional[str] = None
    brand: Optional[str] = None
    pattern: Optional[str] = None
    visible_logos: List[str] = Field(default_factory=list)
    straps: Optional[str] = None
    accessories: List[str] = Field(default_factory=list)
    distinctive_marks: List[str] = Field(default_factory=list)
    extra: Dict[str, Any] = Field(default_factory=dict)


class JourneyEvent(BaseModel):
    """Single stop or transit checkpoint along a user's journey."""

    location: str = Field(..., min_length=1)
    timestamp: Optional[datetime] = None
    transport_mode: Optional[str] = None
    possession_confirmed: Optional[bool] = None
    notes: Optional[str] = None


class RouteDefinition(BaseModel):
    """Fictional demonstration transport route definition."""

    route_id: str
    route_name: str
    transport_mode: str
    stops: List[str] = Field(default_factory=list)
    adjacent_locations: Dict[str, List[str]] = Field(default_factory=dict)
    is_synthetic_demo: bool = True


class PrivateFeature(BaseModel):
    """Private identifying feature provided by an owner (input-only)."""

    feature_id: str
    question: Optional[str] = None
    answer: str = Field(..., min_length=1)
    hint: Optional[str] = None


class ItemReport(BaseModel):
    """Unified lost or found item report schema reusable by Phase 2 FastAPI."""

    report_id: str = Field(..., min_length=1)
    report_type: ReportType
    reporter_name: Optional[str] = None
    reporter_contact_id: Optional[str] = None
    item_category: Optional[str] = None
    item_name: Optional[str] = None
    description: str = ""
    image_path: Optional[str] = None
    attributes: ItemAttributes = Field(default_factory=ItemAttributes)
    location: Optional[str] = None
    location_category: Optional[str] = None
    location_description: Optional[str] = None
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    reported_at: Optional[datetime] = None
    journey_details: List[JourneyEvent] = Field(default_factory=list)
    private_features: List[PrivateFeature] = Field(default_factory=list)
    language: Optional[str] = None
    is_synthetic_demo: bool = True


# ---------------------------------------------------------------------------
# Agent 1: Image Matching
# ---------------------------------------------------------------------------


class ImageMatchingInput(BaseModel):
    lost_image_path: Optional[str] = None
    found_image_path: Optional[str] = None


class ImageMatchingOutput(BaseModel):
    agent: str = "image_matching"
    status: ProcessingStatus
    similarity_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    raw_cosine_similarity: Optional[float] = Field(default=None, ge=-1.0, le=1.0)
    model: str
    device: str = "cpu"
    lost_image_info: Dict[str, Any] = Field(default_factory=dict)
    found_image_info: Dict[str, Any] = Field(default_factory=dict)
    limitation_note: str = (
        "CLIP cosine similarity measures general visual similarity, not proof that two "
        "photographs depict the exact same physical object."
    )
    error: Optional[AgentErrorResponse] = None


# ---------------------------------------------------------------------------
# Agent 2: Semantic Description Matching
# ---------------------------------------------------------------------------


class SemanticMatchingInput(BaseModel):
    lost_description: str = ""
    found_description: str = ""
    lost_language: Optional[str] = None
    found_language: Optional[str] = None


class SemanticMatchingOutput(BaseModel):
    agent: str = "semantic_matching"
    status: ProcessingStatus
    semantic_similarity_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    raw_cosine_similarity: Optional[float] = Field(default=None, ge=-1.0, le=1.0)
    model: str
    device: str = "cpu"
    detected_languages: Dict[str, Optional[str]] = Field(default_factory=dict)
    extracted_attributes_lost: ItemAttributes = Field(default_factory=ItemAttributes)
    extracted_attributes_found: ItemAttributes = Field(default_factory=ItemAttributes)
    common_concepts: List[str] = Field(default_factory=list)
    important_differences: List[str] = Field(default_factory=list)
    error: Optional[AgentErrorResponse] = None


# ---------------------------------------------------------------------------
# Agent 3: Multilingual Report Processing
# ---------------------------------------------------------------------------


class MultilingualInput(BaseModel):
    text: str = ""
    source_type: str = "text"  # "text" or "speech_transcript"
    language_hint: Optional[str] = None


class MultilingualOutput(BaseModel):
    agent: str = "multilingual"
    status: ProcessingStatus
    original_text: str
    normalized_text: str
    original_language: str
    language_confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    category: Optional[str] = None
    colour: Optional[str] = None
    item_type: Optional[str] = None
    brand: Optional[str] = None
    unique_features: List[str] = Field(default_factory=list)
    location_mentions: List[str] = Field(default_factory=list)
    time_mentions: List[str] = Field(default_factory=list)
    extracted_attributes: ItemAttributes = Field(default_factory=ItemAttributes)
    notes: List[str] = Field(default_factory=list)
    error: Optional[AgentErrorResponse] = None


# ---------------------------------------------------------------------------
# Agent 4: Smart Lost Journey Reconstruction
# ---------------------------------------------------------------------------


class LossSegmentCandidate(BaseModel):
    from_location: str
    to_location: str
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    transport_mode: Optional[str] = None
    likelihood_score: float = Field(..., ge=0.0, le=1.0)
    matching_found_report_ids: List[str] = Field(default_factory=list)
    route_matches: List[str] = Field(default_factory=list)
    explanation: str


class JourneyReconstructionInput(BaseModel):
    journey_events: List[JourneyEvent] = Field(default_factory=list)
    found_reports: List[ItemReport] = Field(default_factory=list)
    routes: List[RouteDefinition] = Field(default_factory=list)
    loss_discovered_at: Optional[datetime] = None


class JourneyReconstructionOutput(BaseModel):
    agent: str = "journey_reconstruction"
    status: ProcessingStatus
    sorted_timeline: List[JourneyEvent] = Field(default_factory=list)
    is_sequence_valid: bool = True
    validation_warnings: List[str] = Field(default_factory=list)
    last_confirmed_possession_location: Optional[str] = None
    last_confirmed_possession_time: Optional[datetime] = None
    candidate_loss_segments: List[LossSegmentCandidate] = Field(default_factory=list)
    report_journey_scores: Dict[str, float] = Field(default_factory=dict)
    explanation: str = ""
    error: Optional[AgentErrorResponse] = None


# ---------------------------------------------------------------------------
# Agent 5: Similar Object Discrimination
# ---------------------------------------------------------------------------


class ObjectDiscriminationInput(BaseModel):
    lost_attributes: ItemAttributes
    found_attributes: ItemAttributes
    visual_similarity_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class ObjectDiscriminationOutput(BaseModel):
    agent: str = "object_discrimination"
    status: ProcessingStatus
    compatibility_score: float = Field(..., ge=0.0, le=1.0)
    common_attributes: List[str] = Field(default_factory=list)
    conflicting_attributes: List[str] = Field(default_factory=list)
    missing_attributes: List[str] = Field(default_factory=list)
    attribute_breakdown: Dict[str, str] = Field(default_factory=dict)
    explanation: str
    error: Optional[AgentErrorResponse] = None


# ---------------------------------------------------------------------------
# Agent 6: Secure Ownership Verification
# ---------------------------------------------------------------------------


class OwnershipQuestionPublic(BaseModel):
    """Question shown to a claimant without leaking the expected answer."""

    question_id: str
    question_text: str


class OwnershipChallengeCreateInput(BaseModel):
    report_id: str
    claimant_id: str
    private_features: List[PrivateFeature]
    max_attempts: Optional[int] = Field(default=None, ge=1, le=100)
    ttl_minutes: int = Field(default=60, ge=1, le=1440)


class OwnershipVerifyInput(BaseModel):
    session_id: str
    submitted_answers: Dict[str, str] = Field(default_factory=dict)


class OwnershipVerificationOutput(BaseModel):
    agent: str = "ownership_verification"
    status: ProcessingStatus
    session_id: str
    report_id: str
    claimant_id: str
    verification_status: VerificationStatus
    questions: List[OwnershipQuestionPublic] = Field(default_factory=list)
    matched_questions_count: int = 0
    total_questions_count: int = 0
    attempts_used: int = 0
    attempts_remaining: Optional[int] = None
    can_retry: bool = True
    cooldown_seconds: int = 0
    expires_at: Optional[datetime] = None
    disclaimer: str = (
        "Question-based verification reduces false claims but is not absolute proof of "
        "legal ownership."
    )
    message: str = ""
    error: Optional[AgentErrorResponse] = None


# ---------------------------------------------------------------------------
# Agent 7: Adaptive Search Expansion
# ---------------------------------------------------------------------------


class SearchExpansionStep(BaseModel):
    level: int
    radius_km: float
    time_window_hours: float
    locations_searched: List[str] = Field(default_factory=list)
    new_candidate_ids: List[str] = Field(default_factory=list)
    expansion_reason: str


class AdaptiveSearchInput(BaseModel):
    lost_report: ItemReport
    candidate_pool: List[ItemReport] = Field(default_factory=list)
    routes: List[RouteDefinition] = Field(default_factory=list)
    initial_radius_km: float = Field(default=1.0, gt=0.0)
    initial_time_window_hours: float = Field(default=2.0, gt=0.0)
    max_levels: int = Field(default=4, ge=1, le=6)
    min_candidates_desired: int = Field(default=1, ge=1)


class AdaptiveSearchOutput(BaseModel):
    agent: str = "adaptive_search"
    status: ProcessingStatus
    search_level: int
    radius_km: float
    time_window_hours: float
    locations_searched: List[str] = Field(default_factory=list)
    candidate_reports: List[ItemReport] = Field(default_factory=list)
    expansion_history: List[SearchExpansionStep] = Field(default_factory=list)
    expansion_reason: str
    error: Optional[AgentErrorResponse] = None


# ---------------------------------------------------------------------------
# Agent 8: Explainable AI Match
# ---------------------------------------------------------------------------


class LocationTimeEvaluation(BaseModel):
    score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    distance_km: Optional[float] = None
    time_delta_hours: Optional[float] = None
    location_relation: str = "unknown"
    time_relation: str = "unknown"
    explanation: str = ""


class MatchExplanationInput(BaseModel):
    lost_report_id: str
    found_report_id: str
    overall_score: float = Field(..., ge=0.0, le=1.0)
    candidate_tier: CandidateTier
    evidence_coverage: float = Field(..., ge=0.0, le=1.0)
    missing_signals: List[str] = Field(default_factory=list)
    image_result: Optional[ImageMatchingOutput] = None
    semantic_result: Optional[SemanticMatchingOutput] = None
    discrimination_result: Optional[ObjectDiscriminationOutput] = None
    journey_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    journey_explanation: Optional[str] = None
    location_time: Optional[LocationTimeEvaluation] = None


class MatchExplanationOutput(BaseModel):
    agent: str = "match_explanation"
    status: ProcessingStatus
    lost_report_id: str
    found_report_id: str
    positive_evidence: List[str] = Field(default_factory=list)
    conflicting_evidence: List[str] = Field(default_factory=list)
    unavailable_evidence: List[str] = Field(default_factory=list)
    signal_ratings: Dict[str, str] = Field(default_factory=dict)
    summary_text: str
    review_recommendation: str
    error: Optional[AgentErrorResponse] = None


# ---------------------------------------------------------------------------
# Agent 9: Smart Notification
# ---------------------------------------------------------------------------


class NotificationEvent(BaseModel):
    notification_id: str
    notification_type: NotificationType
    recipient_id: str
    recipient_name: Optional[str] = None
    lost_report_id: Optional[str] = None
    found_report_id: Optional[str] = None
    title: str
    message: str
    priority: str = "normal"
    metadata: Dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class NotificationInput(BaseModel):
    notification_type: NotificationType
    recipient_id: str
    recipient_name: Optional[str] = None
    lost_report_id: Optional[str] = None
    found_report_id: Optional[str] = None
    match_score: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    candidate_tier: Optional[CandidateTier] = None
    explanation_summary: Optional[str] = None
    verification_status: Optional[VerificationStatus] = None
    extra_context: Dict[str, Any] = Field(default_factory=dict)


class NotificationOutput(BaseModel):
    agent: str = "notification"
    status: ProcessingStatus
    created: bool
    duplicate_suppressed: bool = False
    event: Optional[NotificationEvent] = None
    reason: str = ""
    error: Optional[AgentErrorResponse] = None


# ---------------------------------------------------------------------------
# Agent 10: Central AI Orchestrator
# ---------------------------------------------------------------------------


class SignalBreakdown(BaseModel):
    image_similarity: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    semantic_similarity: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    attribute_compatibility: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    journey_compatibility: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    location_time_compatibility: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    available_signals: List[str] = Field(default_factory=list)
    missing_signals: List[str] = Field(default_factory=list)
    effective_weights: Dict[str, float] = Field(default_factory=dict)
    evidence_coverage: float = Field(..., ge=0.0, le=1.0)


class CandidateMatchResult(BaseModel):
    rank: int
    found_report: ItemReport
    overall_score: float = Field(..., ge=0.0, le=1.0)
    candidate_tier: CandidateTier
    signal_breakdown: SignalBreakdown
    image_result: Optional[ImageMatchingOutput] = None
    semantic_result: Optional[SemanticMatchingOutput] = None
    discrimination_result: Optional[ObjectDiscriminationOutput] = None
    location_time: Optional[LocationTimeEvaluation] = None
    explanation: Optional[MatchExplanationOutput] = None
    ownership_verification_required: bool = True
    ownership_verification_status: VerificationStatus = VerificationStatus.PENDING


class OrchestratorInput(BaseModel):
    lost_report: ItemReport
    found_reports: List[ItemReport] = Field(default_factory=list)
    routes: List[RouteDefinition] = Field(default_factory=list)
    use_adaptive_search: bool = True
    generate_notifications: bool = True

    @field_validator("lost_report")
    @classmethod
    def check_lost_report_type(cls, value: ItemReport) -> ItemReport:
        if value.report_type != ReportType.LOST:
            raise ValueError("lost_report must have report_type='lost'")
        return value


class OrchestratorOutput(BaseModel):
    agent: str = "orchestrator"
    status: ProcessingStatus
    lost_report: ItemReport
    multilingual_analysis: Optional[MultilingualOutput] = None
    adaptive_search_result: Optional[AdaptiveSearchOutput] = None
    journey_analysis: Optional[JourneyReconstructionOutput] = None
    ranked_matches: List[CandidateMatchResult] = Field(default_factory=list)
    notifications: List[NotificationEvent] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    ownership_note: str = (
        "Match score ranks candidate similarity only and never proves ownership. "
        "Complete ownership verification separately before handover."
    )
    error: Optional[AgentErrorResponse] = None
