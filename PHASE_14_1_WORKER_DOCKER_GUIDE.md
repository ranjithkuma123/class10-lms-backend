# PHASE 14.1 — FRENZINE WORKER DOCKER & DEPLOYMENT GUIDE

---

## 1. Dockerfile Architecture (`frenzine downly/frenzine downly/Dockerfile`)

- **Base Image:** `python:3.13-slim` (Debian-based LTS Python image supporting `yt-dlp`, `Flask 3.1.3`, `gunicorn 27.0.1`).
- **System Media Tools:** Installs `ffmpeg` (includes `ffprobe`), verifies `ffmpeg -version` & `ffprobe -version` during build, and cleans `/var/lib/apt/lists/*`.
- **Pinned Python Dependencies (`requirements.txt`):**
  - `Flask==3.1.3`
  - `yt-dlp==2026.10.26`
  - `gunicorn==27.0.1; platform_system != "Windows"` (pinned conditional dependency so local Windows tests do not fail on Unix-only `fcntl`)
- **Non-Root Security:** Runs as dedicated user `frenzine` (`UID 10001`), owning `/app`, `/app/worker_tmp`, and `/app/downloads_files`.
- **No Secrets / Cookies Baked Into Image:** `.dockerignore` excludes `.env*`, `cookies.txt`, `*.mp4`, `downloads_files/`, `worker_tmp/`. `FRENZINE_WORKER_SECRET` is injected only at container runtime.
- **Healthcheck:** `HEALTHCHECK` probes `http://127.0.0.1:${FRENZINE_PORT}/healthz` cleanly with zero secrets.
- **Gunicorn Process Model:**
  `gunicorn --workers 1 --threads 4 --timeout 660 --graceful-timeout 30 --bind ${FRENZINE_HOST:-127.0.0.1}:${FRENZINE_PORT:-5000} app:app`
  - **Mandatory `--workers 1` Constraint:** `AdminImportWorkerManager` stores active jobs (`self.jobs`) and cancellation flags (`self.cancel_events`) in process RAM (`ThreadPoolExecutor`). Using `--workers > 1` without an external broker/store (e.g., Redis — omitted in this phase) would route `GET /api/internal/jobs/<id>` and `POST /cancel` to a worker without that job -> `404`.
  - **Restart Reality:** Jobs held in RAM do **not** survive a container/worker restart. Upon restart, LMS backend detects `404 JOB_NOT_FOUND` -> marks the job `WORKER_RESTARTED_OR_LOST` (`INTERRUPTED_BY_RESTART` on backend reboot) -> admin triggers Retry safely without duplicating assets.

---

## 2. Deployment Topologies (Recommended Staging Options)

### Option A — Private Sidecar in Same Container (`FRENZINE_HOST=127.0.0.1`, No Extra Paid Compute)
- Both Node.js backend (`0.0.0.0:$PORT`) and Gunicorn Frenzine worker (`127.0.0.1:5000`) run inside one Render Docker Web Service (`~$7/mo` Starter + `$2.50/mo` 10 GB disk).
- **Pros:** Worker binds strictly to `127.0.0.1` loopback (impossible to reach from the public internet), shares `/var/data/class10lms` SSD + `/usr/bin/ffmpeg` cleanly with Node `FfmpegProcessor`.
- **Cons:** Shares `512 MB` RAM on Render Starter — keep `FRENZINE_MAX_CONCURRENT_JOBS=1` and `FRENZINE_MAX_IMPORT_MB=256`.

### Option B — Dedicated Render Private Service (`class10-lms-frenzine-worker`, Separate Paid Starter Tier)
- Built directly from `frenzine downly/frenzine downly/Dockerfile` as a **Render Private Service** (zero public `.onrender.com` URL; reachable only inside Render private network).
- Sets `FRENZINE_HOST=0.0.0.0` ONLY inside Render Private Service VPC (`http://class10-lms-frenzine-worker:5000`), `FRENZINE_DISABLE_PUBLIC_UI=true`, `FRENZINE_WORKER_SECRET=<shared-secret>`.
- **Important Warning:** NEVER deploy `frenzine downly` as a public Render Web Service (`0.0.0.0` on public internet) and NEVER mount public DNS routes to it.

---

## 3. Build Verification Note
- `docker` CLI is not installed in the current Windows audit environment, so `Dockerfile` was inspected statically and Python app behavior + `FRENZINE_DISABLE_PUBLIC_UI=true` + `/healthz` + `worker_manager.prune_stale()` were verified via `unittest`. Execute `docker build -t frenzine-worker:staging "frenzine downly/frenzine downly"` on Docker/Render during Phase 15.
