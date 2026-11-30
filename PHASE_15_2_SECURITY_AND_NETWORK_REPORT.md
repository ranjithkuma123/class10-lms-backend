# PHASE 15.2 — STAGING SECURITY & NETWORK ISOLATION REPORT

**Audit Scope:** Container definitions, Render Blueprint (`render.staging.yaml`), Backend API, Frenzine Worker, Supabase schema access, CORS/DNS boundaries, and Android Vault integration.

---

## 1. Network Topology & Access Boundaries

| Boundary / Link | Isolation Control | Verification Evidence |
| :--- | :--- | :--- |
| **Public Internet -> Frenzine Worker** | **BLOCKED (Option 1) / LOOPBACK (Option 2)** | `class10-lms-frenzine-staging` is configured as `type: pserv` (Render Private Service, zero `.onrender.com` URL); in Option 2 it binds `127.0.0.1:5000`. Even if reached internally, `FRENZINE_DISABLE_PUBLIC_UI=true` returns JSON `404` on `/`, `/api/info`, `/api/download`, and `/api/progress/*` (`test_02` PASS). |
| **LMS Backend -> Frenzine Worker** | **Private VPC + Constant-Time Shared Secret** | Backend calls `http://class10-lms-frenzine-staging:5000` over Render's internal network with `X-Worker-Token`. Frenzine checks token with `hmac.compare_digest()` and fails closed (`503`) if unconfigured (`test_01` PASS). |
| **Frenzine Worker -> Outbound Internet** | **Dual-Layer SSRF & Domain Allowlist** | Both Node (`videoImportService.js`) and Python (`worker_service.py`) restrict schemes (`http`/`https`), reject credentials in URLs, block direct IP literals, resolve DNS first and block loopback (`127.0.0.0/8`, `::1`), RFC1918 private networks (`10/8`, `172.16/12`, `192.168/16`), CGNAT (`100.64/10`), link-local/cloud metadata (`169.254.169.254`), and enforce `facebook.com,fb.watch,fb.com` (`test_03` PASS). |
| **Public Internet -> `/var/data/class10lms/`** | **NO PUBLIC FILE ROUTE** | Neither `/var/data/class10lms/offline_videos` nor `/resources` is mounted via `express.static`. Direct filesystem probes return `404`. Students stream bytes exclusively via short-lived HMAC `downloadToken` after active paid-subscription + single-device validation. |
| **Students / Anon -> Source Facebook URLs** | **DB RLS + Response Projection Stripping** | `public.video_import_jobs` has `ENABLE ROW LEVEL SECURITY` + `REVOKE ALL ON public.video_import_jobs FROM anon, authenticated`. Student APIs never read or emit `source_url`, worker endpoints, or `storage_key` (`phase13` tests PASS). |
| **Public Internet -> LMS Backend API** | **HTTPS TLS + Strict CORS Allowlist + Helmet + Rate Limiting** | `staging-api.class10lms.in` terminates TLS (`1.2+`); `security.js` rejects non-allowlisted origins (`403`), sets `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`, and `rateLimiters.js` exempts only Range video streams while throttling auth/admin/JSON API endpoints. |

---

## 2. Container & Supply Chain Hygiene

| Control | Implementation | Classification |
| :--- | :--- | :---: |
| **Non-Root Container Users** | `backend/Dockerfile` runs as `USER node` (`UID 1000`); `frenzine downly/frenzine downly/Dockerfile` runs as `USER frenzine` (`UID 10001`). | **PASS (Static)** |
| **Secret & Artifact Exclusions** | `.gitignore`, `backend/.dockerignore`, and `frenzine downly/frenzine downly/.dockerignore` exclude `.env`, `.env.*`, `cookies.txt`, `tests/`, `storage/`, `uploads/`, `worker_tmp/`, `downloads_files/`, and `*.mp4`. | **PASS (Static)** |
| **Pinned Runtimes & Dependencies** | Node `22.14.0-bookworm-slim` (`npm ci --omit=dev` using `package-lock.json`); Python `3.13-slim` with `Flask==3.1.3`, `yt-dlp==2026.10.26`, `gunicorn==27.0.1` (`requirements.txt`). | **PASS (Static)** |
| **Production Isolation Scan** | Verified zero occurrences of `srv-dc41v1vf3r2c73a29agg` or production `hxllgasepsxrpsonljct` in `render.staging.yaml`, Dockerfiles, or runtime code (`hxllgasepsxrpsonljct` appears only inside a `# NEVER` warning comment in `backend/.env.staging.example`). | **PASS** |
| **External DNS State (`staging-api.class10lms.in`)** | Checked via `Resolve-DnsName staging-api.class10lms.in`: empty (unconfigured). Production `api.class10lms.in` untouched. | **PASS (Confirmed Unprovisioned)** |
| **Android Device Vault & Play Compliance** | Preserves `context.noBackupFilesDir/offline_lessons/`, `.nomedia`, AES-256-GCM 64 KB chunks, Keystore hardware-wrapped DEK, `FLAG_SECURE`, moving student watermark, single-device enforcement, and wipe-on-logout (`INTEGRITY_DISTRIBUTION_MODE=sideload` + `monitor` for staging QA APK). | **PASS** |

---

## 3. Residual Risk & Mitigations Required in Phase 15.3 Staging Operations

1. **In-Memory Job Tracking (`--workers 1`):** Restarting either `class10-lms-frenzine-staging` or `class10-lms-staging-api` clears active job RAM maps. Mitigated cleanly by `reconcileStaleActiveJobs()` (`INTERRUPTED_BY_RESTART`) and worker `404` -> `WORKER_RESTARTED_OR_LOST` handling, allowing safe idempotent admin Retry without duplicate `lesson_video_assets` rows.
2. **External Facebook Upstream Layout Changes:** `yt-dlp==2026.10.26` relies on public Facebook page structures and rate limits; keep staging QA tests to public approved Class 10 clips with `FRENZINE_MAX_CONCURRENT_JOBS=1` and verify live extraction during Phase 15.3 Smoke Tests.
3. **CORS Origin Completion:** Before building/testing Admin Portal against `staging-api.class10lms.in`, add the exact deployed Admin Portal `https://...` hostname into `ALLOWED_ORIGINS`.
