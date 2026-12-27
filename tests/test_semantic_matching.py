"""Tests for Agent 2: SemanticMatchingAgent."""

import pytest

from agents.semantic_matching_agent import SemanticMatchingAgent
from core.schemas import ProcessingStatus


def test_paraphrased_english_descriptions_score_high(mock_sentence_model) -> None:
    agent = SemanticMatchingAgent(model=mock_sentence_model)
    res = agent.execute(
        {
            "lost_description": "Black laptop bag with a red keychain.",
            "found_description": "Dark backpack with a small red accessory.",
        }
    )
    assert res.status == ProcessingStatus.SUCCESS
    assert res.semantic_similarity_score is not None
    assert res.semantic_similarity_score >= 0.75
    assert res.detected_languages["lost"] == "English"
    assert res.detected_languages["found"] == "English"
    assert any("colour: black" in c for c in res.common_concepts)


def test_telugu_and_hindi_descriptions_supported(mock_sentence_model) -> None:
    agent = SemanticMatchingAgent(model=mock_sentence_model)

    te_res = agent.execute(
        {
            "lost_description": "Naa black laptop bag college bus lo poyindi. Daaniki red keychain undi.",
            "found_description": "Dark backpack with red keychain found at bus stop.",
        }
    )
    assert te_res.status == ProcessingStatus.SUCCESS
    assert te_res.detected_languages["lost"] == "Telugu"
    assert (te_res.semantic_similarity_score or 0.0) >= 0.70

    hi_res = agent.execute(
        {
            "lost_description": "मेरा काला लैपटॉप बैग कॉलेज बस में खो गया। उसमें लाल कीचेन है।",
            "found_description": "Found a black laptop bag with a red keychain at college bus stop.",
        }
    )
    assert hi_res.status == ProcessingStatus.SUCCESS
    assert hi_res.detected_languages["lost"] == "Hindi"
    assert (hi_res.semantic_similarity_score or 0.0) >= 0.70
    assert "accessory: red keychain" in hi_res.common_concepts


def test_unrelated_descriptions_score_lower_than_paraphrase(mock_sentence_model) -> None:
    agent = SemanticMatchingAgent(model=mock_sentence_model)
    similar = agent.execute(
        {
            "lost_description": "Black laptop bag with a red keychain.",
            "found_description": "Dark backpack with a small red accessory.",
        }
    )
    unrelated = agent.execute(
        {
            "lost_description": "Black laptop bag with a red keychain.",
            "found_description": "Brown leather wallet found near metro.",
        }
    )
    assert (similar.semantic_similarity_score or 0.0) > (
        unrelated.semantic_similarity_score or 0.0
    )


def test_empty_description_handled_gracefully(mock_sentence_model) -> None:
    agent = SemanticMatchingAgent(model=mock_sentence_model)
    res = agent.execute({"lost_description": "   ", "found_description": "Black bag"})
    assert res.status == ProcessingStatus.SKIPPED
    assert res.semantic_similarity_score is None
    assert res.error is not None


@pytest.mark.integration
def test_real_sentence_transformer_integration() -> None:
    agent = SemanticMatchingAgent()

    # 1. Close English paraphrases should score high (> 0.75)
    close_res = agent.execute(
        {
            "lost_description": "Black laptop bag with a red keychain.",
            "found_description": "Dark laptop backpack with a red keychain attached.",
        }
    )
    assert close_res.status == ProcessingStatus.SUCCESS
    assert (close_res.semantic_similarity_score or 0.0) > 0.75

    # 2. Cross-lingual Hindi-to-English paraphrase should score high (> 0.75)
    hindi_res = agent.execute(
        {
            "lost_description": "मेरा काला लैपटॉप बैग कॉलेज बस में खो गया। उसमें लाल कीचेन है।",
            "found_description": "Black laptop bag with red keychain lost in college bus.",
        }
    )
    assert hindi_res.status == ProcessingStatus.SUCCESS
    assert hindi_res.detected_languages["lost"] == "Hindi"
    assert (hindi_res.semantic_similarity_score or 0.0) > 0.75

    # 3. Heavy lexical-substitution paraphrase (every noun/adjective swapped)
    #    paraphrase-multilingual-MiniLM-L12-v2 yields ~0.56 here, which must still
    #    rank strictly above unrelated negative items.
    heavy_paraphrase = agent.execute(
        {
            "lost_description": "Black laptop bag with a red keychain.",
            "found_description": "Dark backpack with a small red accessory.",
        }
    )
    assert heavy_paraphrase.status == ProcessingStatus.SUCCESS
    heavy_score = heavy_paraphrase.semantic_similarity_score or 0.0
    assert heavy_score >= 0.50
    assert any("colour: black" in c for c in heavy_paraphrase.common_concepts)

    # 4. Unrelated negative items must score below the heavy paraphrase
    negatives = [
        "Brown leather wallet found near metro station.",
        "Silver smartphone with a cracked screen found in library.",
        "Blue stainless steel water bottle left in classroom.",
    ]
    for neg_desc in negatives:
        neg_res = agent.execute(
            {
                "lost_description": "Black laptop bag with a red keychain.",
                "found_description": neg_desc,
            }
        )
        assert neg_res.status == ProcessingStatus.SUCCESS
        assert (neg_res.semantic_similarity_score or 1.0) < heavy_score

    # 5. Conflicting accessory on the same bag type still scores high semantically
    #    (proving semantic similarity != physical object identity; differences are flagged)
    conflict_res = agent.execute(
        {
            "lost_description": "Black laptop bag with a red keychain.",
            "found_description": "Black laptop bag with a blue keychain.",
        }
    )
    assert conflict_res.status == ProcessingStatus.SUCCESS
    assert (conflict_res.semantic_similarity_score or 0.0) > 0.80
    assert len(conflict_res.important_differences) >= 2
