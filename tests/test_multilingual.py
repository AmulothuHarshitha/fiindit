"""Tests for Agent 3: MultilingualAgent."""

from agents.multilingual_agent import MultilingualAgent
from core.schemas import ProcessingStatus


def test_telugu_romanized_report_extraction() -> None:
    agent = MultilingualAgent()
    text = "Naa black laptop bag college bus lo poyindi. Daaniki red keychain undi."
    res = agent.execute({"text": text})

    assert res.status == ProcessingStatus.SUCCESS
    assert res.original_text == text
    assert res.original_language == "Telugu"
    assert res.category == "bag"
    assert res.colour == "black"
    assert res.item_type == "laptop bag"
    assert "red keychain" in res.unique_features
    assert any("college bus" in loc.lower() for loc in res.location_mentions)


def test_telugu_script_report_extraction() -> None:
    agent = MultilingualAgent()
    text = "నా నల్ల ల్యాప్‌టాప్ బ్యాగ్ కాలేజ్ బస్సులో పోయింది. దానికి ఎరుపు కీచైన్ ఉంది."
    res = agent.execute({"text": text})

    assert res.status == ProcessingStatus.SUCCESS
    assert res.original_language == "Telugu"
    assert res.category == "bag"
    assert res.colour == "black"
    assert any("red keychain" in feat for feat in res.unique_features)


def test_hindi_devanagari_and_hinglish_extraction() -> None:
    agent = MultilingualAgent()

    hi_script = agent.execute(
        {"text": "मेरा काला लैपटॉप बैग कॉलेज बस में खो गया। उसमें लाल कीचेन है।"}
    )
    assert hi_script.status == ProcessingStatus.SUCCESS
    assert hi_script.original_language == "Hindi"
    assert hi_script.category == "bag"
    assert hi_script.colour == "black"

    hinglish = agent.execute(
        {"text": "Mera kala Dell laptop bag bus stop A mein kho gaya at 9:00 AM, usmein red keychain hai."}
    )
    assert hinglish.status == ProcessingStatus.SUCCESS
    assert hinglish.original_language == "Hindi"
    assert hinglish.colour == "black"
    assert hinglish.brand == "Dell"
    assert "9:00 AM" in hinglish.time_mentions


def test_english_speech_transcript_and_missing_attributes() -> None:
    agent = MultilingualAgent()
    res = agent.execute(
        {
            "text": "I lost something near the main gate around 9:30 AM.",
            "source_type": "speech_transcript",
        }
    )
    assert res.status == ProcessingStatus.SUCCESS
    assert res.original_language == "English"
    assert res.brand is None
    assert res.colour is None
    assert "9:30 AM" in res.time_mentions
    assert any("main gate" in loc.lower() for loc in res.location_mentions)
    assert any("speech" in note.lower() for note in res.notes)


def test_empty_text_fails_validation() -> None:
    agent = MultilingualAgent()
    res = agent.execute({"text": "   "})
    assert res.status == ProcessingStatus.FAILED
    assert res.error is not None
    assert res.error.error_code == "VALIDATION_ERROR"
