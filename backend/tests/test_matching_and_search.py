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

    # Rahul runs AI matching
    search = client.post(f"/api/v1/matching/search/{lost_id}", headers=rahul_h)
    assert search.status_code == 200, search.text
    data = search.json()
    assert len(data["matches"]) == 2
    top = data["matches"][0]
    bottom = data["matches"][1]
    assert top["found_item_id"] == priya_id
    assert bottom["found_item_id"] == wallet_id
    assert top["overall_score"] > bottom["overall_score"]
    assert top["signals"]["image"] is not None
    assert top["signals"]["semantic"] is not None
    assert top["evidence_coverage"] > 0.0

    # Adaptive search expansion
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
    assert len(exp_data["candidate_item_ids"]) == len(set(exp_data["candidate_item_ids"]))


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
