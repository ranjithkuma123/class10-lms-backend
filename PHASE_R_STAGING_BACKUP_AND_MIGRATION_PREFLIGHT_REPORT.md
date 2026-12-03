# PHASE R — STAGING BACKUP AND MIGRATION PREFLIGHT REPORT

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Verified Staging Target:** `class10-lms-staging` (`ref: ycaouelfbmxxooaoytxt`, region `ap-northeast-2`, PostgreSQL `17.12`)  
**Production Resources (Strictly Off-Limits — Zero Access Confirmed):** Supabase `hxllgasepsxrpsonljct` | Render `srv-dc41v1vf3r2c73a29agg`  
**Baseline Inputs Reviewed:**
- [PHASE_O_SUPABASE_STAGING_DEPLOYMENT_REPORT.md](file:///D:/Downloads/Android%20apk%20file/PHASE_O_SUPABASE_STAGING_DEPLOYMENT_REPORT.md)
- [PHASE_P_STAGING_BLOCKER_REMEDIATION_REPORT.md](file:///D:/Downloads/Android%20apk%20file/PHASE_P_STAGING_BLOCKER_REMEDIATION_REPORT.md)
- [PHASE_Q_STAGING_AUTH_AND_BACKUP_REPORT.md](file:///D:/Downloads/Android%20apk%20file/PHASE_Q_STAGING_AUTH_AND_BACKUP_REPORT.md)
- [PHASE_N_PHYSICAL_ANDROID_TEST_REPORT.md](file:///D:/Downloads/Android%20apk%20file/PHASE_N_PHYSICAL_ANDROID_TEST_REPORT.md) *(and [PHASE_15_3_2_DOCKER_READINESS_REPORT.md](file:///D:/Downloads/Android%20apk%20file/PHASE_15_3_2_DOCKER_READINESS_REPORT.md); checked root `*.md` listing — no pre-existing `PHASE_R` local QA report existed)*

**Safety Rules Compliance Confirmed:** Zero remote migrations applied, zero Edge Functions deployed, zero remote secrets modified, zero migration `.sql` files edited, zero SMS sent, zero Render changes, zero Git pushes, zero APK publishing, and zero deletion of existing files.

---

## 1. Authentication & Staging Project Verification (Step 1)

| Verification Item | Tool / Command Used | Observed Result |
|---|---|---|
| **Supabase CLI Binary (`D:\`)** | Cached native binary [supabase.exe](file:///D:/Docker/npm-cache/_npx/aa8e5c70f9d8d161/node_modules/@supabase/cli-windows-x64/bin/supabase.exe) | Version `3.5.0` (CLI unlinked locally: `linked: false`) |
| **`supabase whoami`** | `supabase.exe whoami` | Email `rk5759706@gmail.com`, username `ranjithkuma123`, ID `adfeb108-ffc4-43b7-936c-82c75e975610` |
| **Authenticated Organization** | `supabase.exe orgs list -o json` | `ranjithkuma123's Org` (`id: suvnnvlnarnfpjnavdvi`, `slug: suvnnvlnarnfpjnavdvi`) |
| **Staging Project Match** | `supabase.exe projects list -o json` (filtered to `ycaouelfbmxxooaoytxt`) | Ref **`ycaouelfbmxxooaoytxt`**, Name **`class10-lms-staging`**, Region **`ap-northeast-2`**, Status **`ACTIVE_HEALTHY`**, DB Host **`db.ycaouelfbmxxooaoytxt.supabase.co`**, Engine **`17`** (`17.12.0.002`) |
| **Credential Hygiene** | Session auth via Windows Credential Manager (`LegacyGeneric:target=Supabase CLI:supabase`); dump login credentials held in process memory only & scrubbed immediately | Zero tokens or passwords written to source, backups, or reports |

---

## 2. Backup Tooling Resolution & Disk Impact (Step 2 — Option A Selected)

| Check / Option | Outcome | Rationale & Observed Disk Impact |
|---|---|---|
| **Pre-Install Disk Capacity** | Checked `Get-PSDrive C,D` | `C:` `1.12 GB` free (`1150.3 MB`), `D:` `14.2 GB` free (`14540.2 MB`); Docker dirs: `C:\Users\USER1\AppData\Local\Docker` `19.7 MB`, `D:\Docker` `10718.7 MB` |
| **Option B — Docker Desktop Engine** | **NOT SELECTED (BLOCKED/RISKY)** | `Ubuntu-Docker` WSL reported failed (`Wsl/Service/E_UNEXPECTED` in `PHASE_15_3_2_DOCKER_READINESS_REPORT.md`), Docker daemon was stopped (`open //./pipe/docker_engine` unavailable), and `C:` free headroom was tight (`~0.5–1.1 GB`) |
| **Option A — Native PostgreSQL `17.12` Portable Binaries on `D:`** | **SELECTED & COMPLETED** | Downloaded official EDB `postgresql-17.12-1-windows-x64-binaries.zip` (`386,263,884` bytes) to `D:\Docker\tmp\` and extracted `pgsql/bin`, `pgsql/lib`, `pgsql/share` (`19` items) cleanly to `D:\Tools\pgsql17\` (`pg_dump`, `pg_restore`, `psql`, `initdb`, `pg_ctl`, `postgres` all verified **`17.12`**) |
| **Post-Tooling Free Space** | Checked `Get-PSDrive C,D` | `C:` **`499.6 MB` (`0.49 GB`)**, `D:` **`13,729.8 MB` (`13.41 GB`)** — zero PostgreSQL packages installed on `C:` |
| **Staging Network Reachability** | DNS (`Resolve-DnsName`) + TCP `5432` check | `db.ycaouelfbmxxooaoytxt.supabase.co` resolves IPv6 `AAAA` (`2406:da12:f9a:cb00:a8e8:3c54:6b05:cf7`) and is directly reachable on port `5432` over TLS (`PGSSLMODE=require`) |

---

## 3. Staging Database Backup Creation & Inspection (Step 3)

### 3.1 Exact Backup Artifacts (Outside Git Repository on `D:\Backups\class10lms-staging\`)

- **Tooling & Versions:**
  - `pg_dump (PostgreSQL) 17.12` (EnterpriseDB Windows x64 binaries at `D:\Tools\pgsql17\pgsql\bin\pg_dump.exe`)
  - Ephemeral Supabase CLI login role session via `supabase.exe` `3.5.0` (`PGHOST=db.ycaouelfbmxxooaoytxt.supabase.co`, `PGPORT=5432`, `PGSSLMODE=require`, in-memory session password scrubbed immediately)
- **Exact Flags Used:**
  `--format=custom` (`.dump`) and `--format=plain` (`.sql`) with `--no-owner --no-acl --quote-all-identifiers` and `--exclude-schema="information_schema|pg_*|_analytics|_realtime|_supavisor|auth|etl|extensions|pgbouncer|realtime|storage|supabase_functions|supabase_migrations|cron|dbdev|graphql|graphql_public|net|pgmq|pgsodium|pgsodium_masks|pgtle|repack|tiger|tiger_data|timescaledb_*|_timescaledb_*|topology|vault"` (matching official `supabase db dump` platform exclusions).

| Backup File Path | Format | Size (Bytes) | Timestamp (UTC / Local) | SHA-256 Checksum | Validity |
|---|---|---:|---|---|---|
| `D:\Backups\class10lms-staging\staging_ycaouelfbmxxooaoytxt_202612021733.dump` | PostgreSQL Custom (`-Fc`, gzip) | **7,416** | `2026-12-02T17:33:48.392Z` (`02-Dec-26 11:03:48 PM` IST) | `c11308db13662b9971726b2163e4adb398a4978beccd0a0ef12df80626e70a5e` | **VALID NON-ZERO CUSTOM ARCHIVE** |
| `D:\Backups\class10lms-staging\staging_ycaouelfbmxxooaoytxt_202612021733.sql` | PostgreSQL Plain SQL (`-Fp`) | **5,096** | `2026-12-02T17:34:24.666Z` (`02-Dec-26 11:04:24 PM` IST) | `9ab92d42cdc062d917b39f66d29693c71c13b345c6e009e7cf7e718e2033f667` | **VALID NON-ZERO SQL DUMP** |
| `D:\Backups\class10lms-staging\staging_ycaouelfbmxxooaoytxt_schema_20261202.sql` | Prior Phase Q failed attempt (`DockerRunError`) | **0** | `2026-12-02T17:04:04Z` (`02-Dec-26 10:34:04 PM` IST) | `N/A (failed empty file)` | **NOT A BACKUP** *(left untouched per non-deletion rule)* |

### 3.2 Backup Inspection Results (`pg_restore --list` & Plain SQL Review)
- `pg_restore --list` exited **`0`** (`33` lines output, `TOC Entries: 24`, `Dump Version: 1.16-0`, `Dumped from database version: 17.12`, `Dumped by pg_dump version: 17.12`).
- Confirmed TOC & plain `.sql` (`193` lines inspected directly) accurately reflect the **empty staging database state** previously observed in Phase Q:
  - Schema comment on `public` (`standard public schema`)
  - Extensions (`pg_stat_statements` in `extensions`, `pgcrypto` in `extensions`, `supabase_vault` in `vault`, `uuid-ossp` in `extensions`)
  - Platform function `public.rls_auto_enable()`
  - Publication `supabase_realtime`
  - `7` platform event triggers (`ensure_rls`, `issue_graphql_placeholder`, `issue_pg_cron_access`, `issue_pg_graphql_access`, `issue_pg_net_access`, `pgrst_ddl_watch`, `pgrst_drop_watch`)
  - **`0` application tables and `0` rows** (matching Phase Q live query: `auth.users = 0`, `storage.buckets = 0`, `public_tables = []`, `supabase_migrations.schema_migrations` non-existent).

---

## 4. Isolated Local PostgreSQL 17.12 Restore Verification (Step 4)

- **Target Environment:** Disposable local **PostgreSQL 17.12** cluster initialized strictly inside `D:\Docker\tmp\pg17_isolated_data_*` on `127.0.0.1:55433`, separate `restore_test` database (cluster stopped cleanly after tests; **zero writes to staging or production**).
- **Restore Execution (`pg_restore -h 127.0.0.1 -p 55433 -U postgres -d restore_test`):**
  - **Restored Cleanly:** `extensions`: `pg_stat_statements`, `pgcrypto`, `plpgsql`, `uuid-ossp`; `public` function: `rls_auto_enable`; event trigger: `ensure_rls`; publication: `supabase_realtime`; `public_tables`: `[]`.
  - **Expected Platform-Specific Restore Errors (`exitCode: 1`, `errors ignored on restore: 14`):** Vanilla EnterpriseDB PostgreSQL 17.12 does not bundle Supabase's proprietary `supabase_vault` extension (`Could not open extension control file ".../supabase_vault.control"`) or Supabase's internal `extensions` event trigger handler functions (`set_graphql_placeholder`, `grant_pg_cron_access`, `grant_pg_graphql_access`, `grant_pg_net_access`, `pgrst_ddl_watch`, `pgrst_drop_watch`), causing those 14 extension/event-trigger statements (`CREATE` + `COMMENT`/`ALTER EVENT TRIGGER`) to log errors while all `public`/standard PG objects restored properly.
- **Post-Restore Backup Integrity Check:** Re-computed SHA-256 after restore test — **both files remain bit-for-bit unchanged**:
  - `.dump`: `c11308db13662b9971726b2163e4adb398a4978beccd0a0ef12df80626e70a5e`
  - `.sql`: `9ab92d42cdc062d917b39f66d29693c71c13b345c6e009e7cf7e718e2033f667`

---

## 5. Migrations `001`–`012` Preflight Review (Step 5)

### 5.1 Live Local PostgreSQL `17.12` Preflight Execution (`preflight_db` on `127.0.0.1:55433`)
Bootstrapped an isolated local PostgreSQL `17.12` database mirroring `class10-lms-staging` (`extensions` schema with `pgcrypto` + `uuid-ossp`, `auth.users` / `auth.uid()` / `auth.role()`, `anon`/`authenticated`/`service_role` roles, and active `ensure_rls` -> `public.rls_auto_enable()` event trigger):
- **First Sequential Run (`001` through `012` via `psql -v ON_ERROR_STOP=1`):** **`12 / 12` PASSED** (`0` SQL errors).
- **Idempotent Re-Run (`001` through `012` executed a second time):** **`12 / 12` PASSED** (`0` SQL errors).
- **Resulting Verified Schema Objects:**
  - `47` tables in `public`, **`0` tables missing RLS** (`tables_without_rls: []`).
  - `4` subscription plans (`CLASS10_MONTHLY_200`, `CLASS10_HALFYEAR_500`, `CLASS10_ANNUAL_799` active; `CLASS10_ANNUAL_499` inactive).
  - `6` subjects, `24` chapters, `8` RBAC roles, and **`0` rows in `public.admin_users`**.
- **Rollback Verification (`012` -> `011` -> `010` -> `009`):** **`4 / 4` PASSED** (`0` SQL errors; `010.rollback.sql` emitted one harmless `NOTICE: index "idx_student_progress_user_accessed" does not exist, skipping`).

### 5.2 Migration-by-Migration Review Matrix (`001`–`012`)

| Order | Migration File | Dependencies | Extensions & Auth Refs | RLS, Functions & Triggers | Rollback Status | Preflight Findings (Not Modified) |
|---|---|---|---|---|---|---|
| **1** | `001_initial_schema.sql` (`344` L) | `auth.users(id)` | `pgcrypto` (skipped cleanly if in `extensions`); `gen_random_uuid()` | Creates `18` core tables + triggers (`trg_*_updated_at`) calling `public.set_updated_at()` (`SECURITY INVOKER`) | **No `.rollback.sql`** | `set_updated_at()` lacks `SET search_path` (`proconfig: null` -> Supabase linter `0011` warning, non-breaking). Must run first. |
| **2** | `002_rls_policies.sql` (`138` L) | `001` (`18` tables) | `auth.uid()` | Enables RLS on all `18` tables; revokes `anon, authenticated` on `6` vault tables; `has_active_subscription(UUID)` `SECURITY DEFINER SET search_path = public` | **No `.rollback.sql`** | **Finding:** `has_active_subscription(UUID)` omits explicit `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon` (callable over RPC unless tightened later). |
| **3** | `003_seed_ap_ts_syllabus_template.sql` (`90` L) | `001` (`subscription_plans`, `subjects`, `chapters`) | None | Idempotent `ON CONFLICT ... DO NOTHING` catalog & `CLASS10_ANNUAL_499` seed | **No `.rollback.sql`** | Safe; note `009` supersedes `CLASS10_ANNUAL_499` by setting `is_active = FALSE`. |
| **4** | `004_private_stream_provider.sql` (`18` L) | `001` (`lesson_video_sources`) | None | Updates provider `CHECK` constraint & adds `stream_url` | **No `.rollback.sql`** | Must run before `005`. |
| **5** | `005_video_provider_sync.sql` (`24` L) | `001`, `004` | None | Drops `lesson_video_sources_provider_check` & widens providers (`pikpak_local`, `cloudflare_r2`, etc.) | **No `.rollback.sql`** | **Constraint Note:** Drops `004` values `'drm_widevine'` & `'drm_fairplay'` in replacement `CHECK` constraint. |
| **6** | `006_admin_portal_cms.sql` (`411` L) | `001` | None | Creates `16` CMS/Admin/Exam tables + RLS + `REVOKE ALL` on `5` admin/question tables; seeds `2` boards, `1` academic year, `8` roles | **No `.rollback.sql`** | **`admin_users_seeded = 0`:** Creates `roles` (`super_admin`, etc.) with zero admin accounts; must seed staging `super_admin` post-migration for Admin Portal QA. CMS/notification tables rely on `ensure_rls` + RLS default-deny (`service_role` only). |
| **7** | `007_gamified_video_mcq.sql` (`95` L) | `001`, `006` (`question_bank`, `quizzes`, `quiz_attempts`) | `auth.uid()` | Extends lessons/quizzes & adds `2` gamification tables + `FOR SELECT` policies | **No `.rollback.sql`** | Student writes blocked by RLS default-deny (no explicit `REVOKE INSERT/UPDATE/DELETE`, unlike `008`/`012`). |
| **8** | `008_offline_video_downloads.sql` (`100` L) | `001` (`profiles`, `lessons`, `user_devices`, `set_updated_at()`) | `auth.uid()` | Adds `lesson_video_assets` (`REVOKE ALL`) & `student_video_downloads` (read-only self + `REVOKE INSERT, UPDATE, DELETE`) + partial unique index | **No `.rollback.sql`** | Clean; `set_updated_at()` reused safely. |
| **9** | `009_phase2_registration_and_plans.sql` (`122` L) | `001`, `003` | None | Adds `username`/`state` + `uq_profiles_username_lower`, updates subscription status `CHECK`, seeds ₹200/₹500/₹799 plans | **[009 rollback](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/009_phase2_registration_and_plans.rollback.sql)** (**PASS**) | Verified clean forward, idempotent, and rollback on PG `17.12`. |
| **10** | `010_phase4_learning_experience.sql` (`103` L) | `001`, `002` (`has_active_subscription`) | `auth.uid()` | Extends `lessons`, `lesson_progress`, `previous_exam_questions`; adds `lesson_concepts`, `lesson_revision_points` + entitled RLS | **[010 rollback](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/010_phase4_learning_experience.rollback.sql)** (**PASS**) | Minor harmless rollback `NOTICE` on `idx_student_progress_user_accessed` if absent. |
| **11** | `011_video_import_jobs.sql` (`65` L) | `001`, `006` (`admin_users`), `008` (`lesson_video_assets`) | None | Creates `video_import_jobs` (`service_role` only via `REVOKE ALL`), `set_updated_at` trigger, & partial unique index | **[011 rollback](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/011_video_import_jobs.rollback.sql)** (**PASS**) | Must run after `006` (`admin_users`) and `008` (`lesson_video_assets`). |
| **12** | `012_student_identity_and_anti_sharing.sql` (`1,042` L) | `001`, `002`, `006` (`profiles.account_status`, `admin_users`, `admin_audit_logs`) | `auth.uid()` | Adds `6` security tables (`chk_student_network_logs_event_kind` with all 7 `BLK-02` kinds), partial unique indexes (`MAX=1` phone/device/session), `REVOKE ALL` on vaults, `3` helpers + `3` atomic `SECURITY DEFINER SET search_path = public` RPCs (`service_role` only) | **[012 rollback](file:///D:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/012_student_identity_and_anti_sharing.rollback.sql)** (**PASS**) | Verified clean forward, idempotent, and rollback on PG `17.12`. Note rollback does not reactivate deactivated duplicate rows (n/a today since staging DB has `0` rows). |

---

## 6. Risks, Blockers & Recommended Migration Order

### 6.1 Active Risks & Pre-Deploy Requirements
1. **Sequential Full Bootstrap Required (`001` -> `012`):** `class10-lms-staging` (`ycaouelfbmxxooaoytxt`) currently has **`0` tables and `0` migration rows** — pushing `012` alone will fail; **all 12 migrations `001`–`012` must be applied sequentially**.
2. **Managed Platform Backups Absent (`backups: null, pitr_enabled: false`):** Free-tier staging lacks managed PITR snapshots; maintain timestamped `D:\Backups\class10lms-staging\` `pg_dump -Fc` backups outside Git before every schema push.
3. **Staging `C:` Disk Headroom Low (`0.49 GB` free):** Keep all backups, tools (`D:\Tools\pgsql17`), and caches on `D:\` (`13.41 GB` free).
4. **No `.rollback.sql` for `001`–`008`:** Because `ycaouelfbmxxooaoytxt` is currently empty, restoring to pre-migration baseline is straightforward via verified dump; once staging data exists, rollback coverage is automated only for `009`–`012`.
5. **Minor Security/Lint Hardening Candidates (Non-Blocking for Staging):**
   - `001`: `public.set_updated_at()` mutable `search_path` (linter warning).
   - `002`: `public.has_active_subscription(UUID)` lacks explicit `REVOKE EXECUTE ... FROM PUBLIC, anon`.
   - `006`: Requires explicit post-migration staging `super_admin` row creation (`admin_users_seeded = 0`).
   - Built-in Supabase `public.rls_auto_enable()` reports `anon`/`authenticated` `SECURITY DEFINER` advisor warnings (platform default on fresh project).
6. **Edge Secrets & Functions Remain Unconfigured (`[]`):** Before deploying the `9` Edge Functions, configure matching `DEVICE_HASH_SECRET` (`>= 32` chars), `OTP_HASH_SALT` (`>= 32` chars), `LMS_ENVIRONMENT=staging`, and `OTP_PROVIDER=local_test_sandbox` on `ycaouelfbmxxooaoytxt` (and Render `class10-lms-staging-api` per Phase P).

### 6.2 Recommended Migration Execution Checklist (For Approval Gate — NOT Executed)
1. Confirm `supabase.exe whoami` (`ranjithkuma123`) and `--remote=ycaouelfbmxxooaoytxt` (`class10-lms-staging`, **never** `hxllgasepsxrpsonljct`).
2. Confirm pre-migration backup intact (`staging_ycaouelfbmxxooaoytxt_202612021733.dump`, `7,416` B, SHA-256 `c11308db13662b9971726b2163e4adb398a4978beccd0a0ef12df80626e70a5e`).
3. Run `supabase.exe db push --remote=ycaouelfbmxxooaoytxt --dry-run` to inspect all `12` queued migrations (`001`–`012`).
4. Apply sequentially (`001` -> `002` -> ... -> `012`) via `supabase.exe db push --remote=ycaouelfbmxxooaoytxt` once explicitly approved.
5. Run read-only post-migration verification on `ycaouelfbmxxooaoytxt` (`migration list`, `47` tables + `0` missing RLS, `rpc_*_atomic` privileges restricted to `service_role`, `chk_student_network_logs_event_kind`, `3` active plans, `6` subjects, `24` chapters), take a fresh post-migration backup, and seed one synthetic staging `super_admin` in `public.admin_users`.

---

## 7. Explicit Deployment Readiness Assessment

**ASSESSMENT: PREFLIGHT PASSED — READY FOR APPROVAL-GATED SEQUENTIAL STAGING MIGRATION (`001`–`012`).**  
- **Resolved in Phase R:** Option A native PostgreSQL `17.12` tooling installed cleanly on `D:\Tools\pgsql17\` (`0` bytes added to `C:`), verified non-zero custom (`-Fc`, `7,416` B) & SQL (`5,096` B) staging backups created outside Git on `D:\Backups\class10lms-staging\`, `pg_restore` verified against an isolated local PostgreSQL `17.12` server with matching SHA-256 preserved, and all **`001`–`012`** migrations + idempotent re-run + `009`–`012` rollbacks passed `100%` on local PostgreSQL `17.12`.
- **Gate Status:** **STOPPED AS INSTRUCTED.** No staging migrations, secrets, or Edge Functions have been applied. Waiting for your explicit approval before executing `db push --remote=ycaouelfbmxxooaoytxt` (`001`–`012`), Edge secret setup, and Edge Function deployment.
