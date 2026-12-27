"""Comprehensive tests for Smart Match Alerts, thresholds, SSE delivery, deduplication, and security."""

import asyncio
import json
from types import SimpleNamespace
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.item import Item
from app.models.match import Match
from app.models.notification import Notification
from app.services import matching_service, notification_service
from app.services.ai_agent_service import AIAgentService
from app.services.realtime_service import realtime_broker
from backend.tests.conftest import make_png_bytes


def _reg_and_login(client: TestClient, full_name: str, email: str, phone: str):
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": full_name,
            "email": email,
            "password": "StrongPassword1!",
            "phone_number": phone,
        },
    )
    assert reg.status_code == 201, reg.text
    login = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "StrongPassword1!"},
    )
    assert login.status_code == 200, login.text
    data = login.json()
    return {"Authorization": f"Bearer {data['access_token']}"}, data["user"]


def test_smart_match_alert_high_medium_low_thresholds_and_deduplication(
    client: TestClient,
    db_session: Session,
    test_settings,
) -> None:
    owner_h, owner = _reg_and_login(
        client, "Smart Owner", "smart_owner@example.com", "+91-9000030001"
    )
    finder_h, finder = _reg_and_login(
        client, "Smart Finder", "smart_finder@example.com", "+91-9000030002"
    )
    stranger_h, _ = _reg_and_login(
        client, "Smart Stranger", "smart_stranger@example.com", "+91-9000030003"
    )

    lost_resp = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Backpack",
            "category": "bag",
            "description": "Black laptop backpack with a red keychain",
            "color": "black",
            "private_features": '[{"feature_id": "pf1", "question": "Secret Pocket?", "answer": "TopSecret999"}]',
        },
        files={"image": ("l_bag.png", make_png_bytes((20, 20, 25), (210, 30, 30)), "image/png")},
    )
    assert lost_resp.status_code == 201
    lost_item = db_session.get(Item, lost_resp.json()["id"])

    def _create_found(name: str, desc: str, loc: str) -> Item:
        r = client.post(
            "/api/v1/items/found",
            headers=finder_h,
            data={
                "item_name": name,
                "category": "bag",
                "description": desc,
                "color": "black",
                "location": loc,
            },
            files={"image": ("f.png", make_png_bytes((24, 24, 29), (205, 32, 32)), "image/png")},
        )
        assert r.status_code == 201
        return db_session.get(Item, r.json()["id"])

    f_high = _create_found(
        "Found Black Backpack High",
        "Dark backpack with red keychain near campus gate",
        "Campus Bus Stop B",
    )
    f_med = _create_found(
        "Found Bag Medium",
        "Black travel bag near library",
        "Central Library",
    )
    f_low = _create_found(
        "Found Pouch Low",
        "Small pouch found near canteen",
        "Campus Canteen",
    )

    # Clear auto-generated artifacts so threshold assertions below test exact boundaries cleanly
    db_session.query(Notification).delete()
    db_session.query(Match).delete()
    db_session.commit()

    ai_service = AIAgentService(test_settings)

    def _cand(found_id: int, score: float):
        return SimpleNamespace(
            overall_score=score,
            candidate_tier=SimpleNamespace(value="strong_candidate" if score >= 0.75 else "possible_candidate"),
            signal_breakdown=SimpleNamespace(
                image_similarity=score,
                semantic_similarity=score,
                attribute_compatibility=score,
                journey_compatibility=None,
                location_time_compatibility=None,
                evidence_coverage=0.8,
            ),
            explanation=SimpleNamespace(
                summary_text=f"Candidate {found_id} score {score:.2f}",
                review_recommendation=None,
            ),
        )

    # 1. High-priority match (0.82 >= 0.75) -> generates HIGH Smart Match Alert
    m_high = matching_service._persist_candidate_and_notify(
        db=db_session,
        ai_service=ai_service,
        lost_item=lost_item,
        lost_owner_name=owner["full_name"],
        found_db=f_high,
        cand=_cand(f_high.id, 0.82),
        should_notify=True,
    )

    # 2. Medium-priority match (0.55 <= 0.64 < 0.75) -> generates MEDIUM Smart Match Alert
    m_med = matching_service._persist_candidate_and_notify(
        db=db_session,
        ai_service=ai_service,
        lost_item=lost_item,
        lost_owner_name=owner["full_name"],
        found_db=f_med,
        cand=_cand(f_med.id, 0.64),
        should_notify=True,
    )

    # 3. Low-priority match (0.49 < 0.55) -> MUST NOT generate an alert
    m_low = matching_service._persist_candidate_and_notify(
        db=db_session,
        ai_service=ai_service,
        lost_item=lost_item,
        lost_owner_name=owner["full_name"],
        found_db=f_low,
        cand=_cand(f_low.id, 0.49),
        should_notify=True,
    )

    # 6. Repeated matching runs / reprocessing existing matches MUST NOT create duplicate alerts
    matching_service._persist_candidate_and_notify(
        db=db_session,
        ai_service=ai_service,
        lost_item=lost_item,
        lost_owner_name=owner["full_name"],
        found_db=f_high,
        cand=_cand(f_high.id, 0.84),
        should_notify=True,
    )
    # Direct duplicate call to notification_service must also be suppressed by event_key
    dup_res = notification_service.create_smart_match_alert(
        db=db_session,
        ai_service=ai_service,
        match_row=m_high,
        lost_item=lost_item,
        found_item=f_high,
    )

    owner_notifs_res = client.get("/api/v1/notifications", headers=owner_h)
    assert owner_notifs_res.status_code == 200
    owner_notifs = owner_notifs_res.json()["items"]
    assert len(owner_notifs) == 2
    assert owner_notifs_res.json()["unread_count"] == 2
    assert dup_res is not None

    by_match = {n["related_match_id"]: n for n in owner_notifs}
    assert set(by_match.keys()) == {m_high.id, m_med.id}
    assert m_low.id not in by_match

    high_n = by_match[m_high.id]
    assert high_n["title"] == "Possible Match Found!"
    assert "Black Backpack" in high_n["message"]
    assert "82%" in high_n["message"]
    assert high_n["extra_data"]["alert_kind"] == "smart_match"
    assert high_n["extra_data"]["match_priority"] == "high"
    assert high_n["extra_data"]["priority_label"] == "High"
    assert high_n["extra_data"]["similarity_percent"] == 82
    assert high_n["extra_data"]["found_location"] == "Campus Bus Stop B"
    assert "Dark backpack with red keychain" in high_n["extra_data"]["found_description"]
    assert high_n["extra_data"]["inbox_path"] == f"/inbox/{lost_item.id}"
    assert high_n["extra_data"]["match_path"] == f"/matches/{m_high.id}"

    med_n = by_match[m_med.id]
    assert med_n["extra_data"]["match_priority"] == "medium"
    assert med_n["extra_data"]["priority_label"] == "Medium"
    assert med_n["extra_data"]["similarity_percent"] == 64

    # 5. Finder does NOT receive an Owner Smart Match Alert
    finder_notifs = client.get("/api/v1/notifications", headers=finder_h).json()["items"]
    assert not any(n["notification_type"] == "potential_match" for n in finder_notifs)

    # Privacy check: never expose emails, phone numbers, verification answers, or image URLs
    raw = owner_notifs_res.text
    for secret in [
        "smart_finder@example.com",
        "+91-9000030002",
        "+91-9000030001",
        "TopSecret999",
        "/image",
    ]:
        assert secret not in raw

    # 8. Unauthorized users cannot inspect linked match details, inbox, or notifications
    assert client.get(f"/api/v1/matching/matches/{m_high.id}", headers=stranger_h).status_code == 403
    assert client.get(f"/api/v1/matching/inbox/{lost_item.id}", headers=stranger_h).status_code == 403
    assert client.get(f"/api/v1/matching/inbox/{lost_item.id}", headers=finder_h).status_code == 403
    assert client.patch(f"/api/v1/notifications/{high_n['id']}/read", headers=stranger_h).status_code == 403


def test_smart_match_alert_auto_matching_sse_delivery_and_failure_resilience(
    client: TestClient,
    monkeypatch,
) -> None:
    realtime_broker.clear()
    owner_h, owner = _reg_and_login(
        client, "SSE Match Owner", "smart_sse_owner@example.com", "+91-9000030011"
    )
    finder_h, finder = _reg_and_login(
        client, "SSE Match Finder", "smart_sse_finder@example.com", "+91-9000030012"
    )
    stranger_h, stranger = _reg_and_login(
        client, "SSE Match Stranger", "smart_sse_stranger@example.com", "+91-9000030013"
    )

    img_a = make_png_bytes((22, 22, 26), accent_rgb=(210, 30, 30))
    img_b = make_png_bytes((25, 25, 29), accent_rgb=(205, 35, 35))

    lost_res = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Red Tag Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag with red tag",
            "color": "black",
            "location": "Main Gate",
        },
        files={"image": ("lost.png", img_a, "image/png")},
    )
    assert lost_res.status_code == 201
    lost_id = lost_res.json()["id"]

    # 7. Real-time SSE event reaches ONLY Lost Item Owner when matching Found Item is submitted
    async def verify_sse_smart_alert() -> None:
        loop = asyncio.get_running_loop()
        with realtime_broker.subscribe(owner["id"]) as owner_q, realtime_broker.subscribe(
            finder["id"]
        ) as finder_q, realtime_broker.subscribe(stranger["id"]) as stranger_q:
            found_res = await loop.run_in_executor(
                None,
                lambda: client.post(
                    "/api/v1/items/found",
                    headers=finder_h,
                    data={
                        "item_name": "Black Bag with Red Tag",
                        "category": "bag",
                        "description": "Black laptop bag with red tag found at main gate",
                        "color": "black",
                        "location": "Main Gate",
                    },
                    files={"image": ("found.png", img_b, "image/png")},
                ),
            )
            assert found_res.status_code == 201

            await asyncio.sleep(0.05)
            owner_events = []
            while not owner_q.empty():
                owner_events.append(owner_q.get_nowait())
            assert any(
                ev["type"] == "notifications_updated"
                and ev.get("notification_type") == "potential_match"
                for ev in owner_events
            )
            assert finder_q.empty()
            assert stranger_q.empty()

    asyncio.run(verify_sse_smart_alert())

    owner_notifs = client.get("/api/v1/notifications", headers=owner_h).json()["items"]
    smart_alerts = [n for n in owner_notifs if n["notification_type"] == "potential_match"]
    assert len(smart_alerts) == 1
    assert smart_alerts[0]["title"] == "Possible Match Found!"
    assert smart_alerts[0]["related_item_id"] == lost_id

    # 9. Notification failure must never break found-item submission or AI matching persistence
    def _boom(*args, **kwargs):
        raise RuntimeError("Simulated notification failure")

    monkeypatch.setattr(notification_service, "create_smart_match_alert", _boom)
    found_res_2 = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Another Black Bag",
            "category": "bag",
            "description": "Black bag with red tag found near library",
            "color": "black",
            "location": "Main Gate",
        },
        files={"image": ("found2.png", img_b, "image/png")},
    )
    assert found_res_2.status_code == 201
    # Match was still saved despite notification failure
    matches = client.get("/api/v1/matching/my-matches", headers=owner_h).json()["lost_matches"]
    assert any(m["found_item_id"] == found_res_2.json()["id"] for m in matches)
