# FindIt AI – Deployment & Production Readiness Guide

This guide covers deploying FindIt AI (Phase 1 AI Agents + Phase 2 FastAPI Backend + Phase 3/4 React Frontend) beyond local development.

---

## 1. Critical Hosting Storage Considerations

> **Important:** Do NOT rely on ephemeral container SQLite or local container disk for multi-user cloud deployments (e.g., Render free/standard dynos, Fly machines without volumes, Railway ephemeral containers). Restarts erase ephemeral filesystems.

### Persistent Database
- **Local / Hackathon Demo (Single Persistent VM):** SQLite (`DATABASE_URL=sqlite:///./findit.db`) works reliably on a single VM or persistent disk mount.
- **Cloud / Production Hosting:** Provision managed **PostgreSQL** (Render PostgreSQL, Supabase Postgres, Neon, RDS, Railway Postgres):
  - Set `DATABASE_URL=postgresql+psycopg2://user:password@host:5432/findit_db` (legacy `postgres://...` URLs are normalized automatically).
  - Install `psycopg2-binary` alongside `backend/requirements-phase2.txt` when targeting PostgreSQL.
  - Run schema migrations before starting workers:
    ```bash
    python -m alembic -c backend/alembic.ini upgrade head
    ```

### Persistent Image & QR Storage
- Item photographs and generated QR codes are written to `UPLOAD_DIR` (`backend/uploads`) and `QR_DIR` (`backend/uploads/qr_codes`).
- **Single-Node Deployment:** Attach a persistent disk volume and point `UPLOAD_DIR` / `QR_DIR` to that mounted directory (e.g., `/var/data/findit_uploads`).
- **Horizontally Scaled / Serverless Deployment:** Replace local disk writes in `backend/app/utils/file_validation.py` with S3/R2/GCS signed private object storage while keeping authorization checks in `GET /api/v1/items/{item_id}/image` (never expose raw public bucket URLs).

---

## 2. Backend Production Environment Variables

Configure these variables (never commit `.env` files to source control):

| Variable | Production Example | Purpose |
| :--- | :--- | :--- |
| `APP_ENV` | `production` | Enables strict secret & CORS checks; disables public `/docs` & `/redoc` unless overridden |
| `DEBUG` | `false` | Disables debug behaviors |
| `ENABLE_DOCS` | `false` | Keeps Swagger/ReDoc off in public production |
| `DATABASE_URL` | `postgresql+psycopg2://...` | Managed PostgreSQL connection string |
| `JWT_SECRET_KEY` | *(48-byte URL-safe random string)* | Required >= 32 chars in production |
| `CORS_ORIGINS` | `https://findit.example.com` | Comma-separated allowed origins (wildcard `*` rejected in production) |
| `TRUST_PROXY_HEADERS` | `true` (behind reverse proxy) | Honors `X-Forwarded-For` for rate limiting only when trusted |
| `UPLOAD_DIR` | `/var/data/uploads` | Persistent volume path for uploaded item photos |
| `QR_DIR` | `/var/data/uploads/qr_codes` | Persistent volume path for recovery point QR PNGs |
| `MAX_UPLOAD_SIZE_MB` | `5` | Server-side image byte cap |
| `AI_MODEL_LOADING` | `lazy` or `eager` | Controls CLIP + MiniLM initialization timing |
| `AI_ALLOW_DOWNLOAD` | `true` (first boot) / `false` (cached) | Allows downloading HF models into persistent cache or enforces offline cache |

### Pre-downloading AI Models on the Server
FindIt AI uses `openai/clip-vit-base-patch32` (~600 MB) and `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` (~470 MB). Provision at least **4 GB RAM** (CPU inference) or GPU, and cache models before serving traffic:
```bash
python scripts/download_models.py
```

---

## 3. Frontend Production Configuration

Build `frontend/` as a static SPA bundle (`npm run build` -> `frontend/dist`) hosted on Vercel, Netlify, Cloudflare Pages, or Nginx:

```env
VITE_API_BASE_URL=https://api.your-domain.com
VITE_API_V1_PREFIX=/api/v1
```

Ensure `CORS_ORIGINS` in the backend matches the exact frontend origin (scheme + domain, no trailing slash).

---

## 4. Health Check & Process Startup

- **Health endpoint:** `GET /health` returns HTTP `200` with JSON status:
  ```json
  {
    "status": "ok",
    "database": "connected",
    "ai_agents_initialized": true,
    "models_available": { "clip": true, "semantic": true },
    "model_loading_mode": "lazy"
  }
  ```
- **Production Uvicorn command:**
  ```bash
  uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --workers 1
  ```
  *(Use 1 worker per 4 GB RAM container so CLIP/MiniLM weights are loaded once in memory rather than duplicated per worker.)*
