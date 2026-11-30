# PHASE 15.1 — DEPLOYMENT CONFIGURATION & HOSTING ARCHITECTURE

**Hostname:** `staging-api.class10lms.in` *(Currently unconfigured in DNS — verified via `Resolve-DnsName` returning empty; do not alter production `api.class10lms.in`)*

---

## 1. End-to-End Staging Architecture

```text
Android Student QA APK (VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1)
  |  HTTPS (TLS 1.2+, cleartext=false)
  v
Render Web Service: class10-lms-staging-api (https://staging-api.class10lms.in)
  |-- Branch: staging | Region: Singapore | Plan: Starter (~$7/mo)
  |-- Private Persistent SSD (/var/data/class10lms — 10 GB, ~$2.50/mo)
  |     +-- /offline_videos  (Master MP4 assets under opaque <lessonId>/<uuid>_<q>.mp4)
  |     +-- /tmp_jobs        (Node temp download/ffprobe scratch)
  |     +-- /resources       (Admin PDF uploads — strictly isolated)
  |     +-- /worker_tmp      (Frenzine temp mux scratch)
  |-- HTTPS -> Supabase class10-lms-staging (ycaouelfbmxxooaoytxt, ap-northeast-2)
  |-- Loopback HTTP (127.0.0.1:5000 + X-Worker-Token) -> Frenzine Worker (Gunicorn 1w x 4t)
  ^
  | HTTPS + CORS Allowlist + Admin JWT + RBAC (videos:manage)
Admin Portal Staging Static Site (VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1/admin)
```

---

## 2. Worker Hosting Decision: Co-Located Docker Container vs Separate Render Private Service

| Criteria | **Recommended for Staging: Option A (Co-Located Docker Container)** | Option B (Separate Render Private Service) |
| :--- | :--- | :--- |
| **Network Isolation** | Frenzine binds strictly `127.0.0.1:5000` inside container; unreachable from internet or other tenants. | Uses `FRENZINE_HOST=0.0.0.0` inside Render Private VPC only (`http://class10-lms-frenzine-worker:5000`). |
| **Monthly Cost** | Fits inside existing approved **`~$9.50/mo`** (`$7` Starter + `$2.50` 10 GB SSD). | Requires extra paid Render Private Service (`+$7.00/mo` -> `~$16.50/mo`). |
| **FFmpeg & Storage Sharing** | Single Debian Docker image gives **both** Node (`ffprobeProcessor`) and Python (`yt-dlp`+`ffmpeg`) `/usr/bin/ffmpeg` & shared SSD. | Node Starter Web Service would still need a Docker runtime if Node `FfmpegProcessor` runs `ffprobe`. |
| **Resource Limits** | `512 MB` RAM shared -> set `FRENZINE_MAX_CONCURRENT_JOBS=1` and `FRENZINE_MAX_IMPORT_MB=256`. | `512 MB` dedicated to Python worker; still requires paid upgrade for heavy concurrency. |

**Recommendation:** Use **Option A (Co-Located Single Render Docker Starter Service)** for Phase 15 staging (`1` concurrent job, pre-bounded staging test videos), keeping worker on `127.0.0.1:5000` within the `~$9.50/mo` budget, and move to Option B when scaling concurrent ingestions beyond staging QA.

---

## 3. Environment Ownership & Placement Matrix (Placeholders Only)

| Component | Owned Variables |
| :--- | :--- |
| **LMS Backend (`Render`)** | `NODE_ENV=production`, `PORT=10000`, `TRUST_PROXY=1`, `PUBLIC_API_BASE_URL=https://staging-api.class10lms.in`, `ALLOWED_ORIGINS`, `SUPABASE_URL=https://ycaouelfbmxxooaoytxt.supabase.co`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` *(server-only)*, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DEVICE_HASH_SECRET`, `SUBSCRIPTION_PLAN_CODE=CLASS10_ANNUAL_799`, `RAZORPAY_MODE=test`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `OFFLINE_VIDEO_STORAGE_PROVIDER=persistent_disk`, `VIDEO_STORAGE_ROOT=/var/data/class10lms`, `FRENZINE_BASE_URL=http://127.0.0.1:5000`, `FRENZINE_INTERNAL_SECRET` *(server-only)*, `FRENZINE_ALLOWED_DOMAINS=facebook.com,fb.watch,fb.com`, `FRENZINE_MAX_CONCURRENT_JOBS=1` |
| **Frenzine Worker** | `FRENZINE_DISABLE_PUBLIC_UI=true`, `FRENZINE_HOST=127.0.0.1`, `FRENZINE_PORT=5000`, `FRENZINE_INTERNAL_SECRET`, `FRENZINE_WORKER_TEMP_DIR=/var/data/class10lms/worker_tmp`, `FRENZINE_ALLOWED_DOMAINS`, `FRENZINE_MAX_IMPORT_MB=256`, `FRENZINE_MAX_DURATION_SECONDS=7200`, `FRENZINE_JOB_TIMEOUT_SECONDS=600`, `FRENZINE_MAX_CONCURRENT_JOBS=1` |
| **Admin Portal (`Render Static`)** | `VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1/admin` *(public URL only; zero secrets)* |
| **Student Android App (Build)** | `VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1` *(public URL only; zero secrets)* |

---

## 4. Health Checks, Lifecycle Recovery, Logs & Backups

- **Health Checks:** Render checks Backend `GET /health` (`200`); Container/Supervisor checks Worker `GET /healthz` (`200`), and Backend validates Worker readiness via authenticated `GET /api/internal/health`.
- **Restart Recovery & Reconciliation:** Active import jobs live in RAM (`VideoImportService.queue` / `AdminImportWorkerManager.jobs`). On backend restart (`NODE_ENV !== 'test'`), `reconcileStaleActiveJobs()` marks orphaned in-progress DB rows `failed` (`INTERRUPTED_BY_RESTART`); on worker restart, polling returns `WORKER_RESTARTED_OR_LOST` -> admin retries cleanly without duplicate assets.
- **Persistent Disk Rules:** Staging `10 GB` SSD is strictly for a small QA dataset (`<= 4–5 GB` videos + scratch reserve). Do **not** upload a `5 TB` production catalog (`6.0 TB` required with 20% headroom) onto the `10 GB` staging volume. Enable Render Persistent Disk automated snapshots before QA data loading.
- **DNS Configuration:** `staging-api.class10lms.in` is documented in `docs/PHASE_9_0_DOMAIN_DNS_CHECKLIST.md`; CNAME must point ONLY to the Render staging hostname assigned during Phase 15.2.
