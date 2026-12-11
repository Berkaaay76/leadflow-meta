# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# leadflow-meta
#   deps     → Laufzeit-Abhängigkeiten in /app/.venv
#   assets   → Tailwind-CSS bauen und statische Dateien sammeln
#   runtime  → schlankes Image, läuft als Nicht-Root-User
# ---------------------------------------------------------------------------

ARG PYTHON_VERSION=3.12

FROM python:${PYTHON_VERSION}-slim AS base
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
WORKDIR /app

FROM base AS deps
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-install-project

FROM base AS assets
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-install-project
COPY . .
ENV LEADFLOW_ENV_FILE="" DJANGO_SECRET_KEY=build-only
RUN .venv/bin/python manage.py tailwind \
 && .venv/bin/python manage.py collectstatic --noinput

FROM python:${PYTHON_VERSION}-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH=/app/.venv/bin:$PATH \
    LEADFLOW_ENV_FILE="" \
    DATABASE_PATH=/app/data/leadflow.sqlite3 \
    CAMPAIGNS_CONFIG_PATH=/app/config/campaigns.json
WORKDIR /app

# UID 1000, damit vorhandene Volumes beschreibbar bleiben
RUN useradd --system --uid 1000 --home /app leadflow \
 && mkdir -p /app/data /app/config \
 && chown leadflow:leadflow /app/data

COPY --from=deps /app/.venv ./.venv
COPY --chown=leadflow:leadflow leadflow ./leadflow
COPY --chown=leadflow:leadflow leads ./leads
COPY --chown=leadflow:leadflow meta ./meta
COPY --chown=leadflow:leadflow dashboard ./dashboard
COPY --chown=leadflow:leadflow public ./public
COPY --chown=leadflow:leadflow config/campaigns.example.json ./config/
COPY --chown=leadflow:leadflow manage.py gunicorn.conf.py ./
COPY --from=assets --chown=leadflow:leadflow /app/staticfiles ./staticfiles
USER leadflow

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:3000/api/health', timeout=4)"

CMD ["sh", "-c", "python manage.py migrate --noinput && exec gunicorn leadflow.wsgi"]
