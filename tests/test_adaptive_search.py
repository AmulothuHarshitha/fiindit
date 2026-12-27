"""Tests for Agent 7: AdaptiveSearchAgent."""

from datetime import datetime, timezone

from agents.adaptive_search_agent import AdaptiveSearchAgent
from core.schemas import ItemReport, ProcessingStatus, ReportType, RouteDefinition


def _dt(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 10, day, hour, minute, tzinfo=timezone.utc)


def _route() -> RouteDefinition:
    return RouteDefinition(
        route_id="R1",
        route_name="Campus Express",
        transport_mode="bus",
        stops=["College", "College Bus Stop A", "Bus Stop B", "City Bus Depot"],
        adjacent_locations={"College Bus Stop A": ["College", "Bus Stop B"]},
    )


def test_initial_search_match_stops_at_level_one() -> None:
    agent = AdaptiveSearchAgent()
    lost = ItemReport(
        report_id="L1",
        report_type=ReportType.LOST,
        description="Black bag",
        location="College Bus Stop A",
        latitude=17.4401,
        longitude=78.3489,
        reported_at=_dt(15, 9, 0),
    )
    found_same = ItemReport(
        report_id="F1",
        report_type=ReportType.FOUND,
        description="Dark bag",
        location="College Bus Stop A",
        latitude=17.4402,
        longitude=78.3490,
        reported_at=_dt(15, 9, 30),
    )

    res = agent.execute(
        {
            "lost_report": lost.model_dump(),
            "candidate_pool": [found_same.model_dump()],
            "routes": [_route().model_dump()],
            "min_candidates_desired": 1,
        }
    )
    assert res.status == ProcessingStatus.SUCCESS
    assert res.search_level == 1
    assert [c.report_id for c in res.candidate_reports] == ["F1"]


def test_expansion_to_connected_stop_when_initial_empty() -> None:
    agent = AdaptiveSearchAgent()
    lost = ItemReport(
        report_id="L1",
        report_type=ReportType.LOST,
        description="Black bag",
        location="College Bus Stop A",
        latitude=17.4401,
        longitude=78.3489,
        reported_at=_dt(15, 9, 0),
    )
    found_stop_b = ItemReport(
        report_id="F_STOP_B",
        report_type=ReportType.FOUND,
        description="Dark backpack",
        location="Bus Stop B",
        latitude=17.4485,
        longitude=78.3560,
        reported_at=_dt(15, 9, 45),
    )

    res = agent.execute(
        {
            "lost_report": lost.model_dump(),
            "candidate_pool": [found_stop_b.model_dump()],
            "routes": [_route().model_dump()],
            "min_candidates_desired": 1,
        }
    )
    assert res.status == ProcessingStatus.SUCCESS
    assert res.search_level == 2
    assert len(res.expansion_history) == 2
    assert [c.report_id for c in res.candidate_reports] == ["F_STOP_B"]
    assert "adjacent stops" in res.expansion_reason.lower()


def test_duplicate_prevention_across_expansion_levels() -> None:
    agent = AdaptiveSearchAgent()
    lost = ItemReport(
        report_id="L1",
        report_type=ReportType.LOST,
        description="Black bag",
        location="College Bus Stop A",
        reported_at=_dt(15, 9, 0),
    )
    cand_a = ItemReport(
        report_id="DUP_1",
        report_type=ReportType.FOUND,
        description="Bag",
        location="College Bus Stop A",
        reported_at=_dt(15, 9, 15),
    )
    cand_b = ItemReport(
        report_id="FAR_2",
        report_type=ReportType.FOUND,
        description="Bag",
        location="City Bus Depot",
        reported_at=_dt(15, 11, 0),
    )

    res = agent.execute(
        {
            "lost_report": lost.model_dump(),
            "candidate_pool": [cand_a.model_dump(), cand_a.model_dump(), cand_b.model_dump()],
            "routes": [_route().model_dump()],
            "min_candidates_desired": 3,
        }
    )
    ids = [c.report_id for c in res.candidate_reports]
    assert len(ids) == len(set(ids))
    assert set(ids) == {"DUP_1", "FAR_2"}
