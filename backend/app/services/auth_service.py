"""Authentication and user profile service."""

from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.models.user import RevokedToken, User
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse
from app.schemas.user import UserResponse, UserUpdateRequest
from app.utils.exceptions import AppHTTPException
from app.utils.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    validate_password_strength,
    verify_password,
)
from core.logger import get_logger

logger = get_logger("findit.backend.auth_service")


def register_user(db: Session, payload: RegisterRequest) -> User:
    normalized_email = payload.email.strip().lower()
    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise AppHTTPException(
            status_code=409,
            error_code="DUPLICATE_EMAIL",
            message="An account with this email already exists.",
        )

    validate_password_strength(payload.password)

    user = User(
        full_name=payload.full_name.strip(),
        email=normalized_email,
        hashed_password=hash_password(payload.password),
        phone_number=payload.phone_number.strip() if payload.phone_number else None,
        role="user",
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    logger.info("Registered user id=%s role=%s", user.id, user.role)
    return user


def authenticate_user(db: Session, payload: LoginRequest, settings: Settings) -> TokenResponse:
    normalized_email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not verify_password(payload.password, user.hashed_password):
        raise AppHTTPException(
            status_code=401,
            error_code="INVALID_CREDENTIALS",
            message="Invalid email or password.",
        )
    if not user.is_active:
        raise AppHTTPException(
            status_code=403,
            error_code="ACCOUNT_DISABLED",
            message="User account is inactive.",
        )

    token, _jti, expires_at = create_access_token(
        user_id=user.id,
        role=user.role,
        settings=settings,
    )
    return TokenResponse(
        access_token=token,
        token_type="bearer",
        expires_at=expires_at,
        expires_in_seconds=settings.access_token_expire_minutes * 60,
        user=UserResponse.model_validate(user),
    )


def revoke_token(db: Session, token: str, settings: Settings) -> None:
    payload = decode_access_token(token, settings)
    jti = str(payload["jti"])
    exp_ts = payload.get("exp")
    expires_at = (
        datetime.fromtimestamp(int(exp_ts), tz=timezone.utc)
        if exp_ts
        else datetime.now(timezone.utc)
    )
    existing = db.scalar(select(RevokedToken).where(RevokedToken.jti == jti))
    if existing is None:
        db.add(RevokedToken(jti=jti, expires_at=expires_at))
        db.commit()
        logger.info("Revoked JWT jti=%s", jti)


def get_user_from_token(db: Session, token: str, settings: Settings) -> User:
    payload = decode_access_token(token, settings)
    jti = str(payload["jti"])
    revoked = db.scalar(select(RevokedToken).where(RevokedToken.jti == jti))
    if revoked is not None:
        raise AppHTTPException(
            status_code=401,
            error_code="TOKEN_REVOKED",
            message="Authentication token has been logged out.",
        )

    try:
        user_id = int(payload["sub"])
    except (TypeError, ValueError) as exc:
        raise AppHTTPException(
            status_code=401,
            error_code="INVALID_TOKEN",
            message="Invalid authentication token subject.",
        ) from exc

    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise AppHTTPException(
            status_code=401,
            error_code="USER_NOT_FOUND",
            message="Authenticated user no longer exists or is inactive.",
        )
    return user


def update_user_profile(db: Session, user: User, payload: UserUpdateRequest) -> User:
    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.phone_number is not None:
        user.phone_number = payload.phone_number.strip() or None
    db.add(user)
    db.commit()
    db.refresh(user)
    return user
