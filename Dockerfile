# The UI build is plain files, so build it once on the runner instead of under emulation.
FROM --platform=$BUILDPLATFORM node:25 AS frontend-build
WORKDIR /workspace
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
COPY app/web/fallback.png ./app/web/fallback.png
RUN npm run build

FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Drops to PUID:PGID and applies UMASK when they're set (see the script).
COPY docker/entrypoint.sh /usr/local/bin/kam-entrypoint
RUN chmod 0755 /usr/local/bin/kam-entrypoint
ENTRYPOINT ["/usr/local/bin/kam-entrypoint"]

COPY requirements.txt /tmp/requirements.txt
RUN python -m pip install --upgrade pip && \
    pip install --no-cache-dir -r /tmp/requirements.txt

COPY . /app
COPY --from=frontend-build /workspace/app/web /app/app/web
ENV PYTHONPATH=/app
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4)" || exit 1

# IMPORTANT: use the package, not the (renamed) kam_runner.py
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
