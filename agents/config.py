"""Centralized model, scoring, and agent configuration for FindIt AI."""

import os
from pathlib import Path
from typing import List, Optional
from pydantic import BaseModel, Field

from core.scoring import ScoringThresholds, ScoringWeights


def default_model_cache_dir() -> str:
    """Return the configured HuggingFace/SentenceTransformer cache directory."""
    env_cache = os.getenv("FINDIT_MODEL_CACHE_DIR") or os.getenv("HF_HOME")
    if env_cache:
        return str(Path(env_cache).expanduser())
    return str(Path.home() / ".cache" / "huggingface")


def resolve_device(preferred: str = "auto") -> str:
    """Detect GPU availability cleanly without failing if torch is absent."""
    pref = (preferred or os.getenv("FINDIT_DEVICE", "auto")).strip().lower()
    if pref == "cpu":
        return "cpu"
    try:
        import torch

        if pref == "cuda":
            return "cuda" if torch.cuda.is_available() else "cpu"
        return "cuda" if torch.cuda.is_available() else "cpu"
    except ImportError:
        return "cpu"


class ModelConfig(BaseModel):
    """Pretrained model and resource-management settings."""

    clip_model_name: str = Field(
        default_factory=lambda: os.getenv(
            "FINDIT_CLIP_MODEL", "openai/clip-vit-base-patch32"
        )
    )
    semantic_model_name: str = Field(
        default_factory=lambda: os.getenv(
            "FINDIT_SEMANTIC_MODEL",
            "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2",
        )
    )
    cache_dir: str = Field(default_factory=default_model_cache_dir)
    device: str = Field(default_factory=lambda: os.getenv("FINDIT_DEVICE", "auto"))
    local_files_only: bool = Field(
        default_factory=lambda: os.getenv("FINDIT_OFFLINE_MODE", "false").lower()
        in {"1", "true", "yes"}
    )


class AdaptiveSearchConfig(BaseModel):
    """Configurable search expansion multipliers across levels."""

    radius_levels_km: List[float] = Field(default_factory=lambda: [1.0, 3.0, 8.0, 15.0])
    time_levels_hours: List[float] = Field(default_factory=lambda: [2.0, 6.0, 24.0, 72.0])


class VerificationConfig(BaseModel):
    """Security settings for question-based ownership verification."""

    default_max_attempts: Optional[int] = None
    default_ttl_minutes: int = 60
    cooldown_after_failures: int = 5
    cooldown_seconds: int = 15
    pbkdf2_iterations: int = 120000
    token_similarity_threshold: float = 0.85


class AgentSystemConfig(BaseModel):
    """Top-level configuration container injected into agents and orchestrator."""

    models: ModelConfig = Field(default_factory=ModelConfig)
    scoring_weights: ScoringWeights = Field(default_factory=ScoringWeights)
    scoring_thresholds: ScoringThresholds = Field(default_factory=ScoringThresholds)
    adaptive_search: AdaptiveSearchConfig = Field(default_factory=AdaptiveSearchConfig)
    verification: VerificationConfig = Field(default_factory=VerificationConfig)
    environment: str = Field(default_factory=lambda: os.getenv("FINDIT_ENV", "development"))
    log_level: str = Field(default_factory=lambda: os.getenv("FINDIT_LOG_LEVEL", "INFO"))

    @classmethod
    def from_env(cls, env_file: Optional[str] = None) -> "AgentSystemConfig":
        """Load configuration optionally reading a .env file if python-dotenv is installed."""
        if env_file and Path(env_file).exists():
            try:
                from dotenv import load_dotenv

                load_dotenv(env_file, override=False)
            except ImportError:
                pass
        return cls()
