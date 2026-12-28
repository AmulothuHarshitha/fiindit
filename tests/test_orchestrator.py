"""Tests for Agent 10: OrchestratorAgent."""

from datetime import datetime, timezone
from pathlib import Path

from agents.image_matching_agent import ImageMatchingAgent
from agents.orchestrator_agent import OrchestratorAgent
from agents.semantic_matching_agent import SemanticMatchingAgent
from core.schemas import (
    CandidateTier,
    ItemAttributes,
    ItemReport,
    JourneyEvent,
    ProcessingStatus,
    ReportType,
    RouteDefinition,
    VerificationStatus,
)
from tests.conftest import create_solid_png


def _dt(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 10, day, hour, minute, tzinfo=timezone.utc)


def _build_orchestrator(mock_clip_pair, mock_sentence_model) -> OrchestratorAgent:
    clip_model, clip_proc = mock_clip_pair
    return OrchestratorAgent(
        image_agent=ImageMatchingAgent(model=clip_model, processor=clip_proc),
        semantic_agent=SemanticMatchingAgent(model=mock_sentence_model),
    )


def test_orchestrator_ranks_strong_candidate_above_negative_cases(
    tmp_path: Path, mock_clip_pair, mock_sentence_model
) -> None:
    img_rahul = create_solid_png(tmp_path / "rahul.png", rgb=(20, 20, 25), accent_rgb=(210, 25, 25))
    img_priya = create_solid_png(tmp_path / "priya.png", rgb=(28, 28, 34), accent_rgb=(195, 30, 30))
    img_conflict = create_solid_png(tmp_path / "blue.png", rgb=(20, 20, 25), accent_rgb=(30, 80, 220))
    img_wallet = create_solid_png(tmp_path / "wallet.png", rgb=(175, 115, 70), accent_rgb=(185, 125, 80))

    route = RouteDefinition(
        route_id="R1",
        route_name="Campus Express",
        transport_mode="bus",
        stops=["College", "College Bus Stop A", "Bus Stop B", "Railway Station"],
    )

    lost = ItemReport(
        report_id="LOST_RAHUL",
        report_type=ReportType.LOST,
        reporter_name="Rahul",
        reporter_contact_id="owner_rahul",
        item_category="bag",
        description="I lost my black laptop bag on the college bus. It has a red keychain.",
        image_path=str(img_rahul),
        attributes=ItemAttributes(
            category="bag",
            item_type="laptop backpack",
            colour="black",
            accessories=["red keychain"],
        ),
        location="College Bus Stop A",
        latitude=17.4401,
        longitude=78.3489,
        reported_at=_dt(15, 9, 0),
        journey_details=[
            JourneyEvent(location="College", timestamp=_dt(15, 8, 30), possession_confirmed=True),
            JourneyEvent(location="College Bus Stop A", timestamp=_dt(15, 9, 0)),
            JourneyEvent(location="Bus Stop B", timestamp=_dt(15, 9, 30)),
            JourneyEvent(location="Railway Station", timestamp=_dt(15, 10, 0), possession_confirmed=False),
        ],
    )

    found_priya = ItemReport(
        report_id="FOUND_PRIYA",
        report_type=ReportType.FOUND,
        reporter_name="Priya",
        item_category="bag",
        description="Found a dark-coloured backpack near the bus stop.",
        image_path=str(img_priya),
        attributes=ItemAttributes(category="bag", item_type="dark backpack", colour="dark"),
        location="Bus Stop B",
        latitude=17.4485,
        longitude=78.3560,
        reported_at=_dt(15, 9, 30),
    )

    found_conflict = ItemReport(
        report_id="FOUND_CONFLICT",
        report_type=ReportType.FOUND,
        item_category="bag",
        description="Black backpack with a blue keychain near Tech Park.",
        image_path=str(img_conflict),
        attributes=ItemAttributes(
            category="bag",
            item_type="backpack",
            colour="black",
            accessories=["blue keychain"],
        ),
        location="Tech Park",
        latitude=17.4680,
        longitude=78.3810,
        reported_at=_dt(15, 12, 0),
    )

    found_wallet = ItemReport(
        report_id="FOUND_WALLET",
        report_type=ReportType.FOUND,
        item_category="wallet",
        description="Brown leather wallet found at Metro Station.",
        image_path=str(img_wallet),
        attributes=ItemAttributes(category="wallet", item_type="wallet", colour="brown"),
        location="Metro Station",
        latitude=17.3100,
        longitude=78.4800,
        reported_at=_dt(18, 16, 0),
    )

    orchestrator = _build_orchestrator(mock_clip_pair, mock_sentence_model)
    out = orchestrator.execute(
        {
            "lost_report": lost.model_dump(),
            "found_reports": [
                found_wallet.model_dump(),
                found_conflict.model_dump(),
                found_priya.model_dump(),
            ],
            "routes": [route.model_dump()],
        }
    )

    assert out.status == ProcessingStatus.SUCCESS
    # Incompatible category (wallet vs bag) is rejected before scoring; only compatible bags remain
    assert len(out.ranked_matches) == 2
    assert any("Skipped found report FOUND_WALLET" in w for w in out.warnings)
    top = out.ranked_matches[0]
    assert top.found_report.report_id == "FOUND_PRIYA"
    assert top.rank == 1
    assert top.candidate_tier == CandidateTier.STRONG_CANDIDATE
    assert top.ownership_verification_status == VerificationStatus.PENDING
    assert top.explanation is not None

    # Conflicting bag must be flagged for manual review and rank below Priya
    conflict_res = next(
        m for m in out.ranked_matches if m.found_report.report_id == "FOUND_CONFLICT"
    )
    assert conflict_res.rank > top.rank
    assert conflict_res.candidate_tier == CandidateTier.MANUAL_REVIEW

    assert all(m.found_report.report_id != "FOUND_WALLET" for m in out.ranked_matches)
    assert len(out.notifications) >= 1


def test_orchestrator_handles_missing_image_and_missing_journey(
    mock_clip_pair, mock_sentence_model
) -> None:
    lost = ItemReport(
        report_id="L_NO_IMG",
        report_type=ReportType.LOST,
        description="Black laptop bag with red keychain.",
        image_path=None,
        attributes=ItemAttributes(category="bag", colour="black", accessories=["red keychain"]),
        location="Bus Stop A",
        reported_at=_dt(15, 9, 0),
        journey_details=[],
    )
    found = ItemReport(
        report_id="F_NO_IMG",
        report_type=ReportType.FOUND,
        description="Dark backpack with red accessory.",
        image_path=None,
        attributes=ItemAttributes(category="bag", colour="dark"),
        location="Bus Stop A",
        reported_at=_dt(15, 9, 15),
    )

    orchestrator = _build_orchestrator(mock_clip_pair, mock_sentence_model)
    out = orchestrator.execute(
        {"lost_report": lost.model_dump(), "found_reports": [found.model_dump()]}
    )

    assert out.status == ProcessingStatus.SUCCESS
    cand = out.ranked_matches[0]
    assert "image_similarity" in cand.signal_breakdown.missing_signals
    assert "journey_compatibility" in cand.signal_breakdown.missing_signals
    # Score must still be strong based on available semantic + attribute + location/time signals
    assert cand.overall_score > 0.75
    assert cand.signal_breakdown.evidence_coverage < 1.0


def test_orchestrator_survives_subagent_failure(mock_clip_pair, mock_sentence_model) -> None:
    class BrokenImageAgent(ImageMatchingAgent):
        def _run(self, validated_input):
            raise RuntimeError("Simulated GPU OOM")

    clip_model, clip_proc = mock_clip_pair
    orchestrator = OrchestratorAgent(
        image_agent=BrokenImageAgent(model=clip_model, processor=clip_proc),
        semantic_agent=SemanticMatchingAgent(model=mock_sentence_model),
    )
    lost = ItemReport(
        report_id="L_ERR",
        report_type=ReportType.LOST,
        description="Black laptop bag.",
        location="Bus Stop A",
        reported_at=_dt(15, 9, 0),
    )
    found = ItemReport(
        report_id="F_ERR",
        report_type=ReportType.FOUND,
        description="Dark backpack.",
        location="Bus Stop A",
        reported_at=_dt(15, 9, 20),
    )
    out = orchestrator.execute(
        {"lost_report": lost.model_dump(), "found_reports": [found.model_dump()]}
    )
    assert out.status == ProcessingStatus.SUCCESS
    assert len(out.ranked_matches) == 1
    assert any("image matching" in w.lower() for w in out.warnings)


def test_orchestrator_matches_purse_vs_handbag_same_image_and_blocks_unrelated(
    tmp_path, mock_clip_pair, mock_sentence_model
) -> None:
    """Semantically equivalent Purse vs Handbag with identical image match cleanly without conflating unrelated items."""
    from tests.conftest import create_solid_png

    purse_img = create_solid_png(tmp_path / "purse_same.png", rgb=(30, 30, 35), accent_rgb=(190, 50, 70))
    bottle_img = create_solid_png(tmp_path / "bottle_same.png", rgb=(30, 30, 35), accent_rgb=(190, 50, 70))

    lost_purse = ItemReport(
        report_id="LOST_PURSE",
        report_type=ReportType.LOST,
        item_category="wallet",
        item_name="Purse",
        description="Lost near main gate.",
        image_path=str(purse_img),
        attributes=ItemAttributes(category="wallet", item_type="Purse"),
        location="Main Gate",
        reported_at=_dt(15, 9, 0),
    )
    found_handbag = ItemReport(
        report_id="FOUND_HANDBAG",
        report_type=ReportType.FOUND,
        item_category="bag",
        item_name="Handbag",
        description="Found near main gate.",
        image_path=str(purse_img),
        attributes=ItemAttributes(category="bag", item_type="Handbag"),
        location="Main Gate",
        reported_at=_dt(15, 9, 15),
    )
    found_bottle = ItemReport(
        report_id="FOUND_BOTTLE_TRAP",
        report_type=ReportType.FOUND,
        item_category="bottle",
        item_name="Water Bottle",
        description="Water bottle found with identical photo.",
        image_path=str(bottle_img),
        attributes=ItemAttributes(category="bottle", item_type="Water Bottle"),
        location="Main Gate",
        reported_at=_dt(15, 9, 15),
    )

    orchestrator = _build_orchestrator(mock_clip_pair, mock_sentence_model)
    out = orchestrator.execute(
        {
            "lost_report": lost_purse.model_dump(),
            "found_reports": [found_bottle.model_dump(), found_handbag.model_dump()],
        }
    )

    assert out.status == ProcessingStatus.SUCCESS
    matched_ids = [m.found_report.report_id for m in out.ranked_matches]
    assert "FOUND_HANDBAG" in matched_ids
    assert "FOUND_BOTTLE_TRAP" not in matched_ids
    handbag_match = next(m for m in out.ranked_matches if m.found_report.report_id == "FOUND_HANDBAG")
    assert handbag_match.signal_breakdown.image_similarity == 1.0
    assert handbag_match.overall_score >= 0.55
    assert not any("category conflict" in c.lower() for c in handbag_match.discrimination_result.conflicting_attributes)
