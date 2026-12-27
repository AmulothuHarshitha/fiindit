"""Agent 3: Multilingual Report Processing Agent (English, Telugu, Hindi)."""

from typing import Any, List, Optional

from agents._text_utils import (
    detect_language,
    extract_text_attributes,
    normalize_text,
)
from agents.base_agent import BaseAgent
from core.exceptions import AgentValidationError, FindItError
from core.schemas import (
    MultilingualInput,
    MultilingualOutput,
    ProcessingStatus,
)


class MultilingualAgent(BaseAgent[MultilingualInput, MultilingualOutput]):
    """Process text or pre-captured speech transcripts in English, Telugu, or Hindi.

    Note:
        This agent does NOT perform microphone capture or speech-to-text recognition;
        speech transcripts from Phase 3 are accepted via `source_type='speech_transcript'`.
    """

    name = "multilingual"
    description = (
        "Detects English, Telugu, or Hindi reports (including Romanized scripts), "
        "normalizes descriptions, and extracts structured item attributes while "
        "preserving original wording."
    )
    input_schema = MultilingualInput

    def _run(self, validated_input: MultilingualInput) -> MultilingualOutput:
        original = validated_input.text
        normalized = normalize_text(original)
        if not normalized:
            raise AgentValidationError("Report text cannot be empty.")

        if validated_input.source_type not in {"text", "speech_transcript"}:
            raise AgentValidationError(
                f"Unsupported source_type '{validated_input.source_type}'. "
                "Expected 'text' or 'speech_transcript'."
            )

        language, confidence = detect_language(
            normalized, language_hint=validated_input.language_hint
        )
        attrs, locations, times = extract_text_attributes(normalized)

        unique_features: List[str] = []
        for feat in list(attrs.accessories) + list(attrs.distinctive_marks):
            if feat not in unique_features:
                unique_features.append(feat)

        notes: List[str] = []
        if validated_input.source_type == "speech_transcript":
            notes.append("Processed pre-transcribed speech text (no live ASR in Phase 1).")
        if attrs.category is None and attrs.colour is None and not unique_features:
            notes.append("Minimal structured attributes found in description.")

        return MultilingualOutput(
            status=ProcessingStatus.SUCCESS,
            original_text=original,
            normalized_text=normalized,
            original_language=language,
            language_confidence=confidence,
            category=attrs.category,
            colour=attrs.colour,
            item_type=attrs.item_type,
            brand=attrs.brand,
            unique_features=unique_features,
            location_mentions=locations,
            time_mentions=times,
            extracted_attributes=attrs,
            notes=notes,
        )

    def _error_output(self, raw_input: Any, error: FindItError) -> Optional[MultilingualOutput]:
        raw_text = ""
        if isinstance(raw_input, dict):
            raw_text = str(raw_input.get("text", ""))
        elif isinstance(raw_input, MultilingualInput):
            raw_text = raw_input.text
        return MultilingualOutput(
            status=ProcessingStatus.FAILED,
            original_text=raw_text,
            normalized_text=normalize_text(raw_text),
            original_language="Unknown",
            error=self.build_error_response(self.name, error),
        )
