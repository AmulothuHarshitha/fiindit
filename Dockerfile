# Zero-Cost Backend Container for FindIt AI (FastAPI + CLIP ViT-B/32 + Multilingual MiniLM-L12-v2)
# Suitable for >= 2 GB RAM free hosting (Oracle Cloud Always Free ARM VM or Google Cloud Run 2Gi Always Free)
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000 \
    APP_ENV=production \
    DEBUG=false \
    ENABLE_DOCS=false \
    TRUST_PROXY_HEADERS=true \
    FINDIT_DEVICE=cpu \
    HF_HOME=/app/.cache/huggingface \
    FINDIT_MODEL_CACHE_DIR=/app/.cache/huggingface \
    AI_MODEL_LOADING=lazy \
    AI_ALLOW_DOWNLOAD=false

WORKDIR /app

# Install minimal runtime libs required by Pillow/psycopg2-binary
RUN apt-get update && apt-get install -y --no-install-recommends \
    libjpeg62-turbo \
    zlib1g \
    && rm -rf /var/lib/apt/lists/*

COPY requirements-phase1.txt /app/requirements-phase1.txt
COPY backend/requirements-phase2.txt /app/backend/requirements-phase2.txt

RUN python -m pip install --no-cache-dir --upgrade pip && \
    python -m pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r /app/requirements-phase1.txt && \
    python -m pip install --no-cache-dir -r /app/backend/requirements-phase2.txt

COPY agents /app/agents
COPY core /app/core
COPY scripts /app/scripts
COPY backend /app/backend
COPY .env.example /app/.env.example

# Pre-bake CLIP + Multilingual MiniLM weights into the image so inference stays fast and offline-safe
ARG PRELOAD_AI_MODELS=true
RUN if [ "$PRELOAD_AI_MODELS" = "true" ]; then \
      python /app/scripts/download_models.py --cache-dir /app/.cache/huggingface --verify-offline; \
    fi

RUN mkdir -p /app/backend/uploads /app/backend/uploads/qr_codes

EXPOSE 8000

CMD ["sh", "-c", "python -m alembic -c /app/backend/alembic.ini upgrade head && cd /app/backend && PYTHONPATH=..:. python -m uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]
