"""Secure ownership verification service integrating Phase 1 OwnershipVerificationAgent."""

import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from agents.ownership_verification_agent import (
    _StoredQuestionRecord,
    _VerificationSession,
    _normalize_answer,
)
from app.config import Settings
from app.models.item import Item
from app.models.match import Match
from app.models.user import User
from app.models.verification import Verification, VerificationAdminReview
from app.schemas.admin import (
    AdminLockedVerificationItem,
    AdminLockedVerificationReviewRequest,
    AdminLockedVerificationReviewResponse,
)
from app.schemas.item import ItemStatus
from app.schemas.match import MatchStatus
from app.schemas.verification import (
    AdminReviewDecision,
    VerificationAdminReviewPublic,
    VerificationAnswerRequest,
    VerificationChallengeSetupRequest,
    VerificationContextResponse,
    VerificationRecoveryRequest,
    VerificationResponse,
    VerificationStartRequest,
)
from app.services import item_service, notification_service
from app.services.ai_agent_service import AIAgentService
from app.utils.exceptions import AppHTTPException
from app.utils.pagination import PaginatedResponse, build_pagination_meta
from app.utils.rate_limit import rate_limiter
from core.category_rules import are_categories_compatible
from core.logger import get_logger
from core.schemas import (
    NotificationType,
    OwnershipChallengeCreateInput,
    OwnershipQuestionPublic,
    OwnershipVerifyInput,
    PrivateFeature,
    ProcessingStatus,
    VerificationStatus,
)


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _match_categories_compatible(
    lost_item: Item, found_item: Optional[Item]
) -> Tuple[bool, str]:
    if found_item is None:
        return True, "Category check skipped (found item missing)."
    l_attrs = lost_item.identifying_features if isinstance(lost_item.identifying_features, dict) else {}
    f_attrs = found_item.identifying_features if isinstance(found_item.identifying_features, dict) else {}
    return are_categories_compatible(
        lost_category=lost_item.category or l_attrs.get("category"),
        found_category=found_item.category or f_attrs.get("category"),
        lost_item_type=l_attrs.get("item_type"),
        found_item_type=f_attrs.get("item_type"),
        lost_name=lost_item.item_name,
        found_name=found_item.item_name,
        lost_description=lost_item.description,
        found_description=found_item.description,
    )


def _ensure_match_eligible_for_verification(
    db: Session, match: Match, lost_item: Optional[Item]
) -> None:
    if match.status in {MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value}:
        raise AppHTTPException(
            status_code=409,
            error_code="MATCH_REJECTED",
            message="Ownership verification cannot proceed on a rejected or incompatible match.",
        )
    if lost_item is not None:
        found_item = db.get(Item, match.found_item_id)
        compat, reason = _match_categories_compatible(lost_item, found_item)
        if not compat:
            raise AppHTTPException(
                status_code=409,
                error_code="INCOMPATIBLE_MATCH_CATEGORIES",
                message=f"Ownership verification blocked due to incompatible item categories: {reason}",
            )


_audit_logger = get_logger("findit.backend.verification.audit")


def _to_admin_review_public(
    review: Optional[VerificationAdminReview],
) -> Optional[VerificationAdminReviewPublic]:
    if review is None:
        return None
    return VerificationAdminReviewPublic(
        id=review.id,
        verification_id=review.verification_id,
        match_id=review.match_id,
        decision=AdminReviewDecision(review.decision),
        reason=review.reason,
        new_match_status=review.new_match_status,
        reviewed_at=_ensure_utc(review.created_at),
        is_cryptographically_verified=False,
    )


def _to_verification_response(
    ver: Verification,
    include_questions: bool,
    message: str = "",
    cooldown_seconds: int = 0,
) -> VerificationResponse:
    questions: List[OwnershipQuestionPublic] = []
    if include_questions:
        raw_q = json.loads(ver.verification_question)
        questions = [OwnershipQuestionPublic.model_validate(q) for q in raw_q]
    is_legacy_locked = ver.status == VerificationStatus.LOCKED.value
    return VerificationResponse(
        id=ver.id,
        match_id=ver.match_id,
        owner_id=ver.owner_id,
        session_id=ver.session_id,
        status=ver.status,
        questions=questions,
        attempts=ver.attempts,
        max_attempts=ver.max_attempts if is_legacy_locked else None,
        attempts_remaining=0 if is_legacy_locked else None,
        can_retry=ver.status in {VerificationStatus.PENDING.value, VerificationStatus.FAILED.value},
        cooldown_seconds=cooldown_seconds,
        expires_at=_ensure_utc(ver.expires_at),
        verified_at=_ensure_utc(ver.verified_at) if ver.verified_at else None,
        message=message,
    )


def _refresh_expiry_if_needed(db: Session, ver: Verification) -> None:
    now = datetime.now(timezone.utc)
    if (
        ver.status in {VerificationStatus.PENDING.value, VerificationStatus.FAILED.value}
        and now >= _ensure_utc(ver.expires_at)
    ):
        ver.status = VerificationStatus.EXPIRED.value
        db.add(ver)
        db.commit()
        db.refresh(ver)


def setup_challenge_and_start(
    db: Session,
    ai_service: AIAgentService,
    match_id: int,
    current_user: User,
    request: VerificationChallengeSetupRequest,
) -> VerificationResponse:
    """Register a private question & salted PBKDF2 hash on the lost item, then start verification."""
    match = db.get(Match, match_id)
    if match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )
    lost_item = db.get(Item, match.lost_item_id)
    if lost_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Associated lost item not found.",
        )
    if lost_item.owner_id != current_user.id:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the lost item owner can configure private verification.",
        )
    if match.status == MatchStatus.VERIFIED.value:
        raise AppHTTPException(
            status_code=409,
            error_code="ALREADY_VERIFIED",
            message="Ownership verification has already been completed for this match.",
        )
    if match.status in {MatchStatus.MANUAL_APPROVED.value, MatchStatus.MANUAL_REJECTED.value}:
        raise AppHTTPException(
            status_code=409,
            error_code="ADMIN_REVIEW_ALREADY_RECORDED",
            message="An administrator manual review decision has already been recorded for this match.",
        )
    if lost_item.private_challenge_records:
        raise AppHTTPException(
            status_code=409,
            error_code="CHALLENGE_ALREADY_CONFIGURED",
            message="A private verification challenge is already configured for this lost item.",
        )

    if _normalize_answer(request.answer) != _normalize_answer(request.confirm_answer):
        raise AppHTTPException(
            status_code=422,
            error_code="ANSWER_MISMATCH",
            message="Private answer and confirmation answer do not match.",
        )

    feature = PrivateFeature(
        feature_id="pf_primary",
        question=request.question.strip(),
        answer=request.answer.strip(),
    )
    hashed_records = item_service._hash_private_features([feature])
    lost_item.private_challenge_records = hashed_records
    db.add(lost_item)
    db.commit()
    db.refresh(lost_item)

    return start_verification(
        db=db,
        ai_service=ai_service,
        match_id=match_id,
        current_user=current_user,
        request=VerificationStartRequest(),
    )


def get_verification_context(
    db: Session, match_id: int, current_user: User
) -> VerificationContextResponse:
    """Return challenge readiness & session status respecting owner vs finder privacy boundaries."""
    match = db.get(Match, match_id)
    if match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )

    lost_item = db.get(Item, match.lost_item_id)
    found_item = db.get(Item, match.found_item_id)
    if lost_item is None or found_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Associated item report not found.",
        )

    is_owner = lost_item.owner_id == current_user.id
    is_finder = found_item.owner_id == current_user.id
    if not is_owner and not is_finder and current_user.role != "admin":
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="You are not authorized to access verification details for this match.",
        )

    ver = db.scalar(
        select(Verification)
        .where(Verification.match_id == match_id)
        .order_by(desc(Verification.id))
    )
    if ver is not None:
        _refresh_expiry_if_needed(db, ver)

    has_challenge = bool(lost_item.private_challenge_records)
    admin_review = None
    if ver is not None:
        admin_review = db.scalar(
            select(VerificationAdminReview)
            .where(VerificationAdminReview.verification_id == ver.id)
            .order_by(desc(VerificationAdminReview.id))
        )
    admin_review_public = _to_admin_review_public(admin_review)

    if match.status in {MatchStatus.REJECTED.value, MatchStatus.MANUAL_REJECTED.value} or (
        not _match_categories_compatible(lost_item, found_item)[0]
    ):
        v_status = "rejected"
    elif match.status == MatchStatus.VERIFIED.value:
        v_status = VerificationStatus.VERIFIED.value
    elif ver is not None:
        v_status = ver.status
    elif has_challenge:
        v_status = "not_started"
    else:
        v_status = "not_configured"

    is_legacy_locked = ver is not None and ver.status == VerificationStatus.LOCKED.value
    can_recover_locked_session = bool(
        is_owner
        and is_legacy_locked
        and match.status
        not in {
            MatchStatus.VERIFIED.value,
            MatchStatus.MANUAL_APPROVED.value,
            MatchStatus.MANUAL_REJECTED.value,
        }
    )

    # Finder sees ONLY a neutral status, never questions, answers, hashes, salts, or owner notes.
    if not is_owner and current_user.role != "admin":
        if match.status == MatchStatus.MANUAL_APPROVED.value:
            finder_msg = (
                "Verification was manually approved by an administrator for supervised "
                "recovery review (not cryptographically verified)."
            )
        elif match.status == MatchStatus.MANUAL_REJECTED.value:
            finder_msg = (
                "Match verification was manually rejected during administrator review."
            )
        elif v_status == VerificationStatus.VERIFIED.value:
            finder_msg = "Ownership verification completed. Recovery coordination is available."
        elif v_status == VerificationStatus.EXPIRED.value:
            finder_msg = "Ownership verification session expired."
        elif v_status == VerificationStatus.LOCKED.value:
            finder_msg = "A previous verification session is locked; owner recovery or optional administrator review is pending."
        else:
            finder_msg = "Ownership verification pending."

        return VerificationContextResponse(
            match_id=match.id,
            lost_item_id=lost_item.id,
            found_item_id=found_item.id,
            is_owner=False,
            is_finder=True,
            has_challenge_configured=False,
            configured_question=None,
            verification_status=(
                v_status if v_status in {"verified", "expired", "locked"} else "pending"
            ),
            is_legacy_locked=is_legacy_locked,
            can_recover_locked_session=False,
            finder_status_message=finder_msg,
            session=None,
            admin_review=admin_review_public,
        )

    configured_q: Optional[str] = None
    if is_owner and isinstance(lost_item.private_challenge_records, list) and lost_item.private_challenge_records:
        configured_q = str(lost_item.private_challenge_records[0].get("question_text") or "")

    return VerificationContextResponse(
        match_id=match.id,
        lost_item_id=lost_item.id,
        found_item_id=found_item.id,
        is_owner=is_owner,
        is_finder=is_finder,
        has_challenge_configured=has_challenge if is_owner else False,
        configured_question=configured_q,
        verification_status=v_status,
        is_legacy_locked=is_legacy_locked,
        can_recover_locked_session=can_recover_locked_session,
        finder_status_message=None,
        session=(
            _to_verification_response(ver, include_questions=is_owner)
            if ver is not None
            else None
        ),
        admin_review=admin_review_public,
    )


def start_verification(
    db: Session,
    ai_service: AIAgentService,
    match_id: int,
    current_user: User,
    request: VerificationStartRequest,
) -> VerificationResponse:
    match = db.get(Match, match_id)
    if match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )

    lost_item = db.get(Item, match.lost_item_id)
    if lost_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Associated lost item not found.",
        )

    if lost_item.owner_id != current_user.id:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the lost item owner can start ownership verification.",
        )

    _ensure_match_eligible_for_verification(db, match, lost_item)

    if match.status == MatchStatus.VERIFIED.value:
        raise AppHTTPException(
            status_code=409,
            error_code="ALREADY_VERIFIED",
            message="Ownership verification has already been completed for this match.",
        )
    if match.status in {MatchStatus.MANUAL_APPROVED.value, MatchStatus.MANUAL_REJECTED.value}:
        raise AppHTTPException(
            status_code=409,
            error_code="ADMIN_REVIEW_ALREADY_RECORDED",
            message="An administrator manual review decision has already been recorded for this match.",
        )

    existing_ver = db.scalar(
        select(Verification)
        .where(Verification.match_id == match_id)
        .order_by(desc(Verification.id))
    )
    if existing_ver is not None:
        _refresh_expiry_if_needed(db, existing_ver)
        if existing_ver.status in {
            VerificationStatus.PENDING.value,
            VerificationStatus.FAILED.value,
        }:
            raise AppHTTPException(
                status_code=409,
                error_code="VERIFICATION_ALREADY_ACTIVE",
                message="An active verification session already exists for this match.",
            )
        if existing_ver.status == VerificationStatus.LOCKED.value:
            raise AppHTTPException(
                status_code=409,
                error_code="LEGACY_SESSION_LOCKED",
                message=(
                    "A previous verification session on this match is locked. "
                    "Use the safe recovery workflow to start a fresh verification session while preserving history."
                ),
            )

    now = datetime.now(timezone.utc)

    if lost_item.private_challenge_records:
        if request.private_features:
            raise AppHTTPException(
                status_code=409,
                error_code="CHALLENGE_ALREADY_CONFIGURED",
                message="This lost item already has a configured private challenge that cannot be replaced here.",
            )
        session_id = f"ver_{uuid.uuid4().hex[:12]}"
        expires_at = now + timedelta(minutes=request.ttl_minutes)
        public_questions = [
            {"question_id": rec["question_id"], "question_text": rec["question_text"]}
            for rec in lost_item.private_challenge_records
        ]
        hashed_records = [
            {
                "question_id": rec["question_id"],
                "question_text": rec["question_text"],
                "salt_hex": rec["salt_hex"],
                "answer_hash_hex": rec["answer_hash_hex"],
                "iterations": rec.get("iterations", 120000),
            }
            for rec in lost_item.private_challenge_records
        ]
    elif request.private_features:
        challenge = ai_service.create_ownership_challenge(
            OwnershipChallengeCreateInput(
                report_id=str(lost_item.id),
                claimant_id=str(current_user.id),
                private_features=request.private_features,
                max_attempts=request.max_attempts,
                ttl_minutes=request.ttl_minutes,
            )
        )
        session = ai_service.ownership_agent._sessions[challenge.session_id]
        public_questions = [
            {"question_id": q.question_id, "question_text": q.question_text}
            for q in challenge.questions
        ]
        hashed_records = [
            {
                "question_id": rec.question_id,
                "question_text": rec.question_text,
                "salt_hex": rec.salt_hex,
                "answer_hash_hex": rec.answer_hash_hex,
                "iterations": ai_service.ownership_agent.config.pbkdf2_iterations,
            }
            for rec in session.questions
        ]
        # Persist the configured challenge on the lost item so it stays linked to this item & owner
        lost_item.private_challenge_records = hashed_records
        db.add(lost_item)
        session_id = challenge.session_id
        expires_at = _ensure_utc(challenge.expires_at or (now + timedelta(minutes=request.ttl_minutes)))
    else:
        raise AppHTTPException(
            status_code=400,
            error_code="MISSING_PRIVATE_FEATURES",
            message=(
                "No private challenge is configured on the lost item yet. "
                "Configure a private question and answer before starting verification."
            ),
        )

    ver = Verification(
        match_id=match.id,
        owner_id=current_user.id,
        session_id=session_id,
        verification_question=json.dumps(public_questions),
        hashed_answer=json.dumps(hashed_records),
        attempts=0,
        max_attempts=request.max_attempts or 0,
        expires_at=expires_at,
        status=VerificationStatus.PENDING.value,
    )
    db.add(ver)

    if match.status == MatchStatus.SUGGESTED.value:
        match.status = MatchStatus.UNDER_REVIEW.value
        db.add(match)

    db.commit()
    db.refresh(ver)

    notification_service.create_notification(
        db=db,
        user_id=current_user.id,
        title="Ownership Verification Requested",
        message=(
            f"Verification challenge started for match #{match.id}. "
            "Answer your private questions to proceed."
        ),
        notification_type="verification_requested",
        related_item_id=lost_item.id,
        related_match_id=match.id,
    )

    return _to_verification_response(
        ver,
        include_questions=True,
        message="Ownership verification started and pending response.",
    )


def recover_locked_verification(
    db: Session,
    ai_service: AIAgentService,
    match_id: int,
    current_user: User,
    request: VerificationRecoveryRequest,
) -> VerificationResponse:
    """Safely recover from a legacy locked session without deleting history or falsely verifying."""
    match = db.get(Match, match_id)
    if match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )

    lost_item = db.get(Item, match.lost_item_id)
    if lost_item is None:
        raise AppHTTPException(
            status_code=404,
            error_code="ITEM_NOT_FOUND",
            message="Associated lost item not found.",
        )

    if lost_item.owner_id != current_user.id:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the lost item owner can start recovery verification.",
        )

    _ensure_match_eligible_for_verification(db, match, lost_item)

    if match.status == MatchStatus.VERIFIED.value:
        raise AppHTTPException(
            status_code=409,
            error_code="ALREADY_VERIFIED",
            message="Ownership verification has already been completed for this match.",
        )
    if match.status in {MatchStatus.MANUAL_APPROVED.value, MatchStatus.MANUAL_REJECTED.value}:
        raise AppHTTPException(
            status_code=409,
            error_code="ADMIN_REVIEW_ALREADY_RECORDED",
            message="An administrator manual review decision has already been recorded for this match.",
        )

    latest_ver = db.scalar(
        select(Verification)
        .where(Verification.match_id == match_id)
        .order_by(desc(Verification.id))
    )
    if latest_ver is None or latest_ver.status != VerificationStatus.LOCKED.value:
        raise AppHTTPException(
            status_code=409,
            error_code="VERIFICATION_NOT_LOCKED",
            message="This match does not have a locked verification session requiring recovery.",
        )

    if lost_item.private_challenge_records:
        if request.answer or request.question:
            raise AppHTTPException(
                status_code=409,
                error_code="CHALLENGE_ALREADY_CONFIGURED",
                message="This lost item already has a saved private challenge; starting a fresh verification session with that saved question.",
            )
    else:
        if not request.question or not request.answer or not request.confirm_answer:
            raise AppHTTPException(
                status_code=400,
                error_code="MISSING_PRIVATE_FEATURES",
                message="Provide a private question, answer, and confirmation answer to set up a fresh verification session.",
            )
        if _normalize_answer(request.answer) != _normalize_answer(request.confirm_answer):
            raise AppHTTPException(
                status_code=422,
                error_code="ANSWER_MISMATCH",
                message="Private answer and confirmation answer do not match.",
            )
        feature = PrivateFeature(
            feature_id="pf_primary",
            question=request.question.strip(),
            answer=request.answer.strip(),
        )
        lost_item.private_challenge_records = item_service._hash_private_features([feature])
        db.add(lost_item)
        db.flush()

    now = datetime.now(timezone.utc)
    new_session_id = f"ver_{uuid.uuid4().hex[:12]}"
    expires_at = now + timedelta(minutes=60)
    public_questions = [
        {"question_id": rec["question_id"], "question_text": rec["question_text"]}
        for rec in lost_item.private_challenge_records
    ]
    hashed_records = [
        {
            "question_id": rec["question_id"],
            "question_text": rec["question_text"],
            "salt_hex": rec["salt_hex"],
            "answer_hash_hex": rec["answer_hash_hex"],
            "iterations": rec.get("iterations", 120000),
        }
        for rec in lost_item.private_challenge_records
    ]

    # Append a NEW verification session while leaving the legacy locked record untouched in audit history.
    new_ver = Verification(
        match_id=match.id,
        owner_id=current_user.id,
        session_id=new_session_id,
        verification_question=json.dumps(public_questions),
        hashed_answer=json.dumps(hashed_records),
        attempts=0,
        max_attempts=0,
        expires_at=expires_at,
        status=VerificationStatus.PENDING.value,
    )
    db.add(new_ver)
    db.commit()
    db.refresh(new_ver)

    _audit_logger.disabled = False
    _audit_logger.info(
        "owner_locked_session_recovery owner_id=%s match_id=%s preserved_locked_session_id=%s new_session_id=%s cryptographic_verified=False",
        current_user.id,
        match.id,
        latest_ver.session_id,
        new_ver.session_id,
    )

    return _to_verification_response(
        new_ver,
        include_questions=True,
        message=(
            f"Started a fresh private verification session while preserving locked session "
            f"{latest_ver.session_id} in audit history."
        ),
    )


def _rehydrate_agent_session(
    ai_service: AIAgentService, ver: Verification
) -> None:
    hashed_records = json.loads(ver.hashed_answer)
    stored_questions = [
        _StoredQuestionRecord(
            question_id=rec["question_id"],
            question_text=rec["question_text"],
            salt_hex=rec["salt_hex"],
            answer_hash_hex=rec["answer_hash_hex"],
        )
        for rec in hashed_records
    ]
    ai_service.ownership_agent._sessions[ver.session_id] = _VerificationSession(
        session_id=ver.session_id,
        report_id=str(ver.match.lost_item_id) if ver.match else str(ver.match_id),
        claimant_id=str(ver.owner_id),
        questions=stored_questions,
        max_attempts=None if ver.status != VerificationStatus.LOCKED.value else ver.max_attempts,
        attempts_used=ver.attempts,
        created_at=_ensure_utc(ver.created_at),
        expires_at=_ensure_utc(ver.expires_at),
        status=VerificationStatus(ver.status),
    )


def answer_verification(
    db: Session,
    ai_service: AIAgentService,
    settings: Settings,
    match_id: int,
    current_user: User,
    request: VerificationAnswerRequest,
) -> VerificationResponse:
    ver = db.scalar(
        select(Verification)
        .where(Verification.match_id == match_id)
        .order_by(desc(Verification.id))
    )
    if ver is None:
        raise AppHTTPException(
            status_code=404,
            error_code="VERIFICATION_NOT_FOUND",
            message="No ownership verification challenge found for this match.",
        )

    if ver.owner_id != current_user.id:
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="Only the lost item owner can submit verification answers.",
        )

    if ver.status == VerificationStatus.VERIFIED.value:
        raise AppHTTPException(
            status_code=409,
            error_code="ALREADY_VERIFIED",
            message="Ownership verification has already been completed for this match.",
        )

    match_obj = db.get(Match, match_id)
    if match_obj is not None:
        _ensure_match_eligible_for_verification(
            db, match_obj, db.get(Item, match_obj.lost_item_id)
        )
    if match_obj is not None and match_obj.status == MatchStatus.VERIFIED.value:
        raise AppHTTPException(
            status_code=409,
            error_code="ALREADY_VERIFIED",
            message="Ownership verification has already been completed for this match.",
        )
    if match_obj is not None and match_obj.status in {
        MatchStatus.MANUAL_APPROVED.value,
        MatchStatus.MANUAL_REJECTED.value,
    }:
        raise AppHTTPException(
            status_code=409,
            error_code="ADMIN_REVIEW_ALREADY_RECORDED",
            message="An administrator manual review decision has already been recorded for this match.",
        )

    if ver.status == VerificationStatus.LOCKED.value:
        raise AppHTTPException(
            status_code=409,
            error_code="LEGACY_SESSION_LOCKED",
            message=(
                "This previous session is locked. Start a fresh private verification session "
                "using the safe recovery option."
            ),
            details={"verification_status": ver.status},
        )

    pair_key = f"verify_pair:{current_user.id}:{match_id}"
    rate_limiter.check_cooldown(pair_key)
    rate_limiter.check(
        key=pair_key,
        max_requests=settings.rate_limit_verify_max_requests,
        window_seconds=settings.rate_limit_verify_window_seconds,
    )

    _rehydrate_agent_session(ai_service, ver)
    out = ai_service.verify_ownership_answers(
        OwnershipVerifyInput(
            session_id=ver.session_id,
            submitted_answers=request.submitted_answers,
        )
    )

    ver.attempts = out.attempts_used
    ver.status = out.verification_status.value
    cooldown_secs = 0
    if out.verification_status == VerificationStatus.VERIFIED:
        rate_limiter.clear_failures(pair_key)
        ver.verified_at = datetime.now(timezone.utc)
        match = db.get(Match, match_id)
        if match is not None:
            match.status = MatchStatus.VERIFIED.value
            db.add(match)
            lost_item = db.get(Item, match.lost_item_id)
            if lost_item is not None:
                lost_item.status = ItemStatus.MATCHED.value
                db.add(lost_item)
                notification_service.create_agent_formatted_notification(
                    db=db,
                    ai_service=ai_service,
                    user_id=current_user.id,
                    user_name=current_user.full_name,
                    agent_notification_type=NotificationType.VERIFICATION_UPDATE,
                    db_notification_type="verification_completed",
                    lost_item_id=lost_item.id,
                    found_item_id=match.found_item_id,
                    match_id=match.id,
                    verification_status=VerificationStatus.VERIFIED,
                )
            found_item = db.get(Item, match.found_item_id)
            if found_item is not None and found_item.owner_id != current_user.id:
                notification_service.create_notification(
                    db=db,
                    user_id=found_item.owner_id,
                    title="Matched Item Ownership Verified",
                    message=(
                        f"Owner verification succeeded for Match #{match.id} "
                        f"(Found Report #{found_item.id}). Coordinate handover safely at a Recovery Point."
                    ),
                    notification_type="verification_completed",
                    related_item_id=found_item.id,
                    related_match_id=match.id,
                )
    elif out.status == ProcessingStatus.SUCCESS and out.verification_status == VerificationStatus.FAILED:
        cooldown_secs = rate_limiter.record_failure(
            key=pair_key,
            cooldown_after=settings.verification_cooldown_after_failures,
            cooldown_seconds=settings.verification_cooldown_seconds,
        )

    db.add(ver)
    db.commit()
    db.refresh(ver)

    if out.status == ProcessingStatus.FAILED and out.error is not None:
        raise AppHTTPException(
            status_code=400,
            error_code=out.error.error_code,
            message=out.error.error_message,
            details={"verification_status": ver.status},
        )

    msg = out.message
    if cooldown_secs > 0:
        msg = (
            f"Answer did not match. Please wait {cooldown_secs} seconds before trying again."
        )

    return _to_verification_response(
        ver,
        include_questions=True,
        message=msg,
        cooldown_seconds=cooldown_secs,
    )


def get_verification_status(
    db: Session, match_id: int, current_user: User
) -> VerificationResponse:
    match = db.get(Match, match_id)
    if match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )

    lost_item = db.get(Item, match.lost_item_id)
    found_item = db.get(Item, match.found_item_id)
    allowed_ids = {
        uid
        for uid in (
            lost_item.owner_id if lost_item else None,
            found_item.owner_id if found_item else None,
        )
        if uid is not None
    }
    if current_user.id not in allowed_ids and current_user.role != "admin":
        raise AppHTTPException(
            status_code=403,
            error_code="PERMISSION_DENIED",
            message="You are not authorized to view verification status for this match.",
        )

    ver = db.scalar(
        select(Verification)
        .where(Verification.match_id == match_id)
        .order_by(desc(Verification.id))
    )
    if ver is None:
        raise AppHTTPException(
            status_code=404,
            error_code="VERIFICATION_NOT_FOUND",
            message="No ownership verification challenge found for this match.",
        )

    if match.status == MatchStatus.VERIFIED.value:
        raise AppHTTPException(
            status_code=409,
            error_code="ALREADY_VERIFIED",
            message="Ownership verification has already been completed for this match.",
        )
    if match.status in {MatchStatus.MANUAL_APPROVED.value, MatchStatus.MANUAL_REJECTED.value}:
        raise AppHTTPException(
            status_code=409,
            error_code="ADMIN_REVIEW_ALREADY_RECORDED",
            message="An administrator manual review decision has already been recorded for this match.",
        )

    now = datetime.now(timezone.utc)
    if ver.status == VerificationStatus.PENDING.value and now >= _ensure_utc(ver.expires_at):
        ver.status = VerificationStatus.EXPIRED.value
        db.add(ver)
        db.commit()
        db.refresh(ver)

    # Finder and admin never receive plaintext/hashed answers; finder only sees status/attempts/expiry
    include_questions = current_user.id == ver.owner_id
    return _to_verification_response(
        ver,
        include_questions=include_questions,
        message=f"Verification status is '{ver.status}'.",
    )


def list_locked_verifications_for_admin(
    db: Session,
    page: int = 1,
    page_size: int = 20,
) -> PaginatedResponse[AdminLockedVerificationItem]:
    """List locked verification sessions for admin review without exposing private questions or hashes."""
    total = int(
        db.scalar(
            select(func.count(Verification.id)).where(
                Verification.status == VerificationStatus.LOCKED.value
            )
        )
        or 0
    )
    offset = (page - 1) * page_size
    locked_rows = db.scalars(
        select(Verification)
        .where(Verification.status == VerificationStatus.LOCKED.value)
        .order_by(desc(Verification.created_at), desc(Verification.id))
        .offset(offset)
        .limit(page_size)
    ).all()

    items: List[AdminLockedVerificationItem] = []
    for ver in locked_rows:
        match = db.get(Match, ver.match_id)
        if match is None:
            continue
        lost_item = db.get(Item, match.lost_item_id)
        found_item = db.get(Item, match.found_item_id)
        if lost_item is None or found_item is None:
            continue
        owner = db.get(User, lost_item.owner_id)
        finder = db.get(User, found_item.owner_id)
        review = db.scalar(
            select(VerificationAdminReview)
            .where(VerificationAdminReview.verification_id == ver.id)
            .order_by(desc(VerificationAdminReview.id))
        )
        items.append(
            AdminLockedVerificationItem(
                verification_id=ver.id,
                session_id=ver.session_id,
                match_id=match.id,
                match_status=match.status,
                overall_score=match.overall_score,
                verification_status=ver.status,
                attempts=ver.attempts,
                max_attempts=ver.max_attempts,
                created_at=_ensure_utc(ver.created_at),
                expires_at=_ensure_utc(ver.expires_at),
                lost_item_id=lost_item.id,
                lost_item_name=lost_item.item_name,
                lost_item_category=lost_item.category,
                lost_item_color=lost_item.color,
                lost_item_location=lost_item.location,
                owner_id=lost_item.owner_id,
                owner_name=owner.full_name if owner else f"User #{lost_item.owner_id}",
                found_item_id=found_item.id,
                found_item_name=found_item.item_name,
                found_item_category=found_item.category,
                found_item_color=found_item.color,
                found_item_location=found_item.location,
                finder_id=found_item.owner_id,
                finder_name=finder.full_name if finder else f"User #{found_item.owner_id}",
                is_cryptographically_verified=match.status == MatchStatus.VERIFIED.value,
                admin_review=_to_admin_review_public(review),
            )
        )

    return PaginatedResponse[AdminLockedVerificationItem](
        items=items,
        meta=build_pagination_meta(page=page, page_size=page_size, total_items=total),
    )


def record_locked_verification_review(
    db: Session,
    match_id: int,
    admin_user: User,
    request: AdminLockedVerificationReviewRequest,
) -> AdminLockedVerificationReviewResponse:
    """Record an immutable admin review decision for a locked verification without unlocking/deleting history."""
    if admin_user.role != "admin":
        raise AppHTTPException(
            status_code=403,
            error_code="ADMIN_REQUIRED",
            message="Administrator privileges required.",
        )

    match = db.get(Match, match_id)
    if match is None:
        raise AppHTTPException(
            status_code=404,
            error_code="MATCH_NOT_FOUND",
            message="Match record not found.",
        )

    if match.status == MatchStatus.VERIFIED.value:
        raise AppHTTPException(
            status_code=409,
            error_code="ALREADY_VERIFIED",
            message="This match is already cryptographically verified.",
        )

    ver = db.scalar(
        select(Verification)
        .where(
            Verification.match_id == match_id,
            Verification.status == VerificationStatus.LOCKED.value,
        )
        .order_by(desc(Verification.id))
    )
    if ver is None:
        raise AppHTTPException(
            status_code=409,
            error_code="VERIFICATION_NOT_LOCKED",
            message="No locked verification session exists for this match.",
        )

    existing_review = db.scalar(
        select(VerificationAdminReview).where(
            VerificationAdminReview.verification_id == ver.id
        )
    )
    if existing_review is not None:
        raise AppHTTPException(
            status_code=409,
            error_code="ADMIN_REVIEW_ALREADY_RECORDED",
            message="A manual administrator review decision has already been recorded for this locked session.",
        )

    previous_match_status = match.status
    new_match_status = (
        MatchStatus.MANUAL_APPROVED.value
        if request.decision == AdminReviewDecision.MANUAL_APPROVED
        else MatchStatus.MANUAL_REJECTED.value
    )

    review = VerificationAdminReview(
        verification_id=ver.id,
        match_id=match.id,
        admin_id=admin_user.id,
        decision=request.decision.value,
        reason=request.reason.strip(),
        previous_match_status=previous_match_status,
        new_match_status=new_match_status,
    )
    match.status = new_match_status
    # Preserve ver.status == "locked", ver.attempts, ver.verified_at == None, and ver.hashed_answer untouched.
    db.add(review)
    db.add(match)
    db.commit()
    db.refresh(review)

    _audit_logger.disabled = False
    _audit_logger.info(
        "admin_locked_verification_review admin_id=%s match_id=%s verification_id=%s session_id=%s decision=%s previous_match_status=%s new_match_status=%s cryptographic_verified=False",
        admin_user.id,
        match.id,
        ver.id,
        ver.session_id,
        review.decision,
        previous_match_status,
        new_match_status,
    )

    lost_item = db.get(Item, match.lost_item_id)
    found_item = db.get(Item, match.found_item_id)

    if lost_item is not None:
        if request.decision == AdminReviewDecision.MANUAL_APPROVED:
            notification_service.create_notification(
                db=db,
                user_id=lost_item.owner_id,
                title=f"Manual Admin Review Approved — Match #{match.id}",
                message=(
                    f"An administrator manually approved Match #{match.id} for supervised recovery "
                    f"review after verification session {ver.session_id} locked. "
                    "Note: this is a manual administrative decision, not cryptographic ownership verification."
                ),
                notification_type="admin_review_approved",
                related_item_id=lost_item.id,
                related_match_id=match.id,
            )
        else:
            notification_service.create_notification(
                db=db,
                user_id=lost_item.owner_id,
                title=f"Manual Admin Review Rejected — Match #{match.id}",
                message=(
                    f"An administrator manually rejected Match #{match.id} after verification "
                    f"session {ver.session_id} locked. The session remains locked in audit history."
                ),
                notification_type="admin_review_rejected",
                related_item_id=lost_item.id,
                related_match_id=match.id,
            )

    if found_item is not None and found_item.owner_id != (lost_item.owner_id if lost_item else -1):
        if request.decision == AdminReviewDecision.MANUAL_APPROVED:
            notification_service.create_notification(
                db=db,
                user_id=found_item.owner_id,
                title=f"Match #{match.id} Manual Review Approved",
                message=(
                    f"An administrator manually approved Match #{match.id} (Found Report #{found_item.id}) "
                    "for supervised recovery coordination (not cryptographically verified)."
                ),
                notification_type="admin_review_approved",
                related_item_id=found_item.id,
                related_match_id=match.id,
            )
        else:
            notification_service.create_notification(
                db=db,
                user_id=found_item.owner_id,
                title=f"Match #{match.id} Manual Review Rejected",
                message=(
                    f"An administrator manually rejected Match #{match.id} (Found Report #{found_item.id}) "
                    "during locked-session review."
                ),
                notification_type="admin_review_rejected",
                related_item_id=found_item.id,
                related_match_id=match.id,
            )

    msg = (
        f"Manual review '{review.decision}' recorded for locked session {ver.session_id}. "
        "Cryptographic verification history preserved (match is NOT marked cryptographically verified)."
    )
    return AdminLockedVerificationReviewResponse(
        review_id=review.id,
        verification_id=ver.id,
        match_id=match.id,
        session_id=ver.session_id,
        decision=AdminReviewDecision(review.decision),
        reason=review.reason,
        previous_match_status=review.previous_match_status,
        new_match_status=review.new_match_status,
        verification_status=ver.status,
        is_cryptographically_verified=False,
        admin_id=admin_user.id,
        admin_name=admin_user.full_name,
        reviewed_at=_ensure_utc(review.created_at),
        audit_logged=True,
        message=msg,
    )
