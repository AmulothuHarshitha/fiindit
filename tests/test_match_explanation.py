"""Tests for Agent 8: MatchExplanationAgent."""

from agents.match_explanation_agent import MatchExplanationAgent
from core.schemas import (
    CandidateTier,
    ImageMatchingOutput,
    LocationTimeEvaluation,
    ObjectDiscriminationOutput,
    ProcessingStatus,
    SemanticMatchingOutput,
)


def test_explanation_includes_positive_conflicting_and_missing_evidence() -> None:
    agent = MatchExplanationAgent()
    res = agent.execute(
        {
            "lost_report_id": "LOST_1",
            "found_report_id": "FOUND_1",
            "overall_score": 0.82,
            "candidate_tier": CandidateTier.STRONG_CANDIDATE,
            "evidence_coverage": 0.85,
            "image_result": ImageMatchingOutput(
                status=ProcessingStatus.SUCCESS,
                similarity_score=0.87,
                model="openai/clip-vit-base-patch32",
            ),
            "semantic_result": SemanticMatchingOutput(
                status=ProcessingStatus.SUCCESS,
                semantic_similarity_score=0.81,
                model="sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2",
                common_concepts=["category: bag", "colour: black"],
                important_differences=["brand: omitted in found report"],
            ),
            "discrimination_result": ObjectDiscriminationOutput(
                status=ProcessingStatus.SUCCESS,
                compatibility_score=0.90,
                common_attributes=["colour: compatible (black ~ dark)"],
                conflicting_attributes=[],
                missing_attributes=["brand (missing from found report)"],
                explanation="Compatible.",
            ),
            "journey_score": 0.85,
            "location_time": LocationTimeEvaluation(
                score=0.90,
                location_relation="connected_route_stop",
                time_relation="immediate_time_window",
                explanation="Adjacent stop within 30 minutes.",
            ),
        }
    )
    assert res.status == ProcessingStatus.SUCCESS
    assert res.signal_ratings["image_similarity"] == "Strong"
    assert res.signal_ratings["description_similarity"] == "Strong"
    assert len(res.positive_evidence) >= 4
    assert any("brand" in item for item in res.unavailable_evidence)
    assert "do not treat match score as proof" in res.review_recommendation.lower()


def test_explanation_flags_conflicts_for_manual_review() -> None:
    agent = MatchExplanationAgent()
    res = agent.execute(
        {
            "lost_report_id": "LOST_1",
            "found_report_id": "FOUND_CONFLICT",
            "overall_score": 0.62,
            "candidate_tier": CandidateTier.MANUAL_REVIEW,
            "evidence_coverage": 1.0,
            "discrimination_result": ObjectDiscriminationOutput(
                status=ProcessingStatus.SUCCESS,
                compatibility_score=0.35,
                conflicting_attributes=["accessories conflict: red keychain vs blue keychain"],
                explanation="Conflict.",
            ),
        }
    )
    assert res.status == ProcessingStatus.SUCCESS
    assert any("red keychain" in c for c in res.conflicting_evidence)
    assert "manual review recommended" in res.review_recommendation.lower()
