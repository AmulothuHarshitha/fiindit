"""Phase 5 Security, Authorization, Privacy, and Production Config Audit tests."""

import json
from datetime import datetime, timezone
from fastapi.testclient import TestClient
import pytest

from app.config import Settings
from app.database import normalize_database_url
from app.models.verification import Verification
from app.utils.rate_limit import rate_limiter
from backend.tests.conftest import make_png_bytes, register_and_login


def test_production_config_guards_and_db_normalization() -> None:
    # Weak / placeholder JWT secrets must fail fast in production mode
    with pytest.raises(ValueError):
        Settings(
            app_env="production",
            jwt_secret_key="replace_with_a_secure_random_secret",
            cors_origins="https://findit.example.com",
        )

    with pytest.raises(ValueError):
        Settings(
            app_env="production",
            jwt_secret_key="short",
            cors_origins="https://findit.example.com",
        )

    # Wildcard CORS origin cannot pair with allow_credentials=True in production
    with pytest.raises(ValueError):
        Settings(
            app_env="production",
            jwt_secret_key="a" * 48,
            cors_origins="*",
            frontend_base_url="https://findit.example.com",
        )

    # Production rejects localhost, private LAN IP, and non-HTTPS QR base URLs
    for bad_origin in (
        "http://localhost:5173",
        "https://localhost:5173",
        "http://192.168.1.25:5173",
        "https://10.0.0.5:5173",
        "http://findit.example.com",
    ):
        with pytest.raises(ValueError):
            Settings(
                app_env="production",
                jwt_secret_key="b" * 48,
                cors_origins="https://findit.example.com",
                frontend_base_url=bad_origin,
            )

    # VITE_PUBLIC_APP_URL provides the deployed HTTPS origin when FRONTEND_BASE_URL is default
    prod = Settings(
        app_env="production",
        jwt_secret_key="b" * 48,
        cors_origins="https://findit.example.com/, http://localhost:5173/",
        vite_public_app_url="https://findit.example.com/",
    )
    assert prod.cors_origins == ["https://findit.example.com", "http://localhost:5173"]
    assert prod.frontend_base_url == "https://findit.example.com"

    # Cloud Postgres postgres:// scheme normalizes to postgresql://
    assert normalize_database_url("postgres://user:pass@host:5432/db").startswith(
        "postgresql://"
    )


def test_production_disables_swagger_redoc_and_openapi_schema(monkeypatch) -> None:
    from app.config import get_settings
    from app.main import create_app

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("JWT_SECRET_KEY", "x" * 48)
    monkeypatch.setenv("CORS_ORIGINS", "https://findit.example.com")
    monkeypatch.setenv("FRONTEND_BASE_URL", "https://findit.example.com")
    get_settings.cache_clear()
    try:
        prod_app = create_app()
        with TestClient(prod_app) as prod_client:
            assert prod_client.get("/docs").status_code == 404
            assert prod_client.get("/redoc").status_code == 404
            assert prod_client.get("/openapi.json").status_code == 404
    finally:
        get_settings.cache_clear()


def test_rate_limit_ignores_spoofed_x_forwarded_for_by_default(
    client: TestClient, test_settings: Settings
) -> None:
    rate_limiter.reset()
    test_settings.rate_limit_login_max_requests = 2
    test_settings.trust_proxy_headers = False

    # Rotating X-Forwarded-For must NOT bypass login rate limiting when trust_proxy_headers=False
    for idx in range(2):
        r = client.post(
            "/api/v1/auth/login",
            headers={"X-Forwarded-For": f"10.0.0.{idx + 1}"},
            json={"email": "nobody@example.com", "password": "WrongPassword1"},
        )
        assert r.status_code == 401

    blocked = client.post(
        "/api/v1/auth/login",
        headers={"X-Forwarded-For": "10.0.0.99"},
        json={"email": "nobody@example.com", "password": "WrongPassword1"},
    )
    assert blocked.status_code == 429


def test_cross_account_privacy_image_auth_and_finder_notification(
    client: TestClient,
) -> None:
    owner_h, owner_u = register_and_login(client, "Audit Owner", "audit_owner@example.com")
    finder_h, finder_u = register_and_login(client, "Audit Finder", "audit_finder@example.com")
    outsider_h, _ = register_and_login(client, "Audit Outsider", "audit_outsider@example.com")

    img_a = make_png_bytes((22, 24, 28), accent_rgb=(190, 155, 45))
    img_b = make_png_bytes((26, 28, 32), accent_rgb=(180, 150, 50))

    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag with red keychain.",
            "color": "black",
            "private_features": json.dumps(
                [
                    {
                        "feature_id": "pf_audit",
                        "question": "What inside pocket tag is hidden?",
                        "answer": "Blue Campus Sticker",
                    }
                ]
            ),
            "location": "Main Gate",
            "location_category": "College",
            "latitude": "17.44",
            "longitude": "78.35",
            "event_time": datetime(2026, 12, 25, 9, 0, tzinfo=timezone.utc).isoformat(),
        },
        files={"image": ("lost.png", img_a, "image/png")},
    ).json()

    found = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Dark Backpack",
            "category": "bag",
            "description": "Dark backpack found near bus stand.",
            "color": "black",
            "location": "Bus Stand",
            "location_category": "Bus",
            "location_description": "Finder home note DO NOT EXPOSE",
            "latitude": "17.44856",
            "longitude": "78.35609",
            "event_time": datetime(2026, 12, 25, 9, 25, tzinfo=timezone.utc).isoformat(),
        },
        files={"image": ("found.png", img_b, "image/png")},
    ).json()

    # 1. Image privacy: unauthenticated (401), finder/outsider (403) cannot fetch owner's image; owner can (200)
    assert client.get(f"/api/v1/items/{lost['id']}/image").status_code == 401
    assert client.get(f"/api/v1/items/{lost['id']}/image", headers=finder_h).status_code == 403
    assert client.get(f"/api/v1/items/{lost['id']}/image", headers=outsider_h).status_code == 403
    assert client.get(f"/api/v1/items/{found['id']}/image", headers=owner_h).status_code == 403
    assert client.get(f"/api/v1/items/{lost['id']}/image", headers=owner_h).status_code == 200

    # 2. Match created automatically; owner sees it without seeing finder's private location note or exact coords
    owner_matches = client.get("/api/v1/matching/my-matches", headers=owner_h).json()["lost_matches"]
    assert len(owner_matches) == 1
    match_id = owner_matches[0]["match_id"]
    match_detail = client.get(f"/api/v1/matching/matches/{match_id}", headers=owner_h)
    assert match_detail.status_code == 200
    assert "Finder home note DO NOT EXPOSE" not in match_detail.text
    assert match_detail.json()["location_context"]["found_location"]["approximate_latitude"] == 17.449

    # 3. Outsider cannot view match detail, verification, or run admin routes
    assert client.get(f"/api/v1/matching/matches/{match_id}", headers=outsider_h).status_code == 403
    assert client.get(f"/api/v1/verification/{match_id}/status", headers=outsider_h).status_code == 403
    assert client.get("/api/v1/admin/dashboard", headers=owner_h).status_code == 403
    assert client.get("/api/v1/admin/users", headers=finder_h).status_code == 403

    # 4. Private verification secret never exposed anywhere; completing verification notifies finder safely without owner PII
    started = client.post(f"/api/v1/verification/{match_id}/start", headers=owner_h, json={})
    assert started.status_code == 200
    assert "Blue Campus Sticker" not in started.text

    verified = client.post(
        f"/api/v1/verification/{match_id}/answer",
        headers=owner_h,
        json={"submitted_answers": {"pf_audit": "Blue Campus Sticker"}},
    )
    assert verified.status_code == 200
    assert verified.json()["status"] == "verified"

    # Re-starting verification on already verified match returns 409
    replay_start = client.post(f"/api/v1/verification/{match_id}/start", headers=owner_h, json={})
    assert replay_start.status_code == 409

    # Finder received safe verification_completed notification with NO owner email/secret
    finder_notifs = client.get("/api/v1/notifications", headers=finder_h).json()["items"]
    ver_notifs = [n for n in finder_notifs if n["notification_type"] == "verification_completed"]
    assert len(ver_notifs) == 1
    assert "Blue Campus Sticker" not in json.dumps(finder_notifs)
    assert owner_u["email"] not in json.dumps(finder_notifs)


def test_finder_and_owner_match_authorization_and_privacy_isolation(
    client: TestClient, admin_user
) -> None:
    """Verify Owner and Finder both access match/handover/notifications with strict privacy and outsider blocking."""
    owner_h, _ = register_and_login(client, "Match Owner", "match_owner@example.com")
    finder_h, _ = register_and_login(client, "Match Finder", "match_finder@example.com")
    outsider_h, _ = register_and_login(client, "Third Outsider", "match_outsider@example.com")
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()["access_token"]
    admin_h = {"Authorization": f"Bearer {admin_tok}"}

    rp = client.post(
        "/api/v1/recovery-points",
        headers=admin_h,
        json={
            "name": "Central Campus Helpdesk (DEMO DATA)",
            "location": "Admin Block Lobby",
            "landmark": "Near Reception Counter",
            "latitude": 16.2334,
            "longitude": 80.5509,
            "is_synthetic_demo": True,
        },
    ).json()

    img_a = make_png_bytes((20, 22, 28), accent_rgb=(210, 30, 30))
    img_b = make_png_bytes((24, 26, 32), accent_rgb=(200, 40, 40))

    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag with red keychain.",
            "color": "black",
            "private_features": json.dumps(
                [
                    {
                        "feature_id": "pf_sec",
                        "question": "What code is written inside the sleeve?",
                        "answer": "SecretOwnerCode77",
                    }
                ]
            ),
            "location": "College Main Gate",
            "location_category": "College",
            "location_description": "Owner private gate note SECRET",
            "latitude": "16.23349",
            "longitude": "80.55091",
            "event_time": datetime(2026, 12, 26, 9, 0, tzinfo=timezone.utc).isoformat(),
        },
        files={"image": ("lost.png", img_a, "image/png")},
    ).json()

    found = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Dark Backpack",
            "category": "bag",
            "description": "Dark backpack found near campus stop.",
            "color": "black",
            "location": "Bus Stop B",
            "location_category": "Bus",
            "location_description": "Finder private note SECRET",
            "latitude": "16.24129",
            "longitude": "80.56129",
            "event_time": datetime(2026, 12, 26, 9, 25, tzinfo=timezone.utc).isoformat(),
        },
        files={"image": ("found.png", img_b, "image/png")},
    ).json()

    search_res = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h)
    assert search_res.status_code == 200
    match_id = search_res.json()["matches"][0]["match_id"]

    # 1. Owner inspects match detail -> allowed, sees own lost image URL & exact lost loc, NOT finder secret/image
    owner_detail = client.get(f"/api/v1/matching/matches/{match_id}", headers=owner_h)
    assert owner_detail.status_code == 200
    od = owner_detail.json()
    assert od["viewer_role"] == "owner"
    assert od["lost_item_preview"]["image_url"] is not None
    assert od["found_item_preview"]["image_url"] is None
    assert od["location_context"]["lost_location"]["is_approximate"] is False
    assert od["location_context"]["found_location"]["is_approximate"] is True
    assert "Finder private note SECRET" not in owner_detail.text

    # 2. Finder inspects the SAME match detail -> allowed (previously 403!), sees own found image URL & coarsened lost loc, NOT owner secret/image
    finder_detail = client.get(f"/api/v1/matching/matches/{match_id}", headers=finder_h)
    assert finder_detail.status_code == 200
    fd = finder_detail.json()
    assert fd["viewer_role"] == "finder"
    assert fd["lost_item_preview"]["image_url"] is None
    assert fd["found_item_preview"]["image_url"] is not None
    assert fd["location_context"]["lost_location"]["is_approximate"] is True
    assert fd["location_context"]["lost_location"]["approximate_latitude"] == 16.233
    assert fd["location_context"]["found_location"]["is_approximate"] is False
    assert "Owner private gate note SECRET" not in finder_detail.text
    assert "SecretOwnerCode77" not in finder_detail.text

    # 3 & 4. Owner and Finder access handover details, select & confirm recovery point + schedule
    assert (
        client.get(f"/api/v1/recovery-points/matches/{match_id}/handover", headers=owner_h).status_code
        == 200
    )
    finder_h_ctx = client.get(
        f"/api/v1/recovery-points/matches/{match_id}/handover", headers=finder_h
    )
    assert finder_h_ctx.status_code == 200
    assert finder_h_ctx.json()["user_role"] == "finder"

    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/select",
            headers=owner_h,
            json={"recovery_point_id": rp["id"]},
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/propose-location",
            headers=owner_h,
            json={
                "place_name": rp["name"],
                "address": rp["location"],
                "landmark": "Near Reception Counter",
                "latitude": 16.2334,
                "longitude": 80.5509,
            },
        ).status_code
        == 200
    )
    finder_pending_ctxs = client.get(
        "/api/v1/recovery-points/matches/handover-contexts", headers=finder_h
    )
    assert finder_pending_ctxs.status_code == 200
    pending_match = next(
        c for c in finder_pending_ctxs.json() if c["match_id"] == match_id
    )
    assert pending_match["user_role"] == "finder"
    assert pending_match["proposed_by_role"] == "owner"
    assert pending_match["mutually_agreed"] is False
    assert pending_match["custom_handover_proposal"]["place_name"] == rp["name"]
    assert pending_match["custom_handover_proposal"]["address"] == rp["location"]
    assert pending_match["custom_handover_proposal"]["landmark"] == "Near Reception Counter"
    assert pending_match["custom_handover_proposal"]["latitude"] == 16.2334
    assert pending_match["custom_handover_proposal"]["longitude"] == 80.5509
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
            headers=finder_h,
            json={"decision": "accept"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/schedule",
            headers=finder_h,
            json={"scheduled_handover_at": "2026-12-30T11:00:00Z"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/schedule",
            headers=owner_h,
            json={"scheduled_handover_at": "2026-12-30T11:00:00Z"},
        ).status_code
        == 200
    )

    # 5. Owner & Finder receive their respective notifications; outsider receives none
    owner_notifs = client.get("/api/v1/notifications", headers=owner_h).json()["items"]
    finder_notifs = client.get("/api/v1/notifications", headers=finder_h).json()["items"]
    outsider_notifs = client.get("/api/v1/notifications", headers=outsider_h).json()["items"]
    assert any(n["notification_type"] == "handover_location_confirmed" for n in owner_notifs)
    assert any(n["notification_type"] == "handover_location_confirmed" for n in finder_notifs)
    assert outsider_notifs == []

    # 6. Unrelated third user cannot inspect match, handover, schedule, or confirm handover
    assert client.get(f"/api/v1/matching/matches/{match_id}", headers=outsider_h).status_code == 403
    assert (
        client.get(
            f"/api/v1/recovery-points/matches/{match_id}/handover", headers=outsider_h
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/select",
            headers=outsider_h,
            json={"recovery_point_id": rp["id"]},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/propose-location",
            headers=outsider_h,
            json={
                "place_name": "Unauthorized Spot",
                "address": "123 Elsewhere",
                "latitude": 16.2334,
                "longitude": 80.5509,
            },
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/schedule",
            headers=outsider_h,
            json={"scheduled_handover_at": "2026-12-30T11:00:00Z"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/confirm-handover",
            headers=outsider_h,
        ).status_code
        == 403
    )

    # 7. Cross-participant private item images stay forbidden
    assert client.get(f"/api/v1/items/{lost['id']}/image", headers=finder_h).status_code == 403
    assert client.get(f"/api/v1/items/{found['id']}/image", headers=owner_h).status_code == 403
    assert client.get(f"/api/v1/items/{lost['id']}/image", headers=outsider_h).status_code == 403
    assert client.get(f"/api/v1/items/{found['id']}/image", headers=outsider_h).status_code == 403

    # 8. Ownership verification privacy intact: Finder gets neutral context only and cannot start or answer owner's verification
    f_ver_ctx = client.get(f"/api/v1/verification/{match_id}/context", headers=finder_h)
    assert f_ver_ctx.status_code == 200
    assert f_ver_ctx.json()["is_owner"] is False
    assert f_ver_ctx.json()["configured_question"] is None
    assert f_ver_ctx.json()["session"] is None
    assert "SecretOwnerCode77" not in f_ver_ctx.text
    assert (
        client.post(f"/api/v1/verification/{match_id}/start", headers=finder_h, json={}).status_code
        == 403
    )
    assert (
        client.post(f"/api/v1/verification/{match_id}/start", headers=owner_h, json={}).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/verification/{match_id}/answer",
            headers=finder_h,
            json={"submitted_answers": {"pf_sec": "SecretOwnerCode77"}},
        ).status_code
        == 403
    )


def test_production_bootstrap_admin_and_recovery_points_require_strong_password(
    db_session, test_settings
) -> None:
    from scripts.bootstrap_production import (
        ensure_admin_user,
        seed_production_recovery_points,
    )

    with pytest.raises(ValueError):
        ensure_admin_user(
            db_session,
            email="admin@findit.example",
            full_name="Initial Admin",
            password="weak",
        )

    admin = ensure_admin_user(
        db_session,
        email="admin@findit.example",
        full_name="Initial Admin",
        password="StrongProdAdmin!2026",
    )
    assert admin.role == "admin"

    test_settings.frontend_base_url = "https://findit.example.com"
    test_settings.app_env = "production"
    points = seed_production_recovery_points(
        db_session,
        test_settings,
        [
            {
                "name": "Main Campus Desk",
                "description": "Official helpdesk",
                "location": "Admin Block Ground Floor",
                "landmark": "Main Entrance",
                "latitude": 16.2330,
                "longitude": 80.5500,
                "is_synthetic_demo": False,
            }
        ],
    )
    assert len(points) == 1
    assert points[0].qr_code_path
    assert (test_settings.qr_path / points[0].qr_code_path.split("/")[-1]).exists()
