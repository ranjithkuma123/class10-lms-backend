# PHASE Q — SUPABASE STAGING AUTHENTICATION & BACKUP PREPARATION REPORT

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Target Staging Project:** `class10-lms-staging` (`ref: ycaouelfbmxxooaoytxt`, region `ap-northeast-2`)  
**Strictly Prohibited Production Targets (Zero Access Confirmed):** Supabase `hxllgasepsxrpsonljct` | Render `srv-dc41v1vf3r2c73a29agg`  
**Continued From:** [PHASE_O_SUPABASE_STAGING_DEPLOYMENT_REPORT.md](file:///D:/Downloads/Android%20apk%20file/PHASE_O_SUPABASE_STAGING_DEPLOYMENT_REPORT.md), [PHASE_P_STAGING_BLOCKER_REMEDIATION_REPORT.md](file:///D:/Downloads/Android%20apk%20file/PHASE_P_STAGING_BLOCKER_REMEDIATION_REPORT.md)  
**Overall Phase Q Status:** **AUTHENTICATED & AUDITED READ-ONLY — NOT READY FOR DEPLOYMENT** *(Base migrations `001`–`011` are missing on staging `ycaouelfbmxxooaoytxt`, `0` secrets/functions exist, and pre-migration `pg_dump`/Docker backup is blocked locally)*

---

## 1. CLI Installation & Authentication Status

| Component / Check | Observed Status | Evidence & Exact Details |
|---|---|---|
| **Disk Space Check** | **VERIFIED** | `C:\` free space: **`0.1 GB`** (`~100 MB` — avoid writing caches/dumps onto `C:`); `D:\` free space: **`14.65 GB`** |
| **Global `supabase` CLI on `PATH`** | **NOT INSTALLED** | `Get-Command supabase` returned `NOT FOUND` |
| **Cached `supabase` CLI Binary** | **AVAILABLE (`v3.5.0`)** | Native Windows binary cached on `D:\` at [supabase.exe](file:///D:/Docker/npm-cache/_npx/aa8e5c70f9d8d161/node_modules/@supabase/cli-windows-x64/bin/supabase.exe) (`npx --yes supabase --version` -> `3.5.0`) |
| **Authentication State** | **AUTHENTICATED** | Credential stored cleanly via Windows Credential Manager (`LegacyGeneric:target=Supabase CLI:supabase`); `C:\Users\USER1\.supabase\` holds `cli-latest` (`6` B) and `telemetry.json` (`240` B); zero tokens exposed in files or output |
| **`supabase whoami` / `orgs list`** | **PASS** | Authenticated as `rk5759706@gmail.com` (username `ranjithkuma123`, user id `adfeb108-ffc4-43b7-936c-82c75e975610`), Org `ranjithkuma123's Org` (`id: suvnnvlnarnfpjnavdvi`) |
| **Docker Desktop Engine** | **INSTALLED, STOPPED** | Found `D:\Docker\Program\Docker Desktop.exe` and `D:\Docker\Program\resources\bin\docker.exe` (client `29.9.3`), daemon offline (`open //./pipe/docker_engine: The system cannot find the file specified`) |
| **Host PostgreSQL Tools (`pg_dump`, `pg_restore`, `psql`)** | **NOT INSTALLED** | `Get-Command` returned `NOT FOUND`; `winget list --name PostgreSQL` returned no installed package; `Get-ChildItem` found zero `pg_dump.exe` |

### CLI Installation Options Note (Respecting `C:\` `0.1 GB` Limit)
- Kept global `PATH` untouched and executed directly via the cached `D:\` executable (`v3.5.0`) so `0` bytes were written to `C:` for packages.
- To install globally on `D:\` later if desired, use Scoop configured onto `D:\` (`$env:SCOOP='D:\scoop'`) or add `D:\Docker\npm-cache\_npx\aa8e5c70f9d8d161\node_modules\@supabase\cli-windows-x64\bin` to User `PATH`.

---

## 2. Confirmed Project Identity

Verified via `supabase projects list -o json` and read-only `supabase db query --remote=ycaouelfbmxxooaoytxt --read-only`:

| Identity Property | Expected Staging Target | Observed Live Value | Match |
|---|---|---|---|
| **Project Ref** | `ycaouelfbmxxooaoytxt` | `ycaouelfbmxxooaoytxt` | **EXACT MATCH** |
| **Project Name** | `class10-lms-staging` | `class10-lms-staging` | **EXACT MATCH** |
| **Region** | `ap-northeast-2` | `ap-northeast-2` | **EXACT MATCH** |
| **Organization** | Owner staging org | `ranjithkuma123's Org` (`suvnnvlnarnfpjnavdvi`) | **CONFIRMED** |
| **Project Status** | Healthy staging instance | `ACTIVE_HEALTHY` (created `2026-11-27T08:06:05.084206Z`, `linked: false`) | **CONFIRMED** |
| **DB Host & Engine** | Dedicated staging Postgres | `db.ycaouelfbmxxooaoytxt.supabase.co` — `PostgreSQL 17.12` (`17.12.0.002`, `ga`, `aarch64`) | **CONFIRMED** |
| **SQL Connection Session** | Read-only connection | `current_database(): postgres`, `current_user: supabase_read_only_user`, `timezone: UTC` | **CONFIRMED** |

- **Production Safety Verified:** Local repo remains unlinked (`linked: false`, zero `supabase/config.toml`). Every remote CLI call explicitly targeted `ycaouelfbmxxooaoytxt` only; production project `hxllgasepsxrpsonljct` and Render `srv-dc41v1vf3r2c73a29agg` were never linked, queried, or modified.

---

## 3. Read-Only Database Audit (`ycaouelfbmxxooaoytxt`)

Executed read-only SQL via `supabase db query --remote=ycaouelfbmxxooaoytxt --read-only` plus CLI inspection commands:

| Audit Area | Live Observed Result on `class10-lms-staging` (`ycaouelfbmxxooaoytxt`) |
|---|---|
| **`supabase_migrations.schema_migrations`** | **DOES NOT EXIST** (`relation "supabase_migrations.schema_migrations" does not exist` — `SQLSTATE 42P01`; `schema_migrations_exists = false`) |
| **Existing Schemas** | `auth`, `extensions`, `graphql`, `graphql_public`, `public`, `realtime`, `storage`, `vault` |
| **Existing Tables in `public`** | **`[]` (`0` tables)** |
| **Existing Columns in `public`** | **`[]` (`0` columns)** |
| **Existing RLS Policies in `public`** | **`[]` (`0` policies)** |
| **Existing Constraints & Indexes in `public`** | **`[]` (`0` constraints, `0` indexes)** |
| **Existing Functions in `public`** | **Only `public.rls_auto_enable()`** (Supabase default `SECURITY DEFINER` event-trigger function, `SET search_path TO 'pg_catalog'`) |
| **Installed Extensions** | `pg_stat_statements` `1.11` (`extensions`), `pgcrypto` `1.3` (`extensions`), `plpgsql` `1.0` (`pg_catalog`), `supabase_vault` `0.3.2` (`vault`), `uuid-ossp` `1.1` (`extensions`) |
| **Event Triggers** | `ensure_rls`, `issue_graphql_placeholder`, `issue_pg_cron_access`, `issue_pg_graphql_access`, `issue_pg_net_access`, `pgrst_ddl_watch`, `pgrst_drop_watch` |
| **Existing User / Storage Data** | `auth.users`: **`0` rows**; `storage.buckets`: **`0` rows** |
| **Database Advisors (`db advisors`)** | `2` platform warnings on built-in `public.rls_auto_enable()` (`anon_security_definer_function_executable`, `authenticated_security_definer_function_executable`) |
| **Deployed Edge Functions (`functions list`)** | **`[]` (`0` functions deployed)** |
| **Configured Edge Secrets (`secrets list`)** | **`[]` (`0` custom secrets configured)** |
| **Platform Backups (`backups list`)** | `backups: null`, `physical_backup_data: {}`, `pitr_enabled: false`, `walg_enabled: true` |

---

## 4. Migration Comparison (Local `001`–`012` vs Live `ycaouelfbmxxooaoytxt`)

Output from `supabase migration list --remote=ycaouelfbmxxooaoytxt`:

| Migration Version | Local File | Live Remote (`ycaouelfbmxxooaoytxt`) | Compatibility / Audit Notes |
|---|---|---|---|
| `001` | `001_initial_schema.sql` | **Not Applied** | Uses `CREATE EXTENSION IF NOT EXISTS "pgcrypto"` (`pgcrypto 1.3` already in `extensions`) and `gen_random_uuid()`; safe on fresh DB |
| `002` | `002_rls_policies.sql` | **Not Applied** | Enables RLS + creates `public.set_updated_at()`, `public.has_active_subscription()`, and policies |
| `003` | `003_seed_ap_ts_syllabus_template.sql` | **Not Applied** | Seeds AP/TS syllabus curriculum template |
| `004` | `004_private_stream_provider.sql` | **Not Applied** | Adds private streaming provider columns/policies |
| `005` | `005_video_provider_sync.sql` | **Not Applied** | Adds video sync metadata |
| `006` | `006_admin_portal_cms.sql` | **Not Applied** | Creates CMS, `roles`, and `admin_users` *(creates roles without seeding an initial `super_admin` user)* |
| `007` | `007_gamified_video_mcq.sql` | **Not Applied** | Creates gamified quiz tables + policies |
| `008` | `008_offline_video_downloads.sql` | **Not Applied** | Creates offline video assets & download lease tables |
| `009` | `009_phase2_registration_and_plans.sql` | **Not Applied** | Adds registration & `CLASS10_ANNUAL_799` plan support |
| `010` | `010_phase4_learning_experience.sql` | **Not Applied** | Adds `lesson_concepts` & `lesson_revision_points` + policies |
| `011` | `011_video_import_jobs.sql` | **Not Applied** | Adds `video_import_jobs` (`service_role` only via `REVOKE ALL`) |
| `012` | `012_student_identity_and_anti_sharing.sql` | **Not Applied** | **Cannot run standalone** — depends on `001`–`011` (`profiles`, `user_devices`, `user_sessions`, `subscriptions`, `admin_users`, `set_updated_at()`, `has_active_subscription()`). Zero duplicate user/device data exists today (`0` rows). |

### Key Audit Findings from Comparison
1. **Critical Prerequisite Gap Found:** Prior notes ([PHASE_15_1_SUPABASE_CONFIGURATION_REPORT.md](file:///D:/Downloads/Android%20apk%20file/PHASE_15_1_SUPABASE_CONFIGURATION_REPORT.md) / Phase O) assumed `001`–`011` might already exist on staging. Live inspection proved **`class10-lms-staging` is completely uninitialized (`0` public tables, `0/12` migrations)**. Pushing `012` alone would fail immediately; migrations **`001` through `012` must be applied sequentially**.
2. **PostgreSQL 17.12 & `pgcrypto` / `ensure_rls` Compatibility Checked:** Local scan confirmed `001`–`012` contain zero `auth.*` / `storage.*` DDL triggers and zero unqualified calls to `digest()` / `hmac()` inside `SET search_path = public` functions. Active `ensure_rls` (`rls_auto_enable`) on PostgreSQL 17.12 will automatically enable RLS on every `CREATE TABLE` in `public` across `001`–`012`.

---

## 5. Backup Path, Size, Timestamp & SHA-256

- **Full Pre-Migration Backup Status:** **BLOCKED / NOT CREATED**
- **SHA-256 / Valid Backup Size:** `N/A — no valid full dump created`
- **Attempted Command & Observed Result:**
  - Ran `supabase.exe db dump --remote=ycaouelfbmxxooaoytxt --file "D:\Backups\class10lms-staging\staging_ycaouelfbmxxooaoytxt_schema_20261202.sql"` outside the Git repository.
  - Failed with **`DockerRunError`**: `docker: command not found (podman also not found) — install Docker Desktop or Podman and ensure it is on PATH`.
  - That failure left an empty `0`-byte file (`D:\Backups\class10lms-staging\staging_ycaouelfbmxxooaoytxt_schema_20261202.sql`, created `2026-12-02 22:34:04`, size `0` bytes — left untouched per non-deletion rule and **not** counted as a backup).
- **Exact Limitations Preventing Full Backup Right Now:**
  1. Official `supabase db dump` uses Docker's containerized `pg_dump`, and Docker Desktop (`D:\Docker\Program\Docker Desktop.exe`) is stopped (`docker_engine` named pipe absent; CLI also absent from `PATH`).
  2. Native PostgreSQL client binaries (`pg_dump`, `pg_restore`, `psql`) are not installed on the Windows host.
  3. Supabase project `backups list` shows `"backups": null` and `"pitr_enabled": false` (no managed physical backup snapshot currently available via CLI).
  4. `C:\` currently has only **`0.1 GB` free**, so launching Docker Desktop or installing WSL/tool caches onto `C:\` is unsafe until disk space is verified/freed or PostgreSQL client tools (`pg_dump.exe` / `pg_restore.exe`) are placed cleanly on `D:\` (`14.65 GB` free).

*(Note: Although live read-only auditing confirmed `ycaouelfbmxxooaoytxt` currently holds `0` user tables and `0` rows in `auth.users` / `storage.buckets`, a real `pg_dump -Fc` custom-format archive is **not** marked complete until actually captured and inspected.)*

---

## 6. Restore-Test Result

- **Isolated Local Restore Test:** **NOT EXECUTED** *(no dump file could be created, Docker daemon is stopped, and host `pg_restore`/`psql` are unavailable)*.

---

## 7. Secret Names Checklist (Names Only — Zero Secret Values)

Verified live via `supabase secrets list --project-ref ycaouelfbmxxooaoytxt` (**returns `[]` — `0` custom secrets configured**):

| Variable Name | Scope | Required Value Source / Rule | Live Status on `ycaouelfbmxxooaoytxt` |
|---|---|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Platform-Provided (Edge Runtime + Render Backend) | Built-in project credentials for `ycaouelfbmxxooaoytxt` ONLY | Built-in project credentials (verify staging keys in Dashboard -> API) |
| `DEVICE_HASH_SECRET` | **Edge Secret + Render Backend** | Fresh 64-char hex (`>= 32` chars); **must match Render `class10-lms-staging-api` verbatim** | **MISSING (`not in secrets list`)** |
| `OTP_HASH_SALT` | **Edge Secret + Render Backend** | Fresh 64-char hex (`>= 32` chars); **must match Express `OTP_HASH_SALT` verbatim** | **MISSING (`not in secrets list`)** |
| `LMS_ENVIRONMENT` | **Edge Secret/Config + Render** | Set `staging` (`_shared/security.ts` defaults omitted value to fail-closed `'production'`) | **MISSING (`not in secrets list`)** |
| `OTP_PROVIDER` | **Edge Secret/Config + Render** | Set `local_test_sandbox` for staging QA without paid SMS | **MISSING (`not in secrets list`)** |
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Optional SMS Secrets | Keep **unset** for zero-cost sandbox QA until paid SMS is approved | Unset (expected for sandbox QA) |

*(Render staging backend secrets listed in [backend/.env.staging.example](file:///D:/Downloads/Android%20apk%20file/backend/.env.staging.example) — `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `RAZORPAY_MODE=test`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `FRENZINE_INTERNAL_SECRET`, `FRENZINE_WORKER_SECRET` — were not queried remotely on Render per Phase Q scope.)*

---

## 8. Migration `012` Plan & Deployment Blockers

### 8.1 Revised Pre-Migration & Application Plan (Approval-Gated — Zero Writes Executed)
Because `ycaouelfbmxxooaoytxt` is currently empty (`0/12` migrations applied):
1. **Precondition Checks (Now Done Except Backup):** Identity (`ycaouelfbmxxooaoytxt`), PostgreSQL `17.12`, empty schema (`0` duplicate rows), and zero `secrets`/`functions` confirmed.
2. **Pre-Migration Backup & Restore Check:** Obtain PostgreSQL client tools (`pg_dump`/`pg_restore`/`psql`) on `D:\` (or free `C:\` space & start Docker Desktop on `D:\`), capture a verified custom-format dump (`-Fc`, schema + data) under `D:\Backups\class10lms-staging\`, record SHA-256 + `pg_restore --list`, and test restore into a disposable local PostgreSQL instance.
3. **Sequential Migration Application (`001`–`012`):** Run `supabase db push --remote=ycaouelfbmxxooaoytxt --dry-run` first to review ALL `12` migrations (`001` through `012`), then apply sequentially after explicit approval (never push `012` alone).
4. **Post-Migration Checks (Read-Only):** Confirm `supabase_migrations.schema_migrations` records `001`–`012`, all expected tables exist with `relrowsecurity = true`, `chk_student_network_logs_event_kind` includes all `7` canonical event kinds, `anon`/`authenticated` have zero access to vault tables & `rpc_*_atomic`, and seed one staging-only `super_admin` in `public.admin_users` (since `006` creates no default admin row).
5. **Rollback Limitations & Recovery Procedure:**
   - [012_student_identity_and_anti_sharing.rollback.sql](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/012_student_identity_and_anti_sharing.rollback.sql) cleanly reverts `012` schema/functions/indexes while preserving `001`–`011` data.
   - **Limitation:** On an active populated database, `012` deactivates duplicate active devices/sessions during cutover, and `012.rollback.sql` does **not** re-enable those deactivated rows automatically — restoring pre-`012` state requires restoring from backup. (On this currently empty DB, clean rollback back to `001`–`011` leaves zero affected student rows.)

### 8.2 Active Phase Q / Pre-Deploy Blockers Summary
- **PQ-BLK-01 (CRITICAL — Staging DB Empty: `001`–`011` Missing):** `class10-lms-staging` (`ycaouelfbmxxooaoytxt`) has `0` tables and no `supabase_migrations.schema_migrations`. Migrations `001`–`012` must all be applied sequentially.
- **PQ-BLK-02 (HIGH — Backup/Restore Engine Missing/Stopped + Low `C:\` Space):** `pg_dump`/`pg_restore`/`psql` are missing on host, Docker Desktop is stopped (`DockerRunError`), Supabase `backups list` is `null` (`pitr_enabled: false`), and `C:\` only has `0.1 GB` free.
- **PQ-BLK-03 (HIGH — Staging Edge Secrets & Functions Missing):** `0` secrets and `0/9` Edge Functions exist on `ycaouelfbmxxooaoytxt`.

---

## 9. Exact Next Commands (Awaiting Your Approval / Backup Tool Setup — NOT Executed)

```powershell
# A. Unblock Step 5 Backup & Isolated Restore FIRST (choose Option 1 or Option 2, both avoid C:\ exhaustion):
#    Option 1: Free >= 2-4 GB on C: and start Docker Desktop on D:
#      Start-Process "D:\Docker\Program\Docker Desktop.exe"
#    Option 2: Install PostgreSQL 17 client binaries (pg_dump/pg_restore/psql) onto D:\ and add its \bin to $env:PATH
#
#    Once Docker OR pg_dump is ready, create timestamped custom-format (-Fc) backup under D:\Backups\class10lms-staging\
#    (using interactive URI/session without storing passwords in files) and run pg_restore test locally.

$sb = "D:\Docker\npm-cache\_npx\aa8e5c70f9d8d161\node_modules\@supabase\cli-windows-x64\bin\supabase.exe"
Set-Location "D:\Downloads\Android apk file"

# B. Review ALL pending migrations (001 through 012) in dry-run mode on STAGING ONLY (ycaouelfbmxxooaoytxt)
& $sb db push --remote=ycaouelfbmxxooaoytxt --dry-run

# C. ONLY AFTER backup verification & explicit approval: apply 001..012 sequentially to staging
& $sb db push --remote=ycaouelfbmxxooaoytxt

# D. Configure matching staging secrets (generated in memory — never saved in repo) and deploy 9 Edge Functions
#    (& $sb secrets set --project-ref ycaouelfbmxxooaoytxt LMS_ENVIRONMENT=staging OTP_PROVIDER=local_test_sandbox DEVICE_HASH_SECRET=... OTP_HASH_SALT=...)
#    (& $sb functions deploy otp-send otp-verify device-challenge device-bind session-activate session-heartbeat face-verify device-replacement network-telemetry --project-ref ycaouelfbmxxooaoytxt --use-api)
```

---

## 10. Final Staging Readiness Assessment

**ASSESSMENT: NOT READY FOR MIGRATION `012` OR EDGE DEPLOYMENT YET.**  
- **Completed Safely in Phase Q:** Authenticated CLI cleanly (`ranjithkuma123`), verified exact target `class10-lms-staging` (`ycaouelfbmxxooaoytxt`, `ap-northeast-2`, `PostgreSQL 17.12`), ran full read-only database/secrets/functions/backups inspection without touching production (`hxllgasepsxrpsonljct` / `srv-dc41v1vf3r2c73a29agg`), and uncovered a critical discrepancy (**staging has `0` tables and `0/12` migrations, not `001`–`011`**).
- **Remaining Before Approval to Push Migrations:** Resolve backup/restore tooling (`pg_dump` / Docker on `D:\` + `C:` headroom), take and restore-test the pre-migration backup on `D:\Backups\class10lms-staging\`, and approve sequential `db push` of **`001`–`012`** (not `012` alone).
