"""AI Matching, Adaptive Search, and Model Unavailable tests."""

import json
from datetime import datetime, timezone
from fastapi.testclient import TestClient

from app.config import get_settings
from app.database import get_db
from app.main import create_app
from app.services.ai_agent_service import AIAgentService
from backend.tests.conftest import make_png_bytes, register_and_login


def test_matching_search_and_adaptive_expansion(client: TestClient) -> None:
    rahul_h, _ = register_and_login(client, "Rahul", "rahul_match@example.com")
    priya_h, _ = register_and_login(client, "Priya", "priya_match@example.com")

    img_rahul = make_png_bytes((20, 20, 25), accent_rgb=(210, 30, 30))
    img_priya = make_png_bytes((28, 28, 35), accent_rgb=(195, 35, 35))
    img_wallet = make_png_bytes((175, 115, 70), accent_rgb=(185, 125, 80))

    # Empty active found reports initially -> honest empty result
    lost_resp = client.post(
        "/api/v1/items/lost",
        headers=rahul_h,
        data={
            "item_name": "Black Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag with a red keychain.",
            "color": "black",
            "identifying_features": json.dumps({"accessories": ["red keychain"]}),
            "location": "College Bus Stop A",
            "latitude": "17.4401",
            "longitude": "78.3489",
            "event_time": datetime(2026, 10, 15, 9, 0, tzinfo=timezone.utc).isoformat(),
        },
        files={"image": ("rahul.png", img_rahul, "image/png")},
    )
    assert lost_resp.status_code == 201
    lost_id = lost_resp.json()["id"]

    empty_search = client.post(f"/api/v1/matching/search/{lost_id}", headers=rahul_h)
    assert empty_search.status_code == 200
    assert empty_search.json()["matches"] == []

    # Add Priya's found bag and an unrelated brown wallet
    priya_resp = client.post(
        "/api/v1/items/found",
        headers=priya_h,
        data={
            "item_name": "Dark Backpack",
            "category": "bag",
            "description": "Found a dark-coloured backpack near the bus stop.",
            "color": "dark",
            "location": "Bus Stop B",
            "latitude": "17.4485",
            "longitude": "78.3560",
            "event_time": datetime(2026, 10, 15, 9, 30, tzinfo=timezone.utc).isoformat(),
        },
        files={"image": ("priya.png", img_priya, "image/png")},
    )
    assert priya_resp.status_code == 201
    priya_id = priya_resp.json()["id"]

    wallet_resp = client.post(
        "/api/v1/items/found",
        headers=priya_h,
        data={
            "item_name": "Brown Wallet",
            "category": "wallet",
            "description": "Brown leather wallet found at Metro Station.",
            "color": "brown",
            "location": "Metro Station",
            "latitude": "17.3100",
            "longitude": "78.4800",
            "event_time": datetime(2026, 10, 19, 16, 0, tzinfo=timezone.utc).isoformat(),
        },
        files={"image": ("wallet.png", img_wallet, "image/png")},
    )
    assert wallet_resp.status_code == 201
    wallet_id = wallet_resp.json()["id"]

    # Unauthorized search by Priya on Rahul's lost item -> 403
    assert (
        client.post(f"/api/v1/matching/search/{lost_id}", headers=priya_h).status_code
        == 403
    )

    # Rahul runs AI matching -> incompatible brown wallet is excluded before scoring/creation; Priya's bag matches cleanly
    search = client.post(f"/api/v1/matching/search/{lost_id}", headers=rahul_h)
    assert search.status_code == 200, search.text
    data = search.json()
    assert len(data["matches"]) == 1
    assert any("incompatible item category" in w.lower() for w in data["warnings"])
    top = data["matches"][0]
    assert top["found_item_id"] == priya_id
    assert all(m["found_item_id"] != wallet_id for m in data["matches"])
    assert top["signals"]["image"] is not None
    assert top["signals"]["semantic"] is not None
    assert top["evidence_coverage"] > 0.0

    # Adaptive search expansion also excludes incompatible categories
    expand = client.post(
        f"/api/v1/matching/expand-search/{lost_id}",
        headers=rahul_h,
        json={
            "initial_radius_km": 0.5,
            "initial_time_window_hours": 1.0,
            "max_levels": 4,
            "min_candidates_desired": 1,
            "routes": [
                {
                    "route_id": "R101",
                    "route_name": "Campus Route 101",
                    "transport_mode": "bus",
                    "stops": ["College", "College Bus Stop A", "Bus Stop B"],
                    "adjacent_locations": {"College Bus Stop A": ["College", "Bus Stop B"]},
                }
            ],
        },
    )
    assert expand.status_code == 200, expand.text
    exp_data = expand.json()
    assert exp_data["search_level"] >= 2
    assert priya_id in exp_data["candidate_item_ids"]
    assert wallet_id not in exp_data["candidate_item_ids"]
    assert len(exp_data["candidate_item_ids"]) == len(set(exp_data["candidate_item_ids"]))


def test_strict_category_compatibility_and_legacy_cleanup(client: TestClient, db_session) -> None:
    from app.models.item import Item
    from app.models.match import Match
    from app.models.notification import Notification
    from app.models.recovery_point import RecoveryPoint
    from app.models.verification import Verification
    from app.services import matching_service

    owner_h, _ = register_and_login(client, "Cat Owner", "cat_owner@example.com")
    finder_h, _ = register_and_login(client, "Cat Finder", "cat_finder@example.com")

    same_img = make_png_bytes((25, 25, 30), accent_rgb=(210, 45, 45))

    # 1. keys vs bag -> rejected even when photo & location match closely
    lost_keys = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Hostel Room Keys",
            "category": "keys",
            "description": "Silver keys with red charm lost at main gate.",
            "color": "silver",
            "private_features": json.dumps([
                {"feature_id": "pf_k1", "question": "Key tag text?", "answer": "B-204"}
            ]),
            "location": "Main Gate",
            "latitude": "16.2334",
            "longitude": "80.5509",
        },
        files={"image": ("keys.png", same_img, "image/png")},
    ).json()

    found_bag = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Black Bag",
            "category": "bag",
            "description": "Black bag found at main gate.",
            "color": "black",
            "location": "Main Gate",
            "latitude": "16.2334",
            "longitude": "80.5509",
        },
        files={"image": ("bag.png", same_img, "image/png")},
    ).json()

    # Auto-match created 0 matches & 0 alerts
    assert (
        client.get(f"/api/v1/matching/my-matches?lost_item_id={lost_keys['id']}", headers=owner_h)
        .json()["lost_matches"]
        == []
    )
    assert client.get("/api/v1/notifications", headers=owner_h).json()["items"] == []

    # Manual search also rejects keys vs bag with 0 persisted matches
    manual_keys_search = client.post(
        f"/api/v1/matching/search/{lost_keys['id']}", headers=owner_h
    )
    assert manual_keys_search.status_code == 200
    assert manual_keys_search.json()["matches"] == []
    assert (
        db_session.query(Match).filter(Match.lost_item_id == lost_keys["id"]).count() == 0
    )

    # 2. keys vs key (alias normalization) -> eligible for AI scoring & match creation
    found_key = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Silver Key",
            "category": "key",
            "description": "Found silver key at main gate.",
            "color": "silver",
            "location": "Main Gate",
            "latitude": "16.2334",
            "longitude": "80.5509",
        },
        files={"image": ("found_key.png", same_img, "image/png")},
    ).json()

    keys_matches = client.post(
        f"/api/v1/matching/search/{lost_keys['id']}", headers=owner_h
    ).json()["matches"]
    assert len(keys_matches) == 1
    assert keys_matches[0]["found_item_id"] == found_key["id"]

    # 3. phone vs wallet -> rejected
    lost_phone = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Lost Phone",
            "category": "phone",
            "description": "Black smartphone lost near canteen.",
            "location": "Canteen",
        },
        files={"image": ("phone.png", same_img, "image/png")},
    ).json()
    client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Leather Wallet",
            "category": "wallet",
            "description": "Black wallet found near canteen.",
            "location": "Canteen",
        },
        files={"image": ("wallet2.png", same_img, "image/png")},
    )
    phone_search = client.post(
        f"/api/v1/matching/search/{lost_phone['id']}", headers=owner_h
    ).json()
    assert phone_search["matches"] == []

    # 4. bag vs backpack -> follows documented alias rules and stays compatible
    lost_bag = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Campus Bag",
            "category": "bag",
            "description": "Black laptop bag lost at main gate.",
            "color": "black",
            "location": "Main Gate",
        },
        files={"image": ("lbag.png", same_img, "image/png")},
    ).json()
    found_backpack = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Dark Backpack",
            "category": "backpack",
            "description": "Dark backpack found at main gate.",
            "color": "black",
            "location": "Main Gate",
        },
        files={"image": ("fbackpack.png", same_img, "image/png")},
    ).json()
    bag_search = client.post(
        f"/api/v1/matching/search/{lost_bag['id']}", headers=owner_h
    ).json()
    assert any(m["found_item_id"] == found_backpack["id"] for m in bag_search["matches"])

    # 5. Legacy incompatible match in DB: blocked from views, verification & handover, and safely rejected without deleting history
    rp = RecoveryPoint(
        name="Security Desk",
        location="Main Gate",
        latitude=16.2334,
        longitude=80.5509,
        is_active=True,
    )
    db_session.add(rp)
    db_session.flush()

    legacy_bad = Match(
        lost_item_id=lost_keys["id"],
        found_item_id=found_bag["id"],
        overall_score=0.3451,
        evidence_coverage=0.85,
        explanation="Legacy false positive keys vs bag",
        status="suggested",
    )
    db_session.add(legacy_bad)
    db_session.flush()

    legacy_ver = Verification(
        match_id=legacy_bad.id,
        owner_id=db_session.get(Item, lost_keys["id"]).owner_id,
        session_id="ver_legacy_incompat",
        verification_question='[{"question_id":"pf_k1","question_text":"Key tag text?"}]',
        hashed_answer="[]",
        attempts=0,
        max_attempts=0,
        expires_at=datetime(2030, 1, 1, tzinfo=timezone.utc),
        status="verified",
    )
    legacy_notif = Notification(
        user_id=db_session.get(Item, lost_keys["id"]).owner_id,
        title="Possible Match Found!",
        message="Legacy false alert",
        notification_type="potential_match",
        related_item_id=lost_keys["id"],
        related_match_id=legacy_bad.id,
        is_read=False,
    )
    db_session.add_all([legacy_ver, legacy_notif])
    db_session.commit()

    # Excluded from active views & notifications
    my_m = client.get("/api/v1/matching/my-matches", headers=owner_h).json()["lost_matches"]
    assert all(m["match_id"] != legacy_bad.id for m in my_m)
    inbox = client.get(f"/api/v1/matching/inbox/{lost_keys['id']}", headers=owner_h).json()["candidates"]
    assert all(c["match_id"] != legacy_bad.id for c in inbox)
    notif_ids = [n["id"] for n in client.get("/api/v1/notifications", headers=owner_h).json()["items"]]
    assert legacy_notif.id not in notif_ids

    # Blocked from ownership verification & handover
    assert (
        client.post(f"/api/v1/verification/{legacy_bad.id}/start", headers=owner_h, json={}).status_code
        == 409
    )
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{legacy_bad.id}/select",
            headers=owner_h,
            json={"recovery_point_id": rp.id},
        ).status_code
        == 409
    )
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{legacy_bad.id}/propose-location",
            headers=owner_h,
            json={
                "place_name": "Campus Gate",
                "address": "Main Gate Road",
                "latitude": 16.2334,
                "longitude": 80.5509,
            },
        ).status_code
        == 409
    )

    # Safe startup cleanup marks status='rejected' while preserving Match, Item, Verification, Notification records
    rejected_count = matching_service.reject_incompatible_matches(db_session)
    assert rejected_count >= 1
    db_session.expire_all()
    assert db_session.get(Match, legacy_bad.id).status == "rejected"
    assert db_session.get(Verification, legacy_ver.id) is not None
    assert db_session.get(Notification, legacy_notif.id).is_read is True
    assert db_session.get(Item, lost_keys["id"]) is not None
    assert db_session.get(Item, found_bag["id"]) is not None


def test_matching_returns_503_when_models_unavailable(db_session, test_settings) -> None:
    real_ai_service = AIAgentService(
        settings=test_settings,
        has_injected_ml_agents=False,
    )
    # Simulate missing model environment deterministically
    def _fail_models(need_clip: bool):
        from app.utils.exceptions import AppHTTPException

        raise AppHTTPException(
            status_code=503,
            error_code="AI_MODEL_UNAVAILABLE",
            message="Simulated missing model weights.",
        )

    real_ai_service._ensure_matching_models = _fail_models  # type: ignore[method-assign]

    app = create_app(ai_service_override=real_ai_service)
    app.dependency_overrides[get_db] = lambda: db_session
    app.dependency_overrides[get_settings] = lambda: test_settings

    with TestClient(app) as unavail_client:
        h1, _ = register_and_login(unavail_client, "U1", "u1_503@example.com")
        h2, _ = register_and_login(unavail_client, "U2", "u2_503@example.com")

        lost = unavail_client.post(
            "/api/v1/items/lost",
            headers=h1,
            data={"item_name": "Bag", "description": "Black bag"},
        ).json()
        unavail_client.post(
            "/api/v1/items/found",
            headers=h2,
            data={"item_name": "Bag", "description": "Dark bag"},
        )

        res = unavail_client.post(
            f"/api/v1/matching/search/{lost['id']}", headers=h1
        )
        assert res.status_code == 503
        assert res.json()["error"]["code"] == "AI_MODEL_UNAVAILABLE"


def test_purse_vs_handbag_same_image_auto_and_search_matching_with_negative_guards(
    client: TestClient, db_session
) -> None:
    """User A losing 'Purse' and User B finding 'Handbag' with same photo match via auto-match & search while unrelated items are rejected."""
    owner_h, _ = register_and_login(client, "User A", "purse_owner@example.com")
    finder_h, _ = register_and_login(client, "User B", "handbag_finder@example.com")
    other_h, _ = register_and_login(client, "User C", "unrelated_finder@example.com")

    same_photo = make_png_bytes((28, 32, 38), accent_rgb=(210, 60, 80))

    # User A reports lost item named "Purse" (choosing UI category "wallet") with photo
    lost_purse = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Purse",
            "category": "wallet",
            "description": "Lost near campus entrance",
            "identifying_features": '{"category": "wallet"}',
        },
        files={"image": ("purse.png", same_photo, "image/png")},
    )
    assert lost_purse.status_code == 201
    lost_id = lost_purse.json()["id"]

    # Negative: User C reports an unrelated Water Bottle and Hostel Keys using identical photo -> MUST NOT match
    bad_bottle = client.post(
        "/api/v1/items/found",
        headers=other_h,
        data={
            "item_name": "Water Bottle",
            "category": "bottle",
            "description": "Steel water bottle found near entrance",
            "identifying_features": '{"category": "bottle"}',
        },
        files={"image": ("bottle.png", same_photo, "image/png")},
    )
    bad_keys = client.post(
        "/api/v1/items/found",
        headers=other_h,
        data={
            "item_name": "Hostel Keys",
            "category": "keys",
            "description": "Set of keys found near entrance",
            "identifying_features": '{"category": "keys"}',
        },
        files={"image": ("keys.png", same_photo, "image/png")},
    )
    bad_backpack = client.post(
        "/api/v1/items/found",
        headers=other_h,
        data={
            "item_name": "Laptop Backpack",
            "category": "bag",
            "description": "Large laptop backpack found near entrance",
            "identifying_features": '{"category": "bag"}',
        },
        files={"image": ("backpack.png", same_photo, "image/png")},
    )
    assert bad_bottle.status_code == 201 and bad_keys.status_code == 201 and bad_backpack.status_code == 201

    assert client.get("/api/v1/matching/my-matches", headers=owner_h).json()["lost_matches"] == []

    # User B reports found item named "Handbag" (category "bag") using the SAME photo -> auto-match runs & persists!
    found_handbag = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Handbag",
            "category": "bag",
            "description": "Found near campus entrance",
            "identifying_features": '{"category": "bag"}',
        },
        files={"image": ("handbag.png", same_photo, "image/png")},
    )
    assert found_handbag.status_code == 201
    handbag_id = found_handbag.json()["id"]

    # Automatic cross-account matching created the match and notified User A
    my_matches = client.get("/api/v1/matching/my-matches", headers=owner_h).json()["lost_matches"]
    matched_found_ids = [m["found_item_id"] for m in my_matches if m["lost_item_id"] == lost_id]
    assert matched_found_ids == [handbag_id]
    assert my_matches[0]["signals"]["image"] == 1.0
    assert my_matches[0]["overall_score"] >= 0.55
    assert my_matches[0]["conflicting_attributes"] == []

    # Inbox & Smart Match Alert notification both show the Purse <-> Handbag match cleanly
    inbox = client.get(f"/api/v1/matching/inbox/{lost_id}", headers=owner_h).json()
    assert [c["found_item_id"] for c in inbox["candidates"]] == [handbag_id]
    notifs = client.get("/api/v1/notifications", headers=owner_h).json()["items"]
    assert any(n["related_match_id"] == my_matches[0]["match_id"] for n in notifs)

    # Explicit search endpoint reproduces the same compatible match while excluding bottle/keys/backpack
    search_res = client.post(f"/api/v1/matching/search/{lost_id}", headers=owner_h)
    assert search_res.status_code == 200
    assert [m["found_item_id"] for m in search_res.json()["matches"]] == [handbag_id]
