"""Core package exports for FindIt AI."""

from core.exceptions import (
    AgentExecutionError,
    AgentValidationError,
    ConfigurationError,
    FindItError,
    ImageProcessingError,
    ModelLoadError,
    VerificationExpiredError,
    VerificationLockedError,
)
from core.logger import get_logger, redact_sensitive
from core.scoring import (
    ScoringThresholds,
    ScoringWeights,
    classify_candidate,
    compute_weighted_score,
    evaluate_location_time_compatibility,
    haversine_km,
)

__all__ = [
    "AgentExecutionError",
    "AgentValidationError",
    "ConfigurationError",
    "FindItError",
    "ImageProcessingError",
    "ModelLoadError",
    "VerificationExpiredError",
    "VerificationLockedError",
    "get_logger",
    "redact_sensitive",
    "ScoringThresholds",
    "ScoringWeights",
    "classify_candidate",
    "compute_weighted_score",
    "evaluate_location_time_compatibility",
    "haversine_km",
]
