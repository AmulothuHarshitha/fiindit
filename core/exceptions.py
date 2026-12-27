"""Core exceptions for FindIt AI Phase 1."""

from typing import Any, Dict, Optional


class FindItError(Exception):
    """Base exception for all FindIt AI errors."""

    def __init__(
        self,
        message: str,
        code: str = "FINDIT_ERROR",
        details: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.details = details or {}

    def to_dict(self) -> Dict[str, Any]:
        return {
            "code": self.code,
            "message": self.message,
            "details": self.details,
        }


class AgentValidationError(FindItError):
    """Raised when an agent receives invalid or missing input data."""

    def __init__(self, message: str, details: Optional[Dict[str, Any]] = None) -> None:
        super().__init__(message=message, code="VALIDATION_ERROR", details=details)


class AgentExecutionError(FindItError):
    """Raised when an agent fails during execution."""

    def __init__(self, message: str, details: Optional[Dict[str, Any]] = None) -> None:
        super().__init__(message=message, code="EXECUTION_ERROR", details=details)


class ModelLoadError(FindItError):
    """Raised when a pretrained AI model cannot be loaded or found offline."""

    def __init__(self, message: str, details: Optional[Dict[str, Any]] = None) -> None:
        super().__init__(message=message, code="MODEL_LOAD_ERROR", details=details)


class ImageProcessingError(FindItError):
    """Raised when an image is missing, corrupted, or in an unsupported format."""

    def __init__(self, message: str, details: Optional[Dict[str, Any]] = None) -> None:
        super().__init__(message=message, code="IMAGE_PROCESSING_ERROR", details=details)


class VerificationLockedError(FindItError):
    """Raised when encountering a legacy locked verification session."""

    def __init__(self, message: str, details: Optional[Dict[str, Any]] = None) -> None:
        super().__init__(message=message, code="VERIFICATION_LOCKED", details=details)


class VerificationCooldownError(FindItError):
    """Raised temporarily when repeated failed verification attempts trigger a cooldown."""

    def __init__(self, message: str, details: Optional[Dict[str, Any]] = None) -> None:
        super().__init__(message=message, code="VERIFICATION_COOLDOWN", details=details)


class VerificationExpiredError(FindItError):
    """Raised when an ownership verification session has expired."""

    def __init__(self, message: str, details: Optional[Dict[str, Any]] = None) -> None:
        super().__init__(message=message, code="VERIFICATION_EXPIRED", details=details)


class ConfigurationError(FindItError):
    """Raised when configuration values are invalid."""

    def __init__(self, message: str, details: Optional[Dict[str, Any]] = None) -> None:
        super().__init__(message=message, code="CONFIGURATION_ERROR", details=details)
