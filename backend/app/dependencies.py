"""FastAPI shared dependencies: auth, RBAC, rate limiting, and AI service access."""

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.database import get_db
from app.models.user import User
from app.services import auth_service
from app.services.ai_agent_service import AIAgentService
from app.utils.exceptions import AppHTTPException
from app.utils.rate_limit import get_client_ip, rate_limiter

_bearer_scheme = HTTPBearer(auto_error=False)


def get_bearer_token(
    credentials: HTTPAuthorizationCredentials = Depends(_bearer_scheme),
) -> str:
    if credentials is None or not credentials.credentials:
        raise AppHTTPException(
            status_code=401,
            error_code="AUTHENTICATION_REQUIRED",
            message="Authentication credentials were not provided.",
        )
    return credentials.credentials


def get_current_user(
    token: str = Depends(get_bearer_token),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    return auth_service.get_user_from_token(db=db, token=token, settings=settings)


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "admin":
        raise AppHTTPException(
            status_code=403,
            error_code="ADMIN_REQUIRED",
            message="Administrator privileges are required for this action.",
        )
    return current_user


def get_ai_service(request: Request) -> AIAgentService:
    service = getattr(request.app.state, "ai_service", None)
    if service is None:
        service = AIAgentService(settings=get_settings())
        request.app.state.ai_service = service
    return service


def rate_limit_login(
    request: Request,
    settings: Settings = Depends(get_settings),
) -> None:
    ip = get_client_ip(request, trust_proxy_headers=settings.trust_proxy_headers)
    rate_limiter.check(
        key=f"login:{ip}",
        max_requests=settings.rate_limit_login_max_requests,
        window_seconds=settings.rate_limit_login_window_seconds,
    )


def rate_limit_verification(
    request: Request,
    settings: Settings = Depends(get_settings),
) -> None:
    ip = get_client_ip(request, trust_proxy_headers=settings.trust_proxy_headers)
    rate_limiter.check(
        key=f"verify:{ip}",
        max_requests=settings.rate_limit_verify_max_requests,
        window_seconds=settings.rate_limit_verify_window_seconds,
    )
