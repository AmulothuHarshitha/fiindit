"""Argon2 password hashing, password strength validation, and JWT utilities."""

import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Tuple
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from app.config import Settings
from app.utils.exceptions import AppHTTPException

_PASSWORD_HASHER = PasswordHasher()


def validate_password_strength(password: str) -> None:
    """Enforce baseline password complexity without leaking policy internals."""
    if len(password) < 8:
        raise AppHTTPException(
            status_code=422,
            error_code="WEAK_PASSWORD",
            message="Password must be at least 8 characters long.",
        )
    if not re.search(r"[A-Z]", password):
        raise AppHTTPException(
            status_code=422,
            error_code="WEAK_PASSWORD",
            message="Password must include at least one uppercase letter.",
        )
    if not re.search(r"[a-z]", password):
        raise AppHTTPException(
            status_code=422,
            error_code="WEAK_PASSWORD",
            message="Password must include at least one lowercase letter.",
        )
    if not re.search(r"\d", password):
        raise AppHTTPException(
            status_code=422,
            error_code="WEAK_PASSWORD",
            message="Password must include at least one digit.",
        )


def hash_password(plain_password: str) -> str:
    return _PASSWORD_HASHER.hash(plain_password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return _PASSWORD_HASHER.verify(hashed_password, plain_password)
    except (VerifyMismatchError, Exception):
        return False


def create_access_token(
    user_id: int,
    role: str,
    settings: Settings,
) -> Tuple[str, str, datetime]:
    """Create signed JWT access token and return (token, jti, expires_at)."""
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=settings.access_token_expire_minutes)
    jti = uuid.uuid4().hex
    payload: Dict[str, Any] = {
        "sub": str(user_id),
        "role": role,
        "jti": jti,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    token = jwt.encode(
        payload,
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )
    return token, jti, expires_at


def decode_access_token(token: str, settings: Settings) -> Dict[str, Any]:
    """Decode and validate a JWT access token."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
        )
        if "sub" not in payload or "jti" not in payload:
            raise AppHTTPException(
                status_code=401,
                error_code="INVALID_TOKEN",
                message="Invalid authentication token.",
            )
        return payload
    except jwt.ExpiredSignatureError as exc:
        raise AppHTTPException(
            status_code=401,
            error_code="TOKEN_EXPIRED",
            message="Authentication token has expired.",
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise AppHTTPException(
            status_code=401,
            error_code="INVALID_TOKEN",
            message="Invalid authentication token.",
        ) from exc
