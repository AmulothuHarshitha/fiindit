"""Ownership Verification API schemas (never exposes hashed or plaintext answers)."""

from datetime import datetime
from enum import Enum
from typing import Dict, List, Optional
from pydantic import BaseModel, Field

from core.schemas import OwnershipQuestionPublic, PrivateFeature


class AdminReviewDecision(str, Enum):
    MANUAL_APPROVED = "manual_approved"
    MANUAL_REJECTED = "manual_rejected"


class VerificationAdminReviewPublic(BaseModel):
    """Non-sensitive administrator manual review decision shown to authorized parties."""

    id: int
    verification_id: int
    match_id: int
    decision: AdminReviewDecision
    reason: str
    new_match_status: str
    reviewed_at: datetime
    is_cryptographically_verified: bool = False
    disclaimer: str = (
        "Manual administrator review approves or rejects supervised recovery coordination "
        "only; it does not mark the match as cryptographically verified."
    )


class VerificationChallengeSetupRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=300)
    answer: str = Field(..., min_length=1, max_length=200)
    confirm_answer: str = Field(..., min_length=1, max_length=200)


class VerificationRecoveryRequest(BaseModel):
    """Optional challenge setup payload when recovering a legacy locked session without saved item challenge."""

    question: Optional[str] = Field(default=None, min_length=3, max_length=300)
    answer: Optional[str] = Field(default=None, min_length=1, max_length=200)
    confirm_answer: Optional[str] = Field(default=None, min_length=1, max_length=200)


class VerificationStartRequest(BaseModel):
    private_features: Optional[List[PrivateFeature]] = None
    max_attempts: Optional[int] = Field(default=None, ge=1, le=100)
    ttl_minutes: int = Field(default=60, ge=1, le=1440)


class VerificationAnswerRequest(BaseModel):
    submitted_answers: Dict[str, str] = Field(..., min_length=1)


class VerificationResponse(BaseModel):
    id: int
    match_id: int
    owner_id: int
    session_id: str
    status: str
    questions: List[OwnershipQuestionPublic] = Field(default_factory=list)
    attempts: int
    max_attempts: Optional[int] = None
    attempts_remaining: Optional[int] = None
    can_retry: bool = True
    cooldown_seconds: int = 0
    expires_at: datetime
    verified_at: Optional[datetime] = None
    disclaimer: str = (
        "Question-based verification reduces false claims but is not absolute proof of "
        "legal ownership."
    )
    message: str = ""


class VerificationContextResponse(BaseModel):
    """Role-safe verification overview for a match (never exposes answers, salts, or hashes)."""

    match_id: int
    lost_item_id: int
    found_item_id: int
    is_owner: bool
    is_finder: bool
    has_challenge_configured: bool
    configured_question: Optional[str] = None
    verification_status: str
    is_legacy_locked: bool = False
    can_recover_locked_session: bool = False
    finder_status_message: Optional[str] = None
    session: Optional[VerificationResponse] = None
    admin_review: Optional[VerificationAdminReviewPublic] = None
    disclaimer: str = (
        "Question-based verification reduces false claims but is not absolute proof of "
        "legal ownership."
    )
