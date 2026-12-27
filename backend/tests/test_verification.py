"""Ownership verification API tests (hashing, expiry, attempt limits, privacy)."""

import io
import json
import logging
from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient

from app.models.match import Match
from app.models.verification import Verification, VerificationAdminReview
from app.utils.rate_limit import rate_limiter
from backend.tests.conftest import make_png_bytes, register_and_login


def _create_match_pair(client: TestClient, email_suffix: str = ""):
    owner_h, _ = register_and_login(client, "Rahul", f"rahul_v{email_suffix}@example.com")
    finder_h, _ = register_and_login(client, "Priya", f"priya_v{email_suffix}@example.com")
    img_a = make_png_bytes((20, 20, 25), accent_rgb=(210, 30, 30))
    img_b = make_png_bytes((28, 28, 35), accent_rgb=(195, 35, 35))

    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag with red keychain",
            "color": "black",
            "private_features": json.dumps(
                [
                    {
                        "feature_id": "pf_keychain",
                        "question": "What keychain is attached to the bag?",
                        "answer": "Red keychain",
                    }
                ]
            ),
            "location": "Bus Stop A",
        },
        files={"image": ("a.png", img_a, "image/png")},
    ).json()

    client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Dark Backpack",
            "category": "bag",
            "description": "Dark backpack found at bus stop",
            "color": "dark",
            "location": "Bus Stop B",
        },
        files={"image": ("b.png", img_b, "image/png")},
    )

    search = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h).json()
    match_id = search["matches"][0]["match_id"]
    return owner_h, finder_h, match_id


def test_verification_success_and_finder_privacy(client: TestClient, db_session) -> None:
    owner_h, finder_h, match_id = _create_match_pair(client)

    # Finder cannot start verification
    assert (
        client.post(
            f"/api/v1/verification/{match_id}/start", headers=finder_h, json={}
        ).status_code
        == 403
    )

    # Owner starts verification
    started = client.post(
        f"/api/v1/verification/{match_id}/start",
        headers=owner_h,
        json={"max_attempts": 3, "ttl_minutes": 30},
    )
    assert started.status_code == 200, started.text
    s_data = started.json()
    assert s_data["status"] == "pending"
    assert len(s_data["questions"]) == 1
    assert "Red keychain" not in json.dumps(s_data)
    assert "hashed_answer" not in s_data

    # Finder checking status does NOT see private questions or answers
    finder_status = client.get(
        f"/api/v1/verification/{match_id}/status", headers=finder_h
    )
    assert finder_status.status_code == 200
    assert finder_status.json()["questions"] == []

    # Finder cannot answer
    assert (
        client.post(
            f"/api/v1/verification/{match_id}/answer",
            headers=finder_h,
            json={"submitted_answers": {"pf_keychain": "Red keychain"}},
        ).status_code
        == 403
    )

    # Owner submits correct answer
    ans = client.post(
        f"/api/v1/verification/{match_id}/answer",
        headers=owner_h,
        json={"submitted_answers": {"pf_keychain": "red keychain"}},
    )
    assert ans.status_code == 200, ans.text
    assert ans.json()["status"] == "verified"
    assert "not absolute proof" in ans.json()["disclaimer"].lower()


def test_verification_retries_cooldown_and_expiry(
    client: TestClient, db_session, test_settings
) -> None:
    test_settings.rate_limit_verify_max_requests = 20
    test_settings.verification_cooldown_after_failures = 5
    test_settings.verification_cooldown_seconds = 15
    rate_limiter.reset()

    owner_h, _, match_id = _create_match_pair(client)

    started = client.post(
        f"/api/v1/verification/{match_id}/start",
        headers=owner_h,
        json={"ttl_minutes": 30},
    )
    assert started.status_code == 200
    assert started.json()["attempts_remaining"] is None
    assert started.json()["can_retry"] is True

    # 4 consecutive wrong answers must remain retryable (never permanently locked at 3 attempts)
    for idx in range(1, 5):
        wrong = client.post(
            f"/api/v1/verification/{match_id}/answer",
            headers=owner_h,
            json={"submitted_answers": {"pf_keychain": f"wrong guess {idx}"}},
        )
        assert wrong.status_code == 200
        assert wrong.json()["status"] == "failed"
        assert wrong.json()["can_retry"] is True
        assert wrong.json()["attempts_remaining"] is None

    # 5th consecutive wrong answer starts a temporary brute-force cooldown (still not permanently locked)
    fifth = client.post(
        f"/api/v1/verification/{match_id}/answer",
        headers=owner_h,
        json={"submitted_answers": {"pf_keychain": "wrong guess 5"}},
    )
    assert fifth.status_code == 200
    assert fifth.json()["status"] == "failed"
    assert fifth.json()["cooldown_seconds"] == 15

    # Immediate attempt during cooldown returns 429 VERIFICATION_COOLDOWN with Retry-After
    during_cooldown = client.post(
        f"/api/v1/verification/{match_id}/answer",
        headers=owner_h,
        json={"submitted_answers": {"pf_keychain": "red keychain"}},
    )
    assert during_cooldown.status_code == 429
    assert during_cooldown.json()["error"]["code"] == "VERIFICATION_COOLDOWN"

    # Once cooldown expires, owner can still retry and succeed with correct answer
    rate_limiter.reset()
    recovered = client.post(
        f"/api/v1/verification/{match_id}/answer",
        headers=owner_h,
        json={"submitted_answers": {"pf_keychain": "red keychain"}},
    )
    assert recovered.status_code == 200
    assert recovered.json()["status"] == "verified"

    # Session expiry still applies when TTL passes on a second match
    owner2_h, _, match2_id = _create_match_pair(client, email_suffix="_exp")
    started2 = client.post(
        f"/api/v1/verification/{match2_id}/start",
        headers=owner2_h,
        json={"ttl_minutes": 10},
    )
    assert started2.status_code == 200
    ver_row = db_session.get(Verification, started2.json()["id"])
    ver_row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db_session.commit()

    expired = client.post(
        f"/api/v1/verification/{match2_id}/answer",
        headers=owner2_h,
        json={"submitted_answers": {"pf_keychain": "red keychain"}},
    )
    assert expired.status_code == 400
    assert expired.json()["error"]["code"] == "VERIFICATION_EXPIRED"


def test_verification_rate_limit(client: TestClient, test_settings) -> None:
    owner_h, _, match_id = _create_match_pair(client)
    client.post(f"/api/v1/verification/{match_id}/start", headers=owner_h, json={})

    test_settings.rate_limit_verify_max_requests = 2
    rate_limiter.reset()

    for _ in range(2):
        r = client.post(
            f"/api/v1/verification/{match_id}/answer",
            headers=owner_h,
            json={"submitted_answers": {"pf_keychain": "wrong"}},
        )
        assert r.status_code == 200

    blocked = client.post(
        f"/api/v1/verification/{match_id}/answer",
        headers=owner_h,
        json={"submitted_answers": {"pf_keychain": "wrong"}},
    )
    assert blocked.status_code == 429


def test_custom_challenge_setup_duplicate_prevention_and_privacy_isolation(
    client: TestClient, db_session
) -> None:
    """Test setup when no challenge exists on Lost Item, answer normalization,
    duplicate active session guard, cross-user isolation, and finder privacy."""
    owner_h, owner_u = register_and_login(client, "Setup Owner", "setup_owner@example.com")
    finder_h, _ = register_and_login(client, "Setup Finder", "setup_finder@example.com")
    stranger_h, _ = register_and_login(client, "Stranger", "setup_stranger@example.com")

    img_a = make_png_bytes((20, 20, 25), accent_rgb=(210, 30, 30))
    img_b = make_png_bytes((25, 25, 30), accent_rgb=(200, 35, 35))

    # 1. Owner reports lost bag WITHOUT configuring private features at report time
    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Bag",
            "category": "bag",
            "description": "Black laptop bag lost near bus stop",
            "color": "black",
        },
        files={"image": ("bag_a.png", img_a, "image/png")},
    ).json()
    assert lost["has_private_verification"] is False

    # 2. Finder reports matching bag -> automatic match created
    client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Black Backpack",
            "category": "bag",
            "description": "Black backpack found near bus stop",
            "color": "black",
        },
        files={"image": ("bag_b.png", img_b, "image/png")},
    )
    matches = client.get("/api/v1/matching/my-matches", headers=owner_h).json()["lost_matches"]
    assert len(matches) == 1
    match_id = matches[0]["match_id"]

    # 3. Context before setup shows "not_configured" for owner, neutral pending for finder, 403 for stranger
    ctx_owner = client.get(f"/api/v1/verification/{match_id}/context", headers=owner_h)
    assert ctx_owner.status_code == 200
    assert ctx_owner.json()["verification_status"] == "not_configured"
    assert ctx_owner.json()["has_challenge_configured"] is False

    ctx_finder = client.get(f"/api/v1/verification/{match_id}/context", headers=finder_h)
    assert ctx_finder.status_code == 200
    assert ctx_finder.json()["is_owner"] is False
    assert ctx_finder.json()["is_finder"] is True
    assert ctx_finder.json()["configured_question"] is None
    assert "Ownership verification pending" in ctx_finder.json()["finder_status_message"]

    assert (
        client.get(f"/api/v1/verification/{match_id}/context", headers=stranger_h).status_code
        == 403
    )

    # 4. Finder or stranger CANNOT set up or overwrite owner's challenge -> 403
    assert (
        client.post(
            f"/api/v1/verification/{match_id}/setup",
            headers=finder_h,
            json={
                "question": "Fake finder question?",
                "answer": "fake",
                "confirm_answer": "fake",
            },
        ).status_code
        == 403
    )

    # 5. Mismatched confirm_answer rejected with 422
    mismatch = client.post(
        f"/api/v1/verification/{match_id}/setup",
        headers=owner_h,
        json={
            "question": "What notebook sticker is inside the front pocket?",
            "answer": "Blue Sticker!",
            "confirm_answer": "Red Sticker",
        },
    )
    assert mismatch.status_code == 422

    # 6. Owner sets up challenge -> hashed onto Lost Item & verification starts immediately
    rate_limiter.reset()
    setup_ok = client.post(
        f"/api/v1/verification/{match_id}/setup",
        headers=owner_h,
        json={
            "question": "What sticker is inside the front pocket?",
            "answer": "Blue Campus Sticker!",
            "confirm_answer": "Blue Campus Sticker!",
        },
    )
    assert setup_ok.status_code == 200, setup_ok.text
    s_data = setup_ok.json()
    assert s_data["status"] == "pending"
    assert s_data["questions"][0]["question_id"] == "pf_primary"
    assert "Blue Campus Sticker" not in setup_ok.text

    # Confirm challenge is now permanently linked to Lost Item and cannot be replaced
    updated_item = client.get(f"/api/v1/items/{lost['id']}", headers=owner_h).json()
    assert updated_item["has_private_verification"] is True
    assert (
        client.post(
            f"/api/v1/verification/{match_id}/setup",
            headers=owner_h,
            json={
                "question": "Try replace?",
                "answer": "other",
                "confirm_answer": "other",
            },
        ).status_code
        == 409
    )

    # 7. Duplicate active session prevented on POST /start while pending
    dup_start = client.post(f"/api/v1/verification/{match_id}/start", headers=owner_h, json={})
    assert dup_start.status_code == 409
    assert dup_start.json()["error"]["code"] == "VERIFICATION_ALREADY_ACTIVE"

    # 8. Incorrect answer fails cleanly and stays retryable (no 3-attempt limit)
    wrong = client.post(
        f"/api/v1/verification/{match_id}/answer",
        headers=owner_h,
        json={"submitted_answers": {"pf_primary": "wrong answer"}},
    )
    assert wrong.status_code == 200
    assert wrong.json()["status"] == "failed"
    assert wrong.json()["attempts_remaining"] is None
    assert wrong.json()["can_retry"] is True

    # 9. Correct answer with differing case/punctuation normalizes & verifies
    correct = client.post(
        f"/api/v1/verification/{match_id}/answer",
        headers=owner_h,
        json={"submitted_answers": {"pf_primary": "  blue campus sticker  "}},
    )
    assert correct.status_code == 200
    assert correct.json()["status"] == "verified"

    # 10. Verified match cannot be re-verified or restarted unnecessarily
    assert (
        client.post(
            f"/api/v1/verification/{match_id}/answer",
            headers=owner_h,
            json={"submitted_answers": {"pf_primary": "blue campus sticker"}},
        ).status_code
        == 409
    )
    assert (
        client.post(
            f"/api/v1/verification/{match_id}/start", headers=owner_h, json={}
        ).status_code
        == 409
    )

    # 11. Finder context after verification shows neutral completion message, never secrets
    ctx_finder_done = client.get(f"/api/v1/verification/{match_id}/context", headers=finder_h)
    assert ctx_finder_done.status_code == 200
    assert ctx_finder_done.json()["verification_status"] == "verified"
    assert "Ownership verification completed" in ctx_finder_done.json()["finder_status_message"]
    assert "Blue Campus Sticker" not in ctx_finder_done.text
    assert owner_u["email"] not in ctx_finder_done.text


def test_admin_review_for_locked_verification_preserves_history_and_secrets(
    client: TestClient, db_session, admin_user
) -> None:
    owner_h, finder_h, match_id = _create_match_pair(client)
    admin_login = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()
    admin_h = {"Authorization": f"Bearer {admin_login['access_token']}"}

    # Start verification, then simulate a legacy 3-attempt locked session in DB
    started = client.post(
        f"/api/v1/verification/{match_id}/start",
        headers=owner_h,
        json={},
    )
    assert started.status_code == 200
    ver_id = started.json()["id"]
    session_id = started.json()["session_id"]

    # Non-locked match cannot be reviewed by admin
    assert (
        client.post(
            f"/api/v1/admin/verifications/{match_id}/review",
            headers=admin_h,
            json={
                "decision": "manual_approved",
                "reason": "Attempted before session locked.",
            },
        ).status_code
        == 409
    )

    locked_row = db_session.get(Verification, ver_id)
    assert locked_row is not None
    locked_row.attempts = 3
    locked_row.max_attempts = 3
    locked_row.status = "locked"
    db_session.commit()
    db_session.refresh(locked_row)
    original_hash_snapshot = locked_row.hashed_answer
    original_question_snapshot = locked_row.verification_question

    # Non-admin users (owner and finder) cannot access locked review endpoints
    assert client.get("/api/v1/admin/verifications/locked", headers=owner_h).status_code == 403
    assert client.get("/api/v1/admin/verifications/locked", headers=finder_h).status_code == 403
    assert (
        client.post(
            f"/api/v1/admin/verifications/{match_id}/review",
            headers=owner_h,
            json={
                "decision": "manual_approved",
                "reason": "Owner trying to self-approve locked verification.",
            },
        ).status_code
        == 403
    )

    # Admin lists locked sessions; must NOT expose private challenge question, answer, salt, or PBKDF2 hash
    listed = client.get("/api/v1/admin/verifications/locked", headers=admin_h)
    assert listed.status_code == 200
    items = listed.json()["items"]
    assert len(items) == 1
    row_json = items[0]
    assert row_json["verification_id"] == ver_id
    assert row_json["session_id"] == session_id
    assert row_json["match_id"] == match_id
    assert row_json["verification_status"] == "locked"
    assert row_json["attempts"] == 3
    assert row_json["max_attempts"] == 3
    assert row_json["is_cryptographically_verified"] is False
    assert row_json["admin_review"] is None
    listed_text = listed.text.lower()
    assert "red keychain" not in listed_text
    assert "hashed_answer" not in listed_text
    assert "salt_hex" not in listed_text
    assert "answer_hash_hex" not in listed_text
    assert "what is attached to the bag" not in listed_text

    # Blank or too-short reason rejected
    assert (
        client.post(
            f"/api/v1/admin/verifications/{match_id}/review",
            headers=admin_h,
            json={"decision": "manual_approved", "reason": "short"},
        ).status_code
        == 422
    )

    # Admin records manual approval with reason -> audit logged & history preserved
    audit_logger = logging.getLogger("findit.backend.verification.audit")
    audit_buf = io.StringIO()
    mem_handler = logging.StreamHandler(audit_buf)
    mem_handler.setLevel(logging.INFO)
    audit_logger.addHandler(mem_handler)
    try:
        reviewed = client.post(
            f"/api/v1/admin/verifications/{match_id}/review",
            headers=admin_h,
            json={
                "decision": "manual_approved",
                "reason": "Verified owner ID in person at security desk for supervised handover.",
            },
        )
    finally:
        audit_logger.removeHandler(mem_handler)
    audit_log_text = audit_buf.getvalue()
    assert reviewed.status_code == 200
    rev_body = reviewed.json()
    assert rev_body["verification_id"] == ver_id
    assert rev_body["match_id"] == match_id
    assert rev_body["decision"] == "manual_approved"
    assert rev_body["new_match_status"] == "manual_approved"
    assert rev_body["verification_status"] == "locked"
    assert rev_body["is_cryptographically_verified"] is False
    assert rev_body["audit_logged"] is True
    assert "admin_locked_verification_review" in audit_log_text
    assert "red keychain" not in audit_log_text.lower()

    # Duplicate manual review decision prevented and history preserved intact
    dup_review = client.post(
        f"/api/v1/admin/verifications/{match_id}/review",
        headers=admin_h,
        json={
            "decision": "manual_rejected",
            "reason": "Duplicate decision should be blocked.",
        },
    )
    assert dup_review.status_code == 409
    assert dup_review.json()["error"]["code"] == "ADMIN_REVIEW_ALREADY_RECORDED"

    # Existing Verification history must NOT be reset, deleted, or marked cryptographically verified
    db_session.expire_all()
    ver_after = db_session.get(Verification, ver_id)
    match_after = db_session.get(Match, match_id)
    audit_rows = db_session.query(VerificationAdminReview).all()
    assert ver_after is not None
    assert ver_after.status == "locked"
    assert ver_after.attempts == 3
    assert ver_after.verified_at is None
    assert ver_after.hashed_answer == original_hash_snapshot
    assert ver_after.verification_question == original_question_snapshot
    assert match_after is not None
    assert match_after.status == "manual_approved"
    assert match_after.status != "verified"
    assert len(audit_rows) == 1

    # Admin dashboard keeps cryptographic verified_recoveries == 0 while counting locked/manual reviews
    dash = client.get("/api/v1/admin/dashboard", headers=admin_h).json()
    assert dash["verified_recoveries"] == 0
    assert dash["locked_verifications"] == 1
    assert dash["manual_review_decisions"] == 1

    # Owner cannot reset/restart after manual review decision is recorded
    assert (
        client.post(
            f"/api/v1/verification/{match_id}/start", headers=owner_h, json={}
        ).status_code
        == 409
    )

    # Owner & Finder contexts show distinct manual approval status without leaking secrets
    ctx_owner = client.get(f"/api/v1/verification/{match_id}/context", headers=owner_h).json()
    assert ctx_owner["verification_status"] == "locked"
    assert ctx_owner["admin_review"]["decision"] == "manual_approved"
    assert ctx_owner["admin_review"]["is_cryptographically_verified"] is False

    ctx_finder = client.get(f"/api/v1/verification/{match_id}/context", headers=finder_h)
    assert ctx_finder.status_code == 200
    f_json = ctx_finder.json()
    assert f_json["verification_status"] == "locked"
    assert "not cryptographically verified" in f_json["finder_status_message"].lower()
    assert f_json["admin_review"]["decision"] == "manual_approved"
    assert f_json["admin_review"]["is_cryptographically_verified"] is False
    assert "red keychain" not in ctx_finder.text.lower()
    assert "what is attached to the bag" not in ctx_finder.text.lower()

    # Manual rejection on a second legacy locked match marks match manual_rejected and hides from active my-matches
    owner2_h, finder2_h, match2_id = _create_match_pair(client, email_suffix="_2")
    st2 = client.post(f"/api/v1/verification/{match2_id}/start", headers=owner2_h, json={})
    v2 = db_session.get(Verification, st2.json()["id"])
    v2.status = "locked"
    v2.attempts = 3
    v2.max_attempts = 3
    db_session.commit()
    rej = client.post(
        f"/api/v1/admin/verifications/{match2_id}/review",
        headers=admin_h,
        json={
            "decision": "manual_rejected",
            "reason": "Claimant details contradicted physical inspection at desk.",
        },
    )
    assert rej.status_code == 200
    assert rej.json()["new_match_status"] == "manual_rejected"
    assert rej.json()["is_cryptographically_verified"] is False
    my_m2 = client.get("/api/v1/matching/my-matches", headers=owner2_h).json()
    assert match2_id not in [m["match_id"] for m in my_m2["lost_matches"]]
    finder_m2 = client.get("/api/v1/matching/my-matches", headers=finder2_h).json()
    assert match2_id not in [m["match_id"] for m in finder_m2["found_matches"]]


def test_legacy_locked_session_safe_recovery_preserves_history(
    client: TestClient, db_session
) -> None:
    """Owners with a legacy locked session (like Match #20) can start a fresh PBKDF2 session without deleting history."""
    owner_h, _ = register_and_login(client, "OwnerL", "owner_leg@example.com")
    finder_h, _ = register_and_login(client, "FinderL", "finder_leg@example.com")
    img_a = make_png_bytes((20, 20, 25), accent_rgb=(210, 30, 30))
    img_b = make_png_bytes((28, 28, 35), accent_rgb=(195, 35, 35))

    # Report without pre-configured private_features (same state as Match #20 Item #12)
    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Bag",
            "category": "bag",
            "description": "Black laptop bag",
            "color": "black",
        },
        files={"image": ("a.png", img_a, "image/png")},
    ).json()
    client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Found Black Bag",
            "category": "bag",
            "description": "Black bag found at bus stand",
            "color": "black",
        },
        files={"image": ("b.png", img_b, "image/png")},
    )
    match_id = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h).json()[
        "matches"
    ][0]["match_id"]

    # Insert legacy locked verification session directly
    setup_start = client.post(
        f"/api/v1/verification/{match_id}/setup",
        headers=owner_h,
        json={
            "question": "Old question",
            "answer": "old secret",
            "confirm_answer": "old secret",
        },
    ).json()
    legacy_ver = db_session.get(Verification, setup_start["id"])
    legacy_ver.status = "locked"
    legacy_ver.attempts = 3
    legacy_ver.max_attempts = 3
    from app.models.item import Item as ItemModel

    lost_db = db_session.get(ItemModel, lost["id"])
    lost_db.private_challenge_records = None  # Simulate unconfigured item like Item #12
    db_session.commit()

    ctx = client.get(f"/api/v1/verification/{match_id}/context", headers=owner_h).json()
    assert ctx["is_legacy_locked"] is True
    assert ctx["can_recover_locked_session"] is True

    # Finder cannot trigger recovery
    assert (
        client.post(
            f"/api/v1/verification/{match_id}/recover",
            headers=finder_h,
            json={
                "question": "Hijack?",
                "answer": "nope",
                "confirm_answer": "nope",
            },
        ).status_code
        == 403
    )

    # Owner starts a fresh challenge cleanly
    rec = client.post(
        f"/api/v1/verification/{match_id}/recover",
        headers=owner_h,
        json={
            "question": "What ribbon is tied inside the zipper pocket?",
            "answer": "Green Ribbon",
            "confirm_answer": "Green Ribbon",
        },
    )
    assert rec.status_code == 200, rec.text
    rec_json = rec.json()
    assert rec_json["status"] == "pending"
    assert rec_json["session_id"] != setup_start["session_id"]

    # Legacy locked row MUST stay preserved in DB and match NOT prematurely marked verified
    db_session.expire_all()
    legacy_after = db_session.get(Verification, setup_start["id"])
    match_after = db_session.get(Match, match_id)
    assert legacy_after is not None
    assert legacy_after.status == "locked"
    assert legacy_after.attempts == 3
    assert legacy_after.verified_at is None
    assert match_after.status != "verified"

    # Owner now completes the fresh PBKDF2 challenge
    verified = client.post(
        f"/api/v1/verification/{match_id}/answer",
        headers=owner_h,
        json={"submitted_answers": {"pf_primary": "green ribbon"}},
    )
    assert verified.status_code == 200
    assert verified.json()["status"] == "verified"
