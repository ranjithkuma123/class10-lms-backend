# PHASE 14 — FRENZINE DOWNLY WORKER DEPLOYMENT GUIDE

**Purpose:** Evaluate the existing Frenzine Downly implementation ([app.py](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/app.py), [worker_service.py](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/worker_service.py)), analyze `127.0.0.1` vs hosted network topologies, and define the safe staging deployment architecture.

---

## 1. Existing Worker Code Audit (14-Point Check)

| # | Check Item | Status | Evidence & Finding |
| :-: | :--- | :---: | :--- |
| 1 | Internal worker authentication | **PASS** | All `/api/internal/*` routes wrapped in `@require_worker_auth`, accepting `X-Worker-Token` or `Authorization: Bearer`. |
| 2 | Constant-time secret check | **PASS** | `hmac.compare_digest(provided, configured)` fails closed (`503` if secret unset, `401` if missing/wrong). |
| 3 | Domain allowlisting | **PASS** | Enforces `FRENZINE_ALLOWED_DOMAINS` (default `facebook.com`, `fb.watch`, `fb.com` + subdomains). |
| 4 | DNS/IP SSRF protection | **PASS** | Resolves DNS via `socket.getaddrinfo` before `yt-dlp`; blocks RFC1918, loopback, link-local (`169.254.0.0/16`), multicast, reserved, unspecified (`::`, `0.0.0.0`), and local hostnames. |
| 5 | Public IP validation | **PASS** | Rejects direct IP literals and any DNS record resolving to non-public IPv4/IPv6 ranges. *(Recommendation: restrict outbound egress in container/cloud firewall so HTTP redirects cannot bypass initial DNS check).* |
| 6 | No Facebook cookies / login bypass | **PASS** | Sets `"cookiefile": None`, never extracts browser cookies, returns `AUTH_REQUIRED` if login-gated. |
| 7 | Duration & size limits | **PASS** | Pre-download metadata check rejects duration > `FRENZINE_MAX_DURATION_SECONDS`; progress hook & `max_filesize` enforce `FRENZINE_MAX_IMPORT_MB`. |
| 8 | MP4 validation | **PASS** | Checks `ftyp` container magic, `mp4`/`mov` container, `video` stream (`w>0, h>0`), `audio` stream, `duration > 0`, and streaming 64 KB `sha256`. |
| 9 | `ffmpeg` & `ffprobe` availability | **NEEDS CONFIGURATION** | Works locally via `resolve_ffmpeg_binaries()`. Hosted Render Node/Python native environments do **not** guarantee `ffmpeg`/`ffprobe` binaries unless packaged via `Dockerfile` (`apt-get install -y ffmpeg`). |
| 10 | Import cancellation | **PASS** | `POST /api/internal/jobs/<id>/cancel` sets `threading.Event`, aborts inside yt-dlp hooks, and cleans temp dir. |
| 11 | Temp file cleanup | **PARTIAL GAP** | Worker cleans `job_dir` on cancel/failure and backend calls `DELETE /api/internal/jobs/<id>` after streaming. **Gap:** `cleanup_old_files()` in `app.py` does not invoke `worker_manager.prune_stale()`, leaving orphaned `worker_tmp/` files if backend crashes mid-transfer. |
| 12 | Worker health endpoint | **PASS** | `GET /api/internal/health` (authenticated) returns `ffmpeg_available`, `ffprobe_available`, `max_concurrent_jobs`. |
| 13 | Progress reporting | **PASS** | `GET /api/internal/jobs/<id>` returns `status`, `progress_percent`, `processing_stage`, metadata, and errors without exposing `file_path`. |
| 14 | Streaming transfer to backend | **PASS** | `GET /api/internal/jobs/<id>/file` streams 64 KB chunks (`Response(stream_with_context(...))`) with `X-Content-SHA256`. |

---

## 2. Deployment Topology Decision (`127.0.0.1` vs Separate Service)

### Why the `127.0.0.1` Default Matters Security-Wise
- Currently [app.py](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/app.py) binds `127.0.0.1:5000` by default AND **still serves unauthenticated public routes** (`GET /`, `POST /api/info`, `POST /api/download`, `GET /api/progress/<job_id>`).
- **CRITICAL RULE:** Do **NOT** change `FRENZINE_HOST` to `0.0.0.0` on a public Render Web Service or public internet host. Doing so would expose unauthenticated video extraction/SSRF/bandwidth abuse via `/api/info` & `/api/download`.

### Architecture Comparison

| Aspect | Option A: Co-Located Docker Sidecar *(Recommended for Staging Budget `~$9.50/mo`)* | Option B: Separate Hosted Render Private Service *(Recommended for Scale Separation)* |
| :--- | :--- | :--- |
| **Network Exposure** | Python binds `127.0.0.1:5000` inside the same container as Node (`0.0.0.0:10000`). **Impossible** to reach worker from public internet. | Separate Render **Private Service** (`class10-lms-frenzine-worker`) with zero public `.onrender.com` URL; reachable only over Render internal VPC (`http://class10-lms-frenzine-worker:5000`) + `X-Worker-Token`. |
| **Shared Storage & FFmpeg** | Both Node and Python share `/var/data/class10lms` SSD + `/usr/bin/ffmpeg` in one container. | Worker needs its own ephemeral/attached storage for `worker_tmp/` + HTTP file stream over private network to backend `/var/data/class10lms`. |
| **Memory Profile** | Shares `512 MB` RAM on Render Starter (`FRENZINE_MAX_CONCURRENT_JOBS=1` strictly advised). | Dedicated `512 MB` RAM for Python/FFmpeg (`+$7/mo` extra Render Starter cost -> `~$16.50/mo` total). |
| **Process Model** | Container entrypoint runs Gunicorn (`--workers 1 --threads 4 --bind 127.0.0.1:5000`) alongside `node src/server.js` with restart supervision. | Render runs `gunicorn --workers 1 --threads 4 --bind 0.0.0.0:5000 wsgi:app` (single process required while `AdminImportWorkerManager.jobs` is in-memory). |

*(Note: Why `--workers 1` is mandatory with Gunicorn: `worker_service.py` stores active job dictionaries and `threading.Event` cancel flags in Python process memory. Multi-process Gunicorn without Redis would cause 404/missed cancellations across worker processes.)*

---

## 3. Recommended Pre-Deploy Worker Hardening Before Hosting

Before building/deploying the staging worker image:
1. Add `gunicorn` to `frenzine downly/requirements.txt` (do not run Flask dev server `app.run()` in hosted staging).
2. Add an environment toggle (`FRENZINE_DISABLE_PUBLIC_UI=true`) so `/`, `/api/info`, `/api/download`, and `/api/progress/*` return `404`/`403` when running as a dedicated backend worker.
3. Call `worker_manager.prune_stale()` inside `cleanup_old_files()` (and start the cleanup daemon cleanly under Gunicorn, not just `__main__`!).
4. Package LMS Backend + Frenzine Downly (or standalone Frenzine Private Service) with a minimal Debian/Node/Python/FFmpeg `Dockerfile` verifying `ffmpeg -version` and `ffprobe -version` during build.
