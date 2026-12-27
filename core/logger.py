"""Centralized logging utilities with sensitive-field redaction."""

import logging
import os
from typing import Any, Dict, Iterable


_SENSITIVE_KEYS = frozenset(
    {
        "answer",
        "answers",
        "submitted_answer",
        "submitted_answers",
        "private_features",
        "expected_hash",
        "salt",
        "password",
        "secret",
        "token",
    }
)


def redact_sensitive(payload: Dict[str, Any], extra_keys: Iterable[str] = ()) -> Dict[str, Any]:
    """Return a shallow-redacted copy of a dictionary safe for logging."""
    blocked = _SENSITIVE_KEYS.union(k.lower() for k in extra_keys)
    sanitized: Dict[str, Any] = {}
    for key, value in payload.items():
        if key.lower() in blocked:
            sanitized[key] = "[REDACTED]"
        elif isinstance(value, dict):
            sanitized[key] = redact_sensitive(value, extra_keys)
        else:
            sanitized[key] = value
    return sanitized


def get_logger(name: str, level: str = "") -> logging.Logger:
    """Create or retrieve a formatted logger for FindIt AI modules."""
    logger = logging.getLogger(name)
    resolved_level = (level or os.getenv("FINDIT_LOG_LEVEL", "INFO")).upper()
    numeric_level = getattr(logging, resolved_level, logging.INFO)
    logger.setLevel(numeric_level)

    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setLevel(numeric_level)
        formatter = logging.Formatter(
            fmt="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
            datefmt="%Y-%m-%d %H:%M:%S",
        )
        handler.setFormatter(formatter)
        logger.addHandler(handler)
        logger.propagate = False

    return logger
