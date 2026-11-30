# PHASE 14.1 — STAGING CONFIGURATION & PERSISTENT DISK / SUPABASE READINESS

**Boundaries Observed:** Production (`main`, `hxllgasepsxrpsonljct`, `srv-dc41v1vf3r2c73a29agg`) untouched; remote staging resources not modified or deployed.

---

## 1. Staging Project Identification Status (`STOP / CLARIFICATION REQUIRED BEFORE PHASE 15`)

- **Local Git Branch:** `staging` (`825681c76ecea20d1a142a564ec1a08db789f4af` + uncommitted Phase 13 & Phase 14.1 changes).
- **Supabase Staging (`class10-lms-staging`):** No local `.env` or Supabase CLI/plugin token exists in this workspace to verify the remote project ref (`<staging-ref>`) or confirm whether `class10-lms-staging` sits in Seoul (`ap-northeast-2`) vs Singapore (`ap-southeast-1`). **Operator confirmation required before Phase 15.** (Do not change region automatically; note `ap-northeast-2` adds ~60–90 ms HTTPS RTT vs Render Singapore but works functionally for QA.)
- **Render Staging Service (`staging-api.class10lms.in`):** DNS currently unconfigured (`Resolve-DnsName` empty); awaiting Phase 15 dashboard setup.

---

## 2. Persistent Disk & Capacity Planning

- **Provider Configuration:** `OFFLINE_VIDEO_STORAGE_PROVIDER=persistent_disk` (cloud object storage blocked).
- **Mounted Subdirectories on `/var/data/class10lms` (`10 GB` Render Staging SSD):**
  - `OFFLINE_VIDEO_STORAGE_DIR=/var/data/class10lms/offline_videos` (master lesson MP4s under opaque UUID keys)
  - `OFFLINE_VIDEO_TEMP_DIR=/var/data/class10lms/tmp_jobs` (Node ingestion scratch; cleaned pre-completion/failure)
  - `RESOURCES_UPLOAD_DIR=/var/data/class10lms/resources` (Admin PDFs; isolated by startup check)
  - `FRENZINE_WORKER_TEMP_DIR=/var/data/class10lms/worker_tmp` (Sidecar/worker scratch; pruned every 10m if > 30m old)
- **Live Telemetry:** `GET /api/v1/admin/lessons/:lessonId/offline-assets` now includes `storage.diskTotalBytes`, `storage.diskAvailableBytes`, and `storage.diskFreePercent` safely without exposing filesystem paths.
- **Capacity Guidance:**
  - **Staging (`10 GB` Disk Limitations):** Keep staging QA video library `<= 4–5 GB` total with `FRENZINE_MAX_IMPORT_MB=256`–`512` to preserve scratch headroom for downloads + `ffprobe`/remux artifacts (`>= 20%` free reserve).
  - **5 TB Library Planning Scenario:** `5.0 TB + (5.0 TB × 0.20 headroom) = 6.0 TB` (`6,000 GB`). Render `10 GB` staging disk cannot hold this; multi-TB production storage requires dedicated NVMe/VPS storage volumes.

---

## 3. Supabase Staging Migration (`011`) & Safe `super_admin` Bootstrap

### Exact Staging-Only Migration Verification Procedure (Run ONLY After Confirming `<staging-ref>` != `hxllgasepsxrpsonljct`)
1. Confirm migrations `001` through `010` are already applied cleanly on `class10-lms-staging`.
2. Verify active annual plan in `public.subscription_plans`: `CLASS10_ANNUAL_799` (`is_active = TRUE`, `79900` paise, `365` days), and explicitly set `SUBSCRIPTION_PLAN_CODE=CLASS10_ANNUAL_799` in staging Render backend env (see [backend/.env.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.example)).
3. Apply Migration `011`:
   ```powershell
   $env:STAGING_DATABASE_URL = "<staging-postgres-uri-entered-locally-never-committed>"
   psql "$env:STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f "supabase/migrations/011_video_import_jobs.sql"
   ```
4. Verify table, partial index, and RLS lock:
   ```powershell
   psql "$env:STAGING_DATABASE_URL" -c "\d public.video_import_jobs" -c "SELECT relrowsecurity FROM pg_class WHERE relname='video_import_jobs';"
   ```

### Safe Initial `super_admin` Seeding Procedure (Never Print Passwords/Hashes in Logs)
Because `006_admin_portal_cms.sql` seeds `public.roles` without creating an initial `public.admin_users` row, generate an `scrypt` password hash locally using `hashPassword()` from [adminRbac.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/adminRbac.js) and insert into staging `public.admin_users`:
```powershell
cd backend
node -e "import('./src/services/adminRbac.js').then(m => { const h = m.hashPassword(process.env.INIT_ADMIN_PW); console.log(h); })"
```
Then execute via `psql` parameterized query or Supabase SQL Editor (replacing placeholders privately):
```sql
INSERT INTO public.admin_users (full_name, email, password_hash, role_code, is_active)
VALUES ('Staging Super Admin', '<staging-admin-email>', '<generated-scrypt-hash>', 'super_admin', TRUE)
ON CONFLICT (email) DO NOTHING;
```

---

## 4. Updated Environment Templates
- [backend/.env.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.example): `SUBSCRIPTION_PLAN_CODE=CLASS10_ANNUAL_799` + `FRENZINE_WORKER_URL`, `FRENZINE_WORKER_SECRET`, `FRENZINE_ALLOWED_DOMAINS`, `FRENZINE_MAX_IMPORT_MB`, `FRENZINE_MAX_DURATION_SECONDS`, `FRENZINE_JOB_TIMEOUT_SECONDS`, `FRENZINE_MAX_CONCURRENT_JOBS`.
- [admin-portal/.env.example](file:///d:/Downloads/Android%20apk%20file/admin-portal/.env.example): `VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1/admin` (zero secrets).
