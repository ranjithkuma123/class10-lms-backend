# PHASE 15.2 — DOCKER VALIDATION & BUILD PREPARATION REPORT

**Docker Availability on Current Host:** **NOT INSTALLED (`where.exe docker` returned not found; `C:\Program Files\Docker\Docker\Docker Desktop.exe` = `False`; `C:\Windows\System32\wsl.exe` = present).**  
**Installation Policy:** **NOT INSTALLED BY AGENT** (local software installation excluded).  
**Docker Image Build & Container Execution Status:** **`NOT TESTED`** locally — all Dockerfile checks below are **static manifest/context checks** paired with direct native Python & Node unit/integration execution.

---

## 1. Validation Matrix Across Both Containers

| Container / Check | Classification | Static / Host Verification Details |
| :--- | :---: | :--- |
| **`frenzine downly/frenzine downly/Dockerfile`** | **PASS (Static)** | `python:3.13-slim`, installs `ffmpeg` (`ffmpeg -version` + `ffprobe -version`), pinned `requirements.txt` (`Flask==3.1.3`, `yt-dlp==2026.10.26`, `gunicorn==27.0.1`), non-root `USER frenzine` (`UID 10001`), `FRENZINE_DISABLE_PUBLIC_UI=true`, `FRENZINE_DATA_DIR=/tmp/frenzine`, `PORT` fallback (`FRENZINE_PORT -> PORT -> 5000`), single-process `--workers 1 --threads 4 --timeout 660`, `/healthz` `HEALTHCHECK`. |
| **`frenzine downly/frenzine downly/.dockerignore`** | **PASS (Static)** | Excludes `.env`, `.env.*`, `cookies.txt`, `*.cookies`, `downloads_files/`, `worker_tmp/`, `tests/`, `*.mp4`, `*.part`, `*.ytdl`, `__pycache__/`. |
| **`backend/Dockerfile` *(Created in Phase 15.2)*** | **PASS (Static)** | `node:22.14.0-bookworm-slim` (matches [.node-version](file:///d:/Downloads/Android%20apk%20file/.node-version)), installs Debian `ffmpeg` (`ffmpeg -version`, `ffprobe -version`, `ca-certificates`), `npm ci --omit=dev` using lockfile, non-root `USER node`, copies `src/` and `scripts/` only, `/health` `HEALTHCHECK`, `CMD ["node", "src/server.js"]`. |
| **`backend/.dockerignore` *(Created in Phase 15.2)*** | **PASS (Static)** | Excludes `node_modules/`, `tests/`, `storage/`, `uploads/`, `tmp/`, `.tmp/`, `coverage/`, `.env`, `.env.*`, `*.log`, `*.mp4`, `*.part`. |
| **Worker App Native Verification** | **PASS (Local Host)** | `python -m unittest tests\test_worker.py -v` -> **`7/7` tests passed** (includes `test_07_frenzine_data_dir_and_port_fallback`). |
| **Backend Native Verification** | **PASS (Local Host)** | `npm run lint:syntax` + `npx vitest run --fileParallelism=false` -> **`15/15` test files (`45/45` tests) passed**, zero errors. |
| **`docker build` (Backend & Worker)** | **`NOT TESTED`** | `docker` CLI unavailable on current Windows machine; must run before/during Render build in Phase 15.3. |
| **Live Container Startup & Healthcheck** | **`NOT TESTED`** | Cannot run `docker run` / `docker exec` without Docker daemon. |

---

## 2. Optional Local Setup: Enabling Docker Desktop on Windows

If you wish to build and test these containers locally on Windows before approving Phase 15.3 Render deployment:
1. Ensure WSL 2 is updated (`C:\Windows\System32\wsl.exe` is already present): `wsl --update`.
2. Download and install **Docker Desktop for Windows** cleanly with WSL 2 backend enabled (`https://docs.docker.com/desktop/setup/install/windows-install/`).
3. Verify `docker --version` and `docker info` succeed before running the verification commands in Section 3.

---

## 3. Exact Build & Verification Commands (Run on Docker Host or CI)

### A. Build Both Staging Images
```bash
# 1. Frenzine Downly Private Worker
docker build -t class10lms/frenzine-worker:staging "frenzine downly/frenzine downly"

# 2. Class 10 LMS Backend API
docker build -t class10lms/lms-backend:staging backend
```

### B. Ephemeral Container Security & Runtime Checks (`NOT TESTED` Locally)
```bash
# Create isolated Docker bridge network & temporary worker secret (shell RAM only)
docker network create lms-staging-net || true
TMP_WORKER_SECRET="$(openssl rand -hex 32)"

# 1. Start Private Worker (Public UI disabled, binds 0.0.0.0 inside private bridge only)
docker run -d --name frenzine-worker-check \
  --network lms-staging-net \
  -p 127.0.0.1:5050:5000 \
  -e FRENZINE_DISABLE_PUBLIC_UI=true \
  -e FRENZINE_HOST=0.0.0.0 \
  -e FRENZINE_PORT=5000 \
  -e FRENZINE_DATA_DIR=/tmp/frenzine \
  -e FRENZINE_WORKER_SECRET="$TMP_WORKER_SECRET" \
  class10lms/frenzine-worker:staging

# Check non-root user, ffmpeg/ffprobe, healthz, 404 public routes, 401/200 internal auth
docker exec frenzine-worker-check id                          # Expect: uid=10001(frenzine)
docker exec frenzine-worker-check ffmpeg -version
curl -sf http://127.0.0.1:5050/healthz                      # Expect: HTTP 200
curl -i http://127.0.0.1:5050/                              # Expect: HTTP 404 JSON
curl -i http://127.0.0.1:5050/api/internal/health           # Expect: HTTP 401
curl -sf -H "X-Worker-Token: $TMP_WORKER_SECRET" http://127.0.0.1:5050/api/internal/health

# 2. Validate Backend Image Non-Root User & FFprobe Tooling
docker run --rm --entrypoint sh class10lms/lms-backend:staging -c "id && node -v && ffprobe -version | head -n 1"

# 3. Tear down verification containers & bridge network
docker rm -f frenzine-worker-check
docker network rm lms-staging-net
```
