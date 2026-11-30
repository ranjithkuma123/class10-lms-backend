# PHASE 15.2 — PRE-DEPLOYMENT APPROVAL CHECKLIST (GATE BEFORE PHASE 15.3)

**Current State:** All local staging infrastructure preparation, Dockerfiles, Render Blueprint specification, env compatibility fixes, storage calculations, and verification tests are **COMPLETE on local branch `staging` (`825681c76ecea20d1a142a564ec1a08db789f4af`)**.  
**Strict Execution Confirmation:** **ZERO** commits pushed, **ZERO** remote migrations applied, **ZERO** Render services or DNS records created, **ZERO** secrets written to repo, **ZERO** production changes (`main`, `hxllgasepsxrpsonljct`, `srv-dc41v1vf3r2c73a29agg`).

---

## 1. Phase 15.2 Artifact & File Readiness Status

| Deliverable / Config Artifact | Status | Summary |
| :--- | :---: | :--- |
| [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml) | **PASS** | Declarative staging Blueprint (`autoDeployTrigger: off`, `region: singapore`, `branch: staging`, `ycaouelfbmxxooaoytxt`, `sync: false` for all secrets). |
| [backend/Dockerfile](file:///d:/Downloads/Android%20apk%20file/backend/Dockerfile) + [backend/.dockerignore](file:///d:/Downloads/Android%20apk%20file/backend/.dockerignore) | **PASS (Static)** | `node:22.14.0-bookworm-slim` + `ffmpeg`/`ffprobe`, non-root `USER node`, `/health` check; Docker daemon build **`NOT TESTED`** locally. |
| [frenzine downly/Dockerfile](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/Dockerfile) + [app.py](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/app.py) | **PASS** | Supports `FRENZINE_DATA_DIR`, `PORT` fallback, `FRENZINE_DISABLE_PUBLIC_UI=true`, `--workers 1`, non-root `USER frenzine`; Docker build **`NOT TESTED`** locally. |
| [backend/src/config/env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js) & [videoImportService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/videoImportService.js) | **PASS** | Added `CORS_ALLOWED_ORIGINS` alias support + hardened `streamJobFileToPath()` with `node:http`/`node:https` stream piping (fixed Node 22 `undici` backpressure `assert(!this.paused)` crash). |
| [PHASE_15_2_INFRASTRUCTURE_ARCHITECTURE.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_2_INFRASTRUCTURE_ARCHITECTURE.md) | **PASS** | Compares Option 1 (`pserv` + Backend Docker, `~$16.50/mo`) vs Option 2 (Co-located Docker, `~$9.50/mo`) with verified Render single-disk attachment constraint. |
| [PHASE_15_2_RENDER_CONFIGURATION.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_2_RENDER_CONFIGURATION.md) | **PASS** | Service types, Singapore region, `autoDeployTrigger: off`, health checks, persistent disk `/var/data/class10lms`. |
| [PHASE_15_2_DOCKER_VALIDATION_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_2_DOCKER_VALIDATION_REPORT.md) | **PASS** | Static container review (`PASS`) + explicit `NOT TESTED` classification for Docker daemon build + exact Windows/Linux Docker commands. |
| [PHASE_15_2_STORAGE_CAPACITY_PLAN.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_2_STORAGE_CAPACITY_PLAN.md) | **PASS** | Storage isolation + exact `10` / `50` / `100` QA video sizing analysis against `10 GB` SSD `80%` ceiling. |
| [PHASE_15_2_ENVIRONMENT_VARIABLE_MATRIX.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_2_ENVIRONMENT_VARIABLE_MATRIX.md) | **PASS** | Placeholder-only env inventory across Backend, Frenzine Worker, Admin Portal, and Android QA APK (`CLASS10_ANNUAL_799`, `RAZORPAY_MODE=test`). |
| [PHASE_15_2_SECURITY_AND_NETWORK_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_2_SECURITY_AND_NETWORK_REPORT.md) | **PASS** | Private VPC/loopback isolation, RLS, SSRF protection, HMAC worker auth, and non-root container hygiene. |
| [PHASE_15_2_STAGING_SMOKE_TEST_PLAN.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_2_STAGING_SMOKE_TEST_PLAN.md) | **PASS** | 20 executable Phase 15.3 verification checks (`S01`–`S20`) covering backend, worker, DB, Admin UI, Razorpay Sandbox, and physical Android playback. |

---

## 2. Explicit User Decisions & Approvals Required Before Phase 15.3

- [ ] **1. Approve Topology & Monthly Cost Choice:**
  - **Option 1 (Recommended — Production-Mirror Isolated Worker):** `class10-lms-staging-api` (`$7` Starter) + `10 GB` Persistent Disk (`$2.50`) + `class10-lms-frenzine-staging` Private Service (`$7`) + Static Admin Portal (`$0`) + Supabase Free (`$0`) = **`~$16.50/month`** (exceeds prior `$9.50/mo` estimate by `$7.00/mo`, eliminates OOM/CPU contention and requires zero container process supervisor).
  - **Option 2 (Budget-Strict — Single Co-Located Container):** Single Docker Starter (`$7`) running Supervisor + Node + Gunicorn loopback (`127.0.0.1:5000`) + `10 GB` Disk (`$2.50`) = **`~$9.50/month`** *(requires adding a combined root supervisor `Dockerfile` in Phase 15.3 and strictly capping `FRENZINE_MAX_CONCURRENT_JOBS=1`)*.
- [ ] **2. Approve Git Commit & Push to `staging` Only (`main` Untouched):**
  - Stage and push Phase 13–15.2 changes (`backend/`, `frenzine downly/`, `admin-portal/`, `frontend/`, `supabase/migrations/011_*`, `.gitignore`, `render.staging.yaml`, and docs) to `origin/staging`.
- [ ] **3. Approve Remote Database Migration on `class10-lms-staging` (`ycaouelfbmxxooaoytxt` ONLY):**
  - Verify `001`–`010` on `ycaouelfbmxxooaoytxt`, apply `011_video_import_jobs.sql`, and seed one initial staging `super_admin` user.
- [ ] **4. Authorize Render Resource Creation & Secret Injection (Operator Action / Phase 15.3):**
  - Generate fresh 64-char hex staging secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DEVICE_HASH_SECRET`, `FRENZINE_INTERNAL_SECRET`) via `openssl rand -hex 32`.
  - Paste staging `ycaouelfbmxxooaoytxt` keys and `rzp_test_*` Razorpay Sandbox keys directly inside Render Dashboard (never commit to Git).
- [ ] **5. Authorize DNS Record & TLS Setup:**
  - Point `CNAME staging-api` -> Render-assigned hostname for `class10-lms-staging-api`; verify `api.class10lms.in` remains untouched.
- [ ] **6. Execute Docker Verification Build & 20-Point Staging Smoke Plan (`S01`–`S20`):**
  - Validate container builds cleanly on Docker/Render and complete physical Android QA APK verification.
