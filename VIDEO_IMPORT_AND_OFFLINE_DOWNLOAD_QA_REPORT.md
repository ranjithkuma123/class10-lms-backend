# Video Import & Offline Download QA Report

**Audit Date:** 2026-11-30  
**Component Scope:**
- Ingestion Worker: `frenzine downly/frenzine downly/app.py`, `worker_service.py`, `Dockerfile`, `requirements.txt`, `tests/test_worker.py`
- Backend Pipeline: `backend/src/services/videoImportService.js`, `ffmpegProcessor.js`, `offlineStorageService.js`, `offlineDownloadService.js`, `playbackService.js`, `routes/offlineDownloads.routes.js`, `routes/admin.routes.js`
- Frontend & Android Client: `frontend/src/services/offlineDownloadService.js`, `LessonDetailsScreen.jsx`, `VideoDownloadButton.jsx`, `InAppVideoPlayer.jsx`, `Class10OfflineDownloadPlugin.kt`, `OfflineVideoVault.kt`, `AuthenticatedChunkedCipher.kt`, `EncryptedOfflineDataSource.kt`

**Domain Score:** **55 / 100**  
**Domain Status:** **CONDITIONAL FAIL (SSRF/Callback Risks, Fail-Open Offline Lease, Unrevoked Stream Tokens & Background Download Instability)**

---

## 1. Architecture Compliance Verification

| Architectural Constraint | Verified Status | Evidence |
|---|---|---|
| **Admin-Only Video Import via Frenzine Downly** | **PASS (with SSRF caveats)** | Student routes have zero access to worker; admin import requires `requireAdmin` + `videos:manage`; internal worker upload uses HMAC/shared-secret auth (`X-Worker-Secret` / signed upload token). |
| **No S3 / R2 / Firebase / Supabase Storage** | **PASS** | Confirmed zero AWS SDK, Cloudflare R2, Firebase Storage, or Supabase Storage bucket usage for lesson videos. Videos are stored exclusively on backend persistent disk (`OFFLINE_VIDEO_STORAGE_DIR` / `/var/data/offline_videos`). |
| **64 KB Streaming Transfer (Worker → Backend)** | **PASS** | `worker_service.py` streams downloaded/processed MP4s to backend internal upload endpoint in 64 KB chunks; `videoImportService.js` streams directly to temp file, validates SHA-256 & FFprobe metadata, and atomically renames into `offline_videos/`. |
| **Students Never Receive Facebook / Frenzine URLs** | **PASS** | Student lesson/playback/offline APIs return only signed backend `/api/v1/playback/stream/...` or `/api/v1/offline-downloads/stream/...` endpoints. |
| **FFmpeg & FFprobe Processing** | **PASS (Static)** | `ffmpegProcessor.js` invokes `ffprobe` / `ffmpeg` via `execFile` (no shell injection), validates video/audio streams, duration, resolution, and produces fast-start (`+faststart`) H.264/AAC MP4s. Runtime execution with live media was **NOT EXECUTED**. |
| **Download → Watch Now State Contract** | **PASS (UI)** | `LessonDetailsScreen.jsx` & `VideoDownloadButton.jsx` strictly show `Download Video` before download, live progress + `Pause`/`Cancel` while downloading, `Resume`/`Cancel` when paused, `Retry Download` on failure, and `Watch Now` ONLY after local verification succeeds. |
| **Chunk-Boundary Resume** | **PASS (Native)** | `Class10OfflineDownloadPlugin.kt` truncates partial `.enc` files to an exact multiple of physical 64 KB GCM chunk stride (`65536 + 28`), calculates exact plaintext byte offset, and sends HTTP `Range: bytes=<offset>-` to backend. |

---

## 2. Critical, High & Medium Findings

### `BUG-026` [P1 — High] Worker SSRF Redirect/DNS Rebinding Bypass, Unpinned `callback_upload_url` & Exception Leakage
- **Location:** `frenzine downly/frenzine downly/worker_service.py:60-132, 396-406`, `app.py:499, 772, 836`
- **Evidence:**
  1. **SSRF Redirect / DNS Rebinding (`worker_service.py:60-132`):** The worker resolves the submitted URL's hostname once and rejects private/loopback IP ranges (`10.0.0.0/8`, `127.0.0.0/8`, `169.254.169.254`, etc.), then hands the raw URL to `yt-dlp`. Because `yt-dlp` follows HTTP 301/302 redirects and performs its own DNS resolution, an attacker/compromised admin supplying a public URL that redirects to `http://169.254.169.254/...` or internal Render private network hosts bypasses the pre-check completely.
  2. **Unpinned `callback_upload_url` (`worker_service.py:396-406`):** The worker accepts `callback_upload_url` from the job request payload without asserting that its scheme+host matches the configured `BACKEND_INTERNAL_URL` allowlist. If the worker secret is leaked or misused, the worker can be forced to upload files or send auth headers to an arbitrary external/internal URL.
  3. **Raw 500 Exception Leakage (`app.py:499, 772, 836`):** Error handlers return `{"error": str(e)}` directly to callers, exposing internal filesystem paths, `yt-dlp` internals, or network hostnames.
- **Remediation:**
  1. Enforce a strict domain allowlist (`facebook.com`, `fb.watch`, `youtube.com`, `youtu.be`, etc.) AND disable/re-validate every redirect hop in a custom HTTP opener/transport before passing to `yt-dlp` (or isolate worker egress via network policy).
  2. Pin `callback_upload_url` origin strictly against `BACKEND_INTERNAL_URL` env var—never accept arbitrary callback hosts from request bodies.
  3. Replace raw `str(e)` HTTP 500 responses with sanitized error codes and structured server-side logging.

### `BUG-011` [P0 — Critical] Fail-Open & Unverified Offline Lease Enforcement
- **Location:** `OfflineVideoVault.kt:222-281`, `frontend/src/services/offlineDownloadService.js:735-742`, `LmsMedia3PlayerActivity.kt`
- **Summary:** Client-supplied `leaseExpiresAtEpochMs` is trusted without cryptographic verification of `leaseToken`, fails open when `0L`, and is not re-checked on `onResume()`. (Full remediation details in `ANDROID_SECURITY_AND_COMPATIBILITY_REPORT.md`.)

### `BUG-010` [P1 — High] Signed Stream & Download Tokens Not Re-Validated Against Revocation
- **Location:** `backend/src/services/offlineDownloadService.js:681-711`, `playbackService.js:107-143`
- **Summary:** 15–30 minute signed URLs continue streaming after subscription cancellation, refund, or device revocation.

### `BUG-015` [P2 — Medium] Signed Download Token Exposed in URL Query String
- **Location:** `backend/src/services/offlineDownloadService.js:496, 648`
- **Evidence:** `streamUrl` embeds `?token=<signed_token>` in the query string even though the backend stream handler already supports the `X-Download-Token` header.
- **Impact:** Signed bearer download tokens are written in plaintext into Render reverse-proxy access logs, CDN/proxy telemetry, and mobile WebView diagnostics.
- **Remediation:** Transmit the token strictly via `X-Download-Token` / `Authorization` header for Android native downloads and remove `?token=` from logged URLs.

### `BUG-019` & `BUG-020` & `BUG-024` [P2 — Medium] Android Download Lifecycle, Multi-Account Listener & Metric Drift
- Activity-scoped `ExecutorService` aborts downloads on Activity destruction (`BUG-019`).
- Native listener captures stale `studentId` closure across account switches (`BUG-020`).
- Error callback reports ciphertext size as plaintext `bytesDownloaded`, and storage check omits GCM chunk overhead (`BUG-024`).

### `BUG-006` [P0 — Critical] Student Route Can Trigger Video Storage Sync
- `POST /api/v1/curriculum/videos/sync` lacks `requireAdmin` (`curriculum.routes.js:45-58`).

---

## 3. Operational Risk: Local Persistent Disk Exhaustion

- `render.staging.yaml` provisions a **10 GB** single-attach persistent disk (`/var/data`) shared across `offline_videos`, temp import staging, and uploaded PDF resources.
- At ~150–300 MB per 45-minute 720p H.264 lesson, a complete Class 10 SSC syllabus (6 subjects × ~12 chapters × ~4 lessons ≈ 288 lessons) requires **43 GB–86 GB**, far exceeding 10 GB.
- **Recommendation:** Size production Render disk to **100 GB+**, enforce disk-usage threshold alerts at 75% / 85% / 95%, and reject new video imports cleanly when free disk drops below `2 × maxUploadSize`.

---

## 4. Untested / Blocked Scenarios

- `frenzine downly/frenzine downly/tests/test_worker.py`: **BLOCKED** (`No module named 'flask'`).
- Live Facebook/URL video download → FFmpeg transcode → 64 KB upload → backend disk → Android Range download → AES-256-GCM encrypt → airplane-mode Media3 playback: **NOT EXECUTED** (requires running worker + backend + physical Android device).
