"""FindIt AI Phase 2 FastAPI application entrypoint."""

from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import inspect, text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import Base, SessionLocal, engine, get_db
from app.routers import (
    admin,
    auth,
    chat,
    items,
    journeys,
    matching,
    notifications,
    realtime,
    recovery_points,
    users,
    verification,
)
from app.schemas.admin import HealthResponse
from app.services.ai_agent_service import AIAgentService
from app.utils.exceptions import AppHTTPException
from core.logger import get_logger

logger = get_logger("findit.backend.main")


def create_app(ai_service_override: AIAgentService = None) -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(fastapi_app: FastAPI):
        settings.upload_path.mkdir(parents=True, exist_ok=True)
        settings.qr_path.mkdir(parents=True, exist_ok=True)

        # Auto-create tables in local development; Alembic handles production/explicit migrations
        if settings.app_env.lower() == "development":
            from app import models as _models  # noqa: F401

            Base.metadata.create_all(bind=engine)
        elif settings.database_url.lower().startswith("sqlite"):
            logger.warning(
                "Running in production with SQLite DATABASE_URL; configure managed PostgreSQL for multi-instance or cloud hosting."
            )

        # Idempotently mark any historical category-incompatible matches as rejected without deleting history
        try:
            if inspect(engine).has_table("matches") and inspect(engine).has_table("items"):
                from app.services import matching_service

                with SessionLocal() as cleanup_db:
                    cleaned = matching_service.reject_incompatible_matches(cleanup_db)
                    if cleaned:
                        logger.info(
                            "Marked %d historical incompatible match(es) rejected during startup.",
                            cleaned,
                        )
        except Exception as exc:
            logger.warning(
                "Startup incompatible-match cleanup skipped: %s", exc.__class__.__name__
            )

        service = ai_service_override or AIAgentService(settings=settings)
        service.warmup_if_eager()
        fastapi_app.state.ai_service = service
        logger.info("FindIt AI Phase 2 backend initialized (env=%s)", settings.app_env)
        yield

    docs_enabled = settings.enable_docs and settings.app_env.lower() != "production"
    app = FastAPI(
        title=settings.app_name,
        description=(
            "Phase 2 Backend API for FindIt AI – An Intelligent Lost-Item Investigation, "
            "Prediction, and Recovery Network."
        ),
        version="2.0.0",
        docs_url="/docs" if docs_enabled else None,
        redoc_url="/redoc" if docs_enabled else None,
        openapi_url="/openapi.json" if docs_enabled else None,
        lifespan=lifespan,
    )

    lan_origin_regex = (
        r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$"
        if settings.app_env.lower() != "production"
        else None
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_origin_regex=lan_origin_regex,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(AppHTTPException)
    async def app_http_exception_handler(
        request: Request, exc: AppHTTPException
    ) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": {
                    "code": exc.error_code,
                    "message": exc.message,
                    "details": exc.details,
                }
            },
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Request validation failed.",
                    "details": {"errors": jsonable_encoder(exc.errors())},
                }
            },
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(
        request: Request, exc: Exception
    ) -> JSONResponse:
        logger.exception("Unhandled server error on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "An unexpected internal error occurred.",
                    "details": {},
                }
            },
        )

    @app.get("/health", response_model=HealthResponse, tags=["Health"])
    def health_check(
        request: Request,
        db: Session = Depends(get_db),
    ) -> HealthResponse:
        db_status = "connected"
        try:
            db.execute(text("SELECT 1"))
        except Exception:
            db_status = "error"

        ai_service: AIAgentService = getattr(request.app.state, "ai_service", None)
        ai_init = bool(ai_service and ai_service.is_initialized)
        models_avail = (
            ai_service.get_model_availability()
            if ai_service
            else {"clip": False, "semantic": False}
        )
        return HealthResponse(
            status="ok" if db_status == "connected" else "degraded",
            database=db_status,
            ai_agents_initialized=ai_init,
            models_available=models_avail,
            model_loading_mode=settings.ai_model_loading,
        )

    prefix = settings.api_v1_prefix
    app.include_router(auth.router, prefix=prefix)
    app.include_router(users.router, prefix=prefix)
    app.include_router(items.router, prefix=prefix)
    app.include_router(matching.router, prefix=prefix)
    app.include_router(journeys.router, prefix=prefix)
    app.include_router(verification.router, prefix=prefix)
    app.include_router(notifications.router, prefix=prefix)
    app.include_router(realtime.router, prefix=prefix)
    app.include_router(recovery_points.router, prefix=prefix)
    app.include_router(admin.router, prefix=prefix)
    app.include_router(chat.router, prefix=prefix)

    return app


app = create_app()
