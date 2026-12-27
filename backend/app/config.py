"""Backend configuration loaded and validated from environment variables."""

import ipaddress
import secrets
from functools import lru_cache
from pathlib import Path
from typing import List, Optional, Union
from urllib.parse import urlparse
from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = Path(__file__).resolve().parents[1]


def is_local_or_private_origin(url: str) -> bool:
    """Return True if a URL points to localhost, loopback, or a private LAN IP."""
    parsed = urlparse((url or "").strip())
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host:
        return True
    if host in {"localhost", "localhost.localdomain", "0.0.0.0"} or host.endswith(".local"):
        return True
    try:
        ip = ipaddress.ip_address(host)
        return ip.is_loopback or ip.is_private or ip.is_link_local or ip.is_unspecified
    except ValueError:
        return False


class Settings(BaseSettings):
    """Typed application settings for FindIt AI Phase 2."""

    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "FindIt AI"
    app_env: str = "development"
    debug: bool = True
    api_v1_prefix: str = "/api/v1"

    database_url: str = "sqlite:///./findit.db"

    jwt_secret_key: str = Field(default_factory=lambda: secrets.token_urlsafe(32))
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = Field(default=30, ge=1, le=1440)

    upload_dir: str = "backend/uploads"
    qr_dir: str = "backend/uploads/qr_codes"
    storage_backend: str = "local"  # Documented: "local" (persistent volume) or external object store (S3/R2)
    max_upload_size_mb: int = Field(default=5, ge=1, le=50)

    cors_origins: Union[List[str], str] = Field(default="http://localhost:5173")
    frontend_base_url: str = Field(default="http://localhost:5173")
    vite_public_app_url: Optional[str] = None
    enable_docs: bool = True
    trust_proxy_headers: bool = False

    ai_model_loading: str = "lazy"
    ai_allow_download: bool = False

    rate_limit_login_max_requests: int = Field(default=10, ge=1)
    rate_limit_login_window_seconds: int = Field(default=60, ge=1)
    rate_limit_verify_max_requests: int = Field(default=10, ge=1)
    rate_limit_verify_window_seconds: int = Field(default=60, ge=1)
    verification_cooldown_after_failures: int = Field(default=5, ge=1)
    verification_cooldown_seconds: int = Field(default=15, ge=1)

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: Union[str, List[str]]) -> List[str]:
        if isinstance(value, str):
            origins = [origin.strip().rstrip("/") for origin in value.split(",") if origin.strip()]
        else:
            origins = [str(origin).strip().rstrip("/") for origin in value if str(origin).strip()]
        return origins

    @field_validator("cors_origins")
    @classmethod
    def validate_cors_in_production(cls, value: List[str], info) -> List[str]:
        env = (info.data.get("app_env") or "development").lower()
        if env == "production" and any(origin == "*" for origin in value):
            raise ValueError(
                "CORS_ORIGINS cannot include wildcard '*' when credentials are enabled in production."
            )
        return value

    @field_validator("jwt_secret_key")
    @classmethod
    def validate_secret_key(cls, value: str, info) -> str:
        env = (info.data.get("app_env") or "development").lower()
        if env == "production":
            if (
                not value
                or value == "replace_with_a_secure_random_secret"
                or len(value) < 32
            ):
                raise ValueError(
                    "JWT_SECRET_KEY must be a strong random secret (>=32 chars) in production."
                )
        return value

    @model_validator(mode="after")
    def validate_frontend_base_url(self) -> "Settings":
        # Allow VITE_PUBLIC_APP_URL as fallback if FRONTEND_BASE_URL is left at its dev default
        if (
            self.vite_public_app_url
            and self.vite_public_app_url.strip()
            and self.frontend_base_url.strip().rstrip("/") == "http://localhost:5173"
        ):
            self.frontend_base_url = self.vite_public_app_url.strip().rstrip("/")

        resolved = (self.frontend_base_url or "").strip().rstrip("/")
        parsed = urlparse(resolved)
        if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
            raise ValueError("FRONTEND_BASE_URL must be a valid http:// or https:// URL.")

        if self.app_env.lower() == "production":
            if parsed.scheme.lower() != "https":
                raise ValueError(
                    "FRONTEND_BASE_URL / VITE_PUBLIC_APP_URL must use https:// in production."
                )
            if is_local_or_private_origin(resolved):
                raise ValueError(
                    "FRONTEND_BASE_URL / VITE_PUBLIC_APP_URL cannot use localhost or a private LAN IP in production."
                )

        self.frontend_base_url = resolved
        return self

    @property
    def upload_path(self) -> Path:
        p = Path(self.upload_dir)
        return p if p.is_absolute() else (PROJECT_ROOT / p)

    @property
    def qr_path(self) -> Path:
        p = Path(self.qr_dir)
        return p if p.is_absolute() else (PROJECT_ROOT / p)

    @property
    def max_upload_size_bytes(self) -> int:
        return self.max_upload_size_mb * 1024 * 1024


@lru_cache()
def get_settings() -> Settings:
    return Settings()
