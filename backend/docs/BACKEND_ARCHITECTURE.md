# FindIt AI – Phase 2 Backend Architecture

## 1. Overview

The Phase 2 backend exposes the Phase 1 multi-agent AI investigation pipeline through a layered FastAPI architecture backed by SQLAlchemy 2.x, Alembic migrations, and SQLite (development).

## 2. Layered Structure

```text
FastAPI Routers (backend/app/routers/)
    │  HTTP parsing, auth/RBAC dependencies, rate limiting
    ▼
Service Layer (backend/app/services/)
    │  Business rules, ownership checks, DB transactions
    ▼
├── ORM & Migrations (backend/app/models/, backend/migrations/)
└── AIAgentService (backend/app/services/ai_agent_service.py)
        │  Lazy model loading, threadpool execution, 503 error mapping
        ▼
    Phase 1 AI Agents (agents/ & core/)
```

## 3. Request Lifecycle & Concurrency

- **Startup (`lifespan`):** Ensures upload/QR directories exist, runs dev auto-create if configured (`APP_ENV=development`), and initializes `AIAgentService` on `app.state.ai_service` with lazy model loading (`AI_MODEL_LOADING=lazy`) so the API boots cleanly even when pretrained CLIP/MiniLM weights are not yet cached.
- **Non-blocking AI Inference:** Synchronous PyTorch/CLIP/SentenceTransformer calls inside `OrchestratorAgent`, `JourneyReconstructionAgent`, and `AdaptiveSearchAgent` execute inside `starlette.concurrency.run_in_threadpool` so FastAPI's async event loop stays responsive.
- **Consistent Errors:** `AppHTTPException` and `RequestValidationError` handlers emit structured JSON errors (`{"error": {"code", "message", "details"}}`) without exposing server paths or stack traces.
