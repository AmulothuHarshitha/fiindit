"""Tests for Lost Item Match Inbox - Multiple Finder Management and privacy rules."""

from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.item import Item
from app.models.match import Match
from backend.tests.conftest import make_png_bytes, register_and_login


def _register_with_contact(client: TestClient, full_name: str, email: str, phone: str):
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


def test_single_lost_item_multiple_finders_grouping_ordering_and_images(
    client: TestClient,
    db_session: Session,
) -> None:
    owner_h, owner_user = _register_with_contact(
        client, "Rahul Owner", "inbox_owner1@example.com", "+91-9000011111"
    )
    finder1_h, finder1 = _register_with_contact(
        client, "Priya FinderOne", "inbox_finder1@example.com", "+91-9000022221"
    )
    finder2_h, finder2 = _register_with_contact(
        client, "Kiran FinderTwo", "inbox_finder2@example.com", "+91-9000022222"
    )
    finder3_h, finder3 = _register_with_contact(
        client, "Meera FinderThree", "inbox_finder3@example.com", "+91-9000022223"
    )

    lost_resp = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Laptop Bag",
            "category": "bag",
            "description": "Black laptop backpack with a red keychain",
            "color": "black",
            "private_features": '[{"feature_id": "pf1", "question": "Hidden zip tag?", "answer": "SecretBagCode99"}]',
        },
        files={"image": ("lost_bag.png", make_png_bytes((20, 20, 25), (210, 30, 30)), "image/png")},
    )
    assert lost_resp.status_code == 201
    lost_id = lost_resp.json()["id"]

    now = datetime.now(timezone.utc)
    found1 = client.post(
        "/api/v1/items/found",
        headers=finder1_h,
        data={
            "item_name": "Black Backpack Alpha",
            "category": "bag",
            "description": "Dark backpack with small red keychain found near Bus Stop A",
            "color": "black",
            "location": "Campus Bus Stop A",
            "location_category": "bus",
        },
        files={"image": ("f1.png", make_png_bytes((22, 22, 28), (205, 32, 32)), "image/png")},
    ).json()
    found2 = client.post(
        "/api/v1/items/found",
        headers=finder2_h,
        data={
            "item_name": "Dark Bag Beta",
            "category": "bag",
            "description": "Bag found near Library",
            "color": "black",
            "location": "Central Library",
            "location_category": "college",
        },
        files={"image": ("f2.png", make_png_bytes((40, 40, 45), (120, 50, 50)), "image/png")},
    ).json()
    found3 = client.post(
        "/api/v1/items/found",
        headers=finder3_h,
        data={
            "item_name": "Grey Shoulder Bag Gamma",
            "category": "bag",
            "description": "Bag found near Main Gate",
            "color": "grey",
            "location": "Main Gate",
            "location_category": "college",
        },
        files={"image": ("f3.png", make_png_bytes((110, 110, 120)), "image/png")},
    ).json()

    # Adjust timestamps cleanly and assign deterministic distinct stored scores across tiers
    # (high >= 0.72, medium >= 0.50, low < 0.50) without modifying AI weights.
    db_f1 = db_session.get(Item, found1["id"])
    db_f2 = db_session.get(Item, found2["id"])
    db_f3 = db_session.get(Item, found3["id"])
    db_f1.reported_at = now - timedelta(hours=3)
    db_f2.reported_at = now - timedelta(hours=1)
    db_f3.reported_at = now - timedelta(hours=2)

    db_session.query(Match).filter(Match.lost_item_id == lost_id).delete()
    m_low = Match(
        lost_item_id=lost_id,
        found_item_id=found3["id"],
        overall_score=0.41,
        evidence_coverage=0.8,
        explanation="Low tier similarity check.",
        status="suggested",
    )
    m_high = Match(
        lost_item_id=lost_id,
        found_item_id=found1["id"],
        overall_score=0.88,
        evidence_coverage=0.9,
        explanation="High tier visual and semantic similarity.",
        status="suggested",
    )
    m_med = Match(
        lost_item_id=lost_id,
        found_item_id=found2["id"],
        overall_score=0.63,
        evidence_coverage=0.85,
        explanation="Medium tier category and attribute similarity.",
        status="suggested",
    )
    db_session.add_all([m_low, m_high, m_med])
    db_session.commit()
    db_session.refresh(m_high)
    db_session.refresh(m_med)
    db_session.refresh(m_low)

    overview_res = client.get("/api/v1/matching/inbox", headers=owner_h)
    assert overview_res.status_code == 200
    items = overview_res.json()["items"]
    assert len(items) == 1
    assert items[0]["lost_item_id"] == lost_id
    assert items[0]["total_matches"] == 3
    assert items[0]["highest_score"] == 0.88
    assert items[0]["contacted_finders"] == 0
    assert items[0]["pending_conversations"] == 3
    assert items[0]["high_matches"] == 1
    assert items[0]["medium_matches"] == 1
    assert items[0]["low_matches"] == 1

    detail_res = client.get(f"/api/v1/matching/inbox/{lost_id}", headers=owner_h)
    assert detail_res.status_code == 200
    payload = detail_res.json()
    candidates = payload["candidates"]
    assert [c["overall_score"] for c in candidates] == [0.88, 0.63, 0.41]
    assert [c["priority_level"] for c in candidates] == ["high", "medium", "low"]
    assert [c["priority_label"] for c in candidates] == [
        "High Match",
        "Medium Match",
        "Low Match",
    ]
    assert candidates[0]["finder_display_name"] == "Priya FinderOne"
    assert candidates[0]["found_location"] == "Campus Bus Stop A"
    assert "never proof of legal ownership" in payload["score_disclaimer"]

    # Owner can view candidate found thumbnail via strictly scoped inbox image endpoint,
    # while direct /items/{found_id}/image stays protected (403).
    thumb_url = candidates[0]["found_item_image_url"]
    assert thumb_url.startswith(f"/api/v1/matching/inbox/{lost_id}/matches/{m_high.id}/found-image")
    assert client.get(thumb_url, headers=owner_h).status_code == 200
    assert client.get(f"/api/v1/items/{found1['id']}/image", headers=owner_h).status_code == 403

    # Privacy checks: no emails, phone numbers, or private answers exposed anywhere.
    raw_text = detail_res.text
    for secret in [
        "inbox_finder1@example.com",
        "+91-9000022221",
        "+91-9000011111",
        "SecretBagCode99",
    ]:
        assert secret not in raw_text


def test_multiple_lost_items_isolated_contacting_and_filtering_pagination(
    client: TestClient,
    db_session: Session,
) -> None:
    owner_h, _ = register_and_login(client, "Asha Owner", "multi_owner@example.com")
    finder1_h, _ = register_and_login(client, "Finder Alpha", "multi_f1@example.com")
    finder2_h, _ = register_and_login(client, "Finder Beta", "multi_f2@example.com")
    finder3_h, _ = register_and_login(client, "Finder Gamma", "multi_f3@example.com")
    outsider_h, _ = register_and_login(client, "Stranger User", "multi_stranger@example.com")

    bag = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "My Lost Bag",
            "category": "bag",
            "description": "Navy bag",
            "color": "blue",
            "private_features": '[{"feature_id": "pf1", "question": "Pocket note?", "answer": "AlphaWallet7"}]',
        },
        files={"image": ("bag.png", make_png_bytes((20, 30, 80)), "image/png")},
    ).json()

    wallet = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "My Lost Wallet",
            "category": "wallet",
            "description": "Brown leather wallet",
            "color": "brown",
        },
        files={"image": ("wallet.png", make_png_bytes((110, 70, 40)), "image/png")},
    ).json()

    f_bag_1 = client.post(
        "/api/v1/items/found",
        headers=finder1_h,
        data={"item_name": "Found Bag 1", "category": "bag", "description": "Navy bag A", "color": "blue"},
        files={"image": ("fb1.png", make_png_bytes((22, 32, 82)), "image/png")},
    ).json()
    f_bag_2 = client.post(
        "/api/v1/items/found",
        headers=finder2_h,
        data={"item_name": "Found Bag 2", "category": "bag", "description": "Navy bag B", "color": "blue"},
        files={"image": ("fb2.png", make_png_bytes((24, 34, 84)), "image/png")},
    ).json()
    f_bag_3 = client.post(
        "/api/v1/items/found",
        headers=finder3_h,
        data={"item_name": "Found Bag 3", "category": "bag", "description": "Blue pouch", "color": "blue"},
        files={"image": ("fb3.png", make_png_bytes((30, 40, 90)), "image/png")},
    ).json()
    f_wallet = client.post(
        "/api/v1/items/found",
        headers=finder2_h,
        data={"item_name": "Found Wallet", "category": "wallet", "description": "Brown wallet", "color": "brown"},
        files={"image": ("fw.png", make_png_bytes((108, 68, 38)), "image/png")},
    ).json()

    now = datetime.now(timezone.utc)
    db_session.get(Item, f_bag_1["id"]).reported_at = now - timedelta(hours=5)
    db_session.get(Item, f_bag_2["id"]).reported_at = now - timedelta(hours=1)
    db_session.get(Item, f_bag_3["id"]).reported_at = now - timedelta(hours=3)
    db_session.query(Match).delete()

    mb1 = Match(lost_item_id=bag["id"], found_item_id=f_bag_1["id"], overall_score=0.91, evidence_coverage=0.9, explanation="Top bag match", status="suggested")
    mb2 = Match(lost_item_id=bag["id"], found_item_id=f_bag_2["id"], overall_score=0.64, evidence_coverage=0.8, explanation="Second bag match", status="suggested")
    mb3 = Match(lost_item_id=bag["id"], found_item_id=f_bag_3["id"], overall_score=0.39, evidence_coverage=0.7, explanation="Third bag match", status="suggested")
    mw1 = Match(lost_item_id=wallet["id"], found_item_id=f_wallet["id"], overall_score=0.84, evidence_coverage=0.9, explanation="Wallet match", status="suggested")
    db_session.add_all([mb1, mb2, mb3, mw1])
    db_session.commit()
    for m in (mb1, mb2, mb3, mw1):
        db_session.refresh(m)

    # Owner contacts Finder Alpha on mb1 ONLY
    send_res = client.post(
        f"/api/v1/chat/matches/{mb1.id}/messages",
        headers=owner_h,
        json={"message_type": "text", "content": "Hi, does this bag have a green lanyard inside?"},
    )
    assert send_res.status_code == 201

    # Finder Alpha replies so Owner gets 1 unread on mb1 only; Finder Beta sends message on mw1
    assert (
        client.post(
            f"/api/v1/chat/matches/{mb1.id}/messages",
            headers=finder1_h,
            json={"message_type": "text", "content": "Yes, checked at security desk!"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/chat/matches/{mw1.id}/messages",
            headers=finder2_h,
            json={"message_type": "text", "content": "Found your wallet near canteen."},
        ).status_code
        == 201
    )

    # Contacting Finder Alpha must NOT affect mb2/mb3, verification, return status, or wallet group.
    # Because Finder Alpha replied (unread=1), all 3 need owner attention until marked read.
    bag_inbox = client.get(f"/api/v1/matching/inbox/{bag['id']}", headers=owner_h).json()
    assert bag_inbox["lost_item"]["total_matches"] == 3
    assert bag_inbox["lost_item"]["contacted_finders"] == 1
    assert bag_inbox["lost_item"]["pending_conversations"] == 3
    assert bag_inbox["lost_item"]["unread_messages"] == 1

    # Marking mb1 read reduces unread_messages to 0 and pending_conversations to the 2 uncontacted matches
    assert client.patch(f"/api/v1/chat/matches/{mb1.id}/read", headers=owner_h).status_code == 200
    bag_inbox = client.get(f"/api/v1/matching/inbox/{bag['id']}", headers=owner_h).json()
    assert bag_inbox["lost_item"]["pending_conversations"] == 2
    assert bag_inbox["lost_item"]["unread_messages"] == 0
    c_map = {c["match_id"]: c for c in bag_inbox["candidates"]}
    assert c_map[mb1.id]["owner_contacted"] is True
    assert c_map[mb1.id]["unread_count"] == 0
    assert c_map[mb1.id]["verification_completed"] is False
    assert c_map[mb1.id]["is_returned"] is False
    assert c_map[mb2.id]["owner_contacted"] is False
    assert c_map[mb2.id]["unread_count"] == 0
    assert c_map[mb3.id]["owner_contacted"] is False

    # Chat conversations stay strictly isolated by match_id
    conv_mb1 = client.get(f"/api/v1/chat/matches/{mb1.id}", headers=owner_h).json()["messages"]
    conv_mb2 = client.get(f"/api/v1/chat/matches/{mb2.id}", headers=owner_h).json()["messages"]
    assert len(conv_mb1) == 2
    assert conv_mb2 == []

    # Wallet group remains completely independent
    wallet_inbox = client.get(f"/api/v1/matching/inbox/{wallet['id']}", headers=owner_h).json()
    assert wallet_inbox["lost_item"]["total_matches"] == 1
    assert wallet_inbox["lost_item"]["contacted_finders"] == 0
    assert wallet_inbox["lost_item"]["unread_messages"] == 1

    # Filters & sorting
    contacted_only = client.get(
        f"/api/v1/matching/inbox/{bag['id']}?filter_by=contacted", headers=owner_h
    ).json()["candidates"]
    assert [c["match_id"] for c in contacted_only] == [mb1.id]

    uncontacted_only = client.get(
        f"/api/v1/matching/inbox/{bag['id']}?filter_by=uncontacted", headers=owner_h
    ).json()["candidates"]
    assert [c["match_id"] for c in uncontacted_only] == [mb2.id, mb3.id]

    recent_sorted = client.get(
        f"/api/v1/matching/inbox/{bag['id']}?sort_by=recent_found", headers=owner_h
    ).json()["candidates"]
    assert [c["match_id"] for c in recent_sorted] == [mb2.id, mb3.id, mb1.id]

    oldest_sorted = client.get(
        f"/api/v1/matching/inbox/{bag['id']}?sort_by=oldest_found", headers=owner_h
    ).json()["candidates"]
    assert [c["match_id"] for c in oldest_sorted] == [mb1.id, mb3.id, mb2.id]

    # Pagination
    p1 = client.get(
        f"/api/v1/matching/inbox/{bag['id']}?page=1&page_size=2", headers=owner_h
    ).json()
    p2 = client.get(
        f"/api/v1/matching/inbox/{bag['id']}?page=2&page_size=2", headers=owner_h
    ).json()
    assert p1["meta"]["total_items"] == 3
    assert p1["meta"]["total_pages"] == 2
    assert [c["match_id"] for c in p1["candidates"]] == [mb1.id, mb2.id]
    assert [c["match_id"] for c in p2["candidates"]] == [mb3.id]

    # Ownership verification & returned filters remain functional through real verification workflow
    start_ver = client.post(
        f"/api/v1/verification/{mb1.id}/start",
        headers=owner_h,
        json={},
    )
    assert start_ver.status_code == 200
    questions = start_ver.json()["questions"]
    qid = questions[0]["question_id"]
    submit_ver = client.post(
        f"/api/v1/verification/{mb1.id}/answer",
        headers=owner_h,
        json={"submitted_answers": {qid: "AlphaWallet7"}},
    )
    assert submit_ver.status_code == 200
    assert submit_ver.json()["status"] == "verified"

    verified_only = client.get(
        f"/api/v1/matching/inbox/{bag['id']}?filter_by=verified", headers=owner_h
    ).json()["candidates"]
    assert [c["match_id"] for c in verified_only] == [mb1.id]
    assert verified_only[0]["verification_completed"] is True

    # Unauthorized access blocked (Finder, Outsider receive 403)
    assert client.get(f"/api/v1/matching/inbox/{bag['id']}", headers=finder1_h).status_code == 403
    assert client.get(f"/api/v1/matching/inbox/{bag['id']}", headers=outsider_h).status_code == 403
    assert (
        client.get(
            f"/api/v1/matching/inbox/{bag['id']}/matches/{mb1.id}/found-image",
            headers=outsider_h,
        ).status_code
        == 403
    )
