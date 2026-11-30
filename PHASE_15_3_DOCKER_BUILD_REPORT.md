# PHASE 15.3 — DOCKER BUILD VALIDATION REPORT

**Docker Availability Check Executed in Phase 15.3:**
- `where.exe docker` -> **`INFO: Could not find files for the given pattern(s).`** (exit code `1`)
- `Test-Path 'C:\Program Files\Docker\Docker\Docker Desktop.exe'` -> **`False`**
- **Docker Installed by Agent?** **NO** (installation prohibited without explicit user permission).
- **Docker Build, Container Runtime & Vulnerability Scan Status:** **`NOT TESTED`** (no Docker daemon on current Windows workstation).

---

## 1. Static Manifest & Build Context Validation

| Artifact | Status | Details Verified Locally |
| :--- | :---: | :--- |
| **[backend/Dockerfile](file:///d:/Downloads/Android%20apk%20file/backend/Dockerfile)** | **PASS (Static)** | Context: `backend/`. Base: `node:22.14.0-bookworm-slim`. Installs `ffmpeg` (`ffprobe` included) + `ca-certificates`, runs `npm ci --omit=dev`, switches to non-root `USER node`, exposes `10000`, defines `HEALTHCHECK` against `127.0.0.1:${PORT}/health`, executes `node src/server.js`. |
| **[backend/.dockerignore](file:///d:/Downloads/Android%20apk%20file/backend/.dockerignore)** | **PASS (Static)** | Excludes `node_modules/`, `tests/`, `storage/`, `uploads/`, `tmp/`, `.tmp/`, `coverage/`, `.env*`, `*.mp4`, `*.part`. |
| **[frenzine downly/Dockerfile](file:///d:/Downloads/Android%20apk%20file/frenzine downly/frenzine downly/Dockerfile)** | **PASS (Static)** | Context: `frenzine downly/frenzine downly/`. Base: `python:3.13-slim`. Installs `ffmpeg`, runs `pip install --no-cache-dir -r requirements.txt` (`Flask==3.1.3`, `yt-dlp==2026.10.26`, `gunicorn==27.0.1`), runs as non-root `USER frenzine` (`UID 10001`), sets `FRENZINE_DISABLE_PUBLIC_UI=true` & `FRENZINE_DATA_DIR=/tmp/frenzine`, supports `PORT` fallback, single-process Gunicorn (`--workers 1 --threads 4 --timeout 660`), `/healthz` `HEALTHCHECK`. |
| **[frenzine downly/.dockerignore](file:///d:/Downloads/Android%20apk%20file/frenzine downly/frenzine downly/.dockerignore)** | **PASS (Static)** | Excludes `.env*`, `cookies.txt`, `*.cookies`, `downloads_files/`, `worker_tmp/`, `tests/`, `*.mp4`, `*.part`, `__pycache__/`. |
| **Image Size, Build Duration & CVE Scan** | **`NOT TESTED`** | Cannot inspect `docker images` size, build wall-clock time, or `docker scout` / `trivy` vulnerability report until Docker daemon is available. |
| **Container Startup / Health / Streaming E2E** | **`NOT TESTED`** | Equivalent application behavior verified natively on host (`9/9` Python tests + `backend` Vitest suite), but containerized Linux isolation checks await Docker host or Render build. |

---

## 2. Exact Windows Docker Desktop Installation Instructions

1. Ensure Windows Subsystem for Linux (WSL 2) is updated (`wsl --update` in elevated PowerShell).
2. Install Docker Desktop for Windows from official documentation: `https://docs.docker.com/desktop/setup/install/windows-install/` (enable WSL 2 engine).
3. Restart terminal/shell and confirm daemon readiness: `docker version` and `docker info`.

---

## 3. Exact Option 1 Container Validation Commands (Run Once Docker Is Available)

Run with **disposable local test secrets ONLY** (never production keys):

```bash
# 1. Measure & build both images
time docker build -t class10lms/lms-backend:staging backend
time docker build -t class10lms/frenzine-worker:staging "frenzine downly/frenzine downly"
docker images "class10lms/*"

# Optional CVE scan (if Docker Scout / Trivy installed):
# trivy image class10lms/lms-backend:staging
# trivy image class10lms/frenzine-worker:staging

# 2. Isolated Docker bridge network (simulates Render Singapore Private Network)
docker network create lms-opt1-net
TMP_SECRET="$(openssl rand -hex 32)"
docker volume create lms-opt1-disk

# 3. Start Backend with exclusive persistent disk + internal auth secret
docker run -d --name lms-api-check \
  --network lms-opt1-net \
  --network-alias class10-lms-staging-api \
  -p 127.0.0.1:10000:10000 \
  -v lms-opt1-disk:/var/data/class10lms \
  -e NODE_ENV=production \
  -e PORT=10000 \
  -e SUPABASE_URL=https://ycaouelfbmxxooaoytxt.supabase.co \
  -e SUPABASE_ANON_KEY=disposable-local-test-anon-key-32chars \
  -e SUPABASE_SERVICE_ROLE_KEY=disposable-local-test-srv-key-32chars \
  -e JWT_ACCESS_SECRET="$(openssl rand -hex 32)" \
  -e JWT_REFRESH_SECRET="$(openssl rand -hex 32)" \
  -e DEVICE_HASH_SECRET="$(openssl rand -hex 32)" \
  -e RAZORPAY_MODE=test \
  -e RAZORPAY_KEY_ID=rzp_test_disposable \
  -e RAZORPAY_KEY_SECRET=rzp_test_secret_123 \
  -e RAZORPAY_WEBHOOK_SECRET=rzp_wh_secret_123 \
  -e OFFLINE_VIDEO_STORAGE_PROVIDER=persistent_disk \
  -e VIDEO_STORAGE_ROOT=/var/data/class10lms \
  -e FRENZINE_WORKER_HOSTPORT=class10-lms-frenzine-staging:5000 \
  -e BACKEND_INTERNAL_URL=http://class10-lms-staging-api:10000 \
  -e FRENZINE_INTERNAL_SECRET="$TMP_SECRET" \
  class10lms/lms-backend:staging

# 4. Start Frenzine Worker (NO persistent disk mount, NO public port publish beyond localhost check)
docker run -d --name frenzine-check \
  --network lms-opt1-net \
  --network-alias class10-lms-frenzine-staging \
  -p 127.0.0.1:5050:5000 \
  -e FRENZINE_DISABLE_PUBLIC_UI=true \
  -e FRENZINE_HOST=0.0.0.0 \
  -e FRENZINE_PORT=5000 \
  -e FRENZINE_DATA_DIR=/tmp/frenzine \
  -e BACKEND_INTERNAL_URL=http://class10-lms-staging-api:10000 \
  -e FRENZINE_INTERNAL_SECRET="$TMP_SECRET" \
  class10lms/frenzine-worker:staging

# 5. Non-root, FFmpeg/FFprobe, healthchecks, auth & disabled public UI checks
docker exec lms-api-check sh -c "id && ffprobe -version | head -n 1"
docker exec frenzine-check sh -c "id && ffmpeg -version | head -n 1"
curl -sf http://127.0.0.1:10000/health
curl -sf http://127.0.0.1:5050/healthz
curl -i http://127.0.0.1:5050/                         # Expect: 404 JSON
curl -i http://127.0.0.1:5050/api/internal/health      # Expect: 401
curl -sf -H "X-Worker-Token: $TMP_SECRET" http://127.0.0.1:5050/api/internal/health

# 6. Restart & temp cleanup verification
docker restart frenzine-check && docker exec frenzine-check ls -la /tmp/frenzine/worker_tmp
docker rm -f lms-api-check frenzine-check
docker volume rm lms-opt1-disk
docker network rm lms-opt1-net
```
