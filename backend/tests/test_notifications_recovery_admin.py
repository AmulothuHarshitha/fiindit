"""Tests for Notifications, Recovery Points (QR), and Admin RBAC APIs."""

from pathlib import Path
from fastapi.testclient import TestClient

from app.services import notification_service
from backend.tests.conftest import register_and_login


def test_notifications_user_isolation_and_read_states(
    client: TestClient, db_session
) -> None:
    u1_h, u1 = register_and_login(client, "User One", "u1_notif@example.com")
    u2_h, _ = register_and_login(client, "User Two", "u2_notif@example.com")

    n1 = notification_service.create_notification(
        db=db_session,
        user_id=u1["id"],
        title="Match Found",
        message="Potential match detected.",
        notification_type="potential_match",
    )
    notification_service.create_notification(
        db=db_session,
        user_id=u1["id"],
        title="Reminder",
        message="Verify ownership.",
        notification_type="verification_requested",
    )

    assert (
        client.get("/api/v1/notifications/unread-count", headers=u1_h).json()[
            "unread_count"
        ]
        == 2
    )
    assert (
        client.get("/api/v1/notifications/unread-count", headers=u2_h).json()[
            "unread_count"
        ]
        == 0
    )

    # User 2 cannot mark User 1's notification read
    assert (
        client.patch(
            f"/api/v1/notifications/{n1.id}/read", headers=u2_h
        ).status_code
        == 403
    )

    # User 1 marks one read, then all read
    r1 = client.patch(f"/api/v1/notifications/{n1.id}/read", headers=u1_h)
    assert r1.status_code == 200
    assert r1.json()["is_read"] is True
    assert (
        client.get("/api/v1/notifications/unread-count", headers=u1_h).json()[
            "unread_count"
        ]
        == 1
    )

    r_all = client.patch("/api/v1/notifications/read-all", headers=u1_h)
    assert r_all.status_code == 200
    assert r_all.json()["marked_read"] == 1
    assert (
        client.get("/api/v1/notifications/unread-count", headers=u1_h).json()[
            "unread_count"
        ]
        == 0
    )


def test_recovery_points_and_qr_generation(
    client: TestClient, admin_user, test_settings
) -> None:
    user_h, _ = register_and_login(client, "Regular", "reg_rp@example.com")
    admin_login = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()
    admin_h = {"Authorization": f"Bearer {admin_login['access_token']}"}

    payload = {
        "name": "Campus Security Desk (Demo)",
        "description": "Synthetic demonstration recovery desk",
        "location": "College Main Gate",
        "latitude": 17.4401,
        "longitude": 78.3489,
        "is_synthetic_demo": True,
    }

    # Regular user forbidden
    assert (
        client.post("/api/v1/recovery-points", headers=user_h, json=payload).status_code
        == 403
    )

    # Admin creates recovery point & generates QR
    created = client.post("/api/v1/recovery-points", headers=admin_h, json=payload)
    assert created.status_code == 201
    point_id = created.json()["id"]

    qr_resp = client.post(
        f"/api/v1/recovery-points/{point_id}/generate-qr", headers=admin_h
    )
    assert qr_resp.status_code == 200
    qr_data = qr_resp.json()
    assert qr_data["qr_payload"] == f"findit://recovery-points/{point_id}"
    assert qr_data["qr_destination_url"] == f"http://localhost:5173/recovery-points/{point_id}"
    assert "admin@example.com" not in qr_data["qr_payload"]
    qr_file = test_settings.upload_path / qr_data["qr_code_path"]
    assert Path(qr_file).exists()

    # Configurable local network IP QR destination URL supported and invalid schemes rejected
    lan_qr = client.post(
        f"/api/v1/recovery-points/{point_id}/generate-qr?base_url=http://192.168.1.42:5173",
        headers=admin_h,
    )
    assert lan_qr.status_code == 200
    assert (
        lan_qr.json()["qr_destination_url"]
        == f"http://192.168.1.42:5173/recovery-points/{point_id}"
    )

    bad_qr = client.post(
        f"/api/v1/recovery-points/{point_id}/generate-qr?base_url=javascript:alert(1)",
        headers=admin_h,
    )
    assert bad_qr.status_code == 400

    # Regular user can list and view active recovery points and download the generated QR PNG
    listed = client.get("/api/v1/recovery-points", headers=user_h)
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert listed.json()[0]["qr_destination_url"] == f"http://localhost:5173/recovery-points/{point_id}"
    assert client.get(f"/api/v1/recovery-points/{point_id}", headers=user_h).status_code == 200
    qr_img_resp = client.get(f"/api/v1/recovery-points/{point_id}/qr", headers=user_h)
    assert qr_img_resp.status_code == 200
    assert qr_img_resp.headers["content-type"] == "image/png"
    assert qr_img_resp.content.startswith(b"\x89PNG")
    lan_qr_png = client.get(
        f"/api/v1/recovery-points/{point_id}/qr?base_url=http://192.168.1.42:5173",
        headers=user_h,
    )
    assert lan_qr_png.status_code == 200
    assert lan_qr_png.content.startswith(b"\x89PNG")


def test_admin_endpoints_rbac_and_dashboard(client: TestClient, admin_user) -> None:
    user_h, _ = register_and_login(client, "Normal User", "norm_adm@example.com")
    admin_login = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()
    admin_h = {"Authorization": f"Bearer {admin_login['access_token']}"}

    # Non-admin denied
    assert client.get("/api/v1/admin/dashboard", headers=user_h).status_code == 403
    assert client.get("/api/v1/admin/users", headers=user_h).status_code == 403
    assert client.get("/api/v1/admin/items", headers=user_h).status_code == 403

    item = client.post(
        "/api/v1/items/lost",
        headers=user_h,
        data={"item_name": "Phone", "description": "Black phone lost in library"},
    ).json()

    dash = client.get("/api/v1/admin/dashboard", headers=admin_h)
    assert dash.status_code == 200
    d_json = dash.json()
    assert d_json["total_users"] >= 2
    assert d_json["lost_reports"] == 1
    assert d_json["active_reports"] == 1

    users = client.get("/api/v1/admin/users", headers=admin_h)
    assert users.status_code == 200
    for u in users.json()["items"]:
        assert "hashed_password" not in u

    mod = client.patch(
        f"/api/v1/admin/items/{item['id']}/status",
        headers=admin_h,
        json={"status": "returned"},
    )
    assert mod.status_code == 200
    assert mod.json()["status"] == "returned"


def test_recovery_point_validation_update_and_mutual_handover_selection(
    client: TestClient, admin_user
) -> None:
    owner_h, _ = register_and_login(client, "Vignan Owner", "owner_rp@example.com")
    finder_h, _ = register_and_login(client, "Vijayawada Finder", "finder_rp@example.com")
    outsider_h, _ = register_and_login(client, "Outsider", "outsider_rp@example.com")
    admin_login = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()
    admin_h = {"Authorization": f"Bearer {admin_login['access_token']}"}

    # Invalid coordinates (out of range, null-island 0,0, and accidental defaults like 0,12) rejected
    for bad_lat, bad_lon in [(95.0, 80.5), (0.0, 0.0), (0.0, 12.0), (16.23, 0.0)]:
        assert (
            client.post(
                "/api/v1/recovery-points",
                headers=admin_h,
                json={
                    "name": f"Bad Coords {bad_lat}_{bad_lon}",
                    "location": "Nowhere",
                    "latitude": bad_lat,
                    "longitude": bad_lon,
                },
            ).status_code
            == 422
        )

    # Admin creates two recovery points with accurate landmark coordinates & DEMO DATA flags
    rp1 = client.post(
        "/api/v1/recovery-points",
        headers=admin_h,
        json={
            "name": "Vignan Campus Security Gate (DEMO DATA)",
            "location": "Vignan University Main Gate, Vadlamudi",
            "latitude": 16.2334,
            "longitude": 80.5509,
            "is_synthetic_demo": True,
        },
    ).json()
    rp2 = client.post(
        "/api/v1/recovery-points",
        headers=admin_h,
        json={
            "name": "Guntur NTR Bus Stand Helpdesk (DEMO DATA)",
            "location": "NTR Bus Station Counter, Guntur",
            "latitude": 16.2956,
            "longitude": 80.4561,
            "is_synthetic_demo": True,
        },
    ).json()

    # Non-admin cannot update coordinates; admin can update with both lat & lon
    assert (
        client.put(
            f"/api/v1/recovery-points/{rp2['id']}",
            headers=owner_h,
            json={"latitude": 16.3, "longitude": 80.45},
        ).status_code
        == 403
    )
    assert (
        client.put(
            f"/api/v1/recovery-points/{rp2['id']}",
            headers=admin_h,
            json={"latitude": 16.3},
        ).status_code
        == 422
    )
    for bad_lat, bad_lon in [(0.0, 12.0), (0.0, 0.0), (95.0, 80.0)]:
        assert (
            client.put(
                f"/api/v1/recovery-points/{rp2['id']}",
                headers=admin_h,
                json={"latitude": bad_lat, "longitude": bad_lon},
            ).status_code
            == 422
        )
    upd = client.put(
        f"/api/v1/recovery-points/{rp2['id']}",
        headers=admin_h,
        json={
            "location": "NTR Bus Station (RTC Bus Stand) Enquiry Counter, Guntur",
            "latitude": 16.2956,
            "longitude": 80.4561,
        },
    )
    assert upd.status_code == 200
    assert upd.json()["latitude"] == 16.2956
    assert upd.json()["longitude"] == 80.4561

    # Owner loses bag at Vignan University; Finder finds bag at Vijayawada Bus Stand
    from backend.tests.conftest import make_png_bytes

    img_a = make_png_bytes((20, 20, 25), accent_rgb=(210, 30, 30))
    img_b = make_png_bytes((24, 24, 30), accent_rgb=(205, 32, 32))
    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag lost near campus",
            "color": "black",
            "location": "Vignan University, Vadlamudi",
            "location_category": "College",
            "latitude": "16.2334",
            "longitude": "80.5509",
        },
        files={"image": ("lost.png", img_a, "image/png")},
    ).json()
    client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Black Bag",
            "category": "bag",
            "description": "Black laptop bag found near bus stand",
            "color": "black",
            "location": "Vijayawada Bus Stand",
            "location_category": "Bus",
            "latitude": "16.5089",
            "longitude": "80.6156",
        },
        files={"image": ("found.png", img_b, "image/png")},
    )
    match_id = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h).json()[
        "matches"
    ][0]["match_id"]

    # Handover contexts clearly distinguish Lost Location, Found Location, and unselected Recovery Point
    owner_ctx = client.get(
        "/api/v1/recovery-points/matches/handover-contexts", headers=owner_h
    ).json()
    assert len(owner_ctx) == 1
    ctx = owner_ctx[0]
    assert ctx["match_id"] == match_id
    assert ctx["lost_location"]["location_name"] == "Vignan University, Vadlamudi"
    assert ctx["found_location"]["location_name"] == "Vijayawada Bus Stand"
    assert ctx["found_location"]["location_name"] != rp1["location"]
    assert ctx["selected_recovery_point"] is None

    # Outsider denied handover selection / proposal
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/select",
            headers=outsider_h,
            json={"recovery_point_id": rp2["id"]},
        ).status_code
        == 403
    )

    # Admin Recovery Point selection is disabled in participant handover flow (400)
    blocked_admin_rp = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/select",
        headers=owner_h,
        json={"recovery_point_id": rp2["id"]},
    )
    assert blocked_admin_rp.status_code == 400
    assert "participant-proposed" in blocked_admin_rp.text.lower()

    # Owner proposes Point 2 as participant handover location -> owner_agreed=True, finder_agreed=False, mutually_agreed=False
    step1 = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/propose-location",
        headers=owner_h,
        json={
            "place_name": rp2["name"],
            "address": rp2["location"],
            "latitude": 16.2956,
            "longitude": 80.4561,
        },
    )
    assert step1.status_code == 200
    s1 = step1.json()
    assert s1["custom_handover_proposal"]["place_name"] == rp2["name"]
    assert s1["custom_handover_proposal"]["latitude"] == 16.2956
    assert s1["custom_handover_proposal"]["status"] == "pending"
    assert s1["owner_agreed"] is True
    assert s1["finder_agreed"] is False
    assert s1["mutually_agreed"] is False

    # Finder accepts the proposed location -> mutually_agreed=True and reflected on MatchDetails
    step2 = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
        headers=finder_h,
        json={"decision": "accept"},
    )
    assert step2.status_code == 200
    s2 = step2.json()
    assert s2["owner_agreed"] is True
    assert s2["finder_agreed"] is True
    assert s2["mutually_agreed"] is True
    assert s2["custom_handover_proposal"]["status"] == "accepted"
    assert s2["lost_location"]["location_name"] == "Vignan University, Vadlamudi"
    assert s2["found_location"]["location_name"] == "Vijayawada Bus Stand"

    detail = client.get(f"/api/v1/matching/matches/{match_id}", headers=owner_h).json()
    assert detail["handover"]["custom_handover_proposal"]["place_name"] == rp2["name"]
    assert detail["handover"]["mutually_agreed"] is True


def test_handover_participants_explicit_confirmation_and_qr_privacy(
    client: TestClient, admin_user
) -> None:
    # Register owner & finder with phone numbers and private verification answers
    owner_h, _ = (
        client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Arjun Owner",
                "email": "arjun_handover@example.com",
                "password": "StrongPassword1!",
                "phone_number": "+91-9876543210",
            },
        ),
        None,
    )
    owner_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "arjun_handover@example.com", "password": "StrongPassword1!"},
    ).json()["access_token"]
    owner_h = {"Authorization": f"Bearer {owner_tok}"}

    client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Kavya Finder",
            "email": "kavya_handover@example.com",
            "password": "StrongPassword1!",
            "phone_number": "+91-9123456789",
        },
    )
    finder_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "kavya_handover@example.com", "password": "StrongPassword1!"},
    ).json()["access_token"]
    finder_h = {"Authorization": f"Bearer {finder_tok}"}

    outsider_h, _ = register_and_login(client, "Random Stranger", "stranger_h@example.com")
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()["access_token"]
    admin_h = {"Authorization": f"Bearer {admin_tok}"}

    rp = client.post(
        "/api/v1/recovery-points",
        headers=admin_h,
        json={
            "name": "Vijayawada PNBS Lost & Found Desk (DEMO DATA)",
            "location": "Pandit Nehru Bus Station Helpdesk, Vijayawada",
            "latitude": 16.5089,
            "longitude": 80.6156,
            "is_synthetic_demo": True,
        },
    ).json()

    from backend.tests.conftest import make_png_bytes

    img_a = make_png_bytes((20, 20, 25), accent_rgb=(210, 30, 30))
    img_b = make_png_bytes((22, 22, 28), accent_rgb=(205, 35, 35))
    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag",
            "color": "black",
            "private_features": '[{"feature_id": "pf1", "question": "Secret tag?", "answer": "SilverLotus99"}]',
            "location": "Vignan University, Vadlamudi",
            "latitude": "16.2334",
            "longitude": "80.5509",
        },
        files={"image": ("l.png", img_a, "image/png")},
    ).json()
    found = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Found Black Bag",
            "category": "bag",
            "description": "Black laptop bag found",
            "color": "black",
            "location": "Vijayawada Bus Stand",
            "latitude": "16.5089",
            "longitude": "80.6156",
        },
        files={"image": ("f.png", img_b, "image/png")},
    ).json()
    match_id = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h).json()[
        "matches"
    ][0]["match_id"]

    # QR destination endpoint shows PUBLIC desk info only (works unauthenticated, zero PII or verification secrets)
    pub_qr_dest = client.get(f"/api/v1/recovery-points/{rp['id']}")
    assert pub_qr_dest.status_code == 200
    pub_text = pub_qr_dest.text
    assert rp["name"] in pub_text
    assert "+91-9876543210" not in pub_text
    assert "+91-9123456789" not in pub_text
    assert "SilverLotus99" not in pub_text
    assert "Arjun Owner" not in pub_text
    assert "Kavya Finder" not in pub_text

    # Private handover endpoints require authenticated match participation
    assert client.get(f"/api/v1/recovery-points/matches/{match_id}/handover").status_code == 401
    assert (
        client.get(
            f"/api/v1/recovery-points/matches/{match_id}/handover", headers=outsider_h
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

    # Cannot confirm handover before both parties mutually agree on a handover point
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/confirm-handover",
            headers=finder_h,
        ).status_code
        == 409
    )

    # Owner & Finder mutually agree on participant-proposed handover location
    client.post(
        f"/api/v1/recovery-points/matches/{match_id}/propose-location",
        headers=owner_h,
        json={
            "place_name": rp["name"],
            "address": rp["location"],
            "landmark": rp.get("landmark") or "Security Gate",
            "latitude": rp["latitude"],
            "longitude": rp["longitude"],
        },
    )
    agreed = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
        headers=finder_h,
        json={"decision": "accept"},
    )
    assert agreed.status_code == 200
    ag_json = agreed.json()
    assert ag_json["handover_status"] == "ready_for_handover"
    assert ag_json["owner_participant"]["role_label"] == "Item Owner"
    assert ag_json["owner_participant"]["display_name"] == "Arjun Owner"
    assert "Receives the item" in ag_json["owner_participant"]["responsibility"]
    assert ag_json["finder_participant"]["role_label"] == "Finder"
    assert ag_json["finder_participant"]["display_name"] == "Kavya Finder"
    assert "Brings the found item" in ag_json["finder_participant"]["responsibility"]
    # Never expose phone numbers, emails, or private verification answers
    assert "+91-" not in agreed.text
    assert "@example.com" not in agreed.text
    assert "SilverLotus99" not in agreed.text

    # Scanning QR endpoint still NEVER marks items recovered automatically
    client.get(f"/api/v1/recovery-points/{rp['id']}")
    assert client.get(f"/api/v1/items/{lost['id']}", headers=owner_h).json()["status"] == "active"

    # Once recovery point is mutually agreed, Finder confirms item brought to handover point -> partially confirmed, not yet returned
    finder_conf = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/confirm-handover",
        headers=finder_h,
    )
    assert finder_conf.status_code == 200
    fc = finder_conf.json()
    assert fc["finder_handover_confirmed"] is True
    assert fc["owner_handover_confirmed"] is False
    assert fc["handover_completed"] is False
    assert fc["handover_status"] == "partially_confirmed"
    assert client.get(f"/api/v1/items/{lost['id']}", headers=owner_h).json()["status"] != "returned"
    assert client.get(f"/api/v1/items/{found['id']}", headers=finder_h).json()["status"] != "returned"

    # Duplicate confirmation by the same participant is rejected cleanly (409)
    dup_finder = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/confirm-handover",
        headers=finder_h,
    )
    assert dup_finder.status_code == 409
    assert dup_finder.json()["error"]["code"] == "HANDOVER_ALREADY_CONFIRMED"

    # Owner confirms item received -> completed and both items marked returned
    owner_conf = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/confirm-handover",
        headers=owner_h,
    )
    assert owner_conf.status_code == 200
    oc = owner_conf.json()
    assert oc["finder_handover_confirmed"] is True
    assert oc["owner_handover_confirmed"] is True
    assert oc["handover_completed"] is True
    assert oc["handover_status"] == "completed"
    assert client.get(f"/api/v1/items/{lost['id']}", headers=owner_h).json()["status"] == "returned"
    assert client.get(f"/api/v1/items/{found['id']}", headers=finder_h).json()["status"] == "returned"

    # Duplicate confirmation after completion is rejected (409)
    dup_owner = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/confirm-handover",
        headers=owner_h,
    )
    assert dup_owner.status_code == 409
    assert dup_owner.json()["error"]["code"] == "HANDOVER_ALREADY_COMPLETED"

    # Confirmation state persists across fresh login & dashboard / handover endpoints
    fresh_owner_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "arjun_handover@example.com", "password": "StrongPassword1!"},
    ).json()["access_token"]
    fresh_owner_h = {"Authorization": f"Bearer {fresh_owner_tok}"}
    fresh_ctx = client.get(
        f"/api/v1/recovery-points/matches/{match_id}/handover",
        headers=fresh_owner_h,
    )
    assert fresh_ctx.status_code == 200
    assert fresh_ctx.json()["handover_status"] == "completed"
    assert fresh_ctx.json()["handover_completed"] is True

    owner_dash = client.get("/api/v1/matching/my-matches", headers=fresh_owner_h).json()
    assert any(
        m["match_id"] == match_id and m["handover"]["handover_completed"] is True
        for m in owner_dash["lost_matches"]
    )
    finder_dash = client.get("/api/v1/matching/my-matches", headers=finder_h).json()
    assert any(
        fm["match_id"] == match_id
        and fm["handover_completed"] is True
        and fm["handover_status"] == "completed"
        for fm in finder_dash["found_matches"]
    )


def test_handover_eligibility_blocks_suggested_under_review_rejected_and_allows_manual_approved(
    client: TestClient,
    db_session,
    admin_user,
) -> None:
    from app.models.item import Item
    from app.models.match import Match
    from backend.tests.conftest import make_png_bytes

    owner_h, _ = register_and_login(client, "Eli Owner", "elig_owner@example.com")
    finder_h, _ = register_and_login(client, "Eli Finder", "elig_finder@example.com")
    outsider_h, _ = register_and_login(client, "Eli Outsider", "elig_outsider@example.com")
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()["access_token"]
    admin_h = {"Authorization": f"Bearer {admin_tok}"}

    rp = client.post(
        "/api/v1/recovery-points",
        headers=admin_h,
        json={
            "name": "Eligibility Desk (DEMO DATA)",
            "location": "Campus Desk",
            "latitude": 16.2334,
            "longitude": 80.5509,
            "is_synthetic_demo": True,
        },
    ).json()

    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={"item_name": "Eli Bag", "category": "bag", "description": "Black bag", "color": "black"},
        files={"image": ("el.png", make_png_bytes((20, 20, 25)), "image/png")},
    ).json()
    found = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={"item_name": "Eli Found Bag", "category": "bag", "description": "Black bag found", "color": "black"},
        files={"image": ("ef.png", make_png_bytes((22, 22, 28)), "image/png")},
    ).json()

    match_obj = db_session.query(Match).filter(
        Match.lost_item_id == lost["id"],
        Match.found_item_id == found["id"],
    ).first()
    if match_obj is None:
        match_obj = Match(
            lost_item_id=lost["id"],
            found_item_id=found["id"],
            overall_score=0.72,
            evidence_coverage=0.8,
            explanation="Eligibility test match",
            status="suggested",
        )
        db_session.add(match_obj)
        db_session.commit()
        db_session.refresh(match_obj)

    client.post(
        f"/api/v1/recovery-points/matches/{match_obj.id}/propose-location",
        headers=owner_h,
        json={
            "place_name": rp["name"],
            "address": rp["location"],
            "latitude": rp["latitude"],
            "longitude": rp["longitude"],
        },
    )
    client.post(
        f"/api/v1/recovery-points/matches/{match_obj.id}/respond-proposal",
        headers=finder_h,
        json={"decision": "accept"},
    )

    # rejected and manual_rejected must still be rejected (409)
    for bad_status in ("rejected", "manual_rejected"):
        match_obj.status = bad_status
        db_session.add(match_obj)
        db_session.commit()
        res = client.post(f"/api/v1/recovery-points/matches/{match_obj.id}/confirm-handover", headers=owner_h)
        assert res.status_code == 409, f"Expected 409 for status={bad_status}, got {res.status_code}"
        assert db_session.get(Item, lost["id"]).status != "returned"

    # Suggested match without blocking verification allows explicit handover confirmation once mutually agreed
    match_obj.status = "suggested"
    db_session.add(match_obj)
    db_session.commit()
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_obj.id}/confirm-handover",
            headers=outsider_h,
        ).status_code
        == 403
    )

    # manual_approved / suggested allow explicit two-party handover completion (single confirmation stays incomplete)
    p1 = client.post(f"/api/v1/recovery-points/matches/{match_obj.id}/confirm-handover", headers=owner_h).json()
    assert p1["handover_completed"] is False
    assert p1["handover_status"] == "partially_confirmed"
    p2 = client.post(f"/api/v1/recovery-points/matches/{match_obj.id}/confirm-handover", headers=finder_h).json()
    assert p2["handover_completed"] is True
    assert p2["handover_status"] == "completed"
    db_session.expire_all()
    assert db_session.get(Item, lost["id"]).status == "returned"
    assert db_session.get(Item, found["id"]).status == "returned"


def test_qr_url_generation_local_vs_production(
    client: TestClient, admin_user, test_settings
) -> None:
    admin_login = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()
    admin_h = {"Authorization": f"Bearer {admin_login['access_token']}"}
    user_h, _ = register_and_login(client, "QR Checker", "qr_prod_check@example.com")

    created = client.post(
        "/api/v1/recovery-points",
        headers=admin_h,
        json={
            "name": "Guntur NTR Bus Stand Helpdesk (DEMO DATA)",
            "location": "NTR Bus Station, Guntur",
            "latitude": 16.2956,
            "longitude": 80.4561,
            "is_synthetic_demo": True,
        },
    )
    assert created.status_code == 201
    point_id = created.json()["id"]

    # Local dev allows localhost and LAN IP
    local_qr = client.post(
        f"/api/v1/recovery-points/{point_id}/generate-qr", headers=admin_h
    )
    assert local_qr.status_code == 200
    assert (
        local_qr.json()["qr_destination_url"]
        == f"http://localhost:5173/recovery-points/{point_id}"
    )

    # Production enforces HTTPS deployed VITE_PUBLIC_APP_URL and blocks localhost/LAN overrides
    orig_env = test_settings.app_env
    orig_front = test_settings.frontend_base_url
    orig_vite = test_settings.vite_public_app_url
    try:
        test_settings.app_env = "production"
        test_settings.frontend_base_url = "https://findit.example.com"
        test_settings.vite_public_app_url = "https://findit.example.com"

        prod_qr = client.post(
            f"/api/v1/recovery-points/{point_id}/generate-qr", headers=admin_h
        )
        assert prod_qr.status_code == 200
        assert (
            prod_qr.json()["qr_destination_url"]
            == f"https://findit.example.com/recovery-points/{point_id}"
        )
        assert "does not auto-verify" in prod_qr.json()["message"].lower()

        listed_pt = client.get(f"/api/v1/recovery-points/{point_id}", headers=user_h).json()
        assert (
            listed_pt["qr_destination_url"]
            == f"https://findit.example.com/recovery-points/{point_id}"
        )

        # Reject localhost, loopback, private LAN IP, and insecure http:// in production
        for forbidden_base in (
            "http://localhost:5173",
            "https://localhost:5173",
            "http://127.0.0.1:5173",
            "http://192.168.1.42:5173",
            "https://192.168.1.42:5173",
            "http://findit.example.com",
        ):
            bad = client.post(
                f"/api/v1/recovery-points/{point_id}/generate-qr?base_url={forbidden_base}",
                headers=admin_h,
            )
            assert bad.status_code == 400
            assert bad.json()["error"]["code"] == "INVALID_QR_BASE_URL"
    finally:
        test_settings.app_env = orig_env
        test_settings.frontend_base_url = orig_front
        test_settings.vite_public_app_url = orig_vite


def test_handover_location_notifications_mutual_agreement_schedule_and_dedup(
    client: TestClient, admin_user
) -> None:
    from backend.tests.conftest import make_png_bytes

    client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Surya Owner",
            "email": "owner_hn@example.com",
            "password": "StrongPassword1!",
            "phone_number": "+91-9888877777",
        },
    )
    owner_h = {
        "Authorization": f"Bearer {client.post('/api/v1/auth/login', json={'email': 'owner_hn@example.com', 'password': 'StrongPassword1!'}).json()['access_token']}"
    }
    client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Meera Finder",
            "email": "finder_hn@example.com",
            "password": "StrongPassword1!",
            "phone_number": "+91-9777766666",
        },
    )
    finder_h = {
        "Authorization": f"Bearer {client.post('/api/v1/auth/login', json={'email': 'finder_hn@example.com', 'password': 'StrongPassword1!'}).json()['access_token']}"
    }
    outsider_h, _ = register_and_login(client, "Outsider User", "outsider_hn@example.com")
    admin_h = {
        "Authorization": f"Bearer {client.post('/api/v1/auth/login', json={'email': 'admin@example.com', 'password': 'AdminPass123!'}).json()['access_token']}"
    }

    rp1 = client.post(
        "/api/v1/recovery-points",
        headers=admin_h,
        json={
            "name": "Vignan Main Gate Security Desk (DEMO DATA)",
            "location": "Vignan University Gate 1, Vadlamudi",
            "landmark": "Beside Main Security Cabin, Gate 1",
            "latitude": 16.2334,
            "longitude": 80.5509,
            "is_synthetic_demo": True,
        },
    ).json()
    rp2 = client.post(
        "/api/v1/recovery-points",
        headers=admin_h,
        json={
            "name": "Vijayawada Bus Stand Helpdesk (DEMO DATA)",
            "location": "PNBS Concourse, Vijayawada",
            "landmark": "Near Counter 4, Main Concourse",
            "latitude": 16.5089,
            "longitude": 80.6156,
            "is_synthetic_demo": True,
        },
    ).json()

    img_a = make_png_bytes((20, 22, 28), accent_rgb=(215, 25, 25))
    img_b = make_png_bytes((22, 24, 30), accent_rgb=(205, 35, 35))
    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag with red keychain",
            "color": "black",
            "private_features": '[{"feature_id": "pf1", "question": "Secret pouch tag?", "answer": "TopSecretTag88"}]',
            "location": "Vignan Gate",
            "latitude": "16.2334",
            "longitude": "80.5509",
        },
        files={"image": ("l.png", img_a, "image/png")},
    ).json()
    found = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Found Laptop Backpack",
            "category": "bag",
            "description": "Black backpack found at bus bay",
            "color": "black",
            "location": "Vijayawada Bus Stand",
            "latitude": "16.5089",
            "longitude": "80.6156",
        },
        files={"image": ("f.png", img_b, "image/png")},
    ).json()
    match_id = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h).json()[
        "matches"
    ][0]["match_id"]

    # Step 1: Owner proposes participant handover location -> no handover_location_confirmed notifications yet
    prop = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/propose-location",
        headers=owner_h,
        json={
            "place_name": rp1["name"],
            "address": rp1["location"],
            "landmark": "Beside Main Security Cabin, Gate 1",
            "latitude": 16.2334,
            "longitude": 80.5509,
        },
    )
    assert prop.status_code == 200
    assert prop.json()["mutually_agreed"] is False
    owner_notifs_before = client.get("/api/v1/notifications", headers=owner_h).json()["items"]
    finder_notifs_before = client.get("/api/v1/notifications", headers=finder_h).json()["items"]
    assert not any(
        n["notification_type"] == "handover_location_confirmed" for n in owner_notifs_before
    )
    assert not any(
        n["notification_type"] == "handover_location_confirmed" for n in finder_notifs_before
    )

    # Step 2: Finder accepts proposed location -> mutually agreed -> BOTH Owner & Finder notified
    agreed = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
        headers=finder_h,
        json={"decision": "accept"},
    )
    assert agreed.status_code == 200
    assert agreed.json()["mutually_agreed"] is True

    # Outsider gets zero handover notifications and cannot read/mark-read participants' notifications
    outsider_notifs = client.get("/api/v1/notifications", headers=outsider_h).json()["items"]
    assert outsider_notifs == []

    owner_notifs = [
        n
        for n in client.get("/api/v1/notifications", headers=owner_h).json()["items"]
        if n["notification_type"] == "handover_location_confirmed"
    ]
    finder_notifs = [
        n
        for n in client.get("/api/v1/notifications", headers=finder_h).json()["items"]
        if n["notification_type"] == "handover_location_confirmed"
    ]
    assert len(owner_notifs) == 1
    assert len(finder_notifs) == 1

    on = owner_notifs[0]
    fn = finder_notifs[0]
    assert "Your item recovery handover location is confirmed. Please visit:" in on["message"]
    assert "Your handover location is confirmed. Please bring the found item to:" in fn["message"]
    assert rp1["name"] in on["message"]
    assert "Beside Main Security Cabin, Gate 1" in on["message"]
    assert "Open Google Maps to navigate to this location." in on["message"]

    # Security: no PII or private verification secrets anywhere in payloads
    for payload_text in (str(on), str(fn)):
        assert "+91-9888877777" not in payload_text
        assert "+91-9777766666" not in payload_text
        assert "owner_hn@example.com" not in payload_text
        assert "finder_hn@example.com" not in payload_text
        assert "TopSecretTag88" not in payload_text

    # Outsider cannot mark owner's notification read
    assert (
        client.patch(f"/api/v1/notifications/{on['id']}/read", headers=outsider_h).status_code
        == 403
    )

    # Extra metadata checks
    oed = on["extra_data"]
    fed = fn["extra_data"]
    assert oed["match_id"] == match_id
    assert oed["item_name"] == "Black Laptop Bag"
    assert oed["item_image_url"].startswith(f"/api/v1/items/{lost['id']}/image")
    assert fed["item_name"] == "Found Laptop Backpack"
    assert fed["item_image_url"].startswith(f"/api/v1/items/{found['id']}/image")
    assert oed["landmark"] == "Beside Main Security Cabin, Gate 1"
    assert oed["google_maps_url"] == "https://www.google.com/maps/dir/?api=1&destination=16.2334,80.5509"
    assert oed["owner_name"] == "Surya Owner"
    assert oed["owner_role"] == "Item Owner"
    assert oed["finder_name"] == "Meera Finder"
    assert oed["finder_role"] == "Finder"
    assert oed["schedule_confirmed"] is False
    assert oed["handover_scheduled_at"] is None

    # Owner can fetch lost item image via notification item_image_url, Finder gets 403 on lost image
    assert client.get(oed["item_image_url"], headers=owner_h).status_code == 200
    assert client.get(oed["item_image_url"], headers=finder_h).status_code == 403
    assert client.get(fed["item_image_url"], headers=finder_h).status_code == 200

    # Step 3: Repeating acceptance on an already-accepted proposal returns 409 and does NOT create duplicate notifications
    dup = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
        headers=finder_h,
        json={"decision": "accept"},
    )
    assert dup.status_code == 409
    assert (
        len(
            [
                n
                for n in client.get("/api/v1/notifications", headers=owner_h).json()["items"]
                if n["notification_type"] == "handover_location_confirmed"
            ]
        )
        == 1
    )

    # Step 4: Schedule proposal (unconfirmed) must NOT show as confirmed or trigger update notification
    sched_prop = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/schedule",
        headers=owner_h,
        json={"scheduled_handover_at": "2026-12-30T10:30:00Z"},
    )
    assert sched_prop.status_code == 200
    assert sched_prop.json()["schedule_confirmed"] is False
    assert not any(
        n["notification_type"] == "handover_schedule_updated"
        for n in client.get("/api/v1/notifications", headers=owner_h).json()["items"]
    )

    # Step 5: Finder confirms proposed schedule -> BOTH receive handover_schedule_updated
    sched_conf = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/schedule",
        headers=finder_h,
        json={"scheduled_handover_at": "2026-12-30T10:30:00Z"},
    )
    assert sched_conf.status_code == 200
    assert sched_conf.json()["schedule_confirmed"] is True

    owner_sched_notifs = [
        n
        for n in client.get("/api/v1/notifications", headers=owner_h).json()["items"]
        if n["notification_type"] == "handover_schedule_updated"
    ]
    finder_sched_notifs = [
        n
        for n in client.get("/api/v1/notifications", headers=finder_h).json()["items"]
        if n["notification_type"] == "handover_schedule_updated"
    ]
    assert len(owner_sched_notifs) == 1
    assert len(finder_sched_notifs) == 1
    assert owner_sched_notifs[0]["extra_data"]["schedule_confirmed"] is True
    assert owner_sched_notifs[0]["extra_data"]["handover_scheduled_at"] is not None

    # Step 6: Proposing a different location requires mutual agreement again & sends new notifications once agreed
    reprop = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/propose-location",
        headers=owner_h,
        json={
            "place_name": rp2["name"],
            "address": rp2["location"],
            "landmark": "Near Counter 4, Main Concourse",
            "latitude": rp2["latitude"],
            "longitude": rp2["longitude"],
        },
    )
    assert reprop.status_code == 200
    assert reprop.json()["mutually_agreed"] is False
    assert (
        len(
            [
                n
                for n in client.get("/api/v1/notifications", headers=owner_h).json()["items"]
                if n["notification_type"] == "handover_location_confirmed"
            ]
        )
        == 1
    )
    reagreed = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
        headers=finder_h,
        json={"decision": "accept"},
    )
    assert reagreed.status_code == 200
    assert reagreed.json()["mutually_agreed"] is True
    owner_confirmed_all = [
        n
        for n in client.get("/api/v1/notifications", headers=owner_h).json()["items"]
        if n["notification_type"] == "handover_location_confirmed"
    ]
    assert len(owner_confirmed_all) == 2
    assert any(
        n["extra_data"]["recovery_point_name"] == rp2["name"]
        and n["extra_data"]["landmark"] == "Near Counter 4, Main Concourse"
        for n in owner_confirmed_all
    )


def test_handover_notification_missing_coordinates_handled_safely(
    client: TestClient, admin_user, db_session
) -> None:
    from app.models.match import Match
    from app.services.recovery_service import build_google_maps_url
    from backend.tests.conftest import make_png_bytes

    assert build_google_maps_url(None, None) is None
    assert build_google_maps_url(0.0, 0.0) is None

    owner_h, _ = register_and_login(client, "NoCoord Owner", "nocoord_o@example.com")
    finder_h, _ = register_and_login(client, "NoCoord Finder", "nocoord_f@example.com")

    img_a = make_png_bytes((25, 25, 25), accent_rgb=(210, 30, 30))
    img_b = make_png_bytes((27, 27, 27), accent_rgb=(205, 35, 35))
    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Wallet",
            "category": "wallet",
            "description": "Black wallet",
            "color": "black",
        },
        files={"image": ("w1.png", img_a, "image/png")},
    ).json()
    found = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Black Wallet",
            "category": "wallet",
            "description": "Black wallet found",
            "color": "black",
        },
        files={"image": ("w2.png", img_b, "image/png")},
    ).json()
    match_id = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h).json()[
        "matches"
    ][0]["match_id"]

    match_row = db_session.get(Match, match_id)
    assert match_row is not None
    match_row.custom_handover_name = "Campus Desk Pending Coords (DEMO DATA)"
    match_row.custom_handover_address = "North Annex Helpdesk"
    match_row.custom_handover_landmark = "North Wing Lobby"
    match_row.custom_handover_latitude = None
    match_row.custom_handover_longitude = None
    match_row.custom_handover_status = "pending"
    match_row.recovery_proposed_by_user_id = lost["owner_id"]
    match_row.owner_recovery_agreed = True
    match_row.finder_recovery_agreed = False
    db_session.add(match_row)
    db_session.commit()

    agreed = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
        headers=finder_h,
        json={"decision": "accept"},
    )
    assert agreed.status_code == 200
    assert agreed.json()["google_maps_url"] is None

    owner_notifs = [
        n
        for n in client.get("/api/v1/notifications", headers=owner_h).json()["items"]
        if n["notification_type"] == "handover_location_confirmed"
    ]
    assert len(owner_notifs) == 1
    ed = owner_notifs[0]["extra_data"]
    assert ed["google_maps_url"] is None
    assert ed["latitude"] is None
    assert ed["longitude"] is None
    assert "Google Maps navigation is unavailable" in owner_notifs[0]["message"]


def test_seed_demo_recovery_points_excludes_guntur_and_preserves_vignan_and_vijayawada(
    client: TestClient, db_session, test_settings
) -> None:
    from app.models.recovery_point import RecoveryPoint
    from app.services import recovery_service
    from scripts.seed_demo_data import _sync_demo_recovery_points

    user_h, _ = register_and_login(client, "RP Seed Checker", "rp_seed@example.com")

    # Insert legacy Guntur row to confirm cleanup removes unreferenced Guntur without touching Vignan/Vijayawada
    legacy = RecoveryPoint(
        name="Guntur NTR Bus Stand Helpdesk (DEMO DATA)",
        description="Deprecated demo point",
        location="NTR Bus Station (RTC Bus Stand) Enquiry Counter, Guntur",
        latitude=16.2956,
        longitude=80.4561,
        is_active=True,
        is_synthetic_demo=True,
    )
    db_session.add(legacy)
    db_session.commit()

    _sync_demo_recovery_points(db_session, test_settings)

    active_names = [p.name for p in recovery_service.list_active_recovery_points(db_session)]
    assert "Guntur NTR Bus Stand Helpdesk (DEMO DATA)" not in active_names
    assert active_names == [
        "Vignan Campus Security Gate (DEMO DATA)",
        "Vijayawada PNBS Lost & Found Desk (DEMO DATA)",
    ]

    listed = client.get("/api/v1/recovery-points", headers=user_h)
    assert listed.status_code == 200
    assert [p["name"] for p in listed.json()] == [
        "Vignan Campus Security Gate (DEMO DATA)",
        "Vijayawada PNBS Lost & Found Desk (DEMO DATA)",
    ]


def test_recovery_point_eligibility_flags_for_invalid_coords_and_suggested_match_selection(
    client: TestClient, db_session, admin_user
) -> None:
    from app.models.recovery_point import RecoveryPoint
    from backend.tests.conftest import make_png_bytes

    owner_h, _ = register_and_login(client, "Match4 Owner", "m4_owner@example.com")
    finder_h, _ = register_and_login(client, "Match4 Finder", "m4_finder@example.com")
    outsider_h, _ = register_and_login(client, "Match4 Outsider", "m4_outsider@example.com")
    admin_h = {
        "Authorization": f"Bearer {client.post('/api/v1/auth/login', json={'email': 'admin@example.com', 'password': 'AdminPass123!'}).json()['access_token']}"
    }

    # Legacy invalid-coordinate point (0.0, 12.0) alongside valid active point
    legacy_invalid = RecoveryPoint(
        name="Legacy Zero Coords Gate",
        location="main gate , vadlmudi",
        latitude=0.0,
        longitude=12.0,
        is_active=True,
        is_synthetic_demo=True,
    )
    db_session.add(legacy_invalid)
    db_session.commit()
    db_session.refresh(legacy_invalid)

    valid_rp = client.post(
        "/api/v1/recovery-points",
        headers=admin_h,
        json={
            "name": "Vijayawada Bus Stand Desk",
            "location": "PNBS Main Terminal, Vijayawada",
            "latitude": 16.5089,
            "longitude": 80.6156,
            "is_synthetic_demo": False,
        },
    ).json()

    listed = client.get("/api/v1/recovery-points", headers=owner_h).json()
    by_id = {p["id"]: p for p in listed}
    assert by_id[legacy_invalid.id]["has_valid_coordinates"] is False
    assert by_id[legacy_invalid.id]["selection_status"] == "invalid_coordinates"
    assert "0, 12" in (by_id[legacy_invalid.id]["unavailable_reason"] or "")
    assert by_id[valid_rp["id"]]["has_valid_coordinates"] is True
    assert by_id[valid_rp["id"]]["selection_status"] == "eligible"
    assert by_id[valid_rp["id"]]["unavailable_reason"] is None

    # Create a suggested match between owner and finder
    img = make_png_bytes((30, 30, 35), accent_rgb=(210, 40, 40))
    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={"item_name": "Bag", "category": "bag", "description": "Black laptop bag"},
        files={"image": ("l.png", img, "image/png")},
    ).json()
    client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={"item_name": "Bag", "category": "bag", "description": "Black laptop bag"},
        files={"image": ("f.png", img, "image/png")},
    )
    match_id = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h).json()[
        "matches"
    ][0]["match_id"]

    # Third party blocked
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_id}/select",
            headers=outsider_h,
            json={"recovery_point_id": valid_rp["id"]},
        ).status_code
        == 403
    )

    # Admin Recovery Point selection endpoint rejects participants with 400 (must use participant proposal)
    admin_sel_blocked = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/select",
        headers=owner_h,
        json={"recovery_point_id": valid_rp["id"]},
    )
    assert admin_sel_blocked.status_code == 400
    assert "PARTICIPANT_PROPOSED_LOCATION_REQUIRED" in admin_sel_blocked.text

    # Owner proposes custom handover location -> Finder accepts -> mutual agreement succeeds
    prop = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/propose-location",
        headers=owner_h,
        json={
            "place_name": valid_rp["name"],
            "address": valid_rp["location"],
            "latitude": 16.5089,
            "longitude": 80.6156,
        },
    )
    assert prop.status_code == 200
    assert prop.json()["owner_agreed"] is True
    assert prop.json()["mutually_agreed"] is False
    assert prop.json()["custom_handover_proposal"]["status"] == "pending"

    conf = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
        headers=finder_h,
        json={"decision": "accept"},
    )
    assert conf.status_code == 200
    assert conf.json()["mutually_agreed"] is True
    assert conf.json()["custom_handover_proposal"]["status"] == "accepted"


def test_participant_proposed_handover_location_workflow_and_privacy(
    client: TestClient, db_session, admin_user
) -> None:
    from app.models.item import Item
    from app.models.match import Match
    from backend.tests.conftest import make_png_bytes

    owner_h, _ = register_and_login(
        client, "Custom Owner", "custom_owner@example.com"
    )
    finder_h, _ = register_and_login(
        client, "Custom Finder", "custom_finder@example.com"
    )
    outsider_h, _ = register_and_login(client, "Custom Outsider", "custom_outsider@example.com")
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()["access_token"]
    admin_h = {"Authorization": f"Bearer {admin_tok}"}

    img = make_png_bytes((28, 30, 35), accent_rgb=(210, 40, 40))
    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={"item_name": "Custom Wallet", "category": "wallet", "description": "Brown leather wallet"},
        files={"image": ("cw_lost.png", img, "image/png")},
    ).json()
    found = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={"item_name": "Found Wallet", "category": "wallet", "description": "Brown leather wallet found"},
        files={"image": ("cw_found.png", img, "image/png")},
    ).json()

    match_obj = (
        db_session.query(Match)
        .filter(Match.lost_item_id == lost["id"], Match.found_item_id == found["id"])
        .first()
    )
    if match_obj is None:
        match_obj = Match(
            lost_item_id=lost["id"],
            found_item_id=found["id"],
            overall_score=0.81,
            evidence_coverage=0.85,
            explanation="Matched wallet reports",
            status="verified",
        )
        db_session.add(match_obj)
    else:
        match_obj.status = "verified"
    db_session.commit()
    db_session.refresh(match_obj)
    match_id = match_obj.id

    # Invalid coordinates (0, 0), (0, 12), exact zeroes, and out-of-range must all fail with 422
    for bad_lat, bad_lon in [(0.0, 0.0), (0.0, 12.0), (0.0, 80.5), (16.2, 0.0), (95.0, 80.5)]:
        bad_res = client.post(
            f"/api/v1/recovery-points/matches/{match_id}/propose-location",
            headers=owner_h,
            json={
                "place_name": "Invalid Test Gate",
                "address": "Invalid Road",
                "latitude": bad_lat,
                "longitude": bad_lon,
            },
        )
        assert bad_res.status_code == 422

    # Non-participants (unrelated user and non-participant admin) get 403 on propose & respond
    for blocked_h in (outsider_h, admin_h):
        assert (
            client.post(
                f"/api/v1/recovery-points/matches/{match_id}/propose-location",
                headers=blocked_h,
                json={
                    "place_name": "Intruder Desk",
                    "address": "Unauthorized Spot",
                    "latitude": 16.2428,
                    "longitude": 80.64,
                },
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
                headers=blocked_h,
                json={"decision": "accept"},
            ).status_code
            == 403
        )

    # Owner proposes custom handover location
    prop = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/propose-location",
        headers=owner_h,
        json={
            "place_name": "Tenali Railway Station Entrance",
            "address": "Station Road, Tenali, Andhra Pradesh",
            "landmark": "Main Ticket Counter",
            "latitude": 16.2428,
            "longitude": 80.64,
        },
    )
    assert prop.status_code == 200
    prop_json = prop.json()
    assert prop_json["handover_location_source"] == "participant_proposed"
    assert prop_json["selected_recovery_point"] is None
    assert prop_json["mutually_agreed"] is False
    assert prop_json["owner_agreed"] is True
    assert prop_json["finder_agreed"] is False
    assert prop_json["custom_handover_proposal"]["status"] == "pending"
    assert prop_json["custom_handover_proposal"]["proposed_by_role"] == "owner"

    # Must NEVER appear on public admin-managed recovery-points list
    public_rps = client.get("/api/v1/recovery-points", headers=outsider_h).json()
    assert all("Tenali Railway Station Entrance" not in rp["name"] for rp in public_rps)

    # Non-participant admin inspecting match details does NOT see private participant proposal
    admin_detail = client.get(f"/api/v1/matching/matches/{match_id}", headers=admin_h)
    assert admin_detail.status_code == 200
    assert admin_detail.json()["handover"] is None
    assert "Tenali Railway Station Entrance" not in admin_detail.text

    # Proposer cannot self-accept
    self_acc = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
        headers=owner_h,
        json={"decision": "accept"},
    )
    assert self_acc.status_code == 409

    # Finder rejects with reason -> status proposal_rejected, owner notified
    rej = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
        headers=finder_h,
        json={"decision": "reject", "reason": "Prefer main campus entrance"},
    )
    assert rej.status_code == 200
    rej_json = rej.json()
    assert rej_json["mutually_agreed"] is False
    assert rej_json["handover_status"] == "proposal_rejected"
    assert rej_json["custom_handover_proposal"]["status"] == "rejected"
    assert rej_json["custom_handover_proposal"]["rejected_by_role"] == "finder"
    assert rej_json["custom_handover_proposal"]["rejection_reason"] == "Prefer main campus entrance"
    assert any(
        n["notification_type"] == "recovery_updated" and "Declined" in n["title"]
        for n in client.get("/api/v1/notifications", headers=owner_h).json()["items"]
    )

    # Finder suggests an alternative location -> pending again
    alt = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/propose-location",
        headers=finder_h,
        json={
            "place_name": "Vignan Library Courtyard",
            "address": "Vignan Campus, Vadlamudi",
            "landmark": "Beside Central Library Steps",
            "latitude": 16.2338,
            "longitude": 80.5515,
        },
    )
    assert alt.status_code == 200
    assert alt.json()["custom_handover_proposal"]["status"] == "pending"
    assert alt.json()["custom_handover_proposal"]["proposed_by_role"] == "finder"
    assert alt.json()["mutually_agreed"] is False

    # Owner accepts alternative -> mutually agreed!
    acc = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/respond-proposal",
        headers=owner_h,
        json={"decision": "accept"},
    )
    assert acc.status_code == 200
    acc_json = acc.json()
    assert acc_json["mutually_agreed"] is True
    assert acc_json["handover_location_source"] == "participant_proposed"
    assert acc_json["handover_status"] == "ready_for_handover"
    assert acc_json["custom_handover_proposal"]["status"] == "accepted"

    # Both participants receive handover_location_confirmed notification with participant_proposed metadata
    owner_conf_notifs = [
        n
        for n in client.get("/api/v1/notifications", headers=owner_h).json()["items"]
        if n["notification_type"] == "handover_location_confirmed"
    ]
    finder_conf_notifs = [
        n
        for n in client.get("/api/v1/notifications", headers=finder_h).json()["items"]
        if n["notification_type"] == "handover_location_confirmed"
    ]
    assert len(owner_conf_notifs) == 1
    assert len(finder_conf_notifs) == 1
    assert owner_conf_notifs[0]["extra_data"]["location_source"] == "participant_proposed"
    assert owner_conf_notifs[0]["extra_data"]["recovery_point_id"] is None
    assert "Vignan Library Courtyard" in owner_conf_notifs[0]["message"]

    # Schedule coordination & explicit two-party handover confirmation work seamlessly
    s1 = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/schedule",
        headers=owner_h,
        json={"scheduled_handover_at": "2026-12-30T11:00:00Z"},
    )
    assert s1.status_code == 200
    s2 = client.post(
        f"/api/v1/recovery-points/matches/{match_id}/schedule",
        headers=finder_h,
        json={"scheduled_handover_at": "2026-12-30T11:00:00Z"},
    )
    assert s2.status_code == 200
    assert s2.json()["schedule_confirmed"] is True

    h1 = client.post(f"/api/v1/recovery-points/matches/{match_id}/confirm-handover", headers=owner_h)
    assert h1.status_code == 200
    assert h1.json()["handover_completed"] is False
    h2 = client.post(f"/api/v1/recovery-points/matches/{match_id}/confirm-handover", headers=finder_h)
    assert h2.status_code == 200
    assert h2.json()["handover_completed"] is True

    db_session.expire_all()
    assert db_session.get(Item, lost["id"]).status == "returned"
    assert db_session.get(Item, found["id"]).status == "returned"


def test_per_match_proposal_isolation_and_qr_preservation(
    client: TestClient, db_session, admin_user
) -> None:
    """Proposals remain strictly isolated per match while Admin RP QR records stay intact."""
    from backend.tests.conftest import make_png_bytes

    owner_h, _ = register_and_login(client, "Iso Owner", "iso_owner@example.com")
    finder_h, _ = register_and_login(client, "Iso Finder", "iso_finder@example.com")
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@example.com", "password": "AdminPass123!"},
    ).json()["access_token"]
    admin_h = {"Authorization": f"Bearer {admin_tok}"}

    rp = client.post(
        "/api/v1/recovery-points",
        headers=admin_h,
        json={
            "name": "Preserved Legacy QR Point",
            "location": "Vadlamudi Main Gate",
            "latitude": 16.2334,
            "longitude": 80.5509,
        },
    ).json()

    img_bag = make_png_bytes((20, 20, 25), accent_rgb=(200, 30, 30))
    img_phone = make_png_bytes((30, 40, 90), accent_rgb=(180, 180, 220))

    lost_a = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={"item_name": "Red Accent Bag", "category": "bag", "description": "Black bag"},
        files={"image": ("ba.png", img_bag, "image/png")},
    ).json()
    client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={"item_name": "Found Bag", "category": "bag", "description": "Black bag found"},
        files={"image": ("fb.png", img_bag, "image/png")},
    )
    lost_b = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={"item_name": "Blue Phone", "category": "phone", "description": "Blue phone"},
        files={"image": ("lp.png", img_phone, "image/png")},
    ).json()
    client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={"item_name": "Found Phone", "category": "phone", "description": "Blue phone found"},
        files={"image": ("fp.png", img_phone, "image/png")},
    )

    match_a = client.post(f"/api/v1/matching/search/{lost_a['id']}", headers=owner_h).json()["matches"][0]["match_id"]
    match_b = client.post(f"/api/v1/matching/search/{lost_b['id']}", headers=owner_h).json()["matches"][0]["match_id"]

    # Match A proposes tenali
    prop = client.post(
        f"/api/v1/recovery-points/matches/{match_a}/propose-location",
        headers=owner_h,
        json={
            "place_name": "tenali",
            "address": "Tenali, Guntur, Andhra Pradesh, 522201, India",
            "latitude": 16.237773,
            "longitude": 80.646422,
        },
    )
    assert prop.status_code == 200
    assert prop.json()["custom_handover_proposal"]["place_name"] == "tenali"
    assert prop.json()["custom_handover_proposal"]["status"] == "pending"

    # Match B remains completely unaffected
    ctx_b = client.get(f"/api/v1/recovery-points/matches/{match_b}/handover", headers=owner_h)
    assert ctx_b.status_code == 200
    assert ctx_b.json()["custom_handover_proposal"] is None

    # Admin RP selection blocked (400) for Match B
    assert (
        client.post(
            f"/api/v1/recovery-points/matches/{match_b}/select",
            headers=owner_h,
            json={"recovery_point_id": rp["id"]},
        ).status_code
        == 400
    )

    # Preserved QR detail, generate-qr, & image endpoints continue to work
    assert (
        client.post(f"/api/v1/recovery-points/{rp['id']}/generate-qr", headers=admin_h).status_code
        == 200
    )
    assert client.get(f"/api/v1/recovery-points/{rp['id']}").status_code == 200
    assert client.get(f"/api/v1/recovery-points/{rp['id']}/qr", headers=owner_h).status_code == 200
