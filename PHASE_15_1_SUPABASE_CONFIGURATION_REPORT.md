# PHASE 15.1 — SUPABASE STAGING CONFIGURATION REPORT

**Target Staging Project:** `class10-lms-staging`  
**Project Reference:** `ycaouelfbmxxooaoytxt` (`https://ycaouelfbmxxooaoytxt.supabase.co`)  
**Region:** `ap-northeast-2` (Seoul, South Korea) — *(confirmed; adds ~60–90 ms RTT vs Render Singapore, functionally compatible for staging QA)*  
**Production Reference (Strictly Isolated — NEVER Target):** `hxllgasepsxrpsonljct`

---

## 1. Codebase & Configuration Isolation Audit

| Surface | Status | Details |
| :--- | :---: | :--- |
| **Backend Supabase Client ([supabase.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/supabase.js))** | **PASS** | Reads `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` exclusively from validated `loadEnv()`. Zero hardcoded project refs or keys. |
| **Staging Env Template ([backend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example))** | **PASS** | Configured explicitly for `https://ycaouelfbmxxooaoytxt.supabase.co` and `SUBSCRIPTION_PLAN_CODE=CLASS10_ANNUAL_799` with placeholders only. |
| **Admin Portal & Frontend** | **PASS** | Zero Supabase keys or DB strings in [admin-portal/src](file:///d:/Downloads/Android%20apk%20file/admin-portal/src) or [frontend/src](file:///d:/Downloads/Android%20apk%20file/frontend/src); all Supabase access goes through Express backend (`service_role`). |
| **Supabase CLI Config** | **PASS** *(Unlinked locally)* | No `supabase/config.toml` exists in repo — prevents accidental `supabase db push` against an unintended linked project. |
| **Production Reference Scan** | **PASS** | Zero occurrences of `hxllgasepsxrpsonljct` in any source code, SQL migration, or env template. |

---

## 2. Migration `011_video_import_jobs.sql` Readiness Audit

Inspected [011_video_import_jobs.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/011_video_import_jobs.sql) and [011_video_import_jobs.rollback.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/011_video_import_jobs.rollback.sql):

- **Prerequisites & Ordering:** Requires Migrations `001`–`010` applied first (`pgcrypto`, `public.set_updated_at()`, `public.lessons`, `public.admin_users` from `006`, and `public.lesson_video_assets` from `008`). Order is `001` -> `002` -> ... -> `010` -> `011`.
- **Idempotency:** Uses `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `CREATE UNIQUE INDEX IF NOT EXISTS`, and `DROP TRIGGER IF EXISTS ... CREATE TRIGGER`. Non-destructive; safe to re-run.
- **Foreign Keys:**
  - `lesson_id -> public.lessons(id) ON DELETE CASCADE`
  - `requested_by -> public.admin_users(id) ON DELETE SET NULL`
  - `video_asset_id -> public.lesson_video_assets(id) ON DELETE SET NULL`
- **Indexes & Duplicate Prevention:**
  - `idx_video_import_jobs_lesson_status` on `(lesson_id, status, created_at DESC)`
  - `idx_video_import_jobs_status_created` on `(status, created_at DESC)`
  - Partial unique index `uq_video_import_jobs_active_lesson_url` on `(lesson_id, normalized_url) WHERE status IN ('pending', 'queued', 'extracting', 'downloading', 'validating', 'importing')` prevents concurrent duplicate jobs at DB level.
- **RLS & Access Control:**
  - `ALTER TABLE public.video_import_jobs ENABLE ROW LEVEL SECURITY;`
  - `REVOKE ALL ON public.video_import_jobs FROM anon, authenticated;` (zero client policies -> backend `service_role` only; students/anon cannot read `source_url`).
- **Rollback Safety:** `011_video_import_jobs.rollback.sql` uses `DROP TRIGGER IF EXISTS`, `DROP INDEX IF EXISTS`, `DROP TABLE IF EXISTS public.video_import_jobs;` — preserves `lessons` and `lesson_video_assets`.
- **Local PostgreSQL Verification:** Verified full sequential application (`001`..`011`), RLS `anon`/`authenticated` rejection (`permission denied`), rollback, and re-apply on `PGlite`.
- **Note on Initial Admin Account:** Migration `006` seeds `roles` without rows in `public.admin_users`. Phase 15.2 must run one staging-only `super_admin` insert using `hashPassword()` from [adminRbac.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/adminRbac.js).
