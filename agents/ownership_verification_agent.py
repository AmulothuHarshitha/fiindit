"""Agent 6: Secure Ownership Verification Agent."""

import hashlib
import hmac
import re
import secrets
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional

from agents.base_agent import BaseAgent
from agents.config import VerificationConfig
from core.exceptions import (
    AgentValidationError,
    FindItError,
    VerificationCooldownError,
    VerificationExpiredError,
    VerificationLockedError,
)
from core.logger import redact_sensitive
from core.schemas import (
    OwnershipChallengeCreateInput,
    OwnershipQuestionPublic,
    OwnershipVerificationOutput,
    OwnershipVerifyInput,
    PrivateFeature,
    ProcessingStatus,
    VerificationStatus,
)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _normalize_answer(text: str) -> str:
    cleaned = re.sub(r"[^\w\s]", " ", (text or "").strip().lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def _hash_answer(normalized_answer: str, salt: bytes, iterations: int) -> str:
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        normalized_answer.encode("utf-8"),
        salt,
        iterations,
    )
    return digest.hex()


@dataclass
class _StoredQuestionRecord:
    question_id: str
    question_text: str
    salt_hex: str
    answer_hash_hex: str


@dataclass
class _VerificationSession:
    session_id: str
    report_id: str
    claimant_id: str
    questions: List[_StoredQuestionRecord]
    max_attempts: Optional[int]
    attempts_used: int
    created_at: datetime
    expires_at: datetime
    status: VerificationStatus = VerificationStatus.PENDING
    last_matched_count: int = 0
    consecutive_failures: int = 0
    cooldown_until: Optional[datetime] = None
    audit_log: List[Dict[str, Any]] = field(default_factory=list)


class OwnershipVerificationAgent(
    BaseAgent[OwnershipVerifyInput, OwnershipVerificationOutput]
):
    """Manage salted-hash private verification challenges without exposing answers.

    Security & Legal Limitation:
        Salted PBKDF2-HMAC-SHA256 prevents plaintext storage and protects private
        answers from disclosure. However, question-based verification only reduces false
        claims and is NEVER absolute proof of legal ownership.
    """

    name = "ownership_verification"
    description = (
        "Generates private ownership challenges using salted PBKDF2 hashes, verifies "
        "claimant responses securely with retry support, cooldowns, and expiry, and prevents "
        "answer disclosure."
    )
    input_schema = OwnershipVerifyInput

    def __init__(
        self,
        config: Optional[VerificationConfig] = None,
        now_fn: Optional[Callable[[], datetime]] = None,
    ) -> None:
        super().__init__()
        self.config = config or VerificationConfig()
        self._now_fn = now_fn or _utc_now
        self._sessions: Dict[str, _VerificationSession] = {}

    @staticmethod
    def _build_question_text(feature: PrivateFeature, index: int) -> str:
        if feature.question and feature.question.strip():
            return feature.question.strip()
        if feature.hint and feature.hint.strip():
            return f"Please state the private identifying detail regarding: {feature.hint.strip()}"
        return f"Please describe private identifying feature #{index + 1} for this item."

    def create_challenge(
        self, raw_input: Any
    ) -> OwnershipVerificationOutput:
        """Create a new verification session with salted PBKDF2 answer hashes."""
        if isinstance(raw_input, dict):
            req = OwnershipChallengeCreateInput.model_validate(raw_input)
        elif isinstance(raw_input, OwnershipChallengeCreateInput):
            req = raw_input
        else:
            raise AgentValidationError(
                "create_challenge expects OwnershipChallengeCreateInput or dict."
            )

        if not req.private_features:
            raise AgentValidationError(
                "At least one private feature is required to create an ownership challenge."
            )

        now = self._now_fn()
        expires_at = now + timedelta(minutes=req.ttl_minutes)
        session_id = f"ver_{uuid.uuid4().hex[:12]}"

        stored_questions: List[_StoredQuestionRecord] = []
        public_questions: List[OwnershipQuestionPublic] = []

        for idx, feat in enumerate(req.private_features):
            norm_ans = _normalize_answer(feat.answer)
            if not norm_ans:
                raise AgentValidationError(
                    f"Private feature '{feat.feature_id}' cannot have an empty answer."
                )
            salt = secrets.token_bytes(16)
            ans_hash = _hash_answer(norm_ans, salt, self.config.pbkdf2_iterations)
            q_id = feat.feature_id or f"q_{idx + 1}"
            q_text = self._build_question_text(feat, idx)

            stored_questions.append(
                _StoredQuestionRecord(
                    question_id=q_id,
                    question_text=q_text,
                    salt_hex=salt.hex(),
                    answer_hash_hex=ans_hash,
                )
            )
            public_questions.append(
                OwnershipQuestionPublic(question_id=q_id, question_text=q_text)
            )

        session = _VerificationSession(
            session_id=session_id,
            report_id=req.report_id,
            claimant_id=req.claimant_id,
            questions=stored_questions,
            max_attempts=req.max_attempts,
            attempts_used=0,
            created_at=now,
            expires_at=expires_at,
            status=VerificationStatus.PENDING,
        )
        self._sessions[session_id] = session

        self.logger.info(
            "Created verification session %s for report=%s claimant=%s (%d questions)",
            session_id,
            req.report_id,
            req.claimant_id,
            len(stored_questions),
        )

        return OwnershipVerificationOutput(
            status=ProcessingStatus.SUCCESS,
            session_id=session_id,
            report_id=req.report_id,
            claimant_id=req.claimant_id,
            verification_status=VerificationStatus.PENDING,
            questions=public_questions,
            matched_questions_count=0,
            total_questions_count=len(stored_questions),
            attempts_used=0,
            attempts_remaining=None,
            can_retry=True,
            cooldown_seconds=0,
            expires_at=expires_at,
            message="Ownership verification challenge initialized and pending claimant response.",
        )

    def get_public_session_state(self, session_id: str) -> OwnershipVerificationOutput:
        """Inspect current verification session state without exposing answers."""
        session = self._sessions.get(session_id)
        if session is None:
            raise AgentValidationError(f"Unknown verification session '{session_id}'.")

        now = self._now_fn()
        if session.status in {VerificationStatus.PENDING, VerificationStatus.FAILED} and now >= session.expires_at:
            session.status = VerificationStatus.EXPIRED

        cooldown_remaining = 0
        if session.cooldown_until and now < session.cooldown_until:
            cooldown_remaining = max(1, int((session.cooldown_until - now).total_seconds()))

        return OwnershipVerificationOutput(
            status=ProcessingStatus.SUCCESS,
            session_id=session.session_id,
            report_id=session.report_id,
            claimant_id=session.claimant_id,
            verification_status=session.status,
            questions=[
                OwnershipQuestionPublic(
                    question_id=q.question_id, question_text=q.question_text
                )
                for q in session.questions
            ],
            matched_questions_count=session.last_matched_count,
            total_questions_count=len(session.questions),
            attempts_used=session.attempts_used,
            attempts_remaining=None,
            can_retry=session.status in {VerificationStatus.PENDING, VerificationStatus.FAILED},
            cooldown_seconds=cooldown_remaining,
            expires_at=session.expires_at,
            message=f"Session status is '{session.status.value}'.",
        )

    def _run(self, validated_input: OwnershipVerifyInput) -> OwnershipVerificationOutput:
        session = self._sessions.get(validated_input.session_id)
        if session is None:
            raise AgentValidationError(
                f"Verification session '{validated_input.session_id}' does not exist."
            )

        now = self._now_fn()
        public_questions = [
            OwnershipQuestionPublic(question_id=q.question_id, question_text=q.question_text)
            for q in session.questions
        ]

        if session.status == VerificationStatus.LOCKED:
            raise VerificationLockedError(
                "This legacy verification session is locked. Start a new recovery challenge or request administrator review.",
                details={"session_id": session.session_id, "attempts_used": session.attempts_used},
            )

        if now >= session.expires_at or session.status == VerificationStatus.EXPIRED:
            session.status = VerificationStatus.EXPIRED
            raise VerificationExpiredError(
                "Verification session has expired.",
                details={"session_id": session.session_id, "expires_at": session.expires_at.isoformat()},
            )

        if session.cooldown_until and now < session.cooldown_until:
            wait_secs = max(1, int((session.cooldown_until - now).total_seconds()))
            raise VerificationCooldownError(
                f"Too many incorrect attempts. Please wait {wait_secs} seconds before trying again.",
                details={"session_id": session.session_id, "cooldown_seconds": wait_secs},
            )

        session.attempts_used += 1
        matched_count = 0

        for q in session.questions:
            submitted = validated_input.submitted_answers.get(q.question_id, "")
            norm_sub = _normalize_answer(submitted)
            if not norm_sub:
                continue
            salt = bytes.fromhex(q.salt_hex)
            sub_hash = _hash_answer(norm_sub, salt, self.config.pbkdf2_iterations)
            if hmac.compare_digest(sub_hash, q.answer_hash_hex):
                matched_count += 1

        session.last_matched_count = matched_count
        total = len(session.questions)
        cooldown_secs = 0

        if matched_count == total:
            session.status = VerificationStatus.VERIFIED
            session.consecutive_failures = 0
            session.cooldown_until = None
            message = "All verification questions matched."
        else:
            session.status = VerificationStatus.FAILED
            session.consecutive_failures += 1
            if (
                self.config.cooldown_after_failures > 0
                and session.consecutive_failures % self.config.cooldown_after_failures == 0
                and self.config.cooldown_seconds > 0
            ):
                cooldown_secs = self.config.cooldown_seconds
                session.cooldown_until = now + timedelta(seconds=cooldown_secs)
                message = (
                    "Answer did not match. Please wait a brief cooldown of "
                    f"{cooldown_secs} seconds before trying again."
                )
            else:
                message = "The submitted answer did not match our saved verification record. Please try again."

        audit_entry = redact_sensitive(
            {
                "timestamp": now.isoformat(),
                "session_id": session.session_id,
                "claimant_id": session.claimant_id,
                "attempt": session.attempts_used,
                "matched": matched_count,
                "total": total,
                "status": session.status.value,
                "submitted_answers": validated_input.submitted_answers,
            }
        )
        session.audit_log.append(audit_entry)
        self.logger.info(
            "Verification attempt session=%s attempt=%d status=%s matched=%d/%d",
            session.session_id,
            session.attempts_used,
            session.status.value,
            matched_count,
            total,
        )

        return OwnershipVerificationOutput(
            status=ProcessingStatus.SUCCESS,
            session_id=session.session_id,
            report_id=session.report_id,
            claimant_id=session.claimant_id,
            verification_status=session.status,
            questions=public_questions,
            matched_questions_count=matched_count,
            total_questions_count=total,
            attempts_used=session.attempts_used,
            attempts_remaining=None,
            can_retry=session.status != VerificationStatus.VERIFIED,
            cooldown_seconds=cooldown_secs,
            expires_at=session.expires_at,
            message=message,
        )

    def _error_output(
        self, raw_input: Any, error: FindItError
    ) -> Optional[OwnershipVerificationOutput]:
        session_id = ""
        if isinstance(raw_input, dict):
            session_id = str(raw_input.get("session_id", ""))
        elif isinstance(raw_input, OwnershipVerifyInput):
            session_id = raw_input.session_id
        session = self._sessions.get(session_id)

        ver_status = VerificationStatus.FAILED
        cooldown_secs = 0
        if isinstance(error, VerificationLockedError):
            ver_status = VerificationStatus.LOCKED
        elif isinstance(error, VerificationExpiredError):
            ver_status = VerificationStatus.EXPIRED
        elif isinstance(error, VerificationCooldownError):
            ver_status = VerificationStatus.FAILED
            cooldown_secs = int((error.details or {}).get("cooldown_seconds", 0))

        return OwnershipVerificationOutput(
            status=ProcessingStatus.FAILED,
            session_id=session_id,
            report_id=session.report_id if session else "",
            claimant_id=session.claimant_id if session else "",
            verification_status=ver_status,
            attempts_used=session.attempts_used if session else 0,
            attempts_remaining=None,
            can_retry=not isinstance(error, (VerificationLockedError, VerificationExpiredError)),
            cooldown_seconds=cooldown_secs,
            expires_at=session.expires_at if session else None,
            message=error.message,
            error=self.build_error_response(self.name, error),
        )
