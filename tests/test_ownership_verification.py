"""Tests for Agent 6: OwnershipVerificationAgent."""

from datetime import datetime, timedelta, timezone

from agents.config import VerificationConfig
from agents.ownership_verification_agent import OwnershipVerificationAgent
from core.schemas import ProcessingStatus, VerificationStatus


def _make_features():
    return [
        {
            "feature_id": "q1",
            "question": "What accessory is on your front zipper?",
            "answer": "Red keychain",
        },
        {
            "feature_id": "q2",
            "question": "Where is the small scratch located?",
            "answer": "Near left zipper",
        },
    ]


def test_correct_answers_verify_successfully() -> None:
    agent = OwnershipVerificationAgent(
        config=VerificationConfig(pbkdf2_iterations=1000)
    )
    challenge = agent.create_challenge(
        {
            "report_id": "LOST_1",
            "claimant_id": "user_rahul",
            "private_features": _make_features(),
        }
    )
    assert challenge.verification_status == VerificationStatus.PENDING
    assert len(challenge.questions) == 2

    res = agent.execute(
        {
            "session_id": challenge.session_id,
            "submitted_answers": {
                "q1": "  red keychain! ",
                "q2": "near left zipper",
            },
        }
    )
    assert res.status == ProcessingStatus.SUCCESS
    assert res.verification_status == VerificationStatus.VERIFIED
    assert res.matched_questions_count == 2
    assert "not absolute proof" in res.disclaimer.lower()


def test_incorrect_answer_allows_retry_and_enforces_cooldown_without_permanent_lock() -> None:
    clock = [datetime(2026, 10, 15, 9, 0, tzinfo=timezone.utc)]
    agent = OwnershipVerificationAgent(
        config=VerificationConfig(
            pbkdf2_iterations=1000,
            cooldown_after_failures=3,
            cooldown_seconds=15,
        ),
        now_fn=lambda: clock[0],
    )
    challenge = agent.create_challenge(
        {
            "report_id": "LOST_1",
            "claimant_id": "claimant_x",
            "private_features": _make_features(),
        }
    )

    # Normal incorrect answers stay retryable (no permanent 3-attempt lock)
    for guess in ("blue keychain", "green keychain", "yellow keychain"):
        attempt = agent.execute(
            {
                "session_id": challenge.session_id,
                "submitted_answers": {"q1": guess, "q2": "wrong"},
            }
        )
        assert attempt.status == ProcessingStatus.SUCCESS
        assert attempt.verification_status == VerificationStatus.FAILED
        assert attempt.can_retry is True

    # 3rd failure triggered a temporary 15s cooldown against automated brute-force
    blocked = agent.execute(
        {
            "session_id": challenge.session_id,
            "submitted_answers": {"q1": "red keychain", "q2": "near left zipper"},
        }
    )
    assert blocked.status == ProcessingStatus.FAILED
    assert blocked.error is not None
    assert blocked.error.error_code == "VERIFICATION_COOLDOWN"
    assert blocked.cooldown_seconds > 0

    # Once cooldown passes, owner can still verify with the correct answer
    clock[0] = clock[0] + timedelta(seconds=16)
    recovered = agent.execute(
        {
            "session_id": challenge.session_id,
            "submitted_answers": {"q1": "red keychain", "q2": "near left zipper"},
        }
    )
    assert recovered.status == ProcessingStatus.SUCCESS
    assert recovered.verification_status == VerificationStatus.VERIFIED
    assert recovered.can_retry is False


def test_expired_verification_session() -> None:
    clock = [datetime(2026, 10, 15, 9, 0, tzinfo=timezone.utc)]
    agent = OwnershipVerificationAgent(
        config=VerificationConfig(pbkdf2_iterations=1000),
        now_fn=lambda: clock[0],
    )
    challenge = agent.create_challenge(
        {
            "report_id": "LOST_1",
            "claimant_id": "claimant_y",
            "private_features": _make_features(),
            "ttl_minutes": 15,
        }
    )
    # Advance clock past expiry
    clock[0] = clock[0] + timedelta(minutes=16)

    res = agent.execute(
        {
            "session_id": challenge.session_id,
            "submitted_answers": {"q1": "red keychain", "q2": "near left zipper"},
        }
    )
    assert res.status == ProcessingStatus.FAILED
    assert res.verification_status == VerificationStatus.EXPIRED


def test_private_answers_are_never_exposed_or_stored_in_plaintext() -> None:
    agent = OwnershipVerificationAgent(
        config=VerificationConfig(pbkdf2_iterations=1000)
    )
    secret_answer = "UniqueStickerInsideLaptopSleeve99"
    challenge = agent.create_challenge(
        {
            "report_id": "LOST_SEC",
            "claimant_id": "user_sec",
            "private_features": [
                {"feature_id": "f1", "answer": secret_answer, "hint": "inside pocket"}
            ],
        }
    )
    challenge_json = challenge.model_dump_json()
    assert secret_answer not in challenge_json
    assert secret_answer.lower() not in challenge_json

    session = agent._sessions[challenge.session_id]
    stored_rec = session.questions[0]
    assert stored_rec.answer_hash_hex != secret_answer
    assert len(stored_rec.salt_hex) == 32

    # Submit wrong attempt and confirm audit log redacts submitted answers
    agent.execute(
        {
            "session_id": challenge.session_id,
            "submitted_answers": {"f1": "MyGuessSecret123"},
        }
    )
    assert session.audit_log[0]["submitted_answers"] == "[REDACTED]"
