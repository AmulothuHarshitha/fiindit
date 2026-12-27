"""End-to-End API demonstration of the Rahul & Priya recovery workflow."""

import json
from pathlib import Path
from fastapi.testclient import TestClient
import pytest

from app.config import get_settings
from app.database import get_db
from app.main import create_app
from app.services.ai_agent_service import AIAgentService
from backend.tests.conftest import make_png_bytes, register_and_login


def _run_rahul_priya_workflow(
    client: TestClient,
    rahul_img_bytes: bytes,
    priya_img_bytes: bytes,
    wallet_img_bytes: bytes,
) -> dict:
    # 1. Rahul registers & logs in
    rahul_h, _ = register_and_login(
        client, "Rahul (Synthetic Demo)", "rahul_e2e@example.com"
    )
    # 2. Priya registers & logs in
    priya_h, _ = register_and_login(
        client, "Priya (Synthetic Demo)", "priya_e2e@example.com"
    )
    # 3. Third user reports an unrelated brown wallet
    suresh_h, _ = register_and_login(
        client, "Suresh (Synthetic Demo)", "suresh_e2e@example.com"
    )

    # 4. Rahul reports lost black laptop bag + photo + private red keychain
    lost_resp = client.post(
        "/api/v1/items/lost",
        headers=rahul_h,
        data={
            "item_name": "Black Laptop Backpack",
            "category": "bag",
            "description": "I lost my black laptop bag on the college bus. It has a red keychain.",
            "color": "black",
            "identifying_features": json.dumps(
                {
                    "item_type": "laptop backpack",
                    "accessories": ["red keychain"],
                    "distinctive_marks": ["side water-bottle pocket"],
                }
            ),
            "private_features": json.dumps(
                [
                    {
                        "feature_id": "pf_keychain",
                        "question": "What distinctive accessory is attached to the bag?",
                        "answer": "Red keychain",
                    }
                ]
            ),
            "location": "College Bus Stop A",
            "latitude": "17.4401",
            "longitude": "78.3489",
            "event_time": "2026-10-15T09:00:00Z",
        },
        files={"image": ("rahul_bag.png", rahul_img_bytes, "image/png")},
    )
    assert lost_resp.status_code == 201, lost_resp.text
    lost_id = lost_resp.json()["id"]

    # 5. Rahul adds his journey timeline
    j_resp = client.post(
        "/api/v1/journeys",
        headers=rahul_h,
        json={
            "item_id": lost_id,
            "journey_name": "Morning College Bus",
            "start_location": "College",
            "destination": "Railway Station",
            "visited_locations": [
                {
                    "location": "College",
                    "timestamp": "2026-10-15T08:30:00Z",
                    "transport_mode": "bus",
                    "possession_confirmed": True,
                },
                {
                    "location": "College Bus Stop A",
                    "timestamp": "2026-10-15T09:00:00Z",
                    "transport_mode": "bus",
                },
                {
                    "location": "Bus Stop B",
                    "timestamp": "2026-10-15T09:30:00Z",
                    "transport_mode": "bus",
                },
                {
                    "location": "Railway Station",
                    "timestamp": "2026-10-15T10:00:00Z",
                    "transport_mode": "bus",
                    "possession_confirmed": False,
                },
            ],
            "route_details": {
                "routes": [
                    {
                        "route_id": "R101",
                        "route_name": "Campus Express 101",
                        "transport_mode": "bus",
                        "stops": [
                            "College",
                            "College Bus Stop A",
                            "Bus Stop B",
                            "Railway Station",
                        ],
                    }
                ]
            },
        },
    )
    assert j_resp.status_code == 201, j_resp.text

    # 6. Priya reports found dark backpack + different-angle photo
    priya_resp = client.post(
        "/api/v1/items/found",
        headers=priya_h,
        data={
            "item_name": "Dark Backpack",
            "category": "bag",
            "description": "Found a dark-coloured backpack near the bus stop.",
            "color": "dark",
            "identifying_features": json.dumps({"item_type": "dark backpack"}),
            "location": "Bus Stop B",
            "latitude": "17.4485",
            "longitude": "78.3560",
            "event_time": "2026-10-15T09:30:00Z",
        },
        files={"image": ("priya_bag.png", priya_img_bytes, "image/png")},
    )
    assert priya_resp.status_code == 201, priya_resp.text
    priya_id = priya_resp.json()["id"]

    # 7. Unrelated brown wallet negative test case
    wallet_resp = client.post(
        "/api/v1/items/found",
        headers=suresh_h,
        data={
            "item_name": "Brown Leather Wallet",
            "category": "wallet",
            "description": "Brown leather wallet found on a bench at Metro Station.",
            "color": "brown",
            "location": "Metro Station",
            "latitude": "17.3100",
            "longitude": "78.4800",
            "event_time": "2026-10-18T16:45:00Z",
        },
        files={"image": ("wallet.png", wallet_img_bytes, "image/png")},
    )
    assert wallet_resp.status_code == 201, wallet_resp.text
    wallet_id = wallet_resp.json()["id"]

    # 8. Rahul runs AI matching search
    match_resp = client.post(f"/api/v1/matching/search/{lost_id}", headers=rahul_h)
    assert match_resp.status_code == 200, match_resp.text
    matches = match_resp.json()["matches"]
    assert len(matches) == 2

    top_match = matches[0]
    wallet_match = matches[1]
    assert top_match["found_item_id"] == priya_id
    assert wallet_match["found_item_id"] == wallet_id
    assert top_match["overall_score"] >= 0.70
    assert wallet_match["overall_score"] < 0.45

    # 9. Rahul received notification
    notifs = client.get("/api/v1/notifications", headers=rahul_h).json()
    assert notifs["unread_count"] >= 1
    assert any(n["notification_type"] == "potential_match" for n in notifs["items"])

    # 10. Rahul starts and completes ownership verification
    ver_start = client.post(
        f"/api/v1/verification/{top_match['match_id']}/start",
        headers=rahul_h,
        json={},
    )
    assert ver_start.status_code == 200, ver_start.text

    ver_ans = client.post(
        f"/api/v1/verification/{top_match['match_id']}/answer",
        headers=rahul_h,
        json={"submitted_answers": {"pf_keychain": "Red keychain"}},
    )
    assert ver_ans.status_code == 200, ver_ans.text
    assert ver_ans.json()["status"] == "verified"

    # 11. Rahul closes item after recovery
    close_resp = client.post(f"/api/v1/items/{lost_id}/close", headers=rahul_h)
    assert close_resp.status_code == 200
    assert close_resp.json()["status"] == "closed"

    return {"top_match": top_match, "wallet_match": wallet_match}


def test_e2e_rahul_and_priya_mocked_models(client: TestClient) -> None:
    res = _run_rahul_priya_workflow(
        client=client,
        rahul_img_bytes=make_png_bytes((20, 20, 25), accent_rgb=(210, 25, 25)),
        priya_img_bytes=make_png_bytes((28, 28, 34), accent_rgb=(195, 30, 30)),
        wallet_img_bytes=make_png_bytes((175, 115, 70), accent_rgb=(185, 125, 80)),
    )
    assert res["top_match"]["overall_score"] > res["wallet_match"]["overall_score"]


@pytest.mark.integration
def test_e2e_rahul_and_priya_real_models(db_session, test_settings) -> None:
    demo_dir = Path(__file__).resolve().parents[2] / "data" / "sample_demo_items"
    img_rahul = demo_dir / "rahul_black_laptop_bag_red_keychain.jpg"
    img_priya = demo_dir / "priya_found_dark_backpack_angle2.jpg"
    img_wallet = demo_dir / "unrelated_brown_wallet.jpg"
    if not (img_rahul.exists() and img_priya.exists() and img_wallet.exists()):
        pytest.skip("Demo images missing.")

    real_ai = AIAgentService(settings=test_settings, has_injected_ml_agents=False)
    avail = real_ai.get_model_availability()
    if not (avail["clip"] and avail["semantic"]):
        pytest.skip("Real CLIP/MiniLM weights are not downloaded locally.")

    app = create_app(ai_service_override=real_ai)
    app.dependency_overrides[get_db] = lambda: db_session
    app.dependency_overrides[get_settings] = lambda: test_settings

    with TestClient(app) as real_client:
        res = _run_rahul_priya_workflow(
            client=real_client,
            rahul_img_bytes=img_rahul.read_bytes(),
            priya_img_bytes=img_priya.read_bytes(),
            wallet_img_bytes=img_wallet.read_bytes(),
        )
        assert res["top_match"]["overall_score"] > res["wallet_match"]["overall_score"]
