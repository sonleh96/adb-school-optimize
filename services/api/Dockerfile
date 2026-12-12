FROM python:3.11.18-slim-trixie@sha256:7032841967d07aa3353905945dc186901c89b6b319c61425f4439f677a4a8a34

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY packages/school_scoring /app/packages/school_scoring
COPY services/api /app/services/api

RUN python --version && \
    pip install --upgrade pip && \
    pip install -e /app/packages/school_scoring && \
    pip install --no-deps -e /app/services/api && \
    pip install -r /app/services/api/requirements.lock && \
    python -c "import app.main"

WORKDIR /app/services/api

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080} --no-access-log"]
