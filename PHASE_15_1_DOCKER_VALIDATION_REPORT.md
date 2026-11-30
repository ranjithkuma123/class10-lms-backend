# PHASE 15.1 — FRENZINE DOWNLY DOCKER VALIDATION REPORT

**Docker Context Directory:** `D:\Downloads\Android apk file\frenzine downly\frenzine downly\`  
**Docker CLI Availability on Current Host:** **Not installed** (`where.exe docker` returned not found) — **Docker build NOT executed locally (`NOT TESTED`)**.

---

## 1. Static & Functional Validation Matrix

| Validation Item | Classification | Evidence |
| :--- | :---: | :--- |
| **Dockerfile Context Completeness** | **PASS** | `Dockerfile`, `.dockerignore`, `requirements.txt` (now unignored in `.gitignore`), `app.py`, `worker_service.py`, and `templates/` all present in context. |
| **Pinned Python Dependencies** | **PASS** | `requirements.txt`: `Flask==3.1.3`, `yt-dlp==2026.10.26`, `gunicorn==27.0.1; platform_system != "Windows"`. |
| **FFmpeg & FFprobe Installation** | **PASS** *(Dockerfile)* / **PASS** *(Local Binary)* | `Dockerfile` runs `apt-get install -y --no-install-recommends ffmpeg` and verifies `ffmpeg -version` & `ffprobe -version`. Local `resolve_ffmpeg_binaries()` passes `test_04_ffmpeg_and_ffprobe_detection`. |
| **Gunicorn Single-Process Runtime** | **PASS** | `CMD` runs `gunicorn --workers 1 --threads 4 --timeout 660 --graceful-timeout 30 --bind ${FRENZINE_HOST:-127.0.0.1}:${FRENZINE_PORT:-5000} app:app` (`--workers 1` preserves in-memory job & cancellation state). |
| **Non-Root User & Secret Hygiene** | **PASS** | Creates & switches to `USER frenzine` (`UID 10001`). `.dockerignore` excludes `.env*`, `cookies.txt`, `downloads_files/`, `worker_tmp/`, `tests/`, `*.mp4`. Zero secrets in image layers. |
| **Public Downloader Routes Disabled by Default** | **PASS** | `ENV FRENZINE_DISABLE_PUBLIC_UI=true` in `Dockerfile`; Python `test_02` confirms `/`, `/api/info`, `/api/download`, `/api/progress/<job_id>`, and unknown 404 routes return JSON `404` while `/healthz` (`200`) and `/api/internal/*` remain active. |
| **`/healthz` & Internal Worker Auth** | **PASS** | `/healthz` returns `{"success": true, "status": "ok"}` (`200`); all `/api/internal/*` routes require `X-Worker-Token` / `Authorization: Bearer` checked via `hmac.compare_digest` (`FRENZINE_WORKER_SECRET` / `FRENZINE_INTERNAL_SECRET` fallback). |
| **Private Binding & Stale Cleanup** | **PASS** | Default `FRENZINE_HOST=127.0.0.1`; `start_cleanup_thread()` initializes at import for WSGI & runs `worker_manager.prune_stale()` cleanly (`test_06`). |
| **`docker build` & Container Execution** | **NOT TESTED** | `docker` binary unavailable on local Windows host. |

---

## 2. Exact Commands for Docker-Enabled Verification Host (Phase 15.2)

```bash
# 1. Build staging worker image from frenzine downly build context
docker build -t class10lms/frenzine-worker:staging "frenzine downly/frenzine downly"

# 2. Run ephemeral local verification container (generate transient test secret in shell only)
WORKER_SECRET="$(openssl rand -hex 32)"
docker run -d --name frenzine-staging-check \
  -p 127.0.0.1:5050:5000 \
  -e FRENZINE_HOST=0.0.0.0 \
  -e FRENZINE_PORT=5000 \
  -e FRENZINE_DISABLE_PUBLIC_UI=true \
  -e FRENZINE_WORKER_SECRET="$WORKER_SECRET" \
  class10lms/frenzine-worker:staging

# 3. Verify non-root user, healthcheck, disabled public routes, and internal auth
docker exec frenzine-staging-check id
curl -sf http://127.0.0.1:5050/healthz
curl -i http://127.0.0.1:5050/                         # Expected: HTTP 404 JSON
curl -i http://127.0.0.1:5050/api/internal/health      # Expected: HTTP 401
curl -sf -H "X-Worker-Token: $WORKER_SECRET" http://127.0.0.1:5050/api/internal/health

# 4. Stop and remove verification container immediately after checks
docker rm -f frenzine-staging-check
```
