# PHASE 15.3.2 — DOCKER READINESS REPORT

**Mode:** Read-Only Verification (`INVESTIGATE -> DOCUMENT -> RECOMMEND -> STOP`)  
**Phase A6 Docker Engine Status:** **`BLOCKED`** (cannot query Docker daemon while `Ubuntu-Docker` fails with `Wsl/Service/E_UNEXPECTED`)

---

## 1. Phase A6 Docker Verification Matrix (Current Status)

| Check | Command | Current Status | Notes |
| :--- | :--- | :--- | :--- |
| WSL Boot Probe | `wsl -d Ubuntu-Docker -- echo WSL_OK` | **FAILED** | `Wsl/Service/E_UNEXPECTED` |
| Docker Version | `docker version` | **BLOCKED** | Requires `Ubuntu-Docker` running |
| Docker Info | `docker info` | **BLOCKED** | Requires `Ubuntu-Docker` running |
| Docker Compose | `docker compose version` | **BLOCKED** | Requires `Ubuntu-Docker` running |
| Docker Buildx | `docker buildx version` | **BLOCKED** | Requires `Ubuntu-Docker` running |
| Docker Disk Usage | `docker system df` | **BLOCKED** | Requires `Ubuntu-Docker` running |
| Container Inventory | `docker ps -a` | **BLOCKED** | Requires `Ubuntu-Docker` running |
| Image Inventory | `docker images` | **BLOCKED** | Requires `Ubuntu-Docker` running |
| Volume Inventory | `docker volume ls` | **BLOCKED** | Requires `Ubuntu-Docker` running |
| Network Inventory | `docker network ls` | **BLOCKED** | Requires `Ubuntu-Docker` running |

---

## 2. Phase G — LMS Backend & Frenzine Container Build Readiness (Read-Only Inspection)

Both service Dockerfiles and runtime layouts were inspected locally and are structurally ready for Phase 15.3.1 local builds once WSL 2 recovers:

1. **LMS Backend ([Dockerfile](file:///D:/Downloads/Android%20apk%20file/backend/Dockerfile)):**
   - Base image: `node:22.14.0-bookworm-slim`
   - Installs `ffmpeg` and `ca-certificates` (`FFMPEG_PATH=/usr/bin/ffmpeg`, `FFPROBE_PATH=/usr/bin/ffprobe`).
   - Uses `npm ci --omit=dev && npm cache clean --force`.
   - Copies `src` and `scripts` only, runs as unprivileged `node` user, exposes port `10000`, includes `HEALTHCHECK` against `/health`.
   - Staging env template present: [backend/.env.staging.example](file:///D:/Downloads/Android%20apk%20file/backend/.env.staging.example).

2. **Frenzine Downly Worker ([Dockerfile](file:///D:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/Dockerfile)):**
   - Base image: `python:3.13-slim`
   - Installs `ffmpeg` (`ffmpeg` / `ffprobe` verified in build).
   - Installs pinned `requirements.txt` via `pip install --no-cache-dir`, copies `app.py`, `worker_service.py`, `templates`.
   - Runs as unprivileged `frenzine` (UID `10001`), single-worker Gunicorn (`--workers 1 --threads 4 --timeout 660`), exposes port `5000`, includes `HEALTHCHECK` against `/healthz`.
   - Env template present: [frenzine downly/.env.example](file:///D:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/.env.example).

---

## 3. Phase F — Post-Recovery Verification Checklist (To Run Only After Approval & Recovery)

1. `C:` free space confirmed `>= 3.5 GB` (ideally `>= 7.5 GB` with Tier 3).
2. `D:` free space confirmed `>= 10 GB`.
3. `wsl -d Ubuntu-Docker -- echo WSL_OK` returns `WSL_OK`.
4. `wsl --list --verbose` shows `Ubuntu-Docker Running 2`.
5. `D:\Docker\wsl\swap.vhdx` exists and `ext4.vhdx` remains on `D:\Docker\wsl\ubuntu\ext4.vhdx`.
6. Inside `Ubuntu-Docker`: `docker version`, `docker info`, `docker compose version`, `docker buildx version`, `docker system df` all succeed with `Docker Root Dir: /var/lib/docker` (on `D:` VHDX).
7. Only after items 1–6 pass: proceed to Phase 15.3.1 local image builds (`lms-backend`, `frenzine-worker`) and 10 MB / 100 MB / 500 MB private-network streaming & SHA-256 tests.
