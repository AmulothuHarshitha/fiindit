# FindIt AI – Intelligent Lost-Item Investigation, Prediction and Recovery Network

**FindIt AI** (OpenVerse '26) helps people recover lost belongings using multimodal AI matching, multilingual report parsing, journey reconstruction, attribute discrimination, explainable AI scoring, and private ownership verification.



**live demo:** https://20.204.225.166.nip.io/recovery-points?matchId=11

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

## Zero-Cost Production Deployment ($0/month Architecture)

> **Measured Memory Audit vs. Render Free (`512 MB` RAM):**
> - **FastAPI Startup (`AI_MODEL_LOADING=lazy`):** `108.7 MB` RAM (fits cleanly in `512 MB` for Auth, Items CRUD, Inbox, Chat, Verification, Recovery Points).
> - **Real CLIP ViT-B/32 Image Inference:** **`712.8 MB` WorkingSet / `720.6 MB` Peak RAM**.
> - **Real CLIP + Multilingual MiniLM-L12-v2 Combined Inference:** **`1,091.4 MB` (~1.09 GB) Peak RAM**.
> - **Quantized Sequential Benchmark (`CLIPVisionModelWithProjection` + `qint8` + unload + `gc.collect()`):** Importing `torch + transformers + sentence_transformers` alone takes **`354.0 MB`**, and dynamic quantization + unload still spiked to **`1,157.7 MB` Peak** (CLIP) and **`1,745.5 MB` Peak** (MiniLM) while shifting similarity scores (`0.8914 -> 0.8797`, `0.5607 -> 0.5295`).
> - **Result:** [render.yaml](render.yaml) configures **Render Free (`plan: free`)** with `AI_MODEL_LOADING=lazy`, `AI_ALLOW_DOWNLOAD=false`, `--workers 1`, and ephemeral `/tmp` directories (keeping your existing Render services **Time-table** and **SAATHI AI** untouched and using **$0**). However, **Render Free's `512 MB` RAM limit cannot execute local PyTorch CLIP + MiniLM inference cleanly without OOM**, and Render Free has no persistent disk across restarts. To run full real AI matching at `$0/month` cleanly, deploy [Dockerfile](Dockerfile) on a `>= 2 GB RAM` free host (OCI Always Free `12 GB` ARM VM or Google Cloud Run `2Gi` Always Free) paired with **Vercel Hobby** + **Neon Free PostgreSQL**.

FindIt AI includes pre-configured zero-cost files: [render.yaml](render.yaml) (`plan: free`), [frontend/vercel.json](frontend/vercel.json), [Dockerfile](Dockerfile), [.dockerignore](.dockerignore), [.python-version](.python-version), and [scripts/bootstrap_production.py](scripts/bootstrap_production.py). See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for details.

### Stack Overview (`Vercel Hobby + Render Free / >=2GB Container + Neon Free PostgreSQL`)
- **Frontend:** **Vercel Hobby** (`$0/mo`, non-commercial/hackathon projects, `100 GB` bandwidth, SPA fallback via [frontend/vercel.json](frontend/vercel.json)).
- **Database:** **Neon Free PostgreSQL** (`$0/mo` permanently, `1 GB` storage, no 30-day expiry; `psycopg2-binary` + `pool_pre_ping=True` + `pool_recycle=300` already configured).
- **Backend Options (`$0/mo`):**
  1. **Render Free Blueprint ([render.yaml](render.yaml), `plan: free`, `512 MB` RAM):** Runs API server (`~109 MB` at boot) with Neon Postgres (`DATABASE_URL`); returns `503 AI_MODEL_UNAVAILABLE` when `AI_ALLOW_DOWNLOAD=false` or risks OOM (`>512 MB`) if PyTorch loads CLIP/MiniLM; `/tmp/findit_uploads` resets on 15-min sleep/redeploy.
  2. **OCI Always Free Ampere A1 VM (`2 OCPU / 12 GB RAM / 200 GB Block Disk`, `$0/mo`) + [Dockerfile](Dockerfile) (Recommended for Full AI + Persistent Uploads):** Runs full real CLIP + MiniLM (`1.09 GB` peak fits comfortably in `12 GB`) and persists `UPLOAD_DIR` / `QR_DIR` on block storage with zero sleep.
  3. **Google Cloud Run Always Free (`2 GiB RAM` container, `~50 active hrs/mo` free):** Runs full real CLIP + MiniLM via [Dockerfile](Dockerfile), scaling to zero when idle *(ephemeral local disk unless paired with Cloudflare R2 / Supabase Storage)*.

### 1. Managed PostgreSQL Setup (Neon Free) & Migrations
1. Create a free project in Neon and copy its Postgres connection string (`DATABASE_URL=postgresql+psycopg2://USER:PASSWORD@HOST/DB_NAME?sslmode=require`).
2. Apply Alembic migrations before serving traffic (or let [Dockerfile](Dockerfile) run `alembic upgrade head` automatically at startup):
```powershell
.\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
```

### 2. Backend Production Environment Variables
Set these securely in your host environment (never commit `.env` files or real secrets):

| Variable | Production Value |
| :--- | :--- |
| `APP_ENV` | `production` |
| `DEBUG` | `false` |
| `ENABLE_DOCS` | `false` |
| `API_V1_PREFIX` | `/api/v1` |
| `DATABASE_URL` | `postgresql+psycopg2://...` *(Neon Free PostgreSQL URI)* |
| `JWT_SECRET_KEY` | Random secret >= 32 characters (`python -c "import secrets; print(secrets.token_urlsafe(48))"`) |
| `CORS_ORIGINS` | `https://your-app.vercel.app` *(exact HTTPS origin, no trailing slash, no `*`)* |
| `FRONTEND_BASE_URL` | `https://your-app.vercel.app` |
| `VITE_PUBLIC_APP_URL` | `https://your-app.vercel.app` |
| `TRUST_PROXY_HEADERS` | `true` *(behind reverse proxy)* |
| `STORAGE_BACKEND` | `local` *(on persistent OCI VM volume)* |
| `UPLOAD_DIR` | `/data/findit/uploads` *(mounted persistent directory)* |
| `QR_DIR` | `/data/findit/qr_codes` |
| `AI_MODEL_LOADING` | `lazy` *(or `eager` since weights are pre-baked in `Dockerfile`)* |
| `AI_ALLOW_DOWNLOAD` | `false` *(weights already baked into `/app/.cache/huggingface`)* |
| `FINDIT_DEVICE` | `cpu` |

### 3. Docker Container Run (`--workers 1`)
Build and run on OCI Always Free VM (with persistent `/data/findit` volume mounted) or Cloud Run (`--memory 2Gi --cpu 1`):
```bash
docker build -t findit-ai-backend .
docker run -d --name findit-backend -p 8000:8000 \
  --env-file .env.prod \
  -v /data/findit:/data/findit \
  findit-ai-backend
```
- **Health Check Path:** `GET /health` returns HTTP `200`, verifies PostgreSQL (`SELECT 1`), and reports real `models_available.clip` and `models_available.semantic`.

### 4. Initial Admin & Recovery Point Bootstrap (Production)
A fresh PostgreSQL database starts with `0` recovery points and no admin account. Initialize them safely without hardcoded passwords:
```bash
export FINDIT_ADMIN_EMAIL="admin@your-domain.com"
export FINDIT_ADMIN_NAME="Campus Admin"
python scripts/bootstrap_production.py --recovery-points-json path/to/recovery_points.json
```

### 5. Frontend Deployment on Vercel Hobby (`frontend/vercel.json`)
- Connect GitHub repository `https://github.com/AmulothuHarshitha/fiindit`.
- Select the **Hobby** plan (`$0/mo`, non-commercial/hackathon projects) and set **Root Directory** to `frontend`.
- **Framework Preset:** Vite | **Build Command:** `npm run build` | **Output Directory:** `dist`.
- [frontend/vercel.json](frontend/vercel.json) rewrites all client routes (`/(.*) -> /index.html`) so deep links and scanned QR URLs (`/recovery-points/:id`) load cleanly.
- Set Vercel Environment Variables:
  - `VITE_API_BASE_URL=https://your-backend-https-domain`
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
