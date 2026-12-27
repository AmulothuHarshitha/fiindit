"""Agent 2: Semantic Description Matching Agent using Sentence Transformers."""

from typing import Any, Dict, List, Optional, Tuple
import numpy as np

from agents._text_utils import detect_language, extract_text_attributes, normalize_text
from agents.base_agent import BaseAgent
from agents.config import ModelConfig, resolve_device
from core.exceptions import AgentValidationError, FindItError, ModelLoadError
from core.schemas import (
    ItemAttributes,
    ProcessingStatus,
    SemanticMatchingInput,
    SemanticMatchingOutput,
)


class _SentenceModelRegistry:
    """Process-wide lazy cache for SentenceTransformer instances."""

    _cache: Dict[Tuple[str, str, bool, str], Any] = {}

    @classmethod
    def get_or_load(
        cls,
        model_name: str,
        device: str,
        cache_dir: str,
        local_files_only: bool,
    ) -> Any:
        key = (model_name, device, local_files_only, cache_dir)
        if key in cls._cache:
            return cls._cache[key]

        try:
            from sentence_transformers import SentenceTransformer
        except ImportError as exc:
            raise ModelLoadError(
                "Package 'sentence-transformers' is not installed.",
                details={"missing_dependency": str(exc)},
            ) from exc

        try:
            model = SentenceTransformer(
                model_name,
                device=device,
                cache_folder=cache_dir,
                local_files_only=local_files_only,
            )
        except Exception as exc:
            raise ModelLoadError(
                f"Failed to load SentenceTransformer '{model_name}': {exc}",
                details={
                    "model": model_name,
                    "cache_dir": cache_dir,
                    "local_files_only": local_files_only,
                },
            ) from exc

        cls._cache[key] = model
        return model

    @classmethod
    def clear(cls) -> None:
        cls._cache.clear()


class SemanticMatchingAgent(BaseAgent[SemanticMatchingInput, SemanticMatchingOutput]):
    """Compare lost and found item descriptions via multilingual semantic embeddings."""

    name = "semantic_matching"
    description = (
        "Computes semantic similarity across paraphrases and supported languages "
        "(English, Hindi, Telugu) using a multilingual SentenceTransformer model."
    )
    input_schema = SemanticMatchingInput

    def __init__(
        self,
        model_config: Optional[ModelConfig] = None,
        model: Optional[Any] = None,
    ) -> None:
        super().__init__()
        self.model_config = model_config or ModelConfig()
        self._injected_model = model
        self._device: Optional[str] = None

    @property
    def device(self) -> str:
        if self._device is None:
            self._device = resolve_device(self.model_config.device)
        return self._device

    def _get_model(self) -> Any:
        if self._injected_model is not None:
            return self._injected_model
        return _SentenceModelRegistry.get_or_load(
            model_name=self.model_config.semantic_model_name,
            device=self.device,
            cache_dir=self.model_config.cache_dir,
            local_files_only=self.model_config.local_files_only,
        )

    @staticmethod
    def _compare_extracted_concepts(
        lost_attrs: ItemAttributes, found_attrs: ItemAttributes
    ) -> Tuple[List[str], List[str]]:
        common: List[str] = []
        differences: List[str] = []

        for field in ("category", "colour", "brand"):
            v_lost = getattr(lost_attrs, field)
            v_found = getattr(found_attrs, field)
            if v_lost and v_found:
                if v_lost.lower() == v_found.lower():
                    common.append(f"{field}: {v_lost}")
                else:
                    differences.append(f"{field}: lost='{v_lost}' vs found='{v_found}'")
            elif v_lost and not v_found:
                differences.append(f"{field}: '{v_lost}' mentioned in lost report, omitted in found report")
            elif v_found and not v_lost:
                differences.append(f"{field}: '{v_found}' mentioned in found report, omitted in lost report")

        if lost_attrs.item_type and found_attrs.item_type:
            if lost_attrs.item_type.lower() == found_attrs.item_type.lower():
                common.append(f"item_type: {lost_attrs.item_type}")
            elif lost_attrs.category == found_attrs.category and lost_attrs.category:
                common.append(
                    f"related item types ({lost_attrs.item_type} / {found_attrs.item_type})"
                )

        lost_acc = {a.lower() for a in lost_attrs.accessories}
        found_acc = {a.lower() for a in found_attrs.accessories}
        for acc in sorted(lost_acc & found_acc):
            common.append(f"accessory: {acc}")
        for acc in sorted(lost_acc - found_acc):
            differences.append(f"accessory '{acc}' only mentioned in lost report")
        for acc in sorted(found_acc - lost_acc):
            differences.append(f"accessory '{acc}' only mentioned in found report")

        return common, differences

    def _run(self, validated_input: SemanticMatchingInput) -> SemanticMatchingOutput:
        lost_norm = normalize_text(validated_input.lost_description)
        found_norm = normalize_text(validated_input.found_description)

        if not lost_norm or not found_norm:
            return SemanticMatchingOutput(
                status=ProcessingStatus.SKIPPED,
                semantic_similarity_score=None,
                model=self.model_config.semantic_model_name,
                device=self.device,
                detected_languages={
                    "lost": None,
                    "found": None,
                },
                error=self.build_error_response(
                    self.name,
                    AgentValidationError(
                        "Both lost_description and found_description must be non-empty for semantic comparison."
                    ),
                ),
            )

        lost_lang, _ = detect_language(lost_norm, validated_input.lost_language)
        found_lang, _ = detect_language(found_norm, validated_input.found_language)

        model = self._get_model()
        embeddings = model.encode([lost_norm, found_norm], normalize_embeddings=True)
        emb_arr = np.asarray(embeddings, dtype=np.float32)
        if emb_arr.shape[0] != 2:
            raise ModelLoadError("Semantic encoder did not return two embeddings.")

        v1 = emb_arr[0] / (np.linalg.norm(emb_arr[0]) or 1.0)
        v2 = emb_arr[1] / (np.linalg.norm(emb_arr[1]) or 1.0)
        raw_cos = float(np.clip(np.dot(v1, v2), -1.0, 1.0))
        norm_score = round(float(np.clip(raw_cos, 0.0, 1.0)), 4)

        lost_attrs, _, _ = extract_text_attributes(lost_norm)
        found_attrs, _, _ = extract_text_attributes(found_norm)
        common_concepts, differences = self._compare_extracted_concepts(
            lost_attrs, found_attrs
        )

        return SemanticMatchingOutput(
            status=ProcessingStatus.SUCCESS,
            semantic_similarity_score=norm_score,
            raw_cosine_similarity=round(raw_cos, 4),
            model=self.model_config.semantic_model_name,
            device=self.device,
            detected_languages={
                "lost": lost_lang if lost_lang != "Unknown" else None,
                "found": found_lang if found_lang != "Unknown" else None,
            },
            extracted_attributes_lost=lost_attrs,
            extracted_attributes_found=found_attrs,
            common_concepts=common_concepts,
            important_differences=differences,
        )

    def _error_output(
        self, raw_input: Any, error: FindItError
    ) -> Optional[SemanticMatchingOutput]:
        return SemanticMatchingOutput(
            status=ProcessingStatus.FAILED,
            semantic_similarity_score=None,
            model=self.model_config.semantic_model_name,
            device=self.device,
            error=self.build_error_response(self.name, error),
        )
