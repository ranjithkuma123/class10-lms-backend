# PHASE W5 — STAGING SUPABASE DEPLOYMENT REPORT

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Deployment Timestamp:** 2026-12-03 (`09:06–09:16 +05:30` / `03:36–03:46Z`)  
**Authorized Staging Target:** `class10-lms-staging` | **Ref:** `ycaouelfbmxxooaoytxt` | **Region:** `ap-northeast-2` | **Engine:** `PostgreSQL 17.12`  
**Final Status:** **`STAGING MIGRATIONS AND FUNCTIONS DEPLOYED`**

---

## 1. Pre-Deployment Verification & Fresh Backup (Steps 1–2)

| Verification Item | Observed Result |
|---|---|
| **Supabase CLI Authentication** | `supabase.exe v3.5.0` authenticated (`ranjithkuma123`, org `suvnnvlnarnfpjnavdvi`) |
| **Linked Project Target** | [linked-project.json](file:///d:/Downloads/Android%20apk%20file/supabase/.temp/linked-project.json) points exclusively to `ycaouelfbmxxooaoytxt` (`class10-lms-staging`), confirmed via `supabase projects list` (`status: ACTIVE_HEALTHY`, `region: ap-northeast-2`) |
| **Verified Phase W2 Backup** | [staging_ycaouelfbmxxooaoytxt_20261203T033020Z.dump](file:///D:/Backups/class10lms-staging/staging_ycaouelfbmxxooaoytxt_20261203T033020Z.dump) (`7,416` bytes, SHA-256 `667964011F7B2A5844B72E61C1B345D007ECC4CADC34C501E24761B03BA9F489`, verified via `pg_restore --list`) + companion [staging_ycaouelfbmxxooaoytxt_20261203T033020Z.sql](file:///D:/Backups/class10lms-staging/staging_ycaouelfbmxxooaoytxt_20261203T033020Z.sql) (`5,096` bytes, SHA-256 `8D74FEB8B8A62D40B4950C2C353943F9626B5F8E04CCC23E54A4CC7FC993F90D`) |
| **Staging Edge Secrets Set (Names Only)** | `LMS_ENVIRONMENT` (`staging`), `OTP_PROVIDER` (`local_test_sandbox`), `DEVICE_HASH_SECRET` (fresh 64-hex CSPRNG, redacted), `OTP_HASH_SALT` (fresh 64-hex CSPRNG, redacted) — set via ephemeral `--env-file` immediately shredded/deleted |
| **Paid SMS Provider Secrets** | `MSG91_*` and `TWILIO_*` remain **UNSET (`0` configured)** — zero real SMS or paid provider charges |

---

## 2. Migration Deployment Results (`001`–`014`, Step 3)

Pre-checked exact 14 `.sql` migration files and ran final `supabase db push --remote=ycaouelfbmxxooaoytxt --dry-run`, then executed `supabase db push --remote=ycaouelfbmxxooaoytxt --yes`:

| Migration Version | Filename | Status | Key Deployed Scope |
|---|---|---|---|
| `001` | [001_initial_schema.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/001_initial_schema.sql) | **APPLIED** | `18` core student, payment, device, session, curriculum & audit tables + `set_updated_at()` |
| `002` | [002_rls_policies.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/002_rls_policies.sql) | **APPLIED** | Initial RLS policies + `has_active_subscription(UUID)` + vault table revocations |
| `003` | [003_seed_ap_ts_syllabus_template.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/003_seed_ap_ts_syllabus_template.sql) | **APPLIED** | Starter AP/TS Class 10 syllabus & subscription plans seed |
| `004` | [004_private_stream_provider.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/004_private_stream_provider.sql) | **APPLIED** | Private stream video provider metadata |
| `005` | [005_video_provider_sync.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/005_video_provider_sync.sql) | **APPLIED** | `server_local` video provider constraint sync |
| `006` | [006_admin_portal_cms.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/006_admin_portal_cms.sql) | **APPLIED** | `16` CMS, quiz/exam, notification & admin RBAC tables (`8` roles, AP/TS boards, `2026-2027` academic year) |
| `007` | [007_gamified_video_mcq.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/007_gamified_video_mcq.sql) | **APPLIED** | Gamification & achievement tables (`2` tables) + RLS policies |
| `008` | [008_offline_video_downloads.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/008_offline_video_downloads.sql) | **APPLIED** | Encrypted offline asset & lease tables (`2` tables) + device-unique constraint |
| `009` | [009_phase2_registration_and_plans.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/009_phase2_registration_and_plans.sql) | **APPLIED** | Username/state columns, `chk_subscriptions_status`, `CLASS10_ANNUAL_799` plan |
| `010` | [010_phase4_learning_experience.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/010_phase4_learning_experience.sql) | **APPLIED** | `lesson_concepts`, `lesson_revision_points`, PYQ enhancements + RLS |
| `011` | [011_video_import_jobs.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/011_video_import_jobs.sql) | **APPLIED** | `video_import_jobs` (`service_role` only via `REVOKE ALL`) |
| `012` | [012_student_identity_and_anti_sharing.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/012_student_identity_and_anti_sharing.sql) | **APPLIED** | `6` identity/biometric/telemetry tables, single-device/session/phone partial unique indexes, `chk_student_network_logs_event_kind` (`7` kinds), `3` predicate functions, `3` `service_role`-only `rpc_*` functions |
| `013` | [013_security_remediation_and_grants.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/013_security_remediation_and_grants.sql) | **APPLIED** | `ALTER DEFAULT PRIVILEGES`, RLS/least-privilege table sweep, `rls_auto_enable()` revoke, `guard_profile_role_escalation()`, `rpc_bootstrap_staging_super_admin()` |
| `014` | [014_login_sim_and_face_identity.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/014_login_sim_and_face_identity.sql) | **APPLIED** | `5` login-challenge / SIM / recovery / audit tables, profile lockout/SIM fields, `"identity_recovery_select_own"` RLS policy |

---

## 3. Staging Database, RLS, Grants & Advisors Verification (Step 4)

Verified live against `ycaouelfbmxxooaoytxt` via `supabase migration list` and read-only SQL queries (`pg_class`, `pg_proc`, `pg_policies`, `pg_indexes`, `pg_default_acl`, `supabase db advisors`):

- **Migration History:** `14/14` rows recorded (`001` through `014`, all matched between local and remote).
- **Table & RLS Coverage:** `52` public base tables present; **`0` tables without RLS (`52/52` RLS enabled)**; `21` active RLS policies (including `"identity_recovery_select_own"` on `student_identity_recovery_requests`).
- **Grants & Default Privileges Audit (`pg_class.relacl` & `pg_default_acl`):**
  - **`0` `anon` or `PUBLIC` table grants.**
  - **`0` write (`INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`) privileges for `authenticated`** on any `public` table.
  - **`22` read-only `authenticated=r/postgres` tables** (`21` from Migration `013` + `student_identity_recovery_requests` from Migration `014`); all **`30` vault/admin/internal tables** permit **`postgres` & `service_role` ONLY**.
  - **`6` `pg_default_acl` entries** in `public` revoking default table/function/sequence privileges from `PUBLIC`, `anon`, and `authenticated`.
- **Functions & RPC Permissions (`pg_proc`):**
  - All `10` application/trigger functions use explicit `search_path=pg_catalog, public` (`rls_auto_enable` uses `pg_catalog`).
  - `set_updated_at()`, `rls_auto_enable()`, `guard_profile_role_escalation()`, `rpc_register_verified_device_atomic()`, `rpc_activate_single_session_atomic()`, `rpc_decide_device_replacement()`, and `rpc_bootstrap_staging_super_admin()` are restricted to `postgres`/`service_role` ONLY (`0` `PUBLIC`/`anon`/`authenticated` `EXECUTE` grants).
  - RLS helpers (`has_active_subscription`, `has_verified_identity`, `has_active_registered_device`, `has_entitled_learning_access`) are callable only by `authenticated`/`service_role` and validate `(auth.uid() IS NULL OR auth.uid() = p_user_id)`.
- **Unique Constraints & Identity/Audit Tables:** All `10` `uq_*` indexes (`uq_profiles_phone_e164_verified`, `uq_user_devices_single_active_per_user`, `uq_user_devices_active_key_fingerprint`, `uq_user_sessions_single_active_per_user`, `uq_device_replace_one_pending`, `uq_sim_attempts_provider_ref`, `uq_profiles_username_lower`, `uq_student_video_downloads_active_device`, `uq_lesson_video_assets_default_quality`, `uq_video_import_jobs_active_lesson_url`) plus all `11` identity/audit tables and `chk_student_network_logs_event_kind` (`7` event kinds) verified present.
- **Database Advisors (`supabase db advisors`):** `0` errors; `anon_security_definer_function_executable` warning on `public.rls_auto_enable()` resolved by Migration `013` (only informational `authenticated_security_definer_function_executable` notices for the `4` intentional `has_*` RLS helpers and `16` `auth_rls_initplan` performance lint notices remain).
- **Admin Provisioning Status:** **PENDING** — `public.admin_users` has **`0` rows** (`public.roles` has `8` RBAC roles). No `super_admin` was auto-created in Phase W5; provisioning via `rpc_bootstrap_staging_super_admin` awaits separate approval.

---

## 4. Edge Function Deployment Status (`9 / 9 ACTIVE`, Step 5)

Pre-checked TypeScript compilation across all `9` Edge Functions + `_shared/security.ts` (`esbuild` exit `0`, zero embedded production URLs/secrets), then deployed strictly to `ycaouelfbmxxooaoytxt` (`--use-api --yes`):

| # | Function Slug | Status | Version | JWT Gateway Check | Verified Bundle / Purpose |
|---|---|---|---|---|---|
| 1 | `otp-send` | **ACTIVE** | `1` | `verify_jwt: true` | Sandbox OTP (`local_test_sandbox` only), rate limits, unique phone conflict check |
| 2 | `otp-verify` | **ACTIVE** | `1` | `verify_jwt: true` | Canonical HMAC OTP validation, max-attempt & expiry enforcement |
| 3 | `device-challenge` | **ACTIVE** | `1` | `verify_jwt: true` | CSPRNG nonce issuance into `device_challenges` |
| 4 | `device-bind` | **ACTIVE** | `1` | `verify_jwt: true` | ECDSA P-256 signature verification + `rpc_register_verified_device_atomic` |
| 5 | `session-activate` | **ACTIVE** | `1` | `verify_jwt: true` | Single-session activation + mandatory `X-Device-Key-Fingerprint` check |
| 6 | `session-heartbeat` | **ACTIVE** | `1` | `verify_jwt: true` | Active session/device continuity + non-blocking IP change tracking |
| 7 | `face-verify` | **ACTIVE** | `1` | `verify_jwt: true` | Prototype face challenge/verify, raw-image blocker, spoof event logging |
| 8 | `device-replacement` | **ACTIVE** | `1` | `verify_jwt: true` | Pending replacement submission + one-pending-request enforcement |
| 9 | `network-telemetry` | **ACTIVE** | `1` | `verify_jwt: true` | `7`-kind telemetry validation, device ownership check, multi-IP/country flagging |

---

## 5. Post-Deployment Staging Validation Results (Step 6 — `13 / 13 PASS`)

Executed live HTTP & database tests against `https://ycaouelfbmxxooaoytxt.supabase.co` using disposable QA staging users (`qa-w5-*@class10lms.invalid`), with complete cleanup verified afterward (`0` `auth.users`, `0` `profiles`, `0` `user_devices`, `0` `user_sessions`, `0` `student_login_challenges` remaining):

| Test Case | Execution Method | Actual Observed Result |
|---|---|---|
| **1. Unauthenticated Edge Rejection** | `POST /functions/v1/otp-send` without JWT | **PASS** — Rejected `HTTP 401` |
| **2. OTP Sandbox Request** | `POST /functions/v1/otp-send` (`local_test_sandbox`) | **PASS** — `HTTP 200`, `providerMode=local_test_sandbox`, `simPresenceVerified=false` *(no real SMS sent)* |
| **3. Incorrect OTP & Max Attempt Limit** | `5` wrong `'000000'` submissions + `6th` attempt | **PASS** — Attempts `1–5` returned `HTTP 400 INVALID_OTP_CODE`; attempt `6` blocked `HTTP 429 OTP_ATTEMPTS_EXCEEDED` |
| **4. Expired OTP Rejection** | Backdated `mobile_verification_otps.expires_at` -> `otp-verify` | **PASS** — Rejected `HTTP 400 OTP_EXPIRED` |
| **5. OTP Sandbox Verification** | Valid `devSandboxOtp` -> `POST /functions/v1/otp-verify` | **PASS** — `HTTP 200`, `verified=true`, `verificationMethod=otp_sandbox` |
| **6. Device Challenge** | `POST /functions/v1/device-challenge` (`first_bind`) | **PASS** — `HTTP 200`, nonce issued (`120s` TTL) |
| **7. Device Binding & Replay Guard** | ECDSA P-256 signature -> `device-bind`, then nonce replay | **PASS** — `HTTP 200` device bound (`keystoreBacked: true`); replay rejected `HTTP 400` |
| **8. Session Activation** | Wrong `publicKeyFingerprint` (`403`), then valid key -> `session-activate` | **PASS** — Mismatch blocked `HTTP 403 DEVICE_KEY_MISMATCH`; valid key returned `HTTP 200` active session |
| **9. Session Heartbeat** | `POST /functions/v1/session-heartbeat` | **PASS** — `HTTP 200`, `active=true` |
| **10. Network Telemetry** | `ip_change` event + invalid `eventKind` -> `network-telemetry` | **PASS** — `ip_change` persisted `HTTP 200`; invalid kind rejected `HTTP 400 INVALID_EVENT_KIND` |
| **11. Face Verification Failures** | Raw image payload, `spoof_suspected`, and `liveness_failed` -> `face-verify` | **PASS** — Raw image blocked `HTTP 400 RAW_BIOMETRIC_IMAGE_FORBIDDEN`; spoof blocked `HTTP 403 SPOOF_DETECTED`; liveness failure returned `HTTP 403 FACE_VERIFICATION_FAILED` |
| **12. Device Replacement Auth** | `device-replacement` + duplicate + student `/rest/v1/rpc/rpc_decide_device_replacement` | **PASS** — Initial `HTTP 201` (`status=pending`), duplicate `HTTP 409 REPLACEMENT_ALREADY_PENDING`, direct student RPC call blocked `HTTP 403` |
| **13. Login Challenge Binding** | `LoginChallengeService` bound to live staging `student_login_challenges` | **PASS** — Persisted on `ycaouelfbmxxooaoytxt`; swapped `rawDeviceId` blocked (`CHALLENGE_DEVICE_MISMATCH`) and swapped `deviceKeyFingerprint` blocked (`CHALLENGE_DEVICE_KEY_MISMATCH`); **no Express student JWT issued** |

*(Errors encountered & resolved during validation script authoring: QA profile insert required non-null `student_code`, `otp-verify` returns `data.verified` rather than `data.phoneVerified`, and `device-replacement` returns `HTTP 201` on creation; script assertions were updated accordingly with zero server/DB defects found.)*

---

## 6. Production Isolation Confirmation (Step 7)

- **Production Supabase (`hxllgasepsxrpsonljct`):** **UNTOUCHED** — zero reads, writes, migrations, secrets, or Edge Function deployments.
- **Production Render (`srv-dc41v1vf3r2c73a29agg`):** **UNTOUCHED** — zero access or modifications.
- **Render Staging Deployment:** **NOT EXECUTED** (scoped out of Phase W5).
- **Real SMS / Paid Providers:** **NONE USED** (`OTP_PROVIDER=local_test_sandbox`, `MSG91_*` & `TWILIO_*` unset).
- **Git Push:** **NONE EXECUTED**.

---

## 7. Next Recommended Phase

**Phase W6 — Approval-Gated Staging Render Deployment & Admin Bootstrap:**
1. Share or generate aligned staging backend secrets (`DEVICE_HASH_SECRET`, `OTP_HASH_SALT` synced between `ycaouelfbmxxooaoytxt` and Render `class10-lms-staging-api`, plus `JWT_*`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, Razorpay `rzp_test_*`, `FRENZINE_INTERNAL_SECRET`).
2. Obtain approval to provision Render staging services (`class10-lms-staging-api`, `class10-lms-frenzine-staging`, `class10-lms-admin-staging`), seed the single staging `super_admin` via `rpc_bootstrap_staging_super_admin`, rebuild the Android staging APK targeting the live staging API URL, and execute Phase W7 end-to-end QA on the physical Android device (`10BD750FUC0006P`).
