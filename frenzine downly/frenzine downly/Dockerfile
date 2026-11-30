# Staging / Production Container for Frenzine Downly Admin-Only Video Ingestion Worker
# Build context: frenzine downly/frenzine downly/
# Single-process Gunicorn (1 worker, 4 threads) is REQUIRED while job state is in-memory.

FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    FRENZINE_DISABLE_PUBLIC_UI=true \
    FRENZINE_HOST=127.0.0.1 \
    FRENZINE_DATA_DIR=/tmp/frenzine \
    FRENZINE_MAX_CONCURRENT_JOBS=1

# Install FFmpeg and FFprobe cleanly without cache bloat
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && ffmpeg -version \
    && ffprobe -version \
    && rm -rf /var/lib/apt/lists/*

# Create unprivileged non-root runtime user
RUN useradd --create-home --shell /bin/bash --uid 10001 frenzine

WORKDIR /app

# Install pinned Python dependencies before copying app source for layer caching
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Copy only worker application code (zero secrets, zero cookies, zero test fixtures)
COPY app.py worker_service.py ./
COPY templates ./templates

RUN mkdir -p /app/worker_tmp /app/downloads_files \
    && chown -R frenzine:frenzine /app

USER frenzine

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import os, urllib.request; port=os.environ.get('FRENZINE_PORT') or os.environ.get('PORT') or '5000'; r=urllib.request.urlopen(f'http://127.0.0.1:{port}/healthz', timeout=3); assert r.status == 200"

# Strictly 1 worker process with 4 threads because AdminImportWorkerManager tracks jobs in RAM
CMD ["sh", "-c", "PORT_VAL=${FRENZINE_PORT:-${PORT:-5000}}; exec gunicorn --workers 1 --threads 4 --timeout 660 --graceful-timeout 30 --bind ${FRENZINE_HOST:-127.0.0.1}:${PORT_VAL} app:app"]
