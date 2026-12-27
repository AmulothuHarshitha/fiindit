# FindIt AI – Intelligent Lost-Item Investigation, Prediction and Recovery Network

**FindIt AI** (OpenVerse '26) helps people recover lost belongings using multimodal AI matching, multilingual report parsing, journey reconstruction, attribute discrimination, explainable AI scoring, and private ownership verification.

---

## Project Implementation Status

- **Phase 1 (Complete):** 10 modular AI agents (`agents/`), Pydantic v2 schemas and dynamic missing-signal scoring (`core/`), synthetic datasets/images (`data/`), model downloader and CLI demo (`scripts/`), and unit/integration tests (`tests/`).
- **Phase 2 (Complete):** FastAPI backend (`backend/`), SQLAlchemy 2.x + SQLite ORM, Alembic migrations, Argon2 + JWT auth with server-side token revocation, secure JPEG/PNG/WebP uploads, rate limiting, full Phase 1 agent integration, persistent notifications, QR recovery points, and admin RBAC.
- **Phase 3 (Complete):** Responsive React + TypeScript + Vite + Tailwind CSS frontend (`frontend/`) integrated with all Phase 2 backend APIs, including Landing Page, Auth, Dashboard, Lost/Found Reporting (with Edit & Close/Delete), AI Discovery & Adaptive Search, Lost Item Match Inbox, Smart Match Alerts, Match Evidence, Private Ownership Verification, Private Owner–Finder Chat, Notifications (SSE), QR Recovery Points & Scanner, Profile Settings, Help & Support, and Admin Console.

---

## Technology Stack

- **AI / ML (Phase 1):** Python `3.8.5`, PyTorch, Hugging Face Transformers (`openai/clip-vit-base-patch32`), Sentence Transformers (`paraphrase-multilingual-MiniLM-L12-v2`), Pillow, NumPy, langdetect, Pydantic v2.
- **Backend (Phase 2):** FastAPI, Uvicorn, SQLAlchemy 2.x, Alembic, SQLite, Argon2 (`argon2-cffi`), PyJWT, `qrcode`, `httpx`, `pytest`.
- **Frontend (Phase 3):** React 18, TypeScript, Vite 5, Tailwind CSS 3, React Router v6, Axios, React Hook Form, Zod, Lucide React, Recharts, `qrcode.react`, Vitest, React Testing Library.

---

## Project Structure

```text
findit/
├── agents/                  # Phase 1: 10 AI agents + BaseAgent + config
├── core/                    # Phase 1: Pydantic schemas, scoring, logger, exceptions
├── data/                    # Phase 1: synthetic lost/found reports, routes & sample images
├── docs/                    # Phase 1 & Phase 3 integration/completion documentation
├── scripts/                 # Phase 1 model downloader & CLI demo
├── tests/                   # Phase 1 unit & optional integration tests
├── backend/                 # Phase 2 FastAPI + SQLAlchemy + Alembic backend
│   ├── app/
│   ├── docs/
│   ├── migrations/
│   ├── tests/
│   ├── alembic.ini
│   └── requirements-phase2.txt
├── frontend/                # Phase 3 React + Vite + TypeScript + Tailwind frontend
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── services/
│   │   ├── styles/
│   │   ├── tests/
│   │   ├── types/
│   │   └── utils/
│   ├── .env.example
│   ├── package.json
│   └── vite.config.ts
├── .env.example
├── .gitignore
├── README.md
└── requirements-phase1.txt
```

---

## Setup & Running (Windows PowerShell)

### 1. Backend Setup
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip

# Phase 2 backend packages
.\.venv\Scripts\python.exe -m pip install -r backend\requirements-phase2.txt

# Phase 1 pretrained AI packages (required for live CLIP + MiniLM matching)
.\.venv\Scripts\python.exe -m pip install -r requirements-phase1.txt

Copy-Item .env.example .env
# Edit .env and set a strong JWT_SECRET_KEY (32+ random characters)

# Optional one-time model download for live AI matching
.\.venv\Scripts\python.exe scripts\download_models.py --verify-offline

# Apply database migrations (recommended before first production start; SQLite dev auto-creates tables)
.\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
```

### 2. Start the Backend API
```powershell
Set-Location backend
$env:PYTHONPATH = "..;."
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
- **Swagger UI:** http://127.0.0.1:8000/docs
- **ReDoc:** http://127.0.0.1:8000/redoc
- **Health:** http://127.0.0.1:8000/health

### 3. Frontend Setup & Startup
```powershell
cd frontend
Copy-Item .env.example .env
npm.cmd install
npm.cmd run dev
```
- **Frontend App:** http://localhost:5173

*(Note: Use `npm.cmd` in Windows PowerShell if execution policy blocks `npm.ps1`.)*

---

## Running Tests

**Backend + Phase 1 unit tests (run separately because both test suites register `--run-integration`):**
```powershell
.\.venv\Scripts\python.exe -m pytest tests/ -v
.\.venv\Scripts\python.exe -m pytest backend/tests/ -v
```

**Optional real-model integration tests (requires `requirements-phase1.txt` + `download_models.py`):**
```powershell
.\.venv\Scripts\python.exe -m pytest tests/ -v --run-integration
.\.venv\Scripts\python.exe -m pytest backend/tests/test_automatic_matching.py backend/tests/test_e2e_rahul_priya.py -v --run-integration
```

**Frontend tests & production build:**
```powershell
cd frontend
npm.cmd test
npm.cmd run build
```

---

## Production Deployment (Vercel + Render + Managed PostgreSQL)

FindIt AI includes pre-configured production files: [render.yaml](render.yaml), [frontend/vercel.json](frontend/vercel.json), [.python-version](.python-version), and [scripts/bootstrap_production.py](scripts/bootstrap_production.py). See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for architecture details.

### 1. Managed PostgreSQL Setup & Migrations
Provision a Managed PostgreSQL database (Render PostgreSQL, Neon, Supabase, or RDS) and copy its connection string:
- `DATABASE_URL=postgresql+psycopg2://USER:PASSWORD@HOST:5432/DB_NAME` (`psycopg2-binary` is included in `backend/requirements-phase2.txt`).
- Apply Alembic migrations before starting production traffic:
```powershell
.\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
```

### 2. Backend Production Environment Variables (Render)
Set these in Render Web Service environment settings (never commit `.env` files or real secrets):

| Variable | Production Value |
| :--- | :--- |
| `APP_ENV` | `production` |
| `DEBUG` | `false` |
| `ENABLE_DOCS` | `false` |
| `API_V1_PREFIX` | `/api/v1` |
| `DATABASE_URL` | `postgresql+psycopg2://...` *(Managed PostgreSQL URI)* |
| `JWT_SECRET_KEY` | Random secret >= 32 characters (`python -c "import secrets; print(secrets.token_urlsafe(48))"`) |
| `CORS_ORIGINS` | `https://your-app.vercel.app` *(exact HTTPS origin, no trailing slash, no `*`)* |
| `FRONTEND_BASE_URL` | `https://your-app.vercel.app` |
| `VITE_PUBLIC_APP_URL` | `https://your-app.vercel.app` |
| `TRUST_PROXY_HEADERS` | `true` *(behind Render's proxy)* |
| `STORAGE_BACKEND` | `local` *(backed by mounted persistent disk)* |
| `UPLOAD_DIR` | `/var/data/findit/uploads` |
| `QR_DIR` | `/var/data/findit/qr_codes` |
| `FINDIT_MODEL_CACHE_DIR` | `/var/data/findit/hf_cache` |
| `AI_MODEL_LOADING` | `lazy` *(or `eager` after models are cached on persistent disk)* |
| `AI_ALLOW_DOWNLOAD` | `true` *(first boot to populate cache, then optionally `false`)* |
| `FINDIT_DEVICE` | `cpu` |

### 3. Backend Deployment on Render (`render.yaml`)
- **Minimum Instance Plan:** **Render Standard (2 GB RAM / 1 CPU)** — Free/Starter (`512 MB`) will run out of memory because loading `openai/clip-vit-base-patch32` + `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` alone requires ~`531.5 MB` working set (`593.9 MB` peak) before request/PyTorch activations.
- **Persistent Disk:** Mount a disk at `/var/data/findit` (`10 GB` recommended) so user uploads, generated QR codes, and HuggingFace model cache (`~1.05 GB`) survive restarts/redeploys.
- **Build Command:**
  ```bash
  python -m pip install --upgrade pip && python -m pip install --extra-index-url https://download.pytorch.org/whl/cpu -r requirements-phase1.txt && python -m pip install -r backend/requirements-phase2.txt
  ```
- **Pre-Deploy Command:** `python -m alembic -c backend/alembic.ini upgrade head`
- **Start Command (1 worker only):**
  ```bash
  cd backend && PYTHONPATH=..:. python -m uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1
  ```
- **Health Check Path:** `/health` (verifies database connectivity and reports `models_available.clip` / `models_available.semantic` without silently falling back to mock scores).

### 4. AI Model Cache Pre-Warming (Render Shell)
To avoid downloading ~`1.05 GB` of HuggingFace weights on the first user request, run once inside the Render Shell after attaching `/var/data/findit`:
```bash
python scripts/download_models.py --cache-dir /var/data/findit/hf_cache --verify-offline
```

### 5. Initial Admin & Recovery Point Bootstrap (Production)
A fresh database starts with `0` recovery points and no admin account. Initialize them safely without hardcoded passwords using environment variables or interactive prompt:
```bash
export FINDIT_ADMIN_EMAIL="admin@your-domain.com"
export FINDIT_ADMIN_NAME="Campus Admin"
# Will prompt securely if FINDIT_ADMIN_PASSWORD is not set:
python scripts/bootstrap_production.py --recovery-points-json path/to/recovery_points.json
```

### 6. Frontend Deployment on Vercel (`frontend/vercel.json`)
- Connect GitHub repository `https://github.com/AmulothuHarshitha/fiindit`.
- Set **Root Directory** to `frontend`.
- **Framework Preset:** Vite | **Build Command:** `npm run build` | **Output Directory:** `dist`.
- [frontend/vercel.json](frontend/vercel.json) rewrites all client routes (`/(.*) -> /index.html`) so deep links and scanned QR URLs (`/recovery-points/:id`) load properly.
- Set Vercel Environment Variables:
  - `VITE_API_BASE_URL=https://your-render-backend.onrender.com`
  - `VITE_API_V1_PREFIX=/api/v1`
  - `VITE_PUBLIC_APP_URL=https://your-app.vercel.app`

---

## Rahul & Priya End-to-End Demo Workflow

1. **Rahul (Owner):** Register and sign in at `/register` or `/login`. Report a lost black laptop bag at `/report-lost`, upload an image, describe the red keychain, attach bus stops (`College -> College Bus Stop A -> Bus Stop B`), and enter a private verification answer.
2. **Priya (Finder):** Register in a separate session/browser, report a dark backpack found near `Bus Stop B` at `/report-found`, and upload a different-angle photo.
3. **AI Matching:** Rahul opens `/search` (`AI-Powered Item Discovery`), runs **Run AI Matching Search**, inspects multi-agent scores and explanations at `/matches/{matchId}`, and completes private ownership verification at `/verification/{matchId}`.
4. **Recovery & Closure:** Rahul checks `/notifications`, reviews demonstration handover points at `/recovery-points`, and closes the recovered report in `/my-reports`.

---

## Known Limitations

- **Pretrained ML Weights:** Without installing `requirements-phase1.txt` and downloading CLIP/MiniLM weights, FastAPI starts normally via lazy loading, `/health` reports `models_available: {"clip": false, "semantic": false}`, and matching returns `503 AI_MODEL_UNAVAILABLE` rather than fabricating scores.
- **Finder Image Privacy:** Phase 2 restricts `/api/v1/items/{id}/image` to the item owner and admins, so `MatchDetailsPage` displays the lost item's photo and backend-computed CLIP score while keeping the finder's photo private.
- **Bearer Token Storage:** JWTs are stored in `sessionStorage` rather than `HttpOnly` cookies because the Phase 2 backend uses Bearer token headers.
- **Client-Side Voice Input:** Browser `SpeechRecognition` is optional and client-side only; no live server-side ASR exists.
- **Synthetic Demo Data:** Sample transit routes and recovery points are demonstration records, not live transit feeds or real drop-off desks.
