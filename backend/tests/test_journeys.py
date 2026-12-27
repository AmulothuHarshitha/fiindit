"""Journey CRUD and Phase 1 JourneyReconstructionAgent API tests."""

from fastapi.testclient import TestClient

from backend.tests.conftest import register_and_login


def test_journey_create_update_analyze_and_authorization(client: TestClient) -> None:
    rahul_h, _ = register_and_login(client, "Rahul", "rahul_j@example.com")
    other_h, _ = register_and_login(client, "Other", "other_j@example.com")

    lost = client.post(
        "/api/v1/items/lost",
        headers=rahul_h,
        data={
            "item_name": "Laptop Bag",
            "description": "Black laptop bag lost on bus",
            "location": "College Bus Stop A",
        },
    ).json()

    # Found item matching Bus Stop B
    client.post(
        "/api/v1/items/found",
        headers=other_h,
        data={
            "item_name": "Backpack",
            "description": "Dark backpack found at Bus Stop B",
            "location": "Bus Stop B",
            "event_time": "2026-10-15T09:30:00Z",
        },
    )

    j_create = client.post(
        "/api/v1/journeys",
        headers=rahul_h,
        json={
            "item_id": lost["id"],
            "journey_name": "Morning College Commute",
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
            "approximate_times": {"College": "08:30", "Bus Stop B": "09:30"},
        },
    )
    assert j_create.status_code == 201, j_create.text
    journey_id = j_create.json()["id"]

    # Other user cannot view, update, or analyze Rahul's journey
    assert client.get(f"/api/v1/journeys/{journey_id}", headers=other_h).status_code == 403
    assert (
        client.post(
            f"/api/v1/journeys/{journey_id}/analyze", headers=other_h, json={}
        ).status_code
        == 403
    )

    # Update journey to add final stop
    upd = client.put(
        f"/api/v1/journeys/{journey_id}",
        headers=rahul_h,
        json={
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
            ]
        },
    )
    assert upd.status_code == 200

    # Analyze via Phase 1 JourneyReconstructionAgent
    analysis = client.post(
        f"/api/v1/journeys/{journey_id}/analyze",
        headers=rahul_h,
        json={
            "routes": [
                {
                    "route_id": "R101",
                    "route_name": "Campus Express 101",
                    "transport_mode": "bus",
                    "stops": ["College", "College Bus Stop A", "Bus Stop B", "Railway Station"],
                }
            ]
        },
    )
    assert analysis.status_code == 200, analysis.text
    a_data = analysis.json()
    assert a_data["is_sequence_valid"] is True
    assert a_data["last_confirmed_possession_location"] == "College"
    assert len(a_data["candidate_loss_segments"]) == 3
