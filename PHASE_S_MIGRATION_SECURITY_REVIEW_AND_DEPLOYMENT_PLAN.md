# PHASE S — MIGRATION SECURITY REMEDIATION & DEPLOYMENT PLAN

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Verified Staging Environment:** `class10-lms-staging` (`ref: ycaouelfbmxxooaoytxt`, region `ap-northeast-2`, PostgreSQL `17.12`)  
**Production Resources (Strictly Off-Limits — Zero Access Confirmed):** Supabase `hxllgasepsxrpsonljct` | Render `srv-dc41v1vf3r2c73a29agg`  
**Prior Reports Reviewed:** [PHASE_O](file:///D:/Downloads/Android%20apk%20file/PHASE_O_SUPABASE_STAGING_DEPLOYMENT_REPORT.md), [PHASE_P](file:///D:/Downloads/Android%20apk%20file/PHASE_P_STAGING_BLOCKER_REMEDIATION_REPORT.md), [PHASE_Q](file:///D:/Downloads/Android%20apk%20file/PHASE_Q_STAGING_AUTH_AND_BACKUP_REPORT.md), [PHASE_R](file:///D:/Downloads/Android%20apk%20file/PHASE_R_STAGING_BACKUP_AND_MIGRATION_PREFLIGHT_REPORT.md)  
**Safety Rules Confirmed:** Original migrations `001`–`012` remain completely unmodified. Zero remote migrations applied, zero staging/production schema modifications, zero remote secrets/Edge Functions changed, zero remote admin accounts created, zero Render changes, zero Git pushes, and zero existing files/backups deleted.

---

## 1. Security Review Findings (`001`–`012` Deep Audit Under Supabase Defaults)

Running a full PostgreSQL `17.12` simulation with Supabase Cloud's schema defaults (`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES/FUNCTIONS/SEQUENCES TO anon, authenticated`) revealed **5 security remediation items**:

| ID | Severity | Location | Observed Security Finding & Exploitation / Operational Risk |
|---|---|---|---|
| **SEC-01** | **HIGH** | [002_rls_policies.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/002_rls_policies.sql#L28-L42) | **`public.has_active_subscription(p_user_id UUID)` Cross-Tenant Oracle + Public/Anon Execution:** `SECURITY DEFINER` omitted both `REVOKE ALL ... FROM PUBLIC, anon` and an ownership check (`auth.uid() = p_user_id`). Under default privileges, `anon` and any `authenticated` Student B could invoke `/rest/v1/rpc/has_active_subscription` with arbitrary `p_user_id` values to enumerate Student A's paid subscription status. |
| **SEC-02** | **HIGH** | `001`–`012` under Supabase Cloud default grants | **Implicit `TRUNCATE`, `INSERT`, `UPDATE`, `DELETE`, `TRIGGER`, `REFERENCES`, and `anon` Table Privileges:** Migrations `006`, `007`, `009`, and `010` relied on RLS without revoking default grants (`25` tables retained `DELETE, INSERT, UPDATE, TRUNCATE, SELECT, TRIGGER, REFERENCES` for `anon` and `authenticated`; `008`/`012` revoked `INSERT, UPDATE, DELETE` on `6` tables but left `TRUNCATE` and `anon` `SELECT`/`REFERENCES`/`TRIGGER`). Crucially, PostgreSQL `TRUNCATE` bypasses RLS row policies unless revoked at the SQL privilege layer. |
| **SEC-03** | **MEDIUM** | [001_initial_schema.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/001_initial_schema.sql#L318-L324) | **`public.set_updated_at()` Mutable `search_path` + `PUBLIC`/`anon` Grant:** Lacked `SET search_path` (`proconfig = NULL`, triggering Supabase advisor `0011_function_search_path_mutable`) and inherited `PUBLIC`/`anon`/`authenticated` `EXECUTE`. |
| **SEC-04** | **MEDIUM** | `001` & `006` + hosted PG `17.12` | **Empty `admin_users` Provisioning Gap & Platform `rls_auto_enable()` Advisor:** Migration `006` creates `roles` (`8` roles) with `0` rows in `public.admin_users`, requiring an audited bootstrap path tied to verified `auth.users` without hardcoded credentials or profile role escalation; hosted `public.rls_auto_enable()` also defaults to `anon`/`authenticated` `EXECUTE` (`db advisors` `0028`/`0029`). |
| **SEC-05** | **LOW** | `001`–`012` `SECURITY DEFINER` helpers & RPCs | **`search_path = public` Instead of `pg_catalog, public`:** Hardening `SET search_path = pg_catalog, public` guarantees built-in SQL operators/functions always resolve `pg_catalog` before `public`, and `ALTER DEFAULT PRIVILEGES ... REVOKE ALL ... FROM PUBLIC, anon, authenticated` prevents future tables/functions from leaking default privileges. |

*(Audit notes confirmed positive across `001`–`012`: zero dynamic unquoted SQL injection sinks in `001`–`012` — `009` and `012` use `%I` identifier quoting in `format(...)`; `012` locks `mobile_verification_otps`, `device_challenges`, and `student_face_templates` from clients (`REVOKE ALL`) and restricts `rpc_register_verified_device_atomic`, `rpc_activate_single_session_atomic`, and `rpc_decide_device_replacement` strictly to `service_role`.)*

---

## 2. Security Corrections Implemented (Without Modifying `001`–`012`)

Created non-destructive sequential remediation migration **`013`** and paired rollback **`013.rollback.sql`** plus server-side bootstrap CLI:

1. **Function `search_path` & Least-Privilege `EXECUTE` (`SEC-03`, `SEC-05`):**
   - Sets `ALTER FUNCTION public.set_updated_at() SET search_path = pg_catalog, public;` and revokes `EXECUTE` from `PUBLIC, anon, authenticated` (retaining `service_role`).
   - Hardens `search_path = pg_catalog, public` on all `7` `SECURITY DEFINER` functions from `002`/`012` and re-asserts `REVOKE ALL ... FROM PUBLIC, anon, authenticated` on `rpc_*` functions (`service_role` only).
   - Safely revokes `PUBLIC, anon, authenticated` `EXECUTE` on Supabase platform `public.rls_auto_enable()` if present (resolving `0028`/`0029` warnings cleanly when permitted).
2. **Cross-Tenant Subscription Guard (`SEC-01`):**
   - Replaces `public.has_active_subscription(p_user_id UUID)` with `SECURITY DEFINER SET search_path = pg_catalog, public` enforcing **`(auth.uid() IS NULL OR auth.uid() = p_user_id)`** before querying `public.subscriptions`.
   - Revokes `EXECUTE` from `PUBLIC, anon`; grants `EXECUTE` strictly to `authenticated, service_role`.
   - *Verification:* `anon` call throws `42501 permission denied`; Student B calling `has_active_subscription(studentA_id)` returns `false`; Student A & `service_role` (`auth.uid() IS NULL`) preserve exact paid-status behavior.
3. **Exhaustive Table & Default-Privilege Hardening (`SEC-02`):**
   - Applies `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES/FUNCTIONS/SEQUENCES FROM PUBLIC, anon, authenticated`.
   - Revokes **ALL** privileges from `PUBLIC, anon, authenticated` across all **`27` backend/vault/admin tables** (`lesson_video_sources`, `payment_transactions`, `user_sessions`, `lesson_mcqs`, `playback_audit_logs`, `security_events`, `boards`, `academic_years`, `topics`, `study_resources`, `question_bank`, `quizzes`, `quiz_attempts`, `exams`, `exam_attempts`, `notifications`, `notification_recipients`, `roles`, `admin_users`, `admin_sessions`, `admin_audit_logs`, `app_configurations`, `lesson_video_assets`, `video_import_jobs`, `mobile_verification_otps`, `device_challenges`, `student_face_templates`) while preserving `service_role` `ALL`.
   - Revokes **ALL** (`PUBLIC, anon, authenticated`) then grants strictly **`SELECT` to `authenticated`** (zero `INSERT/UPDATE/DELETE/TRUNCATE/TRIGGER/REFERENCES`, zero `anon`) on the **`20` RLS-protected student/catalog tables**.
4. **Profile Role Escalation Guard & Verified Single-Use `super_admin` Bootstrap (`SEC-04`):**
   - Adds `public.guard_profile_role_escalation()` trigger (`trg_profiles_guard_role_escalation`) rejecting any client-role (`anon`/`authenticated`) attempt to assign `profiles.role <> 'student'` (`SQLSTATE 42501`).
   - Adds `public.rpc_bootstrap_staging_super_admin(...)` (`service_role` only, `SECURITY DEFINER SET search_path = pg_catalog, public`, single-bootstrap advisory lock, `auth.users` UUID + verified email + confirmation check, strict `scrypt:<32hex>:<128hex>` format check, and dual `admin_audit_logs` + `security_events` audit recording).

---

## 3. Remediation & Bootstrap File Paths

| File | Purpose | Modifies `001`–`012`? |
|---|---|---|
| [013_security_remediation_and_grants.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/013_security_remediation_and_grants.sql) | Additive security remediation, `has_active_subscription` guard, `47`-table least-privilege grants, role-escalation trigger, and `rpc_bootstrap_staging_super_admin` | **No** *(0 changes to `001`–`012`)* |
| [013_security_remediation_and_grants.rollback.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/013_security_remediation_and_grants.rollback.sql) | Reverts `013` helper functions/trigger/RPC while keeping table data and core RLS enabled | **No** |
| [bootstrap-staging-super-admin.mjs](file:///D:/Downloads/Android%20apk%20file/backend/scripts/bootstrap-staging-super-admin.mjs) | Operator server-side CLI to verify Auth user via Admin API, capture hidden password (`scrypt`), refuse prod `hxllgasepsxrpsonljct`, and invoke `rpc_bootstrap_staging_super_admin` | **No** |

---

## 4. Sequential Migration-by-Migration Review (`001`–`013`)

### Migration `001`: [001_initial_schema.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/001_initial_schema.sql) (`344` lines)
- **Dependencies:** `auth.users(id)`, PostgreSQL `17.12` built-in `gen_random_uuid()`, `pgcrypto` extension (already installed in `extensions`).
- **Tables & Columns Created (`18` tables):** `profiles`, `subscription_plans`, `subscriptions`, `payment_transactions`, `user_devices`, `user_sessions`, `subjects`, `chapters`, `lessons`, `lesson_video_sources`, `lesson_mcqs`, `mcq_attempts`, `lesson_notes`, `previous_exam_questions`, `important_formulas`, `lesson_progress`, `playback_audit_logs`, `security_events`.
- **Functions & Triggers:** Creates `public.set_updated_at()` + `trg_*_updated_at` (`BEFORE UPDATE` on `profiles`, `subscriptions`, `payment_transactions`, `lessons`, `lesson_progress`). *(Lacked explicit `SET search_path` -> fixed in `013`.)*
- **RLS Policies & Grants:** None yet (`002` enables RLS; relies on `ensure_rls` on hosted Supabase or `002`/`013`).
- **Expected Seed Data:** None (`0` rows).
- **Validation SQL:** `SELECT count(*) FROM information_schema.tables WHERE table_schema='public';` (`>= 18`).
- **Failure Scenarios & Recovery:** Fails if `auth.users` is missing. **No `.rollback.sql` exists for `001`:** recovery on empty staging is via pre-migration `pg_dump -Fc` backup (`staging_ycaouelfbmxxooaoytxt_202612021733.dump`); once populated, surgical `DROP` must follow reverse FK order only from backup plan.

### Migration `002`: [002_rls_policies.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/002_rls_policies.sql) (`138` lines)
- **Dependencies:** `001` (`18` tables), `auth.uid()`.
- **Tables / Functions Created:** `public.has_active_subscription(p_user_id UUID)` (`SECURITY DEFINER SET search_path = public`).
- **RLS Policies & Grants:** Enables RLS on all `18` `001` tables; `REVOKE ALL` from `anon, authenticated` on `6` vault tables (`lesson_video_sources`, `payment_transactions`, `user_sessions`, `lesson_mcqs`, `playback_audit_logs`, `security_events`); `FOR SELECT TO authenticated` policies on `5` student tables + `4` catalog tables + `3` entitled resource tables (`notes`, `pyq`, `formulas`). *(Cross-tenant probe + `PUBLIC`/`anon` execute on `has_active_subscription` fixed in `013`.)*
- **Expected Seed Data:** None.
- **Validation SQL:** `SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND NOT c.relrowsecurity;` (`0` rows).
- **Failure Scenarios & Recovery:** Fails if `001` tables absent. **No `.rollback.sql`:** disable/revert only via backup restore (or explicit `DROP POLICY` script verified before use).

### Migration `003`: [003_seed_ap_ts_syllabus_template.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/003_seed_ap_ts_syllabus_template.sql) (`90` lines)
- **Dependencies:** `001` (`subscription_plans`, `subjects`, `chapters`).
- **Tables / Functions / Triggers / RLS / Grants:** None (DML seed only).
- **Expected Seed Data:** `1` plan (`CLASS10_ANNUAL_499`, ₹499 — later deactivated by `009`), `6` subjects (`mathematics`, `physical-science`, `biological-science`, `social-studies`, `english`, `telugu`), `24` chapters (`14` Math + `10` Physical Science). Uses `ON CONFLICT ... DO NOTHING`.
- **Validation SQL:** `SELECT (SELECT count(*) FROM public.subjects), (SELECT count(*) FROM public.chapters);` (`6`, `24`).
- **Failure Scenarios & Recovery:** Safe/idempotent; **no `.rollback.sql`** — recovery via backup restore or deleting only unreferenced template rows.

### Migration `004`: [004_private_stream_provider.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/004_private_stream_provider.sql) (`18` lines)
- **Dependencies:** `001` (`lesson_video_sources`).
- **Tables & Columns:** Adds `lesson_video_sources.stream_url` (`TEXT`) and replaces `lesson_video_sources_provider_check` to include `'private_stream'`, `'drm_widevine'`, `'drm_fairplay'`.
- **Functions / Triggers / RLS / Grants / Seed:** None.
- **Validation SQL:** `SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='lesson_video_sources' AND column_name='stream_url';`.
- **Failure Scenarios & Recovery:** **No `.rollback.sql`**; must precede `005`. Backup restore or column drop only if unreferenced.

### Migration `005`: [005_video_provider_sync.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/005_video_provider_sync.sql) (`24` lines)
- **Dependencies:** `001`, `004` (`lesson_video_sources`).
- **Tables & Columns:** Adds `provider_file_id`, `file_name`, `mime_type` (`DEFAULT 'video/mp4'`); replaces provider `CHECK` constraint with `('youtube_unlisted', 'private_stream', 'pikpak_local', 'cloudflare_r2', 'mux', 'cloudflare_stream', 'drm_hls')`. *(Drops `'drm_widevine'`/`'drm_fairplay'` from `004`.)*
- **Functions / Triggers / RLS / Grants / Seed:** None.
- **Validation SQL:** `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='lesson_video_sources_provider_check';`.
- **Failure Scenarios & Recovery:** Fails constraint creation only if legacy rows hold `'drm_widevine'`/`'drm_fairplay'` (`0` rows on staging). **No `.rollback.sql`** -> use backup restore.

### Migration `006`: [006_admin_portal_cms.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/006_admin_portal_cms.sql) (`411` lines)
- **Dependencies:** `001` (`profiles`, `subjects`, `chapters`, `lessons`, `lesson_video_sources`, `lesson_progress`).
- **Tables & Columns Created:** Adds columns to `profiles` (`school`, `district`, `medium`, `academic_year_id`, `class_name`, `avatar_url`, `account_status`, `last_active_at`), `subjects`, `chapters`, `lessons`, `lesson_video_sources`, `lesson_progress`; creates **`16` tables**: `boards`, `academic_years`, `topics`, `study_resources`, `question_bank`, `quizzes`, `quiz_attempts`, `exams`, `exam_attempts`, `notifications`, `notification_recipients`, `roles`, `admin_users`, `admin_sessions`, `admin_audit_logs`, `app_configurations`.
- **Functions / Triggers:** None.
- **RLS Policies & Grants:** Enables RLS on all `16` new tables + `REVOKE ALL FROM anon, authenticated` on `5` tables (`question_bank`, `roles`, `admin_users`, `admin_sessions`, `admin_audit_logs`). *(Remaining `11` tables hardened in `013`.)*
- **Expected Seed Data:** `2` boards (`AP`, `TS`), `1` academic year (`2026-2027`), `8` RBAC roles (`super_admin`, `admin`, `content_manager`, `subject_manager`, `teacher`, `question_bank_manager`, `exam_controller`, `student_support`), **`0` `admin_users` rows**.
- **Validation SQL:** `SELECT count(*) FROM public.roles;` (`8`), `SELECT count(*) FROM public.admin_users;` (`0` pre-bootstrap).
- **Failure Scenarios & Recovery:** **No `.rollback.sql`**; extensive FK additions across `001` tables -> pre-migration backup restore is required if reverting before data exists.

### Migration `007`: [007_gamified_video_mcq.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/007_gamified_video_mcq.sql) (`95` lines)
- **Dependencies:** `001` (`lessons`, `profiles`), `006` (`question_bank`, `quizzes`, `quiz_attempts`).
- **Tables & Columns:** Extends `lessons`, `question_bank`, `quizzes`, `quiz_attempts`; creates `student_gamification_profiles`, `student_achievements`.
- **RLS & Grants:** Enables RLS + `FOR SELECT TO authenticated` own-row policies (`gamification_select_own`, `achievements_select_own`). *(Write/anon revokes added in `013`.)*
- **Expected Seed Data:** None.
- **Validation SQL:** `SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('student_gamification_profiles','student_achievements');` (`2`).
- **Failure Scenarios & Recovery:** Fails if `006` (`question_bank`/`quizzes`) absent. **No `.rollback.sql`** -> use backup restore.

### Migration `008`: [008_offline_video_downloads.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/008_offline_video_downloads.sql) (`100` lines)
- **Dependencies:** `001` (`lessons`, `profiles`, `user_devices`, `set_updated_at()`).
- **Tables & Columns:** Creates `lesson_video_assets`, `student_video_downloads` + partial unique index `uq_student_video_downloads_active_device`.
- **Triggers:** `trg_lesson_video_assets_updated_at`, `trg_student_video_downloads_updated_at` (`set_updated_at()`).
- **RLS & Grants:** `REVOKE ALL` on `lesson_video_assets`; `REVOKE INSERT, UPDATE, DELETE` + own `SELECT` policy on `student_video_downloads`. *(`TRUNCATE`/anon gaps closed in `013`.)*
- **Validation SQL:** `SELECT indexname FROM pg_indexes WHERE tablename='student_video_downloads' AND indexname='uq_student_video_downloads_active_device';`.
- **Failure Scenarios & Recovery:** **No `.rollback.sql`**; offline metadata dependencies -> restore from pre-migration backup.

### Migration `009`: [009_phase2_registration_and_plans.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/009_phase2_registration_and_plans.sql) (`122` lines)
- **Dependencies:** `001`, `003`.
- **Tables & Columns:** Adds `profiles.username`, `profiles.state`, `uq_profiles_username_lower`; widens `chk_subscriptions_status`; extends `subscription_plans`.
- **Expected Seed Data:** Deactivates `CLASS10_ANNUAL_499`; upserts `CLASS10_MONTHLY_200` (₹200), `CLASS10_HALFYEAR_500` (₹500), `CLASS10_ANNUAL_799` (₹799).
- **Validation SQL:** `SELECT code, is_active FROM public.subscription_plans ORDER BY display_order;`.
- **Failure Scenarios & Rollback:** Verified [009_phase2_registration_and_plans.rollback.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/009_phase2_registration_and_plans.rollback.sql) cleanly reverts schema and restores `CLASS10_ANNUAL_499` active (`40` lines).

### Migration `010`: [010_phase4_learning_experience.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/010_phase4_learning_experience.sql) (`103` lines)
- **Dependencies:** `001`, `002` (`has_active_subscription`), `auth.uid()`.
- **Tables & Columns:** Extends `lessons`, `lesson_progress`, `previous_exam_questions`; creates `lesson_concepts`, `lesson_revision_points`.
- **RLS & Grants:** Enables RLS + `lesson_concepts_select_entitled`, `lesson_revision_select_entitled`. *(Explicit write/anon revokes added in `013`.)*
- **Validation SQL:** `SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('lesson_concepts','lesson_revision_points');` (`2`).
- **Failure Scenarios & Rollback:** Verified [010_phase4_learning_experience.rollback.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/010_phase4_learning_experience.rollback.sql) passes (`28` lines).

### Migration `011`: [011_video_import_jobs.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/011_video_import_jobs.sql) (`65` lines)
- **Dependencies:** `001` (`lessons`, `set_updated_at()`), `006` (`admin_users`), `008` (`lesson_video_assets`).
- **Tables & Triggers:** `video_import_jobs`, `uq_video_import_jobs_active_lesson_url`, `trg_video_import_jobs_updated_at`.
- **RLS & Grants:** RLS enabled + `REVOKE ALL FROM anon, authenticated`.
- **Validation SQL:** `SELECT has_table_privilege('authenticated', 'public.video_import_jobs', 'SELECT');` (`false`).
- **Failure Scenarios & Rollback:** Verified [011_video_import_jobs.rollback.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/011_video_import_jobs.rollback.sql) cleanly drops table/trigger/indexes (`11` lines).

### Migration `012`: [012_student_identity_and_anti_sharing.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/012_student_identity_and_anti_sharing.sql) (`1,042` lines)
- **Dependencies:** `001`, `002`, `006` (`profiles.account_status`, `admin_users`, `admin_audit_logs`), `auth.uid()`.
- **Tables & Columns:** Extends `profiles`, `user_devices`, `user_sessions`; creates **`6` tables**: `mobile_verification_otps`, `device_challenges`, `device_replacement_requests`, `student_face_templates`, `face_verification_attempts`, `student_network_logs` (`chk_student_network_logs_event_kind` with all `7` `BLK-02` event kinds) + `MAX=1` partial unique indexes (`uq_profiles_phone_e164_verified`, `uq_user_devices_single_active_per_user`, `uq_user_devices_active_key_fingerprint`, `uq_user_sessions_single_active_per_user`, `uq_device_replace_one_pending`).
- **Functions & Triggers:** `has_verified_identity`, `has_active_registered_device`, `has_entitled_learning_access`, `rpc_register_verified_device_atomic`, `rpc_activate_single_session_atomic`, `rpc_decide_device_replacement`, plus `updated_at` triggers.
- **RLS & Grants:** Vaults locked (`REVOKE ALL`); `device_replacement_requests`, `face_verification_attempts`, `student_network_logs` own-row `SELECT` only; `rpc_*` `service_role` only.
- **Validation SQL:** `SELECT indexname FROM pg_indexes WHERE indexname IN ('uq_user_devices_single_active_per_user','uq_user_sessions_single_active_per_user');` (`2` rows).
- **Failure Scenarios & Rollback:** Verified [012_student_identity_and_anti_sharing.rollback.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/012_student_identity_and_anti_sharing.rollback.sql) passes cleanly (`67` lines; limitation: deactivated duplicate active rows stay inactive without pre-`012` backup restore).

### Migration `013` *(New Phase S Remediation)*: [013_security_remediation_and_grants.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/013_security_remediation_and_grants.sql)
- **Dependencies:** `001`–`012`.
- **Objects Hardened / Created:** `set_updated_at()`, `has_active_subscription(UUID)`, `rls_auto_enable()`, all `012` helpers/RPCs, all `47` `public` table privileges (`27` zero-client vaults, `20` read-only RLS), default schema privileges, `guard_profile_role_escalation()`, and `rpc_bootstrap_staging_super_admin(...)`.
- **Rollback:** [013_security_remediation_and_grants.rollback.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/013_security_remediation_and_grants.rollback.sql) verified on isolated PG `17.12`.

---

## 5. Local Security & Regression Test Results (Post-Edit Observed Outputs)

### 5.1 Isolated Local PostgreSQL `17.12` Security Suite (`task-10047`)
Executed against disposable local PostgreSQL `17.12` (`127.0.0.1:55435` on `D:\Docker\tmp\`) initialized with simulated Supabase Cloud permissive `DEFAULT PRIVILEGES`:
- **Result:** **`ALL_PHASE_S_PG17_SECURITY_TESTS_PASSED`** (`Exit=0`)
- **Sequential Apply & Idempotency:** `13 / 13` migrations (`001`–`013`) passed Pass 1 and Pass 2 (`0` errors).
- **Post-Remediation Privilege Audit Observed:**
  - `anon_table_grants`: **`0`** *(down from `31` prior to `013`)*
  - `auth_write_grants` (`INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`/`TRIGGER`/`REFERENCES`): **`0`** *(down from `31` prior to `013`)*
  - `auth_select_tables`: **`20`** (strictly RLS-protected read-only student/catalog tables)
  - `rls_disabled_tables`: **`0`** (`47/47` RLS-enabled)
  - `functions_with_unsafe_search_path`: **`[]` (`0`)**
  - `anon_exec_funcs`: **`[]` (`0`)**
  - `auth_exec_secdef_rpcs`: **`[]` (`0`)**
- **Functional & Attack Matrix Verified:**
  - `anon` blocked (`42501 permission denied`) on table `SELECT`, `TRUNCATE`, `has_active_subscription()`, and `rls_auto_enable()`.
  - Cross-tenant Student B calling `has_active_subscription(studentA)` returned **`false`** while Student A calling own UUID returned **`true`**; Student B read `0` premium `lesson_notes` vs `1` for paid Student A.
  - `authenticated` blocked (`42501`) on `admin_users` / `mobile_verification_otps` `SELECT` and `profiles` `UPDATE` / `TRUNCATE` / `rpc_bootstrap_staging_super_admin`.
  - `service_role` `UPDATE` trigger (`set_updated_at()`) verified cleanly with `search_path = pg_catalog, public`.
  - `rpc_bootstrap_staging_super_admin` rejected unverified `auth.users` (`email_confirmed_at IS NULL`), mismatched email, plaintext/non-scrypt hash, and second replay execution; accepted verified `auth.users` + `scrypt` hash and wrote `admin_audit_logs` (`BOOTSTRAP_SUPER_ADMIN`, `1` row verified).
  - `013.rollback.sql` + `013` re-apply passed cleanly.

### 5.2 Backend Vitest & Syntax Verification (`task-10055`)
Executed after creating `013`, `013.rollback.sql`, and `bootstrap-staging-super-admin.mjs`:
- `node --check backend/scripts/bootstrap-staging-super-admin.mjs`: **PASS (`Exit=0`)**.
- `npx vitest run --pool=forks --poolOptions.forks.singleFork` across **`11` security, admin, payment, & PGlite migration test suites** (`phase1.auth_devices`, `phase3_razorpay_payments`, `phase8_admin_portal_e2e`, `phase8_staging_remediation`, `phase_b_supabase_security_migration`, `phase_c_mobile_otp`, `phase_d_device_binding`, `phase_e_single_session`, `phase_hi_recovery_and_vault`, `phase_n_security_validation`, `phase_p_staging_blockers`):
  - **`11 test files passed (11)`, `36 tests passed (36)`** (`119.52s`, `Exit=0`, `0` failed, `0` skipped — includes live `PGlite` runs executing `001`–`013` inside `phase_p_staging_blockers.test.js`!).
  - *(Note: Non-security legacy suites outside these 11 files were not part of this targeted run; `001`–`012` confirmed untouched via `git status`.)*

---

## 6. Staging `super_admin` Bootstrap Procedure (Approval-Gated — NOT Executed)

No default admin user or password exists in SQL or code for staging. Once approved and migrations `001`–`013` finish on `ycaouelfbmxxooaoytxt`:
1. **Create & Confirm Operator Auth Identity:** In **Supabase Dashboard (`class10-lms-staging` / `ycaouelfbmxxooaoytxt`) -> Authentication -> Users**, invite/create the intended operator email with **Auto-Confirm** enabled (or complete email verification) and copy the exact **User UID (`auth_user_id`)**.
2. **Verify UID & Provision Audited `super_admin` Server-Side Only:** From a secure operator terminal (never exposing `SUPABASE_SERVICE_ROLE_KEY` or password in frontend/Git/files):
   ```powershell
   $env:SUPABASE_URL = "https://ycaouelfbmxxooaoytxt.supabase.co"
   $env:SUPABASE_SERVICE_ROLE_KEY = "<staging-service-role-key>"
   Set-Location "D:\Downloads\Android apk file\backend"
   node scripts/bootstrap-staging-super-admin.mjs `
     --auth-user-id "<verified-supabase-auth-uuid>" `
     --email "<verified-operator-email>" `
     --full-name "<Operator Name>"
   Remove-Item Env:SUPABASE_URL, Env:SUPABASE_SERVICE_ROLE_KEY
   ```
3. **Database Guarantees Enforced:** Script refuses `hxllgasepsxrpsonljct`; Admin API + SQL RPC both verify `auth.users.id`, matching verified email, and `email_confirmed_at IS NOT NULL`; password (`>= 12` chars mixed complexity) is hashed via `scrypt` in RAM only; bootstrap succeeds only when `0` active `super_admin` rows exist; `BOOTSTRAP_SUPER_ADMIN` (`admin_audit_logs`) and `SUPER_ADMIN_PROVISIONED` (`security_events`) are recorded atomically.
4. **Verify Login & Single-Use Lock:** Test staging Admin Portal login with that account, verify `admin_audit_logs` contains `BOOTSTRAP_SUPER_ADMIN` + `admin.login`, and confirm subsequent bootstrap attempts reject cleanly.

---

## 7. Backup Verification (Step 5 — Phase R Artifacts Intact)

Checked `D:\Backups\class10lms-staging\` with `Get-FileHash -Algorithm SHA256` — **exact match to Phase R with zero modifications**:

| File | Size (Bytes) | Timestamp | Observed SHA-256 | Match |
|---|---:|---|---|---|
| `D:\Backups\class10lms-staging\staging_ycaouelfbmxxooaoytxt_202612021733.dump` | **7,416** | `02-Dec-26 11:03:48 PM` | `C11308DB13662B9971726B2163E4ADB398A4978BECCD0A0EF12DF80626E70A5E` | **EXACT MATCH** |
| `D:\Backups\class10lms-staging\staging_ycaouelfbmxxooaoytxt_202612021733.sql` | **5,096** | `02-Dec-26 11:04:24 PM` | `9AB92D42CDC062D917B39F66D29693C71C13B345C6E009E7CF7E718E2033F667` | **EXACT MATCH** |

*(Phase Q `0`-byte failed attempt file `staging_ycaouelfbmxxooaoytxt_schema_20261202.sql` remains untouched and is not counted as a backup.)*

---

## 8. Approved Deployment Execution Order (`ycaouelfbmxxooaoytxt` ONLY — Gated)

1. **Pre-Flight Re-Verify Staging Isolation:** Run `supabase.exe whoami` and verify target ref **`ycaouelfbmxxooaoytxt`** (`class10-lms-staging`).
2. **Verify Backups Intact:** Confirm `staging_ycaouelfbmxxooaoytxt_202612021733.dump` (`c11308db...`) matches prior SHA-256.
3. **Dry-Run & Sequential Push (`001`–`013`):**
   - `supabase.exe db push --remote=ycaouelfbmxxooaoytxt --dry-run` (verify all `13` migrations `001`–`013` queued in order).
   - `supabase.exe db push --remote=ycaouelfbmxxooaoytxt` (after explicit approval).
4. **Post-Migration Verification & Snapshot:** Verify `migration list` shows `001`–`013` applied, confirm `0` `anon` table/function grants, run `supabase.exe db advisors --remote=ycaouelfbmxxooaoytxt`, and take a post-migration backup on `D:\Backups\class10lms-staging\`.
5. **Provision Initial Staging `super_admin`:** Create/confirm Auth user on `ycaouelfbmxxooaoytxt` and execute `bootstrap-staging-super-admin.mjs`.
6. **Configure Staging Edge Secrets & Deploy `9` Edge Functions:** Set matching `DEVICE_HASH_SECRET` (`>= 32` chars), `OTP_HASH_SALT` (`>= 32` chars), `LMS_ENVIRONMENT=staging`, and `OTP_PROVIDER=local_test_sandbox` on `ycaouelfbmxxooaoytxt` (and Render `class10-lms-staging-api`), then deploy all `9` Edge Functions (`--project-ref ycaouelfbmxxooaoytxt --use-api`).
7. **Sync Render Staging Service & Build QA APK (Separate Gate):** Configure `class10-lms-staging-api`, `class10-lms-frenzine-staging`, and `class10-lms-admin-staging`, keep `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` unset on Student QA APK (`BLK-04`), and run the 12 staging tests from Phase O.

---

## 9. Rollback & Recovery Limitations

- **Migrations `001`–`008` Have No `.rollback.sql` Scripts:** We intentionally avoided writing unvalidated `DROP TABLE` scripts for `001`–`008`. While staging currently holds `0` rows, recovery back to blank state restores `staging_ycaouelfbmxxooaoytxt_202612021733.dump`. Once staging receives data, take a fresh `pg_dump -Fc` before any schema push.
- **Migrations `009`–`013` Have Validated `.rollback.sql` Scripts:** `013` -> `012` -> `011` -> `010` -> `009` revert cleanly on PostgreSQL `17.12`; remember `012`'s rollback does not automatically re-activate duplicate active device/session rows archived during initial `012` migration.
- **No Supabase Platform Backups Enabled Yet (`pitr_enabled: false`):** Logical `pg_dump -Fc` dumps in `D:\Backups\class10lms-staging\` serve as the primary recovery mechanism on free-tier staging.

---

## 10. Remaining Blockers Before Remote Cutover

1. **Operator Approval Required:** Remote execution of `db push` (`001`–`013`), Edge Secret creation (`DEVICE_HASH_SECRET`, `OTP_HASH_SALT`, `LMS_ENVIRONMENT`, `OTP_PROVIDER`), Edge Function deployment, staging `super_admin` Auth creation, and Render staging env sync all await explicit sign-off.
2. **Low `C:\` Free Space (~`500 MB`):** Keep all dumps, Gradle caches, npm caches, and temp folders strictly on `D:\` (`13.4+ GB` free).
3. **Physical Staging QA Gate (`10BD750FUC0006P`):** Rebuilding the staging-pointing QA APK (`npm run build:prod` / staging `VITE_API_BASE_URL` with `VITE_SUPABASE_*` unset per `BLK-04`) remains gated for post-deploy verification.

**FINAL STATUS:** Security remediation `013_security_remediation_and_grants.sql` + rollback + audited `super_admin` bootstrap CLI are implemented and verified cleanly on isolated PostgreSQL `17.12` and backend Vitest (`11/11` files, `36/36` tests). **Stopped safely for your explicit approval before modifying remote staging.**
