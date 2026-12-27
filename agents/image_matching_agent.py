"""Agent 1: AI Image Matching Agent using CLIP visual embeddings."""

from pathlib import Path
from typing import Any, Dict, Optional, Tuple
import numpy as np

from agents.base_agent import BaseAgent
from agents.config import ModelConfig, resolve_device
from core.exceptions import FindItError, ImageProcessingError, ModelLoadError
from core.schemas import (
    ImageMatchingInput,
    ImageMatchingOutput,
    ProcessingStatus,
)

SUPPORTED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tiff"}


class _ClipModelRegistry:
    """Process-wide lazy cache so CLIP weights are loaded once per model/device."""

    _cache: Dict[Tuple[str, str, bool, str], Tuple[Any, Any]] = {}

    @classmethod
    def get_or_load(
        cls,
        model_name: str,
        device: str,
        cache_dir: str,
        local_files_only: bool,
    ) -> Tuple[Any, Any]:
        key = (model_name, device, local_files_only, cache_dir)
        if key in cls._cache:
            return cls._cache[key]

        try:
            import torch
            from transformers import CLIPModel, CLIPProcessor
        except ImportError as exc:
            raise ModelLoadError(
                "Required packages 'torch' and 'transformers' are not installed.",
                details={"missing_dependency": str(exc)},
            ) from exc

        try:
            processor = CLIPProcessor.from_pretrained(
                model_name,
                cache_dir=cache_dir,
                local_files_only=local_files_only,
            )
            model = CLIPModel.from_pretrained(
                model_name,
                cache_dir=cache_dir,
                local_files_only=local_files_only,
            )
            model.to(device)
            model.eval()
        except Exception as exc:
            raise ModelLoadError(
                f"Failed to load CLIP model '{model_name}': {exc}",
                details={
                    "model": model_name,
                    "cache_dir": cache_dir,
                    "local_files_only": local_files_only,
                },
            ) from exc

        cls._cache[key] = (model, processor)
        return model, processor

    @classmethod
    def clear(cls) -> None:
        cls._cache.clear()


class ImageMatchingAgent(BaseAgent[ImageMatchingInput, ImageMatchingOutput]):
    """Compare lost and found item photographs via CLIP visual embeddings.

    Limitation:
        CLIP cosine similarity reflects visual similarity in embedding space and is NOT
        proof that two photographs depict the exact same physical object.
    """

    name = "image_matching"
    description = (
        "Computes normalized visual cosine similarity between two photographs using a "
        "pretrained CLIP image encoder."
    )
    input_schema = ImageMatchingInput

    def __init__(
        self,
        model_config: Optional[ModelConfig] = None,
        model: Optional[Any] = None,
        processor: Optional[Any] = None,
    ) -> None:
        super().__init__()
        self.model_config = model_config or ModelConfig()
        self._injected_model = model
        self._injected_processor = processor
        self._device: Optional[str] = None

    @property
    def device(self) -> str:
        if self._device is None:
            self._device = resolve_device(self.model_config.device)
        return self._device

    def _get_model_and_processor(self) -> Tuple[Any, Any]:
        if self._injected_model is not None and self._injected_processor is not None:
            return self._injected_model, self._injected_processor
        return _ClipModelRegistry.get_or_load(
            model_name=self.model_config.clip_model_name,
            device=self.device,
            cache_dir=self.model_config.cache_dir,
            local_files_only=self.model_config.local_files_only,
        )

    @staticmethod
    def _validate_and_load_image(image_path: str) -> Tuple[Any, Dict[str, Any]]:
        try:
            from PIL import Image, UnidentifiedImageError
        except ImportError as exc:
            raise ImageProcessingError(
                "Pillow ('PIL') is required to load and validate images.",
                details={"missing_dependency": str(exc)},
            ) from exc

        path = Path(image_path)
        if not path.exists() or not path.is_file():
            raise ImageProcessingError(
                f"Image file not found: '{image_path}'",
                details={"image_path": image_path},
            )

        suffix = path.suffix.lower()
        if suffix and suffix not in SUPPORTED_IMAGE_EXTENSIONS:
            raise ImageProcessingError(
                f"Unsupported image format '{suffix}' for '{image_path}'.",
                details={
                    "image_path": image_path,
                    "supported_formats": sorted(SUPPORTED_IMAGE_EXTENSIONS),
                },
            )

        try:
            with Image.open(path) as img:
                img.verify()
            with Image.open(path) as img:
                rgb_img = img.convert("RGB")
                info = {
                    "path": str(path),
                    "format": img.format,
                    "width": rgb_img.width,
                    "height": rgb_img.height,
                }
            return rgb_img, info
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            raise ImageProcessingError(
                f"Corrupted or unreadable image '{image_path}': {exc}",
                details={"image_path": image_path},
            ) from exc

    def _encode_image(self, image: Any, model: Any, processor: Any) -> np.ndarray:
        inputs = processor(images=image, return_tensors="pt")
        if hasattr(inputs, "to"):
            inputs = inputs.to(self.device)
        elif isinstance(inputs, dict):
            inputs = {
                k: v.to(self.device) if hasattr(v, "to") else v
                for k, v in inputs.items()
            }

        try:
            import torch

            with torch.no_grad():
                features = model.get_image_features(**inputs)
        except ImportError:
            features = model.get_image_features(**inputs)

        if not isinstance(features, np.ndarray):
            if hasattr(features, "pooler_output"):
                features = features.pooler_output
            if hasattr(features, "detach"):
                features = features.detach().cpu().numpy()
            else:
                features = np.asarray(features, dtype=np.float32)

        vec = np.asarray(features, dtype=np.float32).reshape(-1)
        norm = float(np.linalg.norm(vec))
        if norm == 0.0:
            raise ImageProcessingError("Image encoder produced a zero-norm embedding.")
        return vec / norm

    def _run(self, validated_input: ImageMatchingInput) -> ImageMatchingOutput:
        if not validated_input.lost_image_path or not validated_input.found_image_path:
            missing_side = []
            if not validated_input.lost_image_path:
                missing_side.append("lost_image_path")
            if not validated_input.found_image_path:
                missing_side.append("found_image_path")
            return ImageMatchingOutput(
                status=ProcessingStatus.SKIPPED,
                similarity_score=None,
                model=self.model_config.clip_model_name,
                device=self.device,
                error=self.build_error_response(
                    self.name,
                    ImageProcessingError(
                        f"Missing image input: {', '.join(missing_side)}.",
                        details={"missing_fields": missing_side},
                    ),
                ),
            )

        lost_img, lost_info = self._validate_and_load_image(validated_input.lost_image_path)
        found_img, found_info = self._validate_and_load_image(validated_input.found_image_path)

        model, processor = self._get_model_and_processor()
        emb_lost = self._encode_image(lost_img, model, processor)
        emb_found = self._encode_image(found_img, model, processor)

        raw_cos = float(np.clip(np.dot(emb_lost, emb_found), -1.0, 1.0))
        normalized_score = round(float(np.clip(raw_cos, 0.0, 1.0)), 4)

        return ImageMatchingOutput(
            status=ProcessingStatus.SUCCESS,
            similarity_score=normalized_score,
            raw_cosine_similarity=round(raw_cos, 4),
            model=self.model_config.clip_model_name,
            device=self.device,
            lost_image_info=lost_info,
            found_image_info=found_info,
        )

    def _error_output(self, raw_input: Any, error: FindItError) -> Optional[ImageMatchingOutput]:
        return ImageMatchingOutput(
            status=ProcessingStatus.FAILED,
            similarity_score=None,
            model=self.model_config.clip_model_name,
            device=self.device,
            error=self.build_error_response(self.name, error),
        )
