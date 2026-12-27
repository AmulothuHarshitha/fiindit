"""Tests for Agent 5: ObjectDiscriminationAgent."""

from agents.object_discrimination_agent import ObjectDiscriminationAgent
from core.schemas import ItemAttributes, ProcessingStatus


def test_identical_attributes_score_one() -> None:
    agent = ObjectDiscriminationAgent()
    attrs = ItemAttributes(
        category="bag",
        item_type="laptop bag",
        colour="black",
        brand="Dell",
        accessories=["red keychain"],
        distinctive_marks=["side water-bottle pocket"],
    )
    res = agent.execute(
        {
            "lost_attributes": attrs.model_dump(),
            "found_attributes": attrs.model_dump(),
        }
    )
    assert res.status == ProcessingStatus.SUCCESS
    assert res.compatibility_score == 1.0
    assert not res.conflicting_attributes
    assert len(res.common_attributes) >= 4


def test_conflicting_colours_and_accessories_separate_lookalikes() -> None:
    agent = ObjectDiscriminationAgent()
    bag_a = ItemAttributes(
        category="bag",
        item_type="laptop bag",
        colour="black",
        visible_logos=["silver logo"],
        accessories=["red keychain"],
        distinctive_marks=["side water-bottle pocket"],
    )
    bag_b = ItemAttributes(
        category="bag",
        item_type="laptop bag",
        colour="black",
        visible_logos=["white sports logo"],
        accessories=["blue keychain"],
        distinctive_marks=["no side pocket"],
    )
    res = agent.execute(
        {
            "lost_attributes": bag_a.model_dump(),
            "found_attributes": bag_b.model_dump(),
            "visual_similarity_score": 0.84,
        }
    )
    assert res.status == ProcessingStatus.SUCCESS
    assert res.compatibility_score < 0.60
    assert len(res.conflicting_attributes) >= 2
    assert "may be two similar-looking items" in res.explanation


def test_conflicting_colour_penalizes_score() -> None:
    agent = ObjectDiscriminationAgent()
    res = agent.execute(
        {
            "lost_attributes": {"category": "bag", "colour": "black"},
            "found_attributes": {"category": "bag", "colour": "brown"},
        }
    )
    assert res.status == ProcessingStatus.SUCCESS
    assert any("colour conflict" in c for c in res.conflicting_attributes)
    assert res.compatibility_score < 0.5


def test_missing_attributes_reported_without_fabrication() -> None:
    agent = ObjectDiscriminationAgent()
    res = agent.execute(
        {
            "lost_attributes": {"category": "bag", "colour": "black", "brand": "Dell"},
            "found_attributes": {"category": "bag", "colour": "dark"},
        }
    )
    assert res.status == ProcessingStatus.SUCCESS
    assert not res.conflicting_attributes
    assert any("brand" in m for m in res.missing_attributes)
    assert res.compatibility_score >= 0.9
