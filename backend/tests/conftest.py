"""Shared fixtures and isolated SQLite DB setup for Phase 2 backend tests."""

import importlib.util
import io
import os
import sys
from pathlib import Path
from typing import Dict, Generator, Tuple
import pytest
from PIL import Image, ImageDraw
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.append(str(BACKEND_DIR))
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from agents.config import AgentSystemConfig, ModelConfig
from agents.image_matching_agent import ImageMatchingAgent
from agents.orchestrator_agent import OrchestratorAgent
from agents.semantic_matching_agent import SemanticMatchingAgent
from app.config import Settings, get_settings
from app.database import Base, create_db_engine, get_db
from app.main import create_app
from app.models.user import User
from app.services.ai_agent_service import AIAgentService
from app.utils.rate_limit import rate_limiter
from app.utils.security import hash_password

_p1_conftest_spec = importlib.util.spec_from_file_location(
    "phase1_tests_conftest", str(PROJECT_ROOT / "tests" / "conftest.py")
)
_p1_conftest = importlib.util.module_from_spec(_p1_conftest_spec)
_p1_conftest_spec.loader.exec_module(_p1_conftest)  # type: ignore[union-attr]
MockCLIPModel = _p1_conftest.MockCLIPModel
MockCLIPProcessor = _p1_conftest.MockCLIPProcessor
MockSentenceModel = _p1_conftest.MockSentenceModel


def pytest_addoption(parser: pytest.Parser) -> None:
    try:
        parser.addoption(
            "--run-integration",
            action="store_true",
            default=False,
            help="Run optional integration tests requiring downloaded pretrained AI models.",
        )
    except ValueError:
        pass


def pytest_configure(config: pytest.Config) -> None:
    config.addinivalue_line(
        "markers",
        "integration: marks backend tests requiring real downloaded pretrained models.",
    )


def pytest_collection_modifyitems(config: pytest.Config, items) -> None:
    run_int = config.getoption("--run-integration") or (
        os.getenv("FINDIT_RUN_INTEGRATION", "false").lower() in {"1", "true", "yes"}
    )
    if run_int:
        return
    skip_marker = pytest.mark.skip(
        reason="Integration test skipped by default; pass --run-integration after downloading models."
    )
    for item in items:
        if "integration" in item.keywords:
            item.add_marker(skip_marker)


def make_png_bytes(
    rgb: Tuple[int, int, int],
    accent_rgb: Tuple[int, int, int] = None,
    size: int = 48,
    fmt: str = "PNG",
) -> bytes:
    img = Image.new("RGB", (size, size), rgb)
    if accent_rgb is not None:
        draw = ImageDraw.Draw(img)
        draw.rectangle(
            [size // 3, size // 3, (2 * size) // 3, (2 * size) // 3],
            fill=accent_rgb,
        )
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


@pytest.fixture
def test_settings(tmp_path: Path) -> Settings:
    return Settings(
        app_env="test",
        debug=True,
        database_url=f"sqlite:///{tmp_path / 'test_findit.db'}",
        jwt_secret_key="test-only-random-secret-key-at-least-32-chars",
        jwt_algorithm="HS256",
        access_token_expire_minutes=30,
        upload_dir=str(tmp_path / "uploads"),
        qr_dir=str(tmp_path / "uploads" / "qr_codes"),
        max_upload_size_mb=1,
        cors_origins=["http://localhost:5173"],
        ai_model_loading="lazy",
        ai_allow_download=False,
        rate_limit_login_max_requests=50,
        rate_limit_login_window_seconds=60,
        rate_limit_verify_max_requests=50,
        rate_limit_verify_window_seconds=60,
    )


@pytest.fixture
def db_session(test_settings: Settings) -> Generator[Session, None, None]:
    engine = create_db_engine(test_settings.database_url)
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(
        autocommit=False,
        autoflush=False,
        bind=engine,
        class_=Session,
        expire_on_commit=False,
    )
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture
def mocked_ai_service(test_settings: Settings) -> AIAgentService:
    agent_cfg = AgentSystemConfig(models=ModelConfig(local_files_only=True))
    orch = OrchestratorAgent(
        config=agent_cfg,
        image_agent=ImageMatchingAgent(
            model_config=agent_cfg.models,
            model=MockCLIPModel(),
            processor=MockCLIPProcessor(),
        ),
        semantic_agent=SemanticMatchingAgent(
            model_config=agent_cfg.models,
            model=MockSentenceModel(),
        ),
    )
    return AIAgentService(
        settings=test_settings,
        orchestrator=orch,
        has_injected_ml_agents=True,
    )


@pytest.fixture
def client(
    db_session: Session,
    test_settings: Settings,
    mocked_ai_service: AIAgentService,
) -> Generator[TestClient, None, None]:
    rate_limiter.reset()
    app = create_app(ai_service_override=mocked_ai_service)

    def _override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_settings] = lambda: test_settings

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()
    rate_limiter.reset()


@pytest.fixture
def admin_user(db_session: Session) -> User:
    user = User(
        full_name="System Admin",
        email="admin@example.com",
        hashed_password=hash_password("AdminPass123!"),
        role="admin",
        is_active=True,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


def register_and_login(
    client: TestClient,
    full_name: str,
    email: str,
    password: str = "StrongPass123",
) -> Tuple[Dict[str, str], dict]:
    reg = client.post(
        "/api/v1/auth/register",
        json={"full_name": full_name, "email": email, "password": password},
    )
    assert reg.status_code == 201, reg.text
    login = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert login.status_code == 200, login.text
    data = login.json()
    headers = {"Authorization": f"Bearer {data['access_token']}"}
    return headers, data["user"]
