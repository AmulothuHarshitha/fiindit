"""Tests for Private Owner-Finder Match Chat and explicit Location Coordination."""

import json
from fastapi.testclient import TestClient

from backend.tests.conftest import make_png_bytes, register_and_login


def _create_match(
    client: TestClient, owner_h: dict, finder_h: dict, tag: str = "bag"
) -> tuple:
    img_a = make_png_bytes((20, 22, 26), accent_rgb=(210, 30, 30))
    img_b = make_png_bytes((24, 26, 30), accent_rgb=(205, 35, 35))

    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": f"Lost {tag}",
            "category": "bag",
            "description": f"Black laptop {tag} with red tag",
            "color": "black",
            "private_features": '[{"feature_id": "pf1", "question": "Hidden code?", "answer": "VaultKey555"}]',
        },
        files={"image": (f"l_{tag}.png", img_a, "image/png")},
    ).json()
    found = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": f"Found {tag}",
            "category": "bag",
            "description": f"Black {tag} found near campus stop",
            "color": "black",
        },
        files={"image": (f"f_{tag}.png", img_b, "image/png")},
    ).json()
    res = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h)
    assert res.status_code == 200
    matched_id = next(
        m["match_id"] for m in res.json()["matches"] if m["found_item_id"] == found["id"]
    )
    return matched_id, lost, found


def test_owner_finder_private_chat_history_read_receipts_and_notifications(
    client: TestClient,
) -> None:
    client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Rahul Owner",
            "email": "chat_owner@example.com",
            "password": "StrongPassword1!",
            "phone_number": "+91-9000011111",
        },
    )
    owner_h = {
        "Authorization": f"Bearer {client.post('/api/v1/auth/login', json={'email': 'chat_owner@example.com', 'password': 'StrongPassword1!'}).json()['access_token']}"
    }

    client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Priya Finder",
            "email": "chat_finder@example.com",
            "password": "StrongPassword1!",
            "phone_number": "+91-9000022222",
        },
    )
    finder_h = {
        "Authorization": f"Bearer {client.post('/api/v1/auth/login', json={'email': 'chat_finder@example.com', 'password': 'StrongPassword1!'}).json()['access_token']}"
    }

    match_id, _, _ = _create_match(client, owner_h, finder_h)

    # Opening conversation creates one conversation per match
    conv_a = client.get(f"/api/v1/chat/matches/{match_id}", headers=owner_h)
    assert conv_a.status_code == 200
    assert conv_a.json()["user_role"] == "owner"
    assert conv_a.json()["messages"] == []

    # 1. Owner sends message to Finder
    sent_owner = client.post(
        f"/api/v1/chat/matches/{match_id}/messages",
        headers=owner_h,
        json={"message_type": "text", "content": "I have arrived at the handover point."},
    )
    assert sent_owner.status_code == 201
    m1 = sent_owner.json()
    assert m1["sender_name"] == "Rahul Owner"
    assert m1["sender_role"] == "owner"
    assert m1["is_read"] is False

    # Finder has 1 unread message & received chat_message notification
    f_unread = client.get("/api/v1/chat/unread-count", headers=finder_h).json()
    assert f_unread["unread_count"] == 1
    assert f_unread["by_match"][str(match_id)] == 1

    f_notifs = client.get("/api/v1/notifications", headers=finder_h).json()["items"]
    chat_notifs = [n for n in f_notifs if n["notification_type"] == "chat_message"]
    assert len(chat_notifs) == 1
    assert chat_notifs[0]["related_match_id"] == match_id
    # Privacy check: no emails, phone numbers, or verification answers in notification or chat
    for dump in (json.dumps(chat_notifs), sent_owner.text):
        assert "+91-9000011111" not in dump
        assert "+91-9000022222" not in dump
        assert "chat_owner@example.com" not in dump
        assert "VaultKey555" not in dump

    # 2. Finder loads conversation history and marks Owner's message as read
    conv_f = client.get(f"/api/v1/chat/matches/{match_id}", headers=finder_h)
    assert conv_f.status_code == 200
    assert conv_f.json()["conversation_id"] == conv_a.json()["conversation_id"]
    assert conv_f.json()["unread_count"] == 1
    assert len(conv_f.json()["messages"]) == 1

    marked = client.patch(f"/api/v1/chat/matches/{match_id}/read", headers=finder_h)
    assert marked.status_code == 200
    assert marked.json()["marked_read"] == 1
    assert client.get("/api/v1/chat/unread-count", headers=finder_h).json()["unread_count"] == 0

    # 3. Finder replies to Owner -> Owner sees history chronologically and Owner's message shows read=True
    reply_f = client.post(
        f"/api/v1/chat/matches/{match_id}/messages",
        headers=finder_h,
        json={"message_type": "text", "content": "I am near the security desk."},
    )
    assert reply_f.status_code == 201
    assert reply_f.json()["sender_role"] == "finder"

    conv_owner_reopened = client.get(
        f"/api/v1/chat/matches/{match_id}", headers=owner_h
    ).json()
    assert len(conv_owner_reopened["messages"]) == 2
    assert conv_owner_reopened["messages"][0]["content"] == "I have arrived at the handover point."
    assert conv_owner_reopened["messages"][0]["is_read"] is True
    assert conv_owner_reopened["messages"][1]["content"] == "I am near the security desk."
    assert conv_owner_reopened["unread_count"] == 1


def test_chat_explicit_location_consent_recovery_point_and_sanitization(
    client: TestClient, admin_user
) -> None:
    owner_h, _ = register_and_login(client, "Loc Owner", "chat_loc_o@example.com")
    finder_h, _ = register_and_login(client, "Loc Finder", "chat_loc_f@example.com")
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()["access_token"]
    admin_h = {"Authorization": f"Bearer {admin_tok}"}

    rp = client.post(
        "/api/v1/recovery-points",
        headers=admin_h,
        json={
            "name": "Gate 1 Desk (DEMO DATA)",
            "location": "Campus Gate 1 Lobby",
            "landmark": "Beside Security Office",
            "latitude": 16.2334,
            "longitude": 80.5509,
            "is_synthetic_demo": True,
        },
    ).json()

    match_id, _, _ = _create_match(client, owner_h, finder_h, tag="backpack")

    # Location share without explicit consent MUST fail validation (422)
    no_consent = client.post(
        f"/api/v1/chat/matches/{match_id}/messages",
        headers=finder_h,
        json={
            "message_type": "location",
            "content": "Here I am",
            "latitude": 16.2338,
            "longitude": 80.5512,
            "location_label": "Main Gate",
            "location_source": "gps_explicit",
            "explicit_location_consent": False,
        },
    )
    assert no_consent.status_code == 422

    # Valid explicit GPS consent works cleanly
    with_consent = client.post(
        f"/api/v1/chat/matches/{match_id}/messages",
        headers=finder_h,
        json={
            "message_type": "location",
            "content": "I am waiting near the main entrance.",
            "latitude": 16.2338,
            "longitude": 80.5512,
            "location_label": "Main Entrance Gate",
            "location_source": "gps_explicit",
            "explicit_location_consent": True,
        },
    )
    assert with_consent.status_code == 201
    loc_data = with_consent.json()
    assert loc_data["shared_latitude"] == 16.2338
    assert loc_data["shared_longitude"] == 80.5512
    assert (
        loc_data["google_maps_url"]
        == "https://www.google.com/maps/dir/?api=1&destination=16.2338,80.5512"
    )

    # Sending recovery point as clickable map link works
    rp_msg = client.post(
        f"/api/v1/chat/matches/{match_id}/messages",
        headers=owner_h,
        json={
            "message_type": "recovery_point",
            "recovery_point_id": rp["id"],
            "content": "",
        },
    )
    assert rp_msg.status_code == 201
    assert "Gate 1 Desk" in rp_msg.json()["content"]
    assert (
        rp_msg.json()["google_maps_url"]
        == "https://www.google.com/maps/dir/?api=1&destination=16.2334,80.5509"
    )

    # Empty message & too-long message rejected; raw HTML angle brackets stripped cleanly
    assert (
        client.post(
            f"/api/v1/chat/matches/{match_id}/messages",
            headers=owner_h,
            json={"message_type": "text", "content": "   "},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/v1/chat/matches/{match_id}/messages",
            headers=owner_h,
            json={"message_type": "text", "content": "x" * 1005},
        ).status_code
        == 422
    )
    xss_clean = client.post(
        f"/api/v1/chat/matches/{match_id}/messages",
        headers=owner_h,
        json={"message_type": "text", "content": "<script>alert(1)</script>Waiting outside"},
    )
    assert xss_clean.status_code == 201
    assert "<script>" not in xss_clean.json()["content"]


def test_chat_blocks_unrelated_users_and_isolates_conversations_across_matches(
    client: TestClient, admin_user
) -> None:
    owner1_h, _ = register_and_login(client, "Owner One", "chat_iso_o1@example.com")
    finder1_h, _ = register_and_login(client, "Finder One", "chat_iso_f1@example.com")
    owner2_h, _ = register_and_login(client, "Owner Two", "chat_iso_o2@example.com")
    finder2_h, _ = register_and_login(client, "Finder Two", "chat_iso_f2@example.com")
    outsider_h, _ = register_and_login(client, "Stranger", "chat_stranger@example.com")
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()["access_token"]
    admin_h = {"Authorization": f"Bearer {admin_tok}"}

    match_1, _, _ = _create_match(client, owner1_h, finder1_h, tag="matchone")
    match_2, _, _ = _create_match(client, owner2_h, finder2_h, tag="matchtwo")

    client.post(
        f"/api/v1/chat/matches/{match_1}/messages",
        headers=owner1_h,
        json={"message_type": "text", "content": "Secret match one message"},
    )
    client.post(
        f"/api/v1/chat/matches/{match_2}/messages",
        headers=owner2_h,
        json={"message_type": "text", "content": "Secret match two message"},
    )

    # Unrelated users (stranger, another match's participants, and even admin) receive 403 on match_1 chat
    for blocked_h in (outsider_h, owner2_h, finder2_h, admin_h):
        assert client.get(f"/api/v1/chat/matches/{match_1}", headers=blocked_h).status_code == 403
        assert (
            client.post(
                f"/api/v1/chat/matches/{match_1}/messages",
                headers=blocked_h,
                json={"message_type": "text", "content": "Intrusion"},
            ).status_code
            == 403
        )
        assert (
            client.patch(f"/api/v1/chat/matches/{match_1}/read", headers=blocked_h).status_code
            == 403
        )

    assert client.get("/api/v1/chat/unread-count", headers=outsider_h).json()["unread_count"] == 0

    # Isolation check: Match 1 history never contains Match 2 messages and vice versa
    c1 = client.get(f"/api/v1/chat/matches/{match_1}", headers=finder1_h).json()
    c2 = client.get(f"/api/v1/chat/matches/{match_2}", headers=finder2_h).json()
    assert [m["content"] for m in c1["messages"]] == ["Secret match one message"]
    assert [m["content"] for m in c2["messages"]] == ["Secret match two message"]


def test_chat_surfaces_participant_proposed_handover_location(
    client: TestClient,
) -> None:
    owner_h, _ = register_and_login(client, "Custom Chat Owner", "chat_cp_o@example.com")
    finder_h, _ = register_and_login(client, "Custom Chat Finder", "chat_cp_f@example.com")
    outsider_h, _ = register_and_login(client, "Custom Chat Stranger", "chat_cp_s@example.com")

    match_id, _, _ = _create_match(client, owner_h, finder_h, tag="cpchat")

    # Propose & accept participant location
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/propose-location",
            headers=owner_h,
            json={
                "place_name": "Campus Bus Shelter",
                "address": "Vadlamudi Main Stop",
                "landmark": "Near Entry Arch",
                "latitude": 16.2345,
                "longitude": 80.5512,
            },
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
            headers=finder_h,
            json={"decision": "accept"},
        ).status_code
        == 200
    )

    conv = client.get(f"/api/v1/chat/matches/{match_id}", headers=finder_h)
    assert conv.status_code == 200
    rp_ref = conv.json()["recovery_point"]
    assert rp_ref is not None
    assert rp_ref["id"] == 0
    assert rp_ref["is_participant_proposed"] is True
    assert rp_ref["mutually_agreed"] is True
    assert rp_ref["name"] == "Campus Bus Shelter"

    # Participant shares the agreed custom meeting location using consented location message
    shared = client.post(
        f"/api/v1/chat/matches/{match_id}/messages",
        headers=owner_h,
        json={
            "message_type": "location",
            "latitude": rp_ref["latitude"],
            "longitude": rp_ref["longitude"],
            "location_label": rp_ref["name"],
            "location_source": "recovery_point",
            "explicit_location_consent": True,
            "content": "Shared agreed meeting point",
        },
    )
    assert shared.status_code == 201
    assert shared.json()["location_source"] == "recovery_point"
    assert client.get(f"/api/v1/chat/matches/{match_id}", headers=outsider_h).status_code == 403
