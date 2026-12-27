"""Tests for Agent 4: JourneyReconstructionAgent."""

from datetime import datetime, timezone

from agents.journey_reconstruction_agent import JourneyReconstructionAgent
from core.schemas import (
    ItemReport,
    JourneyEvent,
    ProcessingStatus,
    ReportType,
    RouteDefinition,
)


def _dt(hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 10, 15, hour, minute, tzinfo=timezone.utc)


def test_chronological_sorting_and_connected_route_matching() -> None:
    agent = JourneyReconstructionAgent()
    # Deliberately supply events out of order
    events = [
        JourneyEvent(
            location="Railway Station",
            timestamp=_dt(10, 0),
            transport_mode="bus",
            possession_confirmed=False,
        ),
        JourneyEvent(
            location="College",
            timestamp=_dt(8, 30),
            transport_mode="bus",
            possession_confirmed=True,
        ),
        JourneyEvent(
            location="Bus Stop B",
            timestamp=_dt(9, 30),
            transport_mode="bus",
        ),
        JourneyEvent(
            location="College Bus Stop A",
            timestamp=_dt(9, 0),
            transport_mode="bus",
        ),
    ]
    route = RouteDefinition(
        route_id="R1",
        route_name="Campus Express 101",
        transport_mode="bus",
        stops=["College", "College Bus Stop A", "Bus Stop B", "Railway Station"],
    )
    found_at_b = ItemReport(
        report_id="FOUND_B",
        report_type=ReportType.FOUND,
        description="Dark backpack",
        location="Bus Stop B",
        reported_at=_dt(9, 30),
    )
    found_unrelated = ItemReport(
        report_id="FOUND_FAR",
        report_type=ReportType.FOUND,
        description="Wallet",
        location="Airport Terminal",
        reported_at=_dt(9, 30),
    )

    res = agent.execute(
        {
            "journey_events": [e.model_dump() for e in events],
            "found_reports": [found_at_b.model_dump(), found_unrelated.model_dump()],
            "routes": [route.model_dump()],
        }
    )
    assert res.status == ProcessingStatus.SUCCESS
    assert res.is_sequence_valid is True
    assert [e.location for e in res.sorted_timeline] == [
        "College",
        "College Bus Stop A",
        "Bus Stop B",
        "Railway Station",
    ]
    assert res.last_confirmed_possession_location == "College"
    assert res.report_journey_scores["FOUND_B"] > 0.75
    assert res.report_journey_scores["FOUND_FAR"] == 0.0


def test_missing_timestamps_generates_warning_without_crashing() -> None:
    agent = JourneyReconstructionAgent()
    events = [
        JourneyEvent(location="College", timestamp=None, possession_confirmed=True),
        JourneyEvent(location="Bus Stop A", timestamp=_dt(9, 0)),
        JourneyEvent(location="Bus Stop B", timestamp=None),
    ]
    res = agent.execute({"journey_events": [e.model_dump() for e in events]})
    assert res.status == ProcessingStatus.SUCCESS
    assert len(res.sorted_timeline) == 3
    assert any("timestamp" in w.lower() for w in res.validation_warnings)


def test_invalid_sequence_possession_confirmed_after_loss() -> None:
    agent = JourneyReconstructionAgent()
    events = [
        JourneyEvent(location="College", timestamp=_dt(8, 30), possession_confirmed=False),
        JourneyEvent(location="Bus Stop B", timestamp=_dt(9, 30), possession_confirmed=True),
    ]
    res = agent.execute({"journey_events": [e.model_dump() for e in events]})
    assert res.status == ProcessingStatus.SUCCESS
    assert res.is_sequence_valid is False
    assert any("after an earlier event" in w for w in res.validation_warnings)


def test_incomplete_and_empty_journey_handled() -> None:
    agent = JourneyReconstructionAgent()

    single = agent.execute(
        {"journey_events": [{"location": "College", "possession_confirmed": True}]}
    )
    assert single.status == ProcessingStatus.SUCCESS
    assert len(single.candidate_loss_segments) == 1
    assert any("single location" in w.lower() for w in single.validation_warnings)

    empty = agent.execute({"journey_events": []})
    assert empty.status == ProcessingStatus.SKIPPED
    assert empty.is_sequence_valid is False
