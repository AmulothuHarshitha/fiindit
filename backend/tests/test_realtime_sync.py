"""Tests for real-time handover & notification SSE synchronization and security boundaries."""

import asyncio
import json
from fastapi.testclient import TestClient

from app.services import notification_service
from app.services.realtime_service import realtime_broker
from backend.tests.conftest import make_png_bytes, register_and_login


def test_realtime_sse_requires_auth_and_streams_connected_event(
    client: TestClient,
) -> None:
    realtime_broker.clear()
    # Unauthenticated and bogus tokens must be rejected
    assert client.get("/api/v1/realtime/events").status_code == 401
    assert (
        client.get(
            "/api/v1/realtime/events",
            headers={"Authorization": "Bearer invalid-jwt"},
        ).status_code
        == 401
    )

    user_h, user = register_and_login(client, "SSE User", "sse_user@example.com")
    resp = client.get("/api/v1/realtime/events?max_events=1", headers=user_h)
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/event-stream")
    assert "event: connected" in resp.text
    assert f'"user_id": {user["id"]}' in resp.text


def test_realtime_broker_routes_handover_updates_only_to_owner_and_finder(
    client: TestClient, admin_user
) -> None:
    realtime_broker.clear()
    owner_h, owner = register_and_login(client, "RT Owner", "rt_owner@example.com")
    finder_h, finder = register_and_login(client, "RT Finder", "rt_finder@example.com")
    outsider_h, outsider = register_and_login(
        client, "RT Outsider", "rt_outsider@example.com"
    )
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()["access_token"]
    admin_h = {"Authorization": f"Bearer {admin_tok}"}

    rp = client.post(
        "/api/v1/recovery-points",
        headers=admin_h,
        json={
            "name": "Realtime Desk (DEMO DATA)",
            "location": "Campus Gate Lobby",
            "landmark": "Near Reception",
            "latitude": 16.2334,
            "longitude": 80.5509,
            "is_synthetic_demo": True,
        },
    ).json()

    img_a = make_png_bytes((22, 22, 26), accent_rgb=(210, 30, 30))
    img_b = make_png_bytes((25, 25, 29), accent_rgb=(205, 35, 35))
    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag",
            "color": "black",
            "private_features": '[{"feature_id": "pf1", "question": "Code?", "answer": "UltraSecret42"}]',
        },
        files={"image": ("l.png", img_a, "image/png")},
    ).json()
    client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Dark Backpack",
            "category": "bag",
            "description": "Black backpack found",
            "color": "black",
        },
        files={"image": ("f.png", img_b, "image/png")},
    )
    match_id = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h).json()[
        "matches"
    ][0]["match_id"]

    async def verify_events() -> None:
        loop = asyncio.get_running_loop()
        with realtime_broker.subscribe(owner["id"]) as owner_q, realtime_broker.subscribe(
            finder["id"]
        ) as finder_q, realtime_broker.subscribe(outsider["id"]) as outsider_q:
            # 1. Owner proposes participant handover location -> Finder & Owner receive handover_updated, Finder receives notification update
            res_prop = await loop.run_in_executor(
                None,
                lambda: client.post(
                    f"/api/v1/recovery-points/matches/{match_id}/propose-location",
                    headers=owner_h,
                    json={
                        "place_name": rp["name"],
                        "address": rp["location"],
                        "landmark": rp["landmark"],
                        "latitude": rp["latitude"],
                        "longitude": rp["longitude"],
                    },
                ),
            )
            assert res_prop.status_code == 200
            await asyncio.sleep(0.05)

            owner_events_1 = []
            while not owner_q.empty():
                owner_events_1.append(owner_q.get_nowait())
            finder_events_1 = []
            while not finder_q.empty():
                finder_events_1.append(finder_q.get_nowait())

            assert any(
                e["type"] == "handover_updated" and e.get("match_id") == match_id
                for e in owner_events_1
            )
            assert any(
                e["type"] == "handover_updated" and e.get("match_id") == match_id
                for e in finder_events_1
            )
            assert any(e["type"] == "notifications_updated" for e in finder_events_1)
            assert outsider_q.empty()

            # 2. Finder accepts proposed location -> both receive handover_updated & handover_location_confirmed notification update
            res_agree = await loop.run_in_executor(
                None,
                lambda: client.post(
                    f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
                    headers=finder_h,
                    json={"decision": "accept"},
                ),
            )
            assert res_agree.status_code == 200
            assert res_agree.json()["mutually_agreed"] is True
            await asyncio.sleep(0.05)

            owner_events_2 = []
            while not owner_q.empty():
                owner_events_2.append(owner_q.get_nowait())
            finder_events_2 = []
            while not finder_q.empty():
                finder_events_2.append(finder_q.get_nowait())

            assert any(
                e["type"] == "handover_updated" and e.get("match_id") == match_id
                for e in owner_events_2
            )
            assert any(
                e["type"] == "notifications_updated"
                and e.get("notification_type") == "handover_location_confirmed"
                for e in owner_events_2
            )
            assert any(
                e["type"] == "handover_updated" and e.get("match_id") == match_id
                for e in finder_events_2
            )
            assert any(
                e["type"] == "notifications_updated"
                and e.get("notification_type") == "handover_location_confirmed"
                for e in finder_events_2
            )
            assert outsider_q.empty()

            # Event payloads must NEVER leak private verification secrets or PII
            all_text = json.dumps(owner_events_2 + finder_events_2)
            assert "UltraSecret42" not in all_text
            assert "rt_owner@example.com" not in all_text
            assert "rt_finder@example.com" not in all_text

            # 3. Outsider still has zero notifications
            outsider_res = await loop.run_in_executor(
                None, lambda: client.get("/api/v1/notifications", headers=outsider_h)
            )
            assert outsider_res.json()["items"] == []

    asyncio.run(verify_events())


def test_duplicate_notification_event_key_suppresses_duplicate_realtime_event(
    client: TestClient, db_session
) -> None:
    realtime_broker.clear()
    u_h, u = register_and_login(client, "Dedup User", "rt_dedup@example.com")

    async def verify_dedup() -> None:
        loop = asyncio.get_running_loop()
        with realtime_broker.subscribe(u["id"]) as q:
            await loop.run_in_executor(
                None,
                lambda: notification_service.create_notification(
                    db=db_session,
                    user_id=u["id"],
                    title="Confirmed",
                    message="Handover ready",
                    notification_type="handover_location_confirmed",
                    related_match_id=None,
                    event_key="dedup:m77:u1",
                ),
            )
            # Duplicate event_key must NOT create another DB row or emit another SSE event
            await loop.run_in_executor(
                None,
                lambda: notification_service.create_notification(
                    db=db_session,
                    user_id=u["id"],
                    title="Confirmed",
                    message="Handover ready",
                    notification_type="handover_location_confirmed",
                    related_match_id=None,
                    event_key="dedup:m77:u1",
                ),
            )
            await asyncio.sleep(0.05)

            events = []
            while not q.empty():
                events.append(q.get_nowait())
            assert len(events) == 1
            assert events[0]["type"] == "notifications_updated"
            assert events[0]["action"] == "created"

            # Marking read triggers read sync update
            notifs = client.get("/api/v1/notifications", headers=u_h).json()["items"]
            assert len(notifs) == 1
            client.patch(f"/api/v1/notifications/{notifs[0]['id']}/read", headers=u_h)
            await asyncio.sleep(0.05)
            read_events = []
            while not q.empty():
                read_events.append(q.get_nowait())
            assert any(e.get("action") == "read" for e in read_events)

    asyncio.run(verify_dedup())
