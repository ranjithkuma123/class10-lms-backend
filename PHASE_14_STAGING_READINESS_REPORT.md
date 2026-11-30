# PHASE 14 — CLASS 10 LMS STAGING DEPLOYMENT READINESS REPORT

**Audit Date:** 2026-11-28  
**Audit Scope:** Strictly read-only infrastructure, configuration, code, schema, UI, Android, and security audit for deploying the Facebook Video URL Import (`Frenzine Downly -> LMS Backend -> Private Persistent Storage -> Student Offline Vault`) system to **Staging only**.  
**Production Safety Confirmation:** Zero production configs, Supabase `hxllgasepsxrpsonljct`, Render `srv-dc41v1vf3r2c73a29agg`, Razorpay live config, or `main` branch modified; zero cloud resources provisioned; zero remote migrations run; zero Git commits/pushes executed.

---

## Executive Deployment Decision

**DECISION: `3. NOT READY – BLOCKING ISSUES` *(or `2. READY AFTER CONFIGURATION` once hosted resources are provisioned & identified)***

Specifically under the prompt's strict decision criteria (*"Do not claim readiness if any critical dependency remains unverified" / "If you cannot confidently identify the staging resources, STOP and request clarification"*):
> **CURRENT STATUS: `NOT READY – BLOCKING ISSUES` (Staging Infrastructure Unverified / Unprovisioned & Frenzine Downly Hosting Unconfigured)**

Once the blocking infrastructure/configuration items listed below are resolved and verified on hosted staging, the application code itself is engineered cleanly for staging deployment.

---

## 1. Phase-by-Phase Classification Summary

| Area / Requirement | Classification | Verified Facts & Evidence |
| :--- | :---: | :--- |
| **Git Branch & Code Isolation** | **PASS** *(Local)* / **NEEDS CONFIGURATION** *(Push)* | `staging` and `origin/staging` baseline at `825681c76ecea20d1a142a564ec1a08db789f4af`; `main` & `origin/main` untouched at `ee720cfd0a3cf2a4ced9114ca0cb337aea7d4579`. Phase 13 changes are in local working tree only (uncommitted per freeze rules). |
| **Staging Supabase Identification & Region Check (`class10-lms-staging`)** | **BLOCKED / NEEDS CLARIFICATION** | Prompt states `class10-lms-staging` was reported in Seoul (`ap-northeast-2`) vs expected Singapore (`ap-southeast-1`). **Cannot verify live project ref or region from this workspace:** no Supabase CLI/plugin/Management token exists locally, `backend/.env` does not exist, and [PHASE_9_2_PROVISIONING_REPORT.md](file:///d:/Downloads/Android%20apk%20file/docs/PHASE_9_2_PROVISIONING_REPORT.md) indicates Gate A provisioning had previously stopped awaiting user approval. |
| **Staging Backend & DNS Identification** | **BLOCKED / NEEDS CONFIGURATION** | `Resolve-DnsName staging-api.class10lms.in` returns empty (unconfigured). No `render.yaml` or Render CLI/MCP token exists; target Render Web Service (`class10-lms-backend-staging`) must be created/verified in Render Dashboard (never touch `srv-dc41v1vf3r2c73a29agg`). |
| **Backend Env Config Audit (`env.js`)** | **NEEDS CONFIGURATION** | Schema is ready in [env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js), but staging Render env vars are not yet populated. Code defaults `SUBSCRIPTION_PLAN_CODE=CLASS10_ANNUAL_499` (inactive in Migration `009`) and optional `FRENZINE_WORKER_*` (`''`). |
| **Frenzine Downly Worker Deployment** | **NEEDS CONFIGURATION / BLOCKED** | Worker auth (`X-Worker-Token`), `hmac.compare_digest`, allowlist, DNS/IP SSRF guard, FFprobe validation, and 64 KB streaming **PASS** locally. **Gaps for hosted staging:** no `Procfile`/`Dockerfile`, no WSGI server (`gunicorn`) in `requirements.txt`, defaults to `127.0.0.1` without an architectural decision (Sidecar Container vs Render Private Service), unauthenticated standalone `/api/info` + `/api/download` routes still active, and `cleanup_old_files()` does not call `worker_manager.prune_stale()`. |
| **Private Persistent Disk Architecture & 5 TB Capacity Check** | **PASS** *(Policy/Code)* / **FAIL** *(5 TB on 10 GB Staging Plan)* | Private disk isolation (`OFFLINE_VIDEO_STORAGE_DIR` !== `RESOURCES_UPLOAD_DIR`, cloud storage rejected, opaque UUID keys) **PASSES**. Planned `10 GB` staging disk (`~$2.50/mo`) **CANNOT** support a `5 TB` library + `20%` headroom (`6.0 TB` required). |
| **Supabase Migration `011` + Rollback** | **PASS** *(Local SQL)* / **NOT TESTED** *(Remote Staging)* | [011_video_import_jobs.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/011_video_import_jobs.sql) and [011_video_import_jobs.rollback.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/011_video_import_jobs.rollback.sql) pass cleanly on `PGlite` (Postgres WASM) with RLS blocking `anon`/`authenticated`. Not yet applied to remote `class10-lms-staging` (which also needs `001`–`010` + `public.admin_users` seed). |
| **Admin Portal (`VideoImportPage.jsx`)** | **PASS** *(Build & UI Test)* / **NEEDS CONFIGURATION** | Builds cleanly (`vite build`, 1608 modules) and UI tests pass (`2/2`). Enforces RBAC (`videos:manage`), URL validation, progress, retry, cancel, and zero secret/worker-URL exposure. Needs hosted `VITE_API_BASE_URL` and CORS origin whitelisting in backend `ALLOWED_ORIGINS`. Minor UX gaps noted in Section 5. |
| **Student Download & Android Vault (`Media3` + AES-256-GCM)** | **PASS** *(Unit/Backend)* / **NOT TESTED** *(Physical Device on Staging)* | Backend `43/43`, Frontend `35/35`, Android JVM `32/32` pass locally, zero source URL or storage key leaks. Physical Android device APK playback + Airplane Mode + restart + expired-lease verification for an imported Facebook lesson on hosted staging is **NOT TESTED**. |
| **Restart Recovery (Backend / Worker)** | **FAIL** *(Design Limitation)* | Both Node.js `VideoImportService.queue` and Python `AdminImportWorkerManager.jobs` store active state in memory. Restarting Render mid-import leaves DB rows stuck in `extracting`/`downloading` without automatic startup reconciliation (manual Retry works once recovered). |

---

## 2. Phase 1 Findings — Staging Environment & Supabase Region Discrepancy

1. **Workspace Git & Build State:**
   - Current branch: `staging` (`825681c76ecea20d1a142a564ec1a08db789f4af` committed + uncommitted Phase 13 changes).
   - Untouched production branch: `main` / `origin/main` (`ee720cfd0a3cf2a4ced9114ca0cb337aea7d4579`).
   - Verified runtime versions in workspace: Node `v22.23.2` (`.node-version` = `22.14.0`), Python `3.15.2` (`Flask 3.1.3`, `yt-dlp 2026.10.26`).
2. **Staging Identification & `ap-northeast-2` vs `ap-southeast-1` Discrepancy:**
   - Existing Phase 9 documentation specifies:
     - Production (DO NOT TOUCH): Render `srv-dc41v1vf3r2c73a29agg` (`api.class10lms.in`), Supabase `hxllgasepsxrpsonljct`.
     - Staging Target: Render `class10-lms-backend-staging` (`https://staging-api.class10lms.in`), Supabase `class10-lms-staging`.
   - **Cannot verify live cloud IDs/region automatically:** Neither Render nor Supabase CLI/MCP is authenticated in this workspace, and `staging-api.class10lms.in` has no DNS record yet.
   - **Seoul (`ap-northeast-2`) vs Singapore (`ap-southeast-1`) Assessment:**
     - If the user created `class10-lms-staging` manually in Supabase Dashboard in `ap-northeast-2` (Seoul) while Render Staging is in Singapore (`ap-southeast-1` / `singapore`):
       - **Functional correctness:** Works cleanly over HTTPS (`@supabase/supabase-js` PostgREST + GoTrue). No schema or security incompatibility.
       - **Latency impact:** Cross-region round trips Singapore <-> Seoul add ~`60–90 ms` per Supabase API call vs ~`2–5 ms` in-region. Acceptable for functional staging QA (admin imports, auth, payment webhook tests, Android APK E2E), **not** representative for production latency benchmarking.
       - **Action:** Operator must inspect Supabase Dashboard -> Project Settings -> General -> Region/Reference ID for `class10-lms-staging`, confirm the actual project ref != `hxllgasepsxrpsonljct`, and confirm whether to keep `ap-northeast-2` for staging functional QA or recreate in `ap-southeast-1` before seeding data.

---

## 3. Phase 4 Findings — Private Persistent Disk & 5 TB Capacity Calculation

### Storage Compliance Verification
- `OFFLINE_VIDEO_STORAGE_PROVIDER=persistent_disk`: third-party cloud storage (`cloudflare_r2`, `supabase_storage`, `aws_s3`, `firebase_storage`) is explicitly rejected (`410 CLOUD_STORAGE_DISABLED`).
- `OfflineStorageService` enforces strict isolation between `OFFLINE_VIDEO_STORAGE_DIR` and `RESOURCES_UPLOAD_DIR` (`500 STORAGE_ISOLATION_VIOLATION` if identical or nested).
- URL-imported files use opaque UUID keys (`<lessonId>/<uuid>_<quality>.mp4`), preventing filename injection or path traversal, and remove temp job directories before marking import jobs terminal.

### Capacity Calculation (5 TB Library + 20% Operational Headroom)
- **Target Video Library:** `5.0 TB` (`5,000 GB` / `5,120 GiB`)
- **20% Operational Headroom** (in-flight `tmp_jobs/` buffers, `worker_tmp/`, `resources/` PDFs, filesystem reserve): `5.0 TB × 0.20 = 1.0 TB` (`1,024 GiB`)
- **Recommended Minimum Total Disk Capacity:** **`6.0 TB`** (`6,000 GB` / `6,144 GiB`)

### Can Current Staging Configuration Support This?
- **No — `FAIL` for 5 TB / 6 TB scale:**
  - The staging plan (`~$9.50/mo`) provisions a **`10 GB` Render Persistent Disk** (`$0.25/GB/mo`), suitable only for staging QA (~`4–5 GB` sample MP4s + `2 GB` temp workspace + PDFs).
  - Scaling a Render Persistent Disk to `6,000 GB` would cost `~$1,500/month` for storage alone (`6,000 × $0.25`), attaches a single disk to a single non-horizontally-scalable instance, and exceeds practical single-node Starter limits (`0.5 vCPU / 512 MB RAM / 100 GB bandwidth`). Multi-TB production storage under the zero-cloud-object-storage rule requires dedicated VPS/bare-metal NVMe storage or multi-volume NFS/block storage behind kernel `sendfile` (see [FACEBOOK_LMS_IMPORT_SCALABILITY_PLAN.md](file:///d:/Downloads/Android%20apk%20file/docs/FACEBOOK_LMS_IMPORT_SCALABILITY_PLAN.md)).

---

## 4. Phase 5 Findings — Supabase Migration 011 & Rollback Audit

- **Migration File:** [supabase/migrations/011_video_import_jobs.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/011_video_import_jobs.sql)
  - Creates `public.video_import_jobs` referencing `public.lessons(id)` (`ON DELETE CASCADE`), `public.admin_users(id)` (`ON DELETE SET NULL`), and `public.lesson_video_assets(id)` (`ON DELETE SET NULL`), reusing `public.set_updated_at()`.
  - Enforces status enum CHECK, `progress_percent` CHECK (`0..100`), SHA-256 regex CHECK, indexes on `(lesson_id, status, created_at DESC)` and `(status, created_at DESC)`, and partial unique index `uq_video_import_jobs_active_lesson_url`.
  - Enables RLS and revokes all permissions from `anon` and `authenticated` (`service_role` backend access only).
  - Non-conflicting with migrations `001`–`010` (verified on `PGlite` PostgreSQL WASM).
- **Rollback File:** [supabase/migrations/rollbacks/011_video_import_jobs.rollback.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/011_video_import_jobs.rollback.sql) — Cleanly drops trigger, indexes, and table without disturbing `lessons` or `lesson_video_assets`.
- **Operator Execution Procedure (Staging ONLY — Run ONLY After Verifying Staging Project Ref != `hxllgasepsxrpsonljct`):**
  ```powershell
  # 1. Verify target URL is class10-lms-staging (NOT hxllgasepsxrpsonljct), migrations 001..010 already applied
  # 2. Apply via psql using staging direct Postgres URI set only in current shell session:
  $env:STAGING_DATABASE_URL = "<user-entered-staging-postgres-uri-never-committed>"
  psql "$env:STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f "supabase/migrations/011_video_import_jobs.sql"
  # 3. Verify RLS & table creation:
  psql "$env:STAGING_DATABASE_URL" -c "\d public.video_import_jobs" -c "SELECT relrowsecurity FROM pg_class WHERE relname='video_import_jobs';"
  ```
  - *(Note: Rollback test using `011_video_import_jobs.rollback.sql` should run before staging QA data is seeded.)*

---

## 5. Phase 6 & 7 Findings — Admin Portal, Student App & Android Vault Readiness

- **Admin Portal ([VideoImportPage.jsx](file:///d:/Downloads/Android%20apk%20file/admin-portal/src/pages/VideoImportPage.jsx)):**
  - Protected behind `<Protected>`, `videos:manage` permission, backend JWT + RBAC + subject scope.
  - Exposes Subject/Chapter/Lesson dropdowns, Source Type, Quality, Facebook URL validation, 8-stage progress bar, Retry, Cancel, Registered Assets list, and Recent Import Jobs table. Zero worker secrets or internal worker URLs in Admin bundle (`admin-portal/dist`).
  - **Minor UX/Config Gaps (Non-Blocking for Functional QA):**
    1. No inline one-click `"Replace & Re-import"` confirmation button inside the `409 Conflict` alert (admin manually toggles checkbox).
    2. Recent Import Jobs table shows `sourceUrl`, quality, stage, metadata, and status, but does not resolve `j.lessonId` back to lesson title.
    3. Polling `/video-imports/:jobId` every `800 ms` consumes `75 req/min` of the `120 req/min` `generalLimiter` per admin IP; opening multiple concurrent tabs could trigger `429 RATE_LIMIT_EXCEEDED`.
    4. No `admin-portal/.env.example` template file exists yet.
- **Student Flow & Android App:**
  - Existing flow untouched: `Lesson -> Download -> Downloading -> Watch Now`, subscription & payment transaction check, device limit (`MAX_DEVICES_PER_STUDENT=1`), short-lived HMAC manifest + HTTP `206` byte-range chunk stream, `AuthenticatedChunkedCipher` (64 KB AES-256-GCM chunks + AAD), Android Keystore master key, `EncryptedSharedPreferences`, `noBackupFilesDir/offline_lessons/`, `.nomedia`, `allowBackup=false`, `LmsMedia3PlayerActivity` (`FLAG_SECURE` + screen-recording protection + offline lease + clock rollback guard).
  - Zero Facebook source URLs, worker URLs, `storage_key`s, or server disk paths leaked to student APIs or Android JS layer.

---

## 6. Estimated Infrastructure Requirements & Next-Phase Prerequisites

| Resource | Recommended Staging Target | Estimated Cost | Purpose |
| :--- | :--- | :---: | :--- |
| Supabase (`class10-lms-staging`) | Free Tier (`ap-southeast-1` preferred; `ap-northeast-2` functional w/ higher latency) | `$0.00/mo` | Isolated DB (`001`–`011`) + GoTrue Auth + staging `admin_users` seed |
| Render Backend + Frenzine Sidecar **OR** Private Worker | Option A (Single Docker Web Service Starter w/ Node+Python+FFmpeg) **OR** Option B (Node Web Service + Python Private Service) | `~$7.00/mo` (Option A) or `~$14.00/mo` (Option B, 2 Starter services) | Authenticated internal worker access + FFmpeg/FFprobe availability |
| Render Persistent Disk | `10 GB` SSD at `/var/data/class10lms` (staging QA only; `6.0 TB` needed for 5 TB+20% scenario) | `~$2.50/mo` (staging `10 GB`) | Holds `offline_videos/`, `tmp_jobs/`, `worker_tmp/`, `resources/` |
| Admin Portal Static Site | Render Static Site (`admin-portal/dist`) | `$0.00/mo` | Hosted blue-themed Admin UI (`VITE_API_BASE_URL` = staging API) |
| Razorpay Sandbox | Test Mode (`RAZORPAY_MODE=test`, `rzp_test_*`) | `$0.00/mo` | Staging payment & subscription checkout QA |

### Ordered Prerequisites Before Phase 15 Execution
1. **Verify/Confirm Staging Cloud Targets:** User confirms exact `class10-lms-staging` Supabase project ref + region decision (`ap-northeast-2` vs recreate in `ap-southeast-1`) and staging Render architecture choice (Single Docker Sidecar vs Separate Private Worker Service).
2. **Approve & Remediate Pre-Deploy Worker Gaps:** Add Gunicorn production config / `worker_manager.prune_stale()` hook / option to disable unauthenticated public Frenzine UI endpoints in worker mode / `worker_tmp` persistent mount path / `ffprobe` container binary (`Dockerfile`).
3. **Commit & Push to `staging` ONLY** (upon explicit approval), keeping `main` untouched.
4. **Provision Staging Resources, Apply Migrations `001`–`011`, Seed Staging `admin_users`, Inject Env Vars, Build Staging APK, and Execute `PHASE_14_STAGING_TEST_PLAN.md`.

### Rollback Procedure (If Staging Deploy Fails)
1. Stop/rollback Render service deploy to previous commit `825681c76ecea20d1a142a564ec1a08db789f4af` and remove `FRENZINE_WORKER_*` env vars (backend continues serving all existing lessons/manual MP4 uploads gracefully).
2. On staging Supabase ONLY (after verifying staging project ref), execute `supabase/migrations/rollbacks/011_video_import_jobs.rollback.sql`.
3. Clean temporary files from `/var/data/class10lms/tmp_jobs/` and `/var/data/class10lms/worker_tmp/` without touching `offline_videos/` or `resources/`.
