"""Tests for automatic cross-user matching on item submission, self-match prevention, and privacy."""

import json
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.database import get_db
from app.main import create_app
from app.services.ai_agent_service import AIAgentService
from backend.tests.conftest import make_png_bytes, register_and_login


def test_auto_match_triggered_when_found_reported_after_lost(client: TestClient) -> None:
    owner_h, owner_user = register_and_login(client, "Bottle Owner", "auto_owner1@example.com")
    finder_h, finder_user = register_and_login(client, "Bottle Finder", "auto_finder1@example.com")

    img_bottle_a = make_png_bytes((22, 24, 28), accent_rgb=(190, 155, 45))
    img_bottle_b = make_png_bytes((26, 28, 32), accent_rgb=(180, 150, 50))

    lost_resp = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Water Bottle",
            "category": "bottle",
            "description": "Black metal Castrol water bottle lost near Guntur bus stand.",
            "color": "black",
            "identifying_features": json.dumps({"accessories": ["gold cap label"]}),
            "private_features": json.dumps([
                {
                    "feature_id": "pf_bottle_logo",
                    "question": "What logo text is printed on the black bottle?",
                    "answer": "Castrol Power1",
                }
            ]),
            "location": "Guntur Bus Stand",
            "location_category": "Bus",
            "event_time": datetime(2026, 12, 25, 9, 0, tzinfo=timezone.utc).isoformat(),
        },
        files={"image": ("bottle_lost.png", img_bottle_a, "image/png")},
    )
    assert lost_resp.status_code == 201, lost_resp.text
    lost_id = lost_resp.json()["id"]

    # Initially no matches exist
    init_matches = client.get("/api/v1/matching/my-matches", headers=owner_h)
    assert init_matches.status_code == 200
    assert init_matches.json()["lost_matches"] == []

    # Account 2 reports FOUND same water bottle -> auto-matching runs immediately
    found_resp = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Black Metal Bottle",
            "category": "bottle",
            "description": "Black metal water bottle found at bus stand.",
            "color": "black",
            "location": "Guntur Bus Stand",
            "location_category": "Bus",
            "event_time": datetime(2026, 12, 25, 9, 25, tzinfo=timezone.utc).isoformat(),
        },
        files={"image": ("bottle_found.png", img_bottle_b, "image/png")},
    )
    assert found_resp.status_code == 201, found_resp.text
    found_id = found_resp.json()["id"]

    # Account 1 sees the persisted match immediately via GET /matching/my-matches without manual search
    owner_matches = client.get("/api/v1/matching/my-matches", headers=owner_h)
    assert owner_matches.status_code == 200, owner_matches.text
    lost_matches = owner_matches.json()["lost_matches"]
    assert len(lost_matches) == 1
    m = lost_matches[0]
    assert m["lost_item_id"] == lost_id
    assert m["found_item_id"] == found_id
    assert m["overall_score"] >= 0.55
    assert m["found_item_preview"]["item_name"] == "Black Metal Bottle"
    assert m["found_item_preview"]["location"] == "Guntur Bus Stand"

    # Account 1 received a persistent potential_match notification
    notifs = client.get("/api/v1/notifications", headers=owner_h)
    assert notifs.status_code == 200
    match_notifs = [
        n for n in notifs.json()["items"] if n["notification_type"] == "potential_match"
    ]
    assert len(match_notifs) == 1
    assert match_notifs[0]["related_match_id"] == m["match_id"]

    # Account 2 (finder) sees only a non-sensitive status notice in found_matches (no private owner answer)
    finder_matches = client.get("/api/v1/matching/my-matches", headers=finder_h)
    assert finder_matches.status_code == 200
    assert finder_matches.json()["lost_matches"] == []
    found_notices = finder_matches.json()["found_matches"]
    assert len(found_notices) == 1
    assert found_notices[0]["match_id"] == m["match_id"]
    assert "Castrol Power1" not in json.dumps(found_notices)
    assert owner_user["email"] not in json.dumps(found_notices)

    # Finder CAN inspect their match with privacy-safe isolation (no owner photo URL or verification secret)
    finder_detail = client.get(f"/api/v1/matching/matches/{m['match_id']}", headers=finder_h)
    assert finder_detail.status_code == 200
    fd = finder_detail.json()
    assert fd["viewer_role"] == "finder"
    assert fd["lost_item_preview"]["image_url"] is None
    assert "Castrol Power1" not in finder_detail.text
    assert client.post(f"/api/v1/verification/{m['match_id']}/start", headers=finder_h, json={}).status_code == 403


def test_auto_match_triggered_when_lost_reported_after_found(client: TestClient) -> None:
    owner_h, _ = register_and_login(client, "Owner Reverse", "auto_owner_rev@example.com")
    finder_h, _ = register_and_login(client, "Finder Reverse", "auto_finder_rev@example.com")

    img_a = make_png_bytes((22, 24, 28), accent_rgb=(190, 155, 45))
    img_b = make_png_bytes((26, 28, 32), accent_rgb=(180, 150, 50))

    # Order reversed: Finder submits FOUND first
    found_resp = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Water Bottle",
            "category": "bottle",
            "description": "Black water bottle found near Vijayawada bus stand.",
            "color": "black",
            "location": "Vijayawada Bus Stand",
            "location_category": "Bus",
        },
        files={"image": ("bottle_found_rev.png", img_b, "image/png")},
    )
    assert found_resp.status_code == 201
    found_id = found_resp.json()["id"]

    # Then Owner submits LOST -> auto-matching matches against existing FOUND report immediately
    lost_resp = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Water Bottle",
            "category": "bottle",
            "description": "Lost my black water bottle at Vijayawada bus stand.",
            "color": "black",
            "location": "Vijayawada Bus Stand",
            "location_category": "Bus",
        },
        files={"image": ("bottle_lost_rev.png", img_a, "image/png")},
    )
    assert lost_resp.status_code == 201
    lost_id = lost_resp.json()["id"]

    matches = client.get(f"/api/v1/matching/my-matches?lost_item_id={lost_id}", headers=owner_h)
    assert matches.status_code == 200
    assert len(matches.json()["lost_matches"]) == 1
    assert matches.json()["lost_matches"][0]["found_item_id"] == found_id

    notifs = client.get("/api/v1/notifications", headers=owner_h).json()["items"]
    assert any(n["notification_type"] == "potential_match" for n in notifs)


def test_self_match_prevented_and_no_duplicates(client: TestClient) -> None:
    same_user_h, _ = register_and_login(client, "Single User", "single_user@example.com")
    img = make_png_bytes((22, 24, 28), accent_rgb=(190, 155, 45))

    lost_resp = client.post(
        "/api/v1/items/lost",
        headers=same_user_h,
        data={
            "item_name": "My Bottle",
            "category": "bottle",
            "description": "Black water bottle",
            "color": "black",
        },
        files={"image": ("self1.png", img, "image/png")},
    )
    assert lost_resp.status_code == 201
    lost_id = lost_resp.json()["id"]

    found_resp = client.post(
        "/api/v1/items/found",
        headers=same_user_h,
        data={
            "item_name": "Same User Bottle",
            "category": "bottle",
            "description": "Black water bottle",
            "color": "black",
        },
        files={"image": ("self2.png", img, "image/png")},
    )
    assert found_resp.status_code == 201

    # Same user must never match against their own found report
    assert client.get("/api/v1/matching/my-matches", headers=same_user_h).json()["lost_matches"] == []
    manual = client.post(f"/api/v1/matching/search/{lost_id}", headers=same_user_h)
    assert manual.status_code == 200
    assert manual.json()["matches"] == []

    # Now another user reports matching bottle -> 1 match + 1 notification, re-searching creates 0 duplicates
    other_h, _ = register_and_login(client, "Other Finder", "other_finder_dup@example.com")
    client.post(
        "/api/v1/items/found",
        headers=other_h,
        data={
            "item_name": "Found Black Bottle",
            "category": "bottle",
            "description": "Black water bottle found",
            "color": "black",
        },
        files={"image": ("other_bottle.png", img, "image/png")},
    )
    manual_again = client.post(f"/api/v1/matching/search/{lost_id}", headers=same_user_h)
    assert manual_again.status_code == 200
    assert len(manual_again.json()["matches"]) == 1

    notifs = client.get("/api/v1/notifications", headers=same_user_h).json()["items"]
    match_notifs = [n for n in notifs if n["notification_type"] == "potential_match"]
    assert len(match_notifs) == 1


def test_unrelated_item_does_not_auto_match_or_notify(client: TestClient) -> None:
    owner_h, _ = register_and_login(client, "Bottle Owner", "owner_unrel@example.com")
    finder_h, _ = register_and_login(client, "Wallet Finder", "finder_unrel@example.com")

    img_bottle = make_png_bytes((15, 18, 22))
    img_wallet = make_png_bytes((220, 120, 40), accent_rgb=(245, 210, 60))

    client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Water Bottle",
            "category": "bottle",
            "description": "Black insulated bottle lost near college.",
            "color": "black",
            "location": "Guntur Bus Stand",
        },
        files={"image": ("b.png", img_bottle, "image/png")},
    )
    client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Brown Leather Wallet",
            "category": "wallet",
            "description": "Brown wallet with cards found at metro station.",
            "color": "brown",
            "location": "Metro Station",
        },
        files={"image": ("w.png", img_wallet, "image/png")},
    )

    assert client.get("/api/v1/matching/my-matches", headers=owner_h).json()["lost_matches"] == []
    notifs = client.get("/api/v1/notifications", headers=owner_h).json()["items"]
    assert not any(n["notification_type"] == "potential_match" for n in notifs)


@pytest.mark.integration
def test_real_ai_water_bottle_two_accounts_both_orders(
    db_session, test_settings: Settings
) -> None:
    """Real CLIP + SentenceTransformer verification with actual bottle photographs in both orders."""
    bottle_a = Path("backend/uploads/a63c13689f9248e5bb6a505d92e7d88d.jpg")
    bottle_b = Path("backend/uploads/f64817ab9a1c4eec82a46facb6d14921.jpg")
    wallet_img = Path("data/sample_demo_items/unrelated_brown_wallet.jpg")
    if not (bottle_a.exists() and bottle_b.exists() and wallet_img.exists()):
        pytest.skip("Real water bottle and unrelated wallet images not present.")

    real_ai = AIAgentService(settings=test_settings, has_injected_ml_agents=False)
    app = create_app(ai_service_override=real_ai)
    app.dependency_overrides[get_db] = lambda: db_session
    app.dependency_overrides[get_settings] = lambda: test_settings

    with TestClient(app) as real_client:
        h_owner1, _ = register_and_login(real_client, "Harshitha Test", "harshitha_int@example.com")
        h_finder1, _ = register_and_login(real_client, "Prasnna Test", "prasnna_int@example.com")

        # Order 1: Lost then Found
        lost_r = real_client.post(
            "/api/v1/items/lost",
            headers=h_owner1,
            data={
                "item_name": "Black Water Bottle",
                "category": "bottle",
                "description": "Black Castrol water bottle lost near bus stand.",
                "color": "black",
                "location": "Guntur Bus Stand",
                "location_category": "Bus",
            },
            files={"image": ("bottle_a.jpg", bottle_a.read_bytes(), "image/jpeg")},
        )
        assert lost_r.status_code == 201
        lost_id = lost_r.json()["id"]

        # Unrelated brown wallet reported first -> must NOT qualify for auto-match
        wallet_r = real_client.post(
            "/api/v1/items/found",
            headers=h_finder1,
            data={
                "item_name": "Brown Wallet",
                "category": "wallet",
                "description": "Brown leather wallet found at railway station.",
                "color": "brown",
                "location": "Railway Station",
            },
            files={"image": ("wallet.jpg", wallet_img.read_bytes(), "image/jpeg")},
        )
        assert wallet_r.status_code == 201
        assert (
            real_client.get(
                f"/api/v1/matching/my-matches?lost_item_id={lost_id}", headers=h_owner1
            ).json()["lost_matches"]
            == []
        )

        # Same water bottle (different angle photo) reported found -> automatic match + notification
        found_r = real_client.post(
            "/api/v1/items/found",
            headers=h_finder1,
            data={
                "item_name": "Black Bottle",
                "category": "bottle",
                "description": "Black water bottle found near bus stand.",
                "color": "black",
                "location": "Bus Stand",
                "location_category": "Bus",
            },
            files={"image": ("bottle_b.jpg", bottle_b.read_bytes(), "image/jpeg")},
        )
        assert found_r.status_code == 201
        found_id = found_r.json()["id"]

        matches1 = real_client.get(
            f"/api/v1/matching/my-matches?lost_item_id={lost_id}", headers=h_owner1
        ).json()["lost_matches"]
        assert len(matches1) == 1
        assert matches1[0]["found_item_id"] == found_id
        assert matches1[0]["signals"]["image"] >= 0.70
        assert matches1[0]["signals"]["semantic"] >= 0.65
        assert matches1[0]["overall_score"] >= 0.65

        # Order 2: Found already exists, new Owner submits Lost -> auto-matches immediately too!
        h_owner2, _ = register_and_login(real_client, "Owner Order2", "owner_order2_int@example.com")
        lost2_r = real_client.post(
            "/api/v1/items/lost",
            headers=h_owner2,
            data={
                "item_name": "Black Water Bottle",
                "category": "bottle",
                "description": "Lost my black Castrol water bottle at bus stand.",
                "color": "black",
                "location": "Bus Stand",
                "location_category": "Bus",
            },
            files={"image": ("bottle_a2.jpg", bottle_a.read_bytes(), "image/jpeg")},
        )
        assert lost2_r.status_code == 201
        lost2_id = lost2_r.json()["id"]

        matches2 = real_client.get(
            f"/api/v1/matching/my-matches?lost_item_id={lost2_id}", headers=h_owner2
        ).json()["lost_matches"]
        assert any(m["found_item_id"] == found_id for m in matches2)
