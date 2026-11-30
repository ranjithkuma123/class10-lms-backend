# Database & Supabase Security Report

**Audit Date:** 2026-11-30  
**Component Scope:** `supabase/migrations/001`–`011`, `supabase/migrations/rollbacks/`, `backend/src/config/supabase.js`, `backend/src/repositories/`  
**Protected Production Project (Untouched):** `hxllgasepsxrpsonljct`  
**Staging Ref Observed in Config:** `ycaouelfbmxxooaoytxt` (`render.staging.yaml`)  
**Domain Score:** **58 / 100**  
**Domain Status:** **CONDITIONAL FAIL (Must Fix Parity Drift, 1,000-Row Cap, Device Constraint & Missing Rollbacks)**

---

## 1. Migration Inventory & Rollback Coverage

| Migration | Purpose | Rollback Script Present? | Notable Audit Findings |
|---|---|---|---|
| `001_initial_schema.sql` | Core tables (`profiles`, `student_devices`, `auth_sessions`, `subscription_plans`, `subscriptions`, `payment_transactions`, `subjects`, `chapters`, `lessons`, `lesson_video_sources`, `lesson_progress`, `mcq_questions`, `mcq_attempts`, `playback_audit_logs`) + RLS | **NO** (`BUG-028`) | Missing partial unique index on `student_devices(user_id) WHERE is_active = TRUE` (`BUG-012`); `profiles.email` lacks `UNIQUE` index (`BUG-028`). |
| `002_seed_curriculum.sql` | Initial AP/TS Class 10 subjects/chapters/lessons | **NO** (`BUG-028`) | Legacy seed; verify idempotency before re-running. |
| `003_security_hardening.sql` | Additional indexes & RLS tightening | **NO** (`BUG-028`) | Good RLS baseline. |
| `004_device_enforcement_and_audit.sql` | Device & audit log hardening | **NO** (`BUG-028`) | Still lacks partial unique constraint enforcing single active device. |
| `005_video_provider_sync.sql` | Updates `lesson_video_sources` provider constraint | **NO** (`BUG-028`) | **Drops `drm_widevine`/`drm_fairplay` and omits `persistent_disk`** from provider `CHECK` constraint (`BUG-028`). |
| `006_admin_portal_cms_and_rbac.sql` | Admin users, sessions, audit logs, boards, academic years, topics, study resources, question bank, quizzes, exams, notifications, app config | **NO** (`BUG-028`) | Missing `updated_at` triggers on several tables (`BUG-028`). |
| `007_gamified_video_mcq.sql` | Video checkpoint MCQs & attempts | **NO** (`BUG-028`) | Missing `updated_at` triggers (`BUG-028`). |
| `008_video_security_events.sql` | `security_events` table for screen capture/tamper telemetry | **NO** (`BUG-028`) | Clean schema & RLS. |
| `009_subscription_plans_3tier.sql` | 3-tier plans: ₹200 (30d), ₹500 (180d), ₹799 (365d) | **YES** (`009_rollback.sql`) | Correctly deactivates legacy ₹499 plan; backend `env.js` still defaults to `CLASS10_ANNUAL_499` (`BUG-028`). |
| `010_offline_video_downloads.sql` | `lesson_offline_assets`, `student_offline_downloads`, `offline_download_events` | **YES** (`010_rollback.sql`) | Missing `updated_at` triggers (`BUG-028`). |
| `011_video_import_jobs.sql` | `video_import_jobs` for Frenzine Downly worker pipeline | **YES** (`011_rollback.sql`) | Well-structured job states & admin-only RLS. |

---

## 2. Supabase Security & RLS Evaluation

**Strengths Verified:**
- **Row Level Security (RLS) Enabled:** Confirmed RLS is enabled across student, payment, admin, offline download, security event, and video import tables.
- **Admin & Sensitive Table Isolation:** `admin_users`, `admin_sessions`, `admin_audit_logs`, `video_import_jobs`, and `payment_transactions` do NOT grant direct `anon` or student write access; mutations flow through the Express backend using `SUPABASE_SERVICE_ROLE_KEY`.
- **Service Role Key Isolation:** Confirmed `SUPABASE_SERVICE_ROLE_KEY` is never referenced in `frontend/` or `admin-portal/`; only backend uses it.
- **Zero Hardcoded Production Credentials:** Static scan confirmed production Supabase ref `hxllgasepsxrpsonljct` and live JWTs (`eyJhbGci...`) do NOT appear anywhere in repository source code.

---

## 3. Critical & High Database / Repository Defects

### `BUG-030` [P1 — High] InMemory vs Supabase Store Parity Drift & Silent 1,000-Row PostgREST Truncation
- **Location:** `backend/src/repositories/adminStoreExtension.js:745-1069`
- **Evidence:**
  1. **Silent 1,000-Row Truncation:** `listAllProfiles`, `listAllSubscriptions`, `listAllPayments`, `listAllProgress`, `listAllMcqAttempts`, `listAllLessons`, `listAllChapters`, `listStudyResources`, `listQuestions`, `listQuizzes`, `listExams`, `listQuizAttempts`, `listExamAttempts`, and `listNotificationRecipients` execute unbounded `.select('*')` without `.range()` pagination. Supabase PostgREST enforces a default `max_rows = 1000` ceiling—silently dropping rows beyond 1,000 with **no error thrown**.
  2. **Silent Filter Drift (Production vs Tests):**
     - `listAdminAuditLogs` (`line 745`) ignores `action` and `entityType` filters in Supabase mode (honored in `InMemoryDataStore:301`).
     - `listStudyResources` (`line 954`) ignores `board`, `topicId`, and `resourceType` filters in Supabase mode (honored in `InMemoryDataStore:461`).
     - `listQuestions` (`line 981`) ignores `board`, `topicId`, `lessonId`, and `search` filters in Supabase mode (honored in `InMemoryDataStore:499`).
     - `listQuizzes` (`line 1014`) and `listExams` (`line 1062`) ignore `board` filter in Supabase mode (honored in `InMemoryDataStore:543, 583`).
     - `scheduled` publish timestamps (`status = 'scheduled'` and `scheduled_publish_at <= now()`) are evaluated in `InMemoryDataStore:96` (`isPublishedRecord`), whereas Supabase queries strictly filter `.eq('status', 'published')`, meaning scheduled content never auto-publishes in production.
- **Impact:** Production students see cross-board content (AP students seeing TS exams/resources and vice versa), scheduled releases stay invisible forever, admin searches/audit filters silently fail, and platform analytics/lists corrupt once any table exceeds 1,000 rows.
- **Remediation:** Fix all Supabase query builders in `attachSupabaseAdminMethods` to enforce exact filter parity, add server-side pagination/RPC aggregations, and add a staging PostgreSQL integration test suite that runs against real Supabase/Postgres rather than only `InMemoryDataStore`.

### `BUG-012` (Database Constraint) [P1 — High] Missing Partial Unique Index for `MAX_DEVICES_PER_STUDENT=1`
- **Location:** `supabase/migrations/001_initial_schema.sql:78-94`
- **Evidence:** `student_devices` has no partial unique constraint preventing two concurrent rows with `is_active = TRUE` for the same `user_id`.
- **Remediation:** Add migration `012_constraints_and_atomicity.sql` with:
  ```sql
  CREATE UNIQUE INDEX IF NOT EXISTS uq_student_devices_single_active
    ON public.student_devices (user_id)
    WHERE is_active = TRUE;
  ```

### `BUG-004` (Database Atomicity) [P0 — Critical] Missing Transactional Payment Activation & Webhook Deduplication Table
- **Location:** `backend/src/services/paymentService.js:356-452, 665-788`, `001_initial_schema.sql`
- **Evidence:** Because Supabase JS PostgREST executes individual HTTP statements outside a SQL transaction, updating `payment_transactions` and activating `subscriptions` occur in separate network round trips. Additionally, `payment_transactions.webhook_event_id` stores only one event ID per order instead of tracking every processed Razorpay `x-razorpay-event-id` (`payment.captured`, `payment.failed`, `refund.created`).
- **Remediation:** Create a `processed_webhook_events(event_id TEXT PRIMARY KEY, event_type TEXT, received_at TIMESTAMPTZ)` table and an atomic PostgreSQL RPC function `activate_subscription_from_payment(...)` executed inside a single database transaction.

### `BUG-028` (Database Hygiene) [P1 — High] Schema Drift, Missing Rollbacks & Missing Indexes/Triggers
- `005_video_provider_sync.sql:24`: `lesson_video_sources.provider` `CHECK` constraint omits `'persistent_disk'` (while code/migrations reference private disk storage) and drops earlier DRM enum values.
- `profiles.email`: Missing `UNIQUE` index (relies solely on application check + Supabase Auth uniqueness).
- Rollback scripts exist only for `009`–`011`; migrations `001`–`008` have no documented rollback path.
- Missing `updated_at` triggers on tables introduced in migrations `006`, `007`, and `010`.

---

## 4. Backup, PITR & Production Protection Recommendations

- **Do NOT touch `hxllgasepsxrpsonljct`** during remediation; apply and test all new migrations (`012+`) on staging (`ycaouelfbmxxooaoytxt`) first.
- Verify Supabase Pro Plan **Point-in-Time Recovery (PITR)** and daily automated backups are enabled on `hxllgasepsxrpsonljct` before commercial launch.
- Enable **pg_stat_statements** monitoring on Supabase to catch sequential scans once student count grows past 1,000.
