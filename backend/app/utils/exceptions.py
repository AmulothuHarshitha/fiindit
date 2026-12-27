"""Consistent backend HTTP error hierarchy."""

from typing import Any, Dict, Optional


class AppHTTPException(Exception):
    """Base application exception mapped to consistent JSON error responses."""

    def __init__(
        self,
        status_code: int,
        error_code: str,
        message: str,
        details: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, str]] = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.error_code = error_code
        self.message = message
        self.details = details or {}
        self.headers = headers or {}
