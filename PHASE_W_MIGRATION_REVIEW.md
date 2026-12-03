# PHASE W3 — STAGING MIGRATION REVIEW & REMOTE SCHEMA DIFF

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Target Staging Supabase:** `class10-lms-staging` (`ref: ycaouelfbmxxooaoytxt`, region `ap-northeast-2`, `PostgreSQL 17.12`)  
**Strictly Isolated Production Ref (Zero Contact):** `hxllgasepsxrpsonljct`  
**Continued From:** [PHASE_U_FINAL_SECURITY_AND_STAGING_READINESS_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_U_FINAL_SECURITY_AND_STAGING_READINESS_REPORT.md), [PHASE_R_STAGING_BACKUP_AND_MIGRATION_PREFLIGHT_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_R_STAGING_BACKUP_AND_MIGRATION_PREFLIGHT_REPORT.md), [PHASE_W_PRE_DEPLOYMENT_AUDIT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_W_PRE_DEPLOYMENT_AUDIT.md)

---

## 1. Fresh Pre-Migration Staging Backup Metadata (Phase W2)

| Backup Property | Observed Verified Value |
|---|---|
| **Project Name & Reference** | `class10-lms-staging` (`ycaouelfbmxxooaoytxt`) in `ap-northeast-2` |
| **Capture Timestamp** | `2026-12-03T03:30:20Z` (`2026-12-03 09:00:24 +05:30` local) |
| **`pg_dump` Binary Version** | `pg_dump (PostgreSQL) 17.12` (`D:\Tools\pgsql17\pgsql\bin\pg_dump.exe`) |
| **Primary Custom Archive (`-Fc`)** | [staging_ycaouelfbmxxooaoytxt_20261203T033020Z.dump](file:///D:/Backups/class10lms-staging/staging_ycaouelfbmxxooaoytxt_20261203T033020Z.dump) |
| **Custom Archive Size** | `7,416` bytes |
| **Custom Archive SHA-256** | `667964011F7B2A5844B72E61C1B345D007ECC4CADC34C501E24761B03BA9F489` |
| **Companion Plain SQL (`-Fp`)** | [staging_ycaouelfbmxxooaoytxt_20261203T033020Z.sql](file:///D:/Backups/class10lms-staging/staging_ycaouelfbmxxooaoytxt_20261203T033020Z.sql) |
| **Plain SQL Size** | `5,096` bytes |
| **Plain SQL SHA-256** | `8D74FEB8B8A62D40B4950C2C353943F9626B5F8E04CCC23E54A4CC7FC993F90D` |
| **`pg_restore --list` Verification** | **PASSED (Exit `0`)** — `24` TOC entries (`gzip`, Dump Version `1.16-0`, PostgreSQL `17.12`: `public` schema comment, `pg_stat_statements`, `pgcrypto`, `supabase_vault`, `uuid-ossp`, `public.rls_auto_enable()`, `supabase_realtime` pub, `7` Supabase platform event triggers). |

*(All prior snapshots under `D:\Backups\class10lms-staging\` remain untouched and preserved.)*

---

## 2. Live Remote vs. Local Migration Diff (`ycaouelfbmxxooaoytxt`)

Verified directly against live staging `ycaouelfbmxxooaoytxt` using read-only CLI & SQL inspection (`supabase migration list --remote=ycaouelfbmxxooaoytxt`, `supabase db push --remote=ycaouelfbmxxooaoytxt --dry-run`, `supabase db query --remote=ycaouelfbmxxooaoytxt --read-only`, and `supabase db advisors --remote=ycaouelfbmxxooaoytxt`):

| Schema Metric | Live Staging Remote (`ycaouelfbmxxooaoytxt`) | Local Migrations (`001`–`014`) Target State | Diff / Required Action |
|---|---|---|---|
| **`supabase_migrations.schema_migrations`** | **Does Not Exist (`false`)** | `14` versions (`001`..`014`) | Initialize migration history & push `001`–`014` sequentially |
| **`public` Application Tables** | **`0` tables (`[]`)** | **`52` unique `public` tables** | `+52` tables created across `001`, `006`, `007`, `008`, `010`, `011`, `012`, `014` |
| **`public` RLS Policies** | **`0` policies** | RLS enabled on **`52/52` tables** + least-privilege `SELECT`-only student/catalog policies | Apply policies + strict vault `REVOKE ALL` (`002`–`014`) |
| **`public` Functions & Triggers** | **`1` platform function** (`public.rls_auto_enable()`) | Platform function hardened (`013`) + **`10` app/RPC/trigger functions** | Add `set_updated_at()`, `has_active_subscription()`, `has_verified_identity()`, `has_active_registered_device()`, `has_entitled_learning_access()`, `rpc_register_verified_device_atomic()`, `rpc_activate_single_session_atomic()`, `rpc_decide_device_replacement()`, `guard_profile_role_escalation()`, `rpc_bootstrap_staging_super_admin()` |
| **`auth.users` / `storage.buckets`** | `0` users / `0` buckets | `0` buckets expected (disk-only storage); `0` existing users (`0` duplicate device/session rows) | Safe clean initial rollout; seed staging `super_admin` via `rpc_bootstrap_staging_super_admin` post-migration |
| **Live Supabase DB Advisors** | `2` WARN items on platform `public.rls_auto_enable()` (`anon`/`authenticated` executable) | Remediated by `013_security_remediation_and_grants.sql` (`L24`) | Applying `013` resolves both advisor warnings |

### Dry-Run Pending Migration Queue (`supabase db push --remote=ycaouelfbmxxooaoytxt --dry-run`)
Observed `"upToDate": false`, `"dryRun": true` with all `14` migrations queued in exact order:
1. `001_initial_schema.sql`
2. `002_rls_policies.sql`
3. `003_seed_ap_ts_syllabus_template.sql`
4. `004_private_stream_provider.sql`
5. `005_video_provider_sync.sql`
6. `006_admin_portal_cms.sql`
7. `007_gamified_video_mcq.sql`
8. `008_offline_video_downloads.sql`
9. `009_phase2_registration_and_plans.sql`
10. `010_phase4_learning_experience.sql`
11. `011_video_import_jobs.sql`
12. `012_student_identity_and_anti_sharing.sql`
13. `013_security_remediation_and_grants.sql`
14. `014_login_sim_and_face_identity.sql`

---

## 3. Migration-by-Migration Review (`001`–`014` & Rollbacks `009`–`014`)

*(Note: Local PostgreSQL `17.12` execution in Phase U previously verified `14/14` forward, `14/14` idempotent re-run, `6/6` rollback for `014`..`009`, and `6/6` re-apply. Every schema claim below was re-verified against SQL source files in this session.)*

| # | Migration File (Lines) | Schema Changes / Objects | RLS, Grants, Indexes & RPC Review | Rollback Script & Safety Notes |
|---|---|---|---|---|
| **001** | [001_initial_schema.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/001_initial_schema.sql) (`344`) | Creates **`18`** core tables (`profiles`, `subscription_plans`, `subscriptions`, `payment_transactions`, `user_devices`, `user_sessions`, `subjects`, `chapters`, `lessons`, `lesson_video_sources`, `lesson_mcqs`, `mcq_attempts`, `lesson_notes`, `previous_exam_questions`, `important_formulas`, `lesson_progress`, `playback_audit_logs`, `security_events`), triggers + `public.set_updated_at()` (`L318-324`). | Creates core lookup/status indexes (`idx_profiles_board`, `idx_profiles_email`, `idx_subscriptions_user_status_expiry`, `idx_user_devices_user_active`, `idx_user_sessions_user_active`, etc.). Safe `IF NOT EXISTS` DDL. | *No standalone rollback file (`001`–`008` rely on restoring from W2 pre-migration `pg_dump` backup).* |
| **002** | [002_rls_policies.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/002_rls_policies.sql) (`138`) | Enables RLS on all `18` `001` tables (`L8-25`); defines `public.has_active_subscription(UUID)` (`L28-42`). | `REVOKE ALL ... FROM anon, authenticated` on `6` vault tables (`lesson_video_sources`, `payment_transactions`, `user_sessions`, `lesson_mcqs`, `playback_audit_logs`, `security_events`). Creates own-row / entitled `SELECT` policies (`L66-138`). Superseded/hardened by `013`. | *Restore W2 snapshot to revert.* |
| **003** | [003_seed_ap_ts_syllabus_template.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/003_seed_ap_ts_syllabus_template.sql) (`90`) | Seeds starter `subscription_plans`, AP/TS `subjects`, and initial `chapters` (`INSERT ... ON CONFLICT`). | Idempotent seed inserts; no DDL or privilege changes. | *Data seed only.* |
| **004** | [004_private_stream_provider.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/004_private_stream_provider.sql) (`18`) | Extends `lesson_video_sources` provider `CHECK` constraint (`youtube_unlisted`, `private_stream`) and adds `stream_provider_meta` columns. | Vault table (`lesson_video_sources`) remains `REVOKE ALL` from `anon, authenticated`. | *Restore W2 snapshot to revert.* |
| **005** | [005_video_provider_sync.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/005_video_provider_sync.sql) (`24`) | Dynamically drops & recreates `lesson_video_sources_provider_check` to include `'server_local'` alongside `'youtube_unlisted'`, `'private_stream'`. | Preserves strict backend-only access on `lesson_video_sources`. | *Restore W2 snapshot to revert.* |
| **006** | [006_admin_portal_cms.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/006_admin_portal_cms.sql) (`411`) | Creates **`16`** CMS/Exam/Admin tables (`boards`, `academic_years`, `topics`, `study_resources`, `question_bank`, `quizzes`, `quiz_attempts`, `exams`, `exam_attempts`, `notifications`, `notification_recipients`, `roles`, `admin_users`, `admin_sessions`, `admin_audit_logs`, `app_configurations`) + seeds `AP`/`TS` boards, `2026-2027` year, & `8` RBAC roles (`L391-411`). | Enables RLS on all `16` new tables (`L367-382`); `REVOKE ALL ... FROM anon, authenticated` on `question_bank`, `roles`, `admin_users`, `admin_sessions`, `admin_audit_logs` (`L384-388`). **Note:** seeds roles (`super_admin`..`student_support`) without creating a default `admin_users` login; use `013` bootstrap RPC on staging. | *Restore W2 snapshot to revert.* |
| **007** | [007_gamified_video_mcq.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/007_gamified_video_mcq.sql) (`95`) | Extends `lessons`/`question_bank`/`quizzes`/`quiz_attempts`; creates **`2`** tables (`student_gamification_profiles`, `student_achievements`). | Enables RLS (`L86-87`) + `SELECT`-only own policies (`gamification_select_own`, `achievements_select_own`); `idx_question_bank_lesson_round`, `idx_quizzes_lesson_status`. | *Restore W2 snapshot to revert.* |
| **008** | [008_offline_video_downloads.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/008_offline_video_downloads.sql) (`100`) | Creates **`2`** offline video tables (`lesson_video_assets`, `student_video_downloads`) with partial unique index `uq_student_video_downloads_active_device` & `uq_lesson_video_assets_default_quality`. | Enables RLS (`L88-89`); `REVOKE ALL` on `lesson_video_assets`; `REVOKE INSERT, UPDATE, DELETE` + own `SELECT` policy on `student_video_downloads` (`L92-98`). | *Restore W2 snapshot to revert.* |
| **009** | [009_phase2_registration_and_plans.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/009_phase2_registration_and_plans.sql) (`122`) | Adds `username`/`state` to `profiles`, `uq_profiles_username_lower`, updates `subscriptions` status check to include `'cancelled'`, `'failed'`, seeds `CLASS10_ANNUAL_799`. | Enforces unique case-insensitive `username` and structured subscription status constraint (`chk_subscriptions_status`). | [009.rollback.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/009_phase2_registration_and_plans.rollback.sql) (`40` lines): drops `chk_subscriptions_status`, indexes & added columns cleanly. |
| **010** | [010_phase4_learning_experience.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/010_phase4_learning_experience.sql) (`103`) | Extends `lessons`, `lesson_progress`, `previous_exam_questions`; creates **`2`** tables (`lesson_concepts`, `lesson_revision_points`). | Enables RLS (`L82-83`) + `lesson_concepts_select_entitled`, `lesson_revision_select_entitled`; lookup indexes (`L44, L65, L77`). | [010.rollback.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/010_phase4_learning_experience.rollback.sql) (`28` lines): drops policies, `2` tables, indexes & added columns. |
| **011** | [011_video_import_jobs.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/011_video_import_jobs.sql) (`65`) | Creates **`1`** table (`video_import_jobs`) + dedupe index `uq_video_import_jobs_active_lesson_url`. | Enables RLS + `REVOKE ALL ON public.video_import_jobs FROM anon, authenticated` (`L64-65`). | [011.rollback.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/011_video_import_jobs.rollback.sql) (`11` lines): drops trigger, indexes & table cleanly. |
| **012** | [012_student_identity_and_anti_sharing.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/012_student_identity_and_anti_sharing.sql) (`1042`) | Extends `profiles`, `user_devices`, `user_sessions`; creates **`6`** tables (`mobile_verification_otps`, `device_challenges`, `device_replacement_requests`, `student_face_templates`, `face_verification_attempts`, `student_network_logs`); creates `3` predicate functions + `3` atomic `SECURITY DEFINER` RPCs (`L399-1019`). | **Key Anti-Sharing Constraints:** `uq_profiles_phone_e164_verified`, `uq_user_devices_single_active_per_user`, `uq_user_devices_active_key_fingerprint`, `uq_user_sessions_single_active_per_user`, `uq_device_replace_one_pending`, `chk_student_network_logs_event_kind` (`7` event kinds per `BLK-02`). RLS enabled on all `6` tables (`L352-357`); `REVOKE ALL` on OTP/challenge/biometric tables (`L360-362`); client writes revoked everywhere (`L372-377`). All `3` mutating `rpc_*_atomic` functions restricted strictly to `service_role` (`L1023-1040`). | [012.rollback.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/012_student_identity_and_anti_sharing.rollback.sql) (`67` lines): drops `6` functions, `6` tables, partial indexes, constraints & columns cleanly. **Staging note:** non-destructive deactivation of duplicates affects `0` rows on empty DB; on a populated DB rollback does not re-activate prior duplicate rows (backup required). |
| **013** | [013_security_remediation_and_grants.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/013_security_remediation_and_grants.sql) (`403`) | Hardens `set_updated_at()`, `rls_auto_enable()`, `has_active_subscription()`, `has_*()` helpers; sets `ALTER DEFAULT PRIVILEGES` (`L91-93`); sweeps RLS & `REVOKE`/`GRANT` across all `public` tables (`L95-189`); adds `guard_profile_role_escalation()` (`L191-214`) + `rpc_bootstrap_staging_super_admin()` (`L232-403`). | Revokes `PUBLIC`/`anon`/`authenticated` on `set_updated_at()`, `rls_auto_enable()`, `guard_profile_role_escalation()`, `rpc_*`, and `rpc_bootstrap_staging_super_admin` (`service_role` only). Dynamically enforces `21` `SELECT`-only `authenticated` tables vs vault tables (`REVOKE ALL`). All functions run with safe `search_path = pg_catalog, public`. | [013.rollback.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/013_security_remediation_and_grants.rollback.sql) (`43` lines): drops bootstrap RPC & role-escalation trigger/function cleanly (preserving least-privilege table grants). |
| **014** | [014_login_sim_and_face_identity.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/014_login_sim_and_face_identity.sql) (`223`) | Extends `profiles` (`sim_verified*`, `last_sim_carrier`, `failed_login_attempts`, `login_locked_until`) + `idx_profiles_student_code_lower`; creates **`5`** tables (`student_login_challenges`, `student_sim_verification_attempts`, `student_identity_verifications`, `student_identity_recovery_requests`, `student_identity_audit_logs`) + `uq_sim_attempts_provider_ref`. | Enables RLS on all `5` tables (`L194-198`); revokes `PUBLIC, anon, authenticated` on all `5` (`L200-204`); grants `SELECT` to `authenticated` **only** on `student_identity_recovery_requests` (`L209`) with policy `"identity_recovery_select_own"` (`auth.uid() = user_id`); `GRANT ALL ... TO service_role` on all `5`. Protected by `013` `ALTER DEFAULT PRIVILEGES`. | [014.rollback.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/014_login_sim_and_face_identity.rollback.sql) (`18` lines): drops policy, `5` tables (`CASCADE`), index & added `profiles` columns cleanly. |

---

## 4. Compatibility, Risk & Rollback Summary

1. **Dependency Order:** `001`–`014` MUST execute strictly sequentially (`012` depends on `001`, `002`, `006`, `008`; `013` sweeps all tables from `001`–`012`; `014` depends on `001`, `006`, `012`, `013` default privileges). Never push `012`–`014` individually on uninitialized `ycaouelfbmxxooaoytxt`.
2. **Database-to-Backend Schema Alignment:** Verified `012` `student_network_logs.event_kind` includes all `7` canonical event kinds (`login`, `network_change`, `ip_change`, `refresh`, `heartbeat`, `playback`, `suspicious_attempt`), matching Express & Edge schemas.
3. **Post-Migration Requirements (Before Testing Logins/Admin):**
   - Call `public.rpc_bootstrap_staging_super_admin(...)` via `service_role` to seed the staging `super_admin` row in `public.admin_users`.
   - Run read-only SQL verification (`52` tables with `relrowsecurity = true`, `0` `anon` grants, `0` `authenticated` writes, `14/14` rows in `supabase_migrations.schema_migrations`) and re-run `supabase db advisors --remote=ycaouelfbmxxooaoytxt`.
4. **Rollback Plan:**
   - **Targeted rollback (`014` -> `009`):** Execute rollback scripts in strict reverse order (`014` .. `009`) against `ycaouelfbmxxooaoytxt`.
   - **Full reset to pre-W5 baseline:** Restore [staging_ycaouelfbmxxooaoytxt_20261203T033020Z.dump](file:///D:/Backups/class10lms-staging/staging_ycaouelfbmxxooaoytxt_20261203T033020Z.dump) (`7,416` B, verified by `pg_restore --list`).
