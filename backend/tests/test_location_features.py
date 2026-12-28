"""Tests for location-aware Lost & Found reporting, validation, matching, and privacy."""

from datetime import datetime, timezone
from fastapi.testclient import TestClient

from backend.tests.conftest import register_and_login


def test_lost_and_found_location_submission_and_persistence(client: TestClient) -> None:
    rahul_h, _ = register_and_login(client, "Rahul", "rahul_loc@example.com")
    priya_h, _ = register_and_login(client, "Priya", "priya_loc@example.com")

    lost_resp = client.post(
        "/api/v1/items/lost",
        headers=rahul_h,
        data={
            "item_name": "Black Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag lost near campus stop.",
            "location": "College Bus Stop A",
            "location_category": "bus",  # case-insensitive normalization -> "Bus"
            "location_description": "Near the rear bench by Gate 2",
            "latitude": "17.440123",
            "longitude": "78.348945",
            "event_time": "2026-10-15T09:00:00Z",
        },
    )
    assert lost_resp.status_code == 201, lost_resp.text
    lost = lost_resp.json()
    assert lost["location"] == "College Bus Stop A"
    assert lost["location_category"] == "Bus"
    assert lost["location_description"] == "Near the rear bench by Gate 2"
    assert lost["latitude"] == 17.440123
    assert lost["longitude"] == 78.348945

    # Verify persistence via GET /items/{id}
    fetched = client.get(f"/api/v1/items/{lost['id']}", headers=rahul_h)
    assert fetched.status_code == 200
    assert fetched.json()["location_category"] == "Bus"
    assert fetched.json()["location_description"] == "Near the rear bench by Gate 2"

    # Found report submission
    found_resp = client.post(
        "/api/v1/items/found",
        headers=priya_h,
        data={
            "item_name": "Dark Backpack",
            "category": "bag",
            "description": "Found dark backpack at bus shelter.",
            "location": "Bus Stop B",
            "location_category": "Bus",
            "location_description": "Private finder note: handed to driver desk",
            "latitude": "17.448567",
            "longitude": "78.356089",
            "event_time": "2026-10-15T09:30:00Z",
        },
    )
    assert found_resp.status_code == 201, found_resp.text
    found = found_resp.json()
    assert found["location"] == "Bus Stop B"
    assert found["location_category"] == "Bus"
    assert found["location_description"] == "Private finder note: handed to driver desk"


def test_coordinate_and_location_category_validation(client: TestClient) -> None:
    headers, _ = register_and_login(client, "Validator", "val_loc@example.com")

    # Out-of-range latitude -> 422
    bad_lat = client.post(
        "/api/v1/items/lost",
        headers=headers,
        data={
            "item_name": "Keys",
            "description": "Lost hostel keys",
            "latitude": "95.0",
            "longitude": "78.3",
        },
    )
    assert bad_lat.status_code == 422

    # Out-of-range longitude -> 422
    bad_lon = client.post(
        "/api/v1/items/lost",
        headers=headers,
        data={
            "item_name": "Keys",
            "description": "Lost hostel keys",
            "latitude": "17.4",
            "longitude": "-185.0",
        },
    )
    assert bad_lon.status_code == 422

    # Paired coordinate requirement: latitude without longitude -> 422
    half_coord = client.post(
        "/api/v1/items/lost",
        headers=headers,
        data={
            "item_name": "Keys",
            "description": "Lost hostel keys",
            "latitude": "17.44",
        },
    )
    assert half_coord.status_code == 422

    # Invalid location_category -> 422
    bad_cat = client.post(
        "/api/v1/items/found",
        headers=headers,
        data={
            "item_name": "Keys",
            "description": "Found keys",
            "location_category": "Space Station",
        },
    )
    assert bad_cat.status_code == 422

    # Accidental zero/default coordinates such as (0, 0) and (0, 12) rejected -> 422
    for bad_lat, bad_lon in [("0", "0"), ("0", "12"), ("16.2", "0")]:
        bad_zero = client.post(
            "/api/v1/items/lost",
            headers=headers,
            data={
                "item_name": "Bag",
                "description": "Lost laptop bag",
                "latitude": bad_lat,
                "longitude": bad_lon,
            },
        )
        assert bad_zero.status_code == 422


def test_missing_coordinates_do_not_fabricate_distance_or_zero_score(
    client: TestClient,
) -> None:
    owner_h, _ = register_and_login(client, "Owner", "owner_nocoord@example.com")
    finder_h, _ = register_and_login(client, "Finder", "finder_nocoord@example.com")

    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag",
            "location": "North Bus Bay",
            "location_category": "Bus",
            "event_time": datetime(2026, 10, 15, 9, 0, tzinfo=timezone.utc).isoformat(),
        },
    ).json()

    # Found item in same location_category ("Bus") without coordinates
    f_same_cat = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Dark Backpack",
            "category": "bag",
            "description": "Dark backpack",
            "location": "South Bus Terminal",
            "location_category": "Bus",
            "event_time": datetime(2026, 10, 15, 9, 30, tzinfo=timezone.utc).isoformat(),
        },
    ).json()

    # Found item in different location_category without coordinates
    f_diff_cat = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Dark Backpack",
            "category": "bag",
            "description": "Dark backpack",
            "location": "Central Park",
            "location_category": "Public Place",
            "event_time": datetime(2026, 10, 15, 9, 30, tzinfo=timezone.utc).isoformat(),
        },
    ).json()

    search = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h)
    assert search.status_code == 200, search.text
    matches = search.json()["matches"]
    assert len(matches) == 2

    m_same = next(m for m in matches if m["found_item_id"] == f_same_cat["id"])
    m_diff = next(m for m in matches if m["found_item_id"] == f_diff_cat["id"])

    assert m_same["location_context"]["distance_km"] is None
    assert m_same["location_context"]["location_relation"] == "same_location_category"
    assert m_same["signals"]["location_time"] > m_diff["signals"]["location_time"]


def test_location_proximity_matching_and_privacy_protection(client: TestClient) -> None:
    rahul_h, _ = register_and_login(client, "Rahul", "rahul_prox@example.com")
    priya_h, _ = register_and_login(client, "Priya", "priya_prox@example.com")
    stranger_h, _ = register_and_login(client, "Stranger", "stranger_prox@example.com")

    lost = client.post(
        "/api/v1/items/lost",
        headers=rahul_h,
        data={
            "item_name": "Black Laptop Bag",
            "category": "bag",
            "description": "Black laptop bag",
            "location": "College Gate",
            "location_category": "College",
            "location_description": "Lost near engineering block",
            "latitude": "17.440111",
            "longitude": "78.348911",
            "event_time": "2026-10-15T09:00:00Z",
        },
    ).json()

    nearby = client.post(
        "/api/v1/items/found",
        headers=priya_h,
        data={
            "item_name": "Dark Backpack",
            "category": "bag",
            "description": "Dark backpack",
            "location": "Bus Stop B",
            "location_category": "Bus",
            "location_description": "Finder home contact: 999-SECRET",
            "latitude": "17.448567",
            "longitude": "78.356089",
            "event_time": "2026-10-15T09:30:00Z",
        },
    ).json()

    distant = client.post(
        "/api/v1/items/found",
        headers=priya_h,
        data={
            "item_name": "Dark Backpack",
            "category": "bag",
            "description": "Dark backpack",
            "location": "Far District",
            "location_category": "Public Place",
            "latitude": "17.690000",
            "longitude": "78.690000",
            "event_time": "2026-10-15T09:30:00Z",
        },
    ).json()

    res = client.post(f"/api/v1/matching/search/{lost['id']}", headers=rahul_h)
    assert res.status_code == 200
    matches = res.json()["matches"]
    assert matches[0]["found_item_id"] == nearby["id"]

    m_near = matches[0]
    m_far = matches[1]
    assert m_near["signals"]["location_time"] > m_far["signals"]["location_time"]
    assert m_near["location_context"]["distance_km"] < 3.0

    # Privacy checks: finder coords are coarsened to 3 decimals and finder notes are omitted
    found_ctx = m_near["location_context"]["found_location"]
    assert found_ctx["is_approximate"] is True
    assert found_ctx["approximate_latitude"] == 17.449
    assert found_ctx["approximate_longitude"] == 78.356
    assert found_ctx["location_description"] is None
    assert "999-SECRET" not in res.text

    # Direct match-detail endpoint works for lost owner and rejects unauthorized stranger
    detail = client.get(
        f"/api/v1/matching/matches/{m_near['match_id']}", headers=rahul_h
    )
    assert detail.status_code == 200
    assert detail.json()["location_context"]["found_location"]["approximate_latitude"] == 17.449

    forbidden = client.get(
        f"/api/v1/matching/matches/{m_near['match_id']}", headers=stranger_h
    )
    assert forbidden.status_code == 403

    # Finder privacy check: finder's my-matches notice must NOT reveal lost owner's location/coords
    finder_feed = client.get("/api/v1/matching/my-matches", headers=priya_h)
    if finder_feed.status_code == 200:
        payload_text = finder_feed.text
        assert "17.440111" not in payload_text
        assert "78.348911" not in payload_text
        assert "engineering block" not in payload_text


def test_same_location_vs_missing_location_no_penalty_and_journey_link(
    client: TestClient,
) -> None:
    owner_h, _ = register_and_login(client, "SameLocOwner", "sameloc_owner@example.com")
    finder_h, _ = register_and_login(client, "SameLocFinder", "sameloc_finder@example.com")

    # Lost report with Journey attached and GPS coordinates at College Bus Stop A
    lost = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Black Headphones",
            "category": "electronics",
            "description": "Over-ear black headphones lost near bus stand.",
            "color": "black",
            "location": "College Bus Stop A",
            "location_category": "Bus",
            "latitude": "17.4401",
            "longitude": "78.3489",
            "event_time": "2026-10-15T09:00:00Z",
        },
    ).json()

    journey = client.post(
        "/api/v1/journeys",
        headers=owner_h,
        json={
            "item_id": lost["id"],
            "journey_name": "Morning Bus Commute",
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
            ],
        },
    )
    assert journey.status_code == 201

    # Candidate 1: Exact same location & immediate vicinity
    f_same = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Black Headphones",
            "category": "electronics",
            "description": "Over-ear black headphones found at stop A.",
            "color": "black",
            "location": "College Bus Stop A",
            "location_category": "Bus",
            "latitude": "17.4402",
            "longitude": "78.3490",
            "event_time": "2026-10-15T09:15:00Z",
        },
    ).json()

    # Candidate 2: Missing ALL location fields & coordinates -> must NOT fabricate 0 location penalty
    f_missing_loc = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Black Headphones",
            "category": "electronics",
            "description": "Over-ear black headphones found without location details.",
            "color": "black",
            "event_time": "2026-10-15T09:15:00Z",
        },
    ).json()

    search = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h)
    assert search.status_code == 200, search.text
    matches = search.json()["matches"]

    m_same = next(m for m in matches if m["found_item_id"] == f_same["id"])
    m_missing = next(m for m in matches if m["found_item_id"] == f_missing_loc["id"])

    assert m_same["location_context"]["location_relation"] == "same_or_immediate_vicinity"
    assert m_same["signals"]["location_time"] >= 0.95
    assert m_same["signals"]["journey"] is not None

    # Missing location relies only on valid time compatibility (never drops to 0)
    assert m_missing["location_context"]["distance_km"] is None
    assert m_missing["location_context"]["location_relation"] == "unavailable"
    assert m_missing["signals"]["location_time"] >= 0.90


def test_submit_without_any_location_saves_null_and_no_fallback_coords(
    client: TestClient,
) -> None:
    owner_h, _ = register_and_login(client, "NoLocOwner", "noloc_owner@example.com")
    finder_h, _ = register_and_login(client, "NoLocFinder", "noloc_finder@example.com")

    lost_resp = client.post(
        "/api/v1/items/lost",
        headers=owner_h,
        data={
            "item_name": "Blue Notebook",
            "category": "documents",
            "description": "Spiral blue notebook with physics formulas inside.",
            "color": "blue",
        },
    )
    assert lost_resp.status_code == 201
    lost = lost_resp.json()
    assert lost["location"] is None
    assert lost["location_category"] is None
    assert lost["latitude"] is None
    assert lost["longitude"] is None

    found_resp = client.post(
        "/api/v1/items/found",
        headers=finder_h,
        data={
            "item_name": "Blue Spiral Notebook",
            "category": "documents",
            "description": "Blue spiral notebook with handwritten physics notes.",
            "color": "blue",
        },
    )
    assert found_resp.status_code == 201
    found = found_resp.json()
    assert found["location"] is None
    assert found["latitude"] is None
    assert found["longitude"] is None

    search = client.post(f"/api/v1/matching/search/{lost['id']}", headers=owner_h)
    assert search.status_code == 200
    m = search.json()["matches"][0]
    assert m["found_item_id"] == found["id"]
    assert m["location_context"]["distance_km"] is None
    assert m["location_context"]["location_relation"] == "unavailable"
    assert m["location_context"]["lost_location"]["approximate_latitude"] is None
    assert m["location_context"]["found_location"]["approximate_latitude"] is None
    assert "location evidence unavailable" in m["explanation"].lower()

