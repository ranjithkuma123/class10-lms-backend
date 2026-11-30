# PHASE 15.2 — HOSTED STAGING SMOKE & E2E TEST PLAN

**Execution Policy:** **PREPARED ONLY — DO NOT EXECUTE UNTIL PHASE 15.3 PROVISIONING IS APPROVED AND COMPLETED.**  
**Target Domain:** `https://staging-api.class10lms.in` (paired with `class10-lms-staging` `ycaouelfbmxxooaoytxt` & Render `class10-lms-frenzine-staging` Private Service).  
**Production Boundary:** Zero requests against `api.class10lms.in`, `srv-dc41v1vf3r2c73a29agg`, or `hxllgasepsxrpsonljct`.

---

## 1. Local Baseline Verified in Phase 15.2 (Pre-Deployment)

| Component | Command | Result | Status |
| :--- | :--- | :--- | :---: |
| **Frenzine Python Worker** | `python -m unittest tests\test_worker.py -v` | `7/7` tests passed (`2.404s`) incl. `FRENZINE_DATA_DIR` & `PORT` fallback (`test_07`) | **PASS (Local)** |
| **LMS Backend API** | `npm run lint:syntax && npx vitest run --fileParallelism=false` | `15/15` files, **`45/45` tests passed** (`85.31s`), zero unhandled errors; includes live Facebook import (`https://fb.watch/LaaiZTzoVs/` -> `1080x1920`, `2,382,750` bytes), `CORS_ALLOWED_ORIGINS` (`phase8_staging_remediation`), and PGlite `001..011` migrations | **PASS (Local)** |
| **Student Frontend + UI Suite** | `npx vitest run --fileParallelism=false` + standalone `phase13_admin_video_import_ui.test.jsx` | `34/35` passed in full run (`phase13_admin_video_import_ui.test.jsx` hit cold 5000ms timeout under jsdom startup load at `5639ms`); passed `2/2` (`1589ms`) standalone | **PASS (With Cold Timeout Caveat)** |
| **Admin Portal Build** | `cd admin-portal && npm run build` | Clean Vite production bundle (`dist/index.html` + `index-DaNulKxy.js` `352.68 kB`, `17.05s`) | **PASS (Local)** |
| **Docker Build / Runtime** | *Deferred to Docker host / Render* | `docker` CLI not installed on Windows workstation | **`NOT TESTED`** |

---

## 2. Phase 15.3 Hosted Staging Execution Sequence (20 Smoke & E2E Checks)

Run strictly in order after Render deployment, Supabase migrations `001`–`011` on `ycaouelfbmxxooaoytxt`, and DNS/TLS provisioning:

| # | Check Name | Action / Verification Command | Expected Hosted Result |
| :-: | :--- | :--- | :--- |
| **S01** | **DNS & TLS Handshake** | `Resolve-DnsName staging-api.class10lms.in` & `curl.exe -sfI https://staging-api.class10lms.in/health` | Valid `CNAME` to staging Render host; TLS 1.2/1.3 Let's Encrypt certificate valid; `api.class10lms.in` unchanged. |
| **S02** | **Backend Public Health** | `GET https://staging-api.class10lms.in/health` & `/api/v1/health` | `HTTP 200`, `{"success":true,"status":"ok","service":"class10-lms-backend"}`. |
| **S03** | **CORS Origin Gate** | `OPTIONS` preflight from `<staging-admin-origin>` & `https://app.class10lms.in` vs `https://evil.example.com` | Approved origins receive `Access-Control-Allow-Origin` + `X-Content-SHA256` exposed; unknown origin receives `HTTP 403`. |
| **S04** | **Worker Public Isolation** | Attempt public DNS/HTTP lookup for `class10-lms-frenzine-staging`; check `FRENZINE_DISABLE_PUBLIC_UI=true` internally | Zero public hostname/URL exists (`pserv`); `/`, `/api/info`, `/api/download` return `404`; `/api/internal/health` without token returns `401`. |
| **S05** | **Supabase Migrations & RLS** | Inspect `ycaouelfbmxxooaoytxt` schema (`001`–`011`) + query `public.video_import_jobs` using `anon` key vs `service_role` | All 11 migrations present; `anon` & `authenticated` get `permission denied` (`RLS` enforced). |
| **S06** | **Initial Admin Login** | Seed staging `super_admin` in `public.admin_users`, then log into staging Admin Portal (`VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1/admin`) | `HTTP 200` Admin JWT; Dashboard & `Import Video from URL` load cleanly. |
| **S07** | **RBAC & Auth Boundary** | Call `POST /api/v1/admin/video-imports` with Student JWT and with non-privileged `teacher` admin JWT | Student JWT -> `HTTP 401`; `teacher` lacking `videos:manage` -> `HTTP 403 ADMIN_PERMISSION_DENIED`. |
| **S08** | **SSRF & Domain Guard** | Submit `http://127.0.0.1/x.mp4`, `http://169.254.169.254/latest`, and `https://evil.com/clip.mp4` | Rejected with `HTTP 400` (`SSRF_BLOCKED` / `DOMAIN_NOT_ALLOWED`). |
| **S09** | **Live Facebook URL Import** | Admin submits `lessonId` + `https://fb.watch/LaaiZTzoVs/` via Admin Portal | `HTTP 202`, progresses `extracting` -> `downloading` -> `validating` -> `ready`; `lesson_video_assets` created (`storage_provider=persistent_disk`, `1080x1920`, SHA-256). |
| **S10** | **Private Disk & URL Probe** | Inside Render backend shell: `ls -lh /var/data/class10lms/offline_videos/<lessonId>/` and `ls /var/data/class10lms/tmp_jobs/`; request direct file URL over HTTPS | Verified MP4 on `/var/data/class10lms/offline_videos/`; `tmp_jobs/` & `resources/` clean; unauthenticated URL returns `HTTP 404`. |
| **S11** | **Duplicate & Conflict Guards** | Re-submit `https://fb.watch/LaaiZTzoVs/` (`replaceExisting=false`), then submit different FB URL (`replaceExisting=false`) | Same URL returns `HTTP 200 alreadyRegistered: true` (zero duplicate assets); different URL returns `HTTP 409 ASSET_ALREADY_REGISTERED`. |
| **S12** | **Cancel & Retry Flows** | Submit long Facebook URL -> click Cancel -> verify temp cleanup; induce transient failure -> click Retry | Cancel returns `HTTP 200 cancelled: true` and wipes temp dirs; Retry increments `retryCount` and finishes cleanly. |
| **S13** | **Razorpay Sandbox Checkout** | Student registers & pays `CLASS10_ANNUAL_799` using Razorpay Test Mode (`rzp_test_*`) | Order created (`RAZORPAY_MODE=test`), HMAC verified, subscription activated in `ycaouelfbmxxooaoytxt`. |
| **S14** | **Unpaid Student Rejection** | Unpaid/expired student calls `POST /api/v1/lessons/:lessonId/download` | `HTTP 403 SUBSCRIPTION_REQUIRED`; zero stream URLs or manifests leaked. |
| **S15** | **Paid Student Encrypted Download** | Staging Android QA APK (`VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1`) downloads imported lesson | `201` -> `200` manifest -> `206` Range chunks; zero Facebook/Frenzine URLs or filesystem paths in responses; UI switches to `Watch Now`. |
| **S16** | **Device Vault & External Player** | Inspect Android app files (`noBackupFilesDir/offline_lessons/` & `.nomedia`); try opening `.enc` in VLC/MX Player & take screenshot | Encrypted `.enc` unreadable outside Media3 `EncryptedOfflineDataSource`; Media Gallery hides folder; `FLAG_SECURE` blocks capture + shows student watermark. |
| **S17** | **Airplane Mode & App Restart** | Kill app completely, turn on Airplane Mode, reopen APK -> My Downloads -> play & seek | Offline decryption & seeking play smoothly with zero network connectivity. |
| **S18** | **Restart Recovery** | Restart `class10-lms-frenzine-staging` mid-job -> verify `WORKER_RESTARTED_OR_LOST`; restart `class10-lms-staging-api` -> verify `reconcileStaleActiveJobs()` (`INTERRUPTED_BY_RESTART`) & persistent MP4 survival | Committed `/var/data/class10lms/offline_videos/` files remain intact; orphaned jobs transition cleanly to `failed` and accept Retry. |
| **S19** | **Disk Capacity & Snapshot** | Run `df -h /var/data/class10lms` before & after 3 imports; verify Render Disk telemetry API (`diskFreePercent > 20`) & automated snapshot enabled | Temp dirs stay `0` bytes post-job; disk stays well under `80%` threshold. |
| **S20** | **Prod Non-Touch Confirmation** | Verify Render service `srv-dc41v1vf3r2c73a29agg` & Supabase `hxllgasepsxrpsonljct` last deploy timestamps & DNS `api.class10lms.in` | Zero changes or unexpected deployments on production systems. |
