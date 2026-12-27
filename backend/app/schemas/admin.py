"""Admin dashboard, locked verification review, and health schemas."""

from datetime import datetime
from typing import Dict, Optional
from pydantic import BaseModel, Field, field_validator

from app.schemas.verification import AdminReviewDecision, VerificationAdminReviewPublic


class AdminDashboardResponse(BaseModel):
    total_users: int
    lost_reports: int
    found_reports: int
    potential_matches: int
    verified_recoveries: int
    active_reports: int
    locked_verifications: int = 0
    manual_review_decisions: int = 0


class AdminLockedVerificationReviewRequest(BaseModel):
    decision: AdminReviewDecision
    reason: str = Field(..., min_length=10, max_length=1000)

    @field_validator("reason")
    @classmethod
    def validate_non_blank_reason(cls, value: str) -> str:
        stripped = value.strip()
        if len(stripped) < 10:
            raise ValueError("Review reason must be at least 10 non-whitespace characters.")
        return stripped


class AdminLockedVerificationReviewResponse(BaseModel):
    """Audit result of an admin manual review (never marks match cryptographically verified)."""

    review_id: int
    verification_id: int
    match_id: int
    session_id: str
    decision: AdminReviewDecision
    reason: str
    previous_match_status: str
    new_match_status: str
    verification_status: str
    is_cryptographically_verified: bool = False
    admin_id: int
    admin_name: str
    reviewed_at: datetime
    audit_logged: bool = True
    message: str


class AdminLockedVerificationItem(BaseModel):
    """Privacy-safe view of a locked verification session for admin review.

    Explicitly omits private challenge questions, expected answers, salts, and PBKDF2 hashes.
    """

    verification_id: int
    session_id: str
    match_id: int
    match_status: str
    overall_score: float
    verification_status: str
    attempts: int
    max_attempts: int
    created_at: datetime
    expires_at: datetime
    lost_item_id: int
    lost_item_name: str
    lost_item_category: Optional[str] = None
    lost_item_color: Optional[str] = None
    lost_item_location: Optional[str] = None
    owner_id: int
    owner_name: str
    found_item_id: int
    found_item_name: str
    found_item_category: Optional[str] = None
    found_item_color: Optional[str] = None
    found_item_location: Optional[str] = None
    finder_id: int
    finder_name: str
    is_cryptographically_verified: bool = False
    admin_review: Optional[VerificationAdminReviewPublic] = None


class HealthResponse(BaseModel):
    status: str
    database: str
    ai_agents_initialized: bool
    models_available: Dict[str, bool]
    model_loading_mode: str
