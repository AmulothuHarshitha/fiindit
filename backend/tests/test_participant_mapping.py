"""Regression tests verifying Lost Item Owner and Found Item Finder participant mapping across matches."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.match import Match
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


def test_finder_multiple_matches_preserve_exact_owner_and_finder_mapping_and_priority(
    client: TestClient,
    db_session: Session,
) -> None:
    harshitha_h, _ = _reg_and_login(
        client, "Harshitha Amulothu", "harshitha_map@example.com", "+91-9000010001"
    )
    rahul_h, _ = _reg_and_login(
        client, "Rahul Demo (DEMO DATA)", "rahul_map@example.com", "+91-9000010002"
    )
    prasnna_h, _ = _reg_and_login(
        client, "prasnna", "prasnna_map@example.com", "+91-9000010003"
    )

    lost_harshitha = client.post(
        "/api/v1/items/lost",
        headers=harshitha_h,
        data={
            "item_name": "Harshitha Campus Bag",
            "category": "bag",
            "description": "Black college bag lost near Vignan gate",
            "color": "black",
            "location": "Vignan University Gate",
            "private_features": '[{"feature_id": "pf1", "question": "Secret tag?", "answer": "HarshithaSecret1"}]',
        },
        files={"image": ("h_bag.png", make_png_bytes((20, 20, 25), (200, 30, 30)), "image/png")},
    ).json()

    lost_rahul = client.post(
        "/api/v1/items/lost",
        headers=rahul_h,
        data={
            "item_name": "Black Laptop Backpack (DEMO DATA)",
            "category": "bag",
            "description": "Demo black laptop backpack",
            "color": "black",
            "location": "College Bus Stop A",
        },
        files={"image": ("r_bag.png", make_png_bytes((25, 25, 30), (195, 35, 35)), "image/png")},
    ).json()

    found_prasnna = client.post(
        "/api/v1/items/found",
        headers=prasnna_h,
        data={
            "item_name": "Found Black Bag",
            "category": "bag",
            "description": "Black bag found at Vijayawada bus stand",
            "color": "black",
            "location": "Vijayawada Bus Stand",
        },
        files={"image": ("p_bag.png", make_png_bytes((22, 22, 28), (202, 32, 32)), "image/png")},
    ).json()

    db_session.query(Match).delete()
    m_harshitha = Match(
        lost_item_id=lost_harshitha["id"],
        found_item_id=found_prasnna["id"],
        overall_score=0.7533,
        evidence_coverage=0.85,
        explanation="Harshitha lost bag matched prasnna found bag.",
        status="verified",
    )
    # Deliberately insert Rahul match second (higher ID, lower unverified score)
    # to mirror Match #20 vs Match #21 ordering in production SQLite DB.
    m_rahul = Match(
        lost_item_id=lost_rahul["id"],
        found_item_id=found_prasnna["id"],
        overall_score=0.5511,
        evidence_coverage=1.0,
        explanation="Demo lost bag lower-tier match with prasnna found bag.",
        status="suggested",
    )
    db_session.add_all([m_harshitha, m_rahul])
    db_session.commit()
    db_session.refresh(m_harshitha)
    db_session.refresh(m_rahul)

    # 1. Inspect Match Detail & Handover Context for BOTH matches as Finder (prasnna)
    h_detail = client.get(
        f"/api/v1/matching/matches/{m_harshitha.id}", headers=prasnna_h
    ).json()
    assert h_detail["viewer_role"] == "finder"
    assert h_detail["lost_item_id"] == lost_harshitha["id"]
    h_handover = client.get(
        f"/api/v1/recovery-points/matches/{m_harshitha.id}/handover", headers=prasnna_h
    ).json()
    assert h_handover["owner_participant"]["display_name"] == "Harshitha Amulothu"
    assert h_handover["finder_participant"]["display_name"] == "prasnna"

    r_detail = client.get(
        f"/api/v1/matching/matches/{m_rahul.id}", headers=prasnna_h
    ).json()
    assert r_detail["viewer_role"] == "finder"
    assert r_detail["lost_item_id"] == lost_rahul["id"]
    r_handover = client.get(
        f"/api/v1/recovery-points/matches/{m_rahul.id}/handover", headers=prasnna_h
    ).json()
    assert r_handover["owner_participant"]["display_name"] == "Rahul Demo (DEMO DATA)"
    assert r_handover["finder_participant"]["display_name"] == "prasnna"

    # 2. Private chat header also preserves exact participant roles & names per match
    h_chat = client.get(f"/api/v1/chat/matches/{m_harshitha.id}", headers=prasnna_h).json()
    assert h_chat["owner_name"] == "Harshitha Amulothu"
    assert h_chat["finder_name"] == "prasnna"

    r_chat = client.get(f"/api/v1/chat/matches/{m_rahul.id}", headers=prasnna_h).json()
    assert r_chat["owner_name"] == "Rahul Demo (DEMO DATA)"
    assert r_chat["finder_name"] == "prasnna"

    # 3. Verified Harshitha match ranks BEFORE unverified suggested Rahul match on my-matches & my-handovers
    my_matches = client.get("/api/v1/matching/my-matches", headers=prasnna_h)
    assert my_matches.status_code == 200
    found_notices = my_matches.json()["found_matches"]
    assert [fn["match_id"] for fn in found_notices] == [m_harshitha.id, m_rahul.id]
    assert found_notices[0]["owner_display_name"] == "Harshitha Amulothu"
    assert found_notices[0]["lost_item_name"] == "Harshitha Campus Bag"
    assert found_notices[1]["owner_display_name"] == "Rahul Demo (DEMO DATA)"
    assert found_notices[1]["lost_item_name"] == "Black Laptop Backpack (DEMO DATA)"

    # Privacy: my-matches must not leak owner emails, phone numbers, exact location, or secret answers
    raw = my_matches.text
    for sensitive in [
        "harshitha_map@example.com",
        "rahul_map@example.com",
        "+91-9000010001",
        "+91-9000010002",
        "Vignan University Gate",
        "HarshithaSecret1",
    ]:
        assert sensitive not in raw

    handovers_resp = client.get(
        "/api/v1/recovery-points/matches/handover-contexts", headers=prasnna_h
    )
    assert handovers_resp.status_code == 200
    handovers = handovers_resp.json()
    assert [h["match_id"] for h in handovers] == [m_harshitha.id, m_rahul.id]
    assert handovers[0]["owner_participant"]["display_name"] == "Harshitha Amulothu"
    assert handovers[0]["finder_participant"]["display_name"] == "prasnna"
    assert handovers[1]["owner_participant"]["display_name"] == "Rahul Demo (DEMO DATA)"
    assert handovers[1]["finder_participant"]["display_name"] == "prasnna"
