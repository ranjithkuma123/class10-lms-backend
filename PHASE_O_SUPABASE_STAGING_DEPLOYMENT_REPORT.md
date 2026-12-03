# PHASE O — SUPABASE STAGING DEPLOYMENT & SECURITY INTEGRATION REPORT

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Target Staging Environment:** Supabase `class10-lms-staging` (`ref: ycaouelfbmxxooaoytxt`, region `ap-northeast-2`) + Render Staging ([render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml))  
**Core Security Requirement:** **ONE STUDENT = ONE ACCOUNT = ONE REGISTERED ANDROID DEVICE = ONE ACTIVE SESSION**  
**Production Isolation Confirmation:** Zero commands, queries, tokens, or edits touched **Production Supabase (`hxllgasepsxrpsonljct`)** or **Production Render (`srv-dc41v1vf3r2c73a29agg`)**.

---

## Execution Status Distinction (Prepared vs Deployed vs Tested)

| Lifecycle Stage | Current Status | Details |
|---|---|---|
| **Prepared & Audited Locally** | **COMPLETE** | Phase L–N reports verified; SQL migrations `001`–`012` & rollbacks audited; all `9` Edge Functions + `_shared/security.ts` syntax-checked (`10/10` pass via `esbuild`) & audited; `render.staging.yaml`, `env.js`, and staging env matrices audited; deployment, backup/rollback, & 12-case validation plans prepared. |
| **Deployed to Staging (`ycaouelfbmxxooaoytxt`)** | **NOT DEPLOYED (Gated)** | Stopping cleanly for your explicit approval per Step 4 & strict restrictions. Also, local `supabase` / `render` / `psql` CLIs and staging credentials (`SUPABASE_ACCESS_TOKEN`, `RENDER_API_KEY`, `SUPABASE_DB_URL`) are not installed/configured on this workstation. |
| **Tested on Live Staging / Physical Phone** | **NOT TESTED YET** | Automated local suites passed (`45/45` frontend, `21/21` backend Phases B–N security tests on Express/PGlite, `35/35` Android JVM), while live remote staging integration (`ycaouelfbmxxooaoytxt`) and interactive `10BD750FUC0006P` hardware tests await your approval. |

---

## 1. Phase N Readiness & Blocker Assessment (Step 1)

Reviewed [PHASE_L_ANDROID_AND_STAGING_READINESS_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_L_ANDROID_AND_STAGING_READINESS_REPORT.md), [PHASE_M_ANDROID_BUILD_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_M_ANDROID_BUILD_REPORT.md), and [PHASE_N_PHYSICAL_ANDROID_TEST_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_N_PHYSICAL_ANDROID_TEST_REPORT.md):

- **Phase M Android Build Status:** **PASSED** (`.\gradlew.bat testDebugUnitTest`: `35/35` passed; `.\gradlew.bat assembleDebug`: fresh `49,167,853`-byte / `46.89 MB` [app-debug.apk](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/app-debug.apk) built `12/02/2026 19:55:13` with Phase L Kotlin symbols + ML Kit libs + valid v2 signature).
- **Phase N Automated Security Suites Status:** **PASSED (`0` identity/anti-sharing security failures)** — Backend `22/24` files (`68/70` tests, with **`8/8` Phases B–N security suites / `21/21` tests passing 100%** and `2` untouched legacy Phase 13 / 15.3 media failures); Frontend `14/14` files (`45/45` tests passed); `0` secrets/JWTs exposed in APK assets or `98` frontend/admin files.
- **Phase N Physical Device Status:** Read-only ADB check verified `10BD750FUC0006P` (`vivo iQOO I2223`, Android `15` API `35`) compatible, while interactive hardware tests (**A–E**) remain **BLOCKED** pending approval to rebuild with a non-production API URL and install onto `10BD750FUC0006P`.

### Security & Deployment Blockers Identified (Must Address Before Staging Cutover)

| ID | Severity | Component / Files | Blocker Summary |
|---|---|---|---|
| **BLK-01** | **CRITICAL** | [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml#L31-L32), [env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js#L133-L140), [mobileVerificationService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/mobileVerificationService.js#L35-L40) | **`NODE_ENV=production` Default Conflict on Staging:** Staging runs with `NODE_ENV=production`, which automatically enables `ENFORCE_MOBILE_OTP_GATE=true` and `ENFORCE_STRICT_DEVICE_HEADER=true` while blocking `OTP_PROVIDER=local_test_sandbox` (`503 OTP_PROVIDER_NOT_CONFIGURED`) unless `ALLOW_SANDBOX_OTP_IN_PROD=true` (for Stage 2 QA) or `ENFORCE_MOBILE_OTP_GATE=false` (for initial Stage 1 dark launch) is explicitly configured. |
| **BLK-02** | **HIGH** | [012_student_identity_and_anti_sharing.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/012_student_identity_and_anti_sharing.sql#L302-L303), [network-telemetry/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/network-telemetry/index.ts#L52-L58), [authService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/authService.js#L463), [devices.routes.js](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/devices.routes.js#L62) | **Schema `CHECK` Constraint Mismatch on `student_network_logs.event_kind` (`SQLSTATE 23514`):** Migration `012` restricts `event_kind` to `('login', 'network_change', 'refresh', 'heartbeat', 'suspicious_attempt')`, whereas BOTH Express (`authService.js`, `devices.routes.js`, `deviceReplacementService.js`) and Edge Function `network-telemetry` send `'ip_change'` (and `'playback'`). On live staging PostgreSQL (`ycaouelfbmxxooaoytxt`), IP transitions during `/auth/session/heartbeat` or `/devices/network-log` will trigger `23514 check_violation` (HTTP `500` in Express; silent dropped insert in `network-telemetry`). PGlite tests missed this because `phase_e`/`phase_hi` used `InMemoryDataStore`. |
| **BLK-03** | **HIGH** | [device-bind/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/device-bind/index.ts#L91), [session-activate/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/session-activate/index.ts#L29), [session-heartbeat/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/session-heartbeat/index.ts#L29), [device-replacement/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/device-replacement/index.ts#L59) | **`DEVICE_HASH_SECRET` Fallback Risk & Express/Edge Parity:** Those 4 Edge Functions use `Deno.env.get('DEVICE_HASH_SECRET') \|\| Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') \|\| ''`. If `DEVICE_HASH_SECRET` is omitted from `ycaouelfbmxxooaoytxt` Edge secrets while set on Render `class10-lms-staging-api`, `device_id_hash` values will mismatch (`DEVICE_NOT_REGISTERED`), and Edge Functions will use `SUPABASE_SERVICE_ROLE_KEY` as an HMAC key. Also `otp-send`/`otp-verify` salt with `OTP_HASH_SALT \|\| userId` while Express salts with `${DEVICE_HASH_SECRET}:${userId}`, preventing cross-path OTP verification. |
| **BLK-04** | **HIGH** | [frontend/src/config/env.js](file:///d:/Downloads/Android%20apk%20file/frontend/src/config/env.js#L44), [lmsApi.js](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/lmsApi.js#L19-L60), [supabaseClient.js](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/supabaseClient.js#L41-L55) | **Frontend Direct-Supabase Auth Token Gap:** Setting `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` (as templated in `frontend/.env.staging.example`) flips `isDirectSupabaseEnabled = true`, routing OTP/device/face/heartbeat calls to Supabase Edge Functions expecting Supabase Auth JWTs (`supabase.auth.getUser`). However, `lmsApi.register()`/`login()` still hit Express `/api/v1/auth/*` and store Express HS256 JWTs, leaving `client.auth.getSession()` empty (`401 Missing Bearer token`). Keep `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` **unset** in Express-staging APK builds until login uses Supabase Auth. |
| **BLK-05** | **MEDIUM** | Local Operator Tooling & Remote Access | Neither `supabase` CLI (`npx` offline cache missing), `render` CLI, `psql`, `pg_dump`, `supabase/config.toml`, nor `SUPABASE_ACCESS_TOKEN` / `RENDER_API_KEY` / `SUPABASE_DB_URL` exist on this Windows machine, preventing live remote introspection of `ycaouelfbmxxooaoytxt` or `class10-lms-staging-api` without operator authentication. |
| **BLK-06** | **MEDIUM** | Phase N Physical Hardware Gate | No physical Android test has executed against non-prod infrastructure yet; [app-debug.apk](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/app-debug.apk) still embeds production default `https://class10-lms-backend.onrender.com/api/v1` and must be rebuilt targeting staging/local before install. |

---

## 2. Staging Configuration Audit (Step 2)

### 2.1 Local Repository & Infrastructure State Inspected
- **Supabase Project Target (Codebase Config):** [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml#L3-L45) and [backend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example#L2-L19) consistently target `https://ycaouelfbmxxooaoytxt.supabase.co` (`class10-lms-staging`, `ap-northeast-2`). Zero hardcoded occurrences of `hxllgasepsxrpsonljct` exist anywhere in source, SQL, or `.env*` templates.
- **Unlinked Workspace Safety:** No `supabase/config.toml` or `.supabase` credential state exists locally, protecting against accidental `db push` to any unintended project.
- **Live Remote Migration History / Tables / Policies (`ycaouelfbmxxooaoytxt`):** **UNABLE TO QUERY LIVE REMOTE STATE FROM THIS WORKSTATION** (`supabase`, `psql`, `pg_dump`, and `SUPABASE_ACCESS_TOKEN` are not present locally; no Supabase MCP tool is attached). Audit of tables, functions, triggers, and RLS (`001`–`012`) below is based on sequential PostgreSQL `PGlite` validation plus full local source inspection. Prior [PHASE_15_1_SUPABASE_CONFIGURATION_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_1_SUPABASE_CONFIGURATION_REPORT.md) notes migrations `001`–`011` were scoped earlier; confirm actual `supabase_migrations.schema_migrations` state on `ycaouelfbmxxooaoytxt` before running `012`.
- **Render Staging Blueprint ([render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml)) Audit:**
  - Defines 3 staging services with `autoDeployTrigger: off`: `class10-lms-staging-api` (`web`, Docker, `singapore`, `/var/data/class10lms` 10 GB disk), `class10-lms-frenzine-staging` (`pserv`, Docker, `FRENZINE_DISABLE_PUBLIC_UI=true`), and `class10-lms-admin-staging` (`static`, `VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1/admin`).
  - **Config Gaps in [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml):** Currently tracks `branch: main` (lines `21, 131, 176`) rather than `staging`, and lacks explicit entries for Phase C–K backend variables (`OTP_PROVIDER`, `ALLOW_SANDBOX_OTP_IN_PROD`, `ENFORCE_MOBILE_OTP_GATE`, `ENFORCE_STRICT_DEVICE_HEADER`).
- **CORS & Auth Header Parity:**
  - Express [security.js](file:///d:/Downloads/Android%20apk%20file/backend/src/middleware/security.js#L16-L42) validates origins strictly against `ALLOWED_ORIGINS` (supports `CORS_ALLOWED_ORIGINS` alias) and permits `X-Device-Id`, `X-Device-Key-Fingerprint`, `X-Network-Type`, `X-App-Version`, and `X-Play-Integrity-Token`.
  - Edge Functions [_shared/security.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts#L3-L7) permit `authorization, x-client-info, apikey, content-type, x-device-id, x-device-key-fingerprint, x-app-version, x-network-type`, with wildcard `'Access-Control-Allow-Origin': '*'` (`POST, OPTIONS`).
- **Environment Variable Consistency (`NODE_ENV=production` & OTP Enforcement):**
  - Do **not** enable `ENFORCE_MOBILE_OTP_GATE=true` on `class10-lms-staging-api` before configuring sandbox OTP safely: under `NODE_ENV=production` ([env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js#L133-L140)), leaving `ENFORCE_MOBILE_OTP_GATE` unset defaults it to `true` and leaves `ALLOW_SANDBOX_OTP_IN_PROD` at `false`, causing `OTP_PROVIDER=local_test_sandbox` to throw `503 OTP_PROVIDER_NOT_CONFIGURED`.
  - **Recommended Phased Staging Vars:**
    - *Stage 1 (Dark Launch right after Migration `012`):* `NODE_ENV=production`, `OTP_PROVIDER=local_test_sandbox`, `ENFORCE_MOBILE_OTP_GATE=false`, `ENFORCE_STRICT_DEVICE_HEADER=false`.
    - *Stage 2 (Sandbox OTP & Enforcement QA — zero real SMS):* Keep `OTP_PROVIDER=local_test_sandbox`, set `ALLOW_SANDBOX_OTP_IN_PROD=true` (staging **only**), and switch `ENFORCE_MOBILE_OTP_GATE=true` + `ENFORCE_STRICT_DEVICE_HEADER=true`. In Supabase Edge Secrets on `ycaouelfbmxxooaoytxt`, set `LMS_ENVIRONMENT=staging` and `OTP_PROVIDER=local_test_sandbox`.
- **`DEVICE_HASH_SECRET` Parity Verification:** Not remotely inspectable yet (`SUPABASE_ACCESS_TOKEN` and `RENDER_API_KEY` absent). Must inject the exact same freshly generated 64-char hex secret into Render (`class10-lms-staging-api`) and Supabase (`ycaouelfbmxxooaoytxt`) before activating Edge Functions.

---

## 3. Migration Review (Step 3)

Inspected [012_student_identity_and_anti_sharing.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/012_student_identity_and_anti_sharing.sql) (`1,013` lines) and [012_student_identity_and_anti_sharing.rollback.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/012_student_identity_and_anti_sharing.rollback.sql) (`67` lines) against prerequisite migrations `001`–`011`:

| Audit Area | Assessment | Verified Details & Findings |
|---|---|---|
| **Prerequisites (`001`–`011`)** | **COMPATIBLE** | Requires `profiles` (`account_status`, `last_active_at` added in `006`), `user_devices` (`UNIQUE(user_id, device_id_hash)` in `001`), `user_sessions` (`001`), `security_events` (`001`), `admin_users` / `admin_audit_logs` (`006`), `set_updated_at()` (`001`), and `has_active_subscription(UUID)` (`002`). Verify `001`–`011` are already applied on `ycaouelfbmxxooaoytxt` first. |
| **Non-Destructive Safety** | **SAFE (With State Side-Effect Note)** | Zero `DROP TABLE` / `DELETE` / `TRUNCATE` on student data. Before creating unique partial indexes, lines `83–94` and `129–140` deactivate older duplicate active devices (`migration_012_enforce_single_device`) and sessions (`migration_012_enforce_single_session`), keeping each user's most recent row intact. Note: rollback does not re-activate those archived duplicate rows — hence pre-migration DB snapshot is mandatory. |
| **Schema & Face Consent Columns** | **VERIFIED** | `public.profiles` adds `phone_e164`, `phone_verified`, `phone_verified_at`, `phone_verification_method`, `face_enrolled`, `face_enrolled_at`, `face_consent_granted`, `face_consent_at`, `face_consent_version`, `face_last_verified_at`, `last_login_ip`, `last_network_type` + E.164 regex check. Biometric table `student_face_templates` stores ciphertext + `template_sha256` + consent fields; raw photos have zero columns anywhere. |
| **Unique Constraints (MAX=1)** | **VERIFIED** | DB partial unique indexes eliminate concurrency races: `uq_profiles_phone_e164_verified`, `uq_user_devices_single_active_per_user`, `uq_user_devices_active_key_fingerprint`, `uq_user_sessions_single_active_per_user`, `uq_device_replace_one_pending`. |
| **RLS & Table Privileges** | **VERIFIED** | RLS enabled across all 6 new tables. `mobile_verification_otps`, `device_challenges`, and `student_face_templates` have `REVOKE ALL ... FROM anon, authenticated`. `device_replacement_requests`, `face_verification_attempts`, `student_network_logs`, `profiles`, `user_devices`, and `subscriptions` revoke all client writes (`REVOKE INSERT, UPDATE, DELETE`) and restrict `SELECT` to `auth.uid() = user_id` (`authenticated`). |
| **RPC Security & Permissions** | **VERIFIED** | `rpc_register_verified_device_atomic` (`FOR UPDATE` profile lock + revoked self-reactivation block + `r.new_device_id_hash = p_device_id_hash` anti-hijack guard), `rpc_activate_single_session_atomic`, and `rpc_decide_device_replacement` have `REVOKE ALL ... FROM PUBLIC, anon, authenticated` and `GRANT EXECUTE ... TO service_role` only. Helper predicates (`has_verified_identity`, `has_active_registered_device`, `has_entitled_learning_access`) enforce `(auth.uid() IS NULL OR auth.uid() = p_user_id)` and revoke `PUBLIC`/`anon`. |
| **Rollback Completeness** | **VERIFIED** | `012.rollback.sql` cleanly drops all 6 functions, 6 new tables, trigger, partial indexes, constraints, and added columns on `profiles`, `user_devices`, `user_sessions` (preserving subscriptions, offline downloads, & curriculum). |
| **Pre-Deploy Schema Fix Required** | **ACTION NEEDED (`BLK-02`)** | Line `303` (`chk` on `student_network_logs.event_kind`) excludes `'ip_change'` and `'playback'` emitted by Express (`authService.js`, `devices.routes.js`) and Edge `network-telemetry`. Harmonize the allowed list (either include `'ip_change', 'playback'` in the SQL `CHECK` constraint or normalize `'ip_change' -> 'network_change'` in backend/Edge code) **before** deploying/running live heartbeat & network logging against Staging PostgreSQL. |

---

## 4. Edge Function Audit (Step 5 — All 9 Functions + Shared Module)

Verified `esbuild` TypeScript compilation (`10/10` files clean, exit `0`) and audited auth, env vars, DB operations, and error handling across [supabase/functions/](file:///d:/Downloads/Android%20apk%20file/supabase/functions):

| Function / Module | Auth & Ownership Guard | Environment Variables Read | Error Handling & Audit Notes |
|---|---|---|---|
| [_shared/security.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts) | `requireAuthenticatedStudent` via `supabase.auth.getUser(jwt)` + `SUPABASE_ANON_KEY` | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `OTP_PROVIDER`, `LMS_ENVIRONMENT`, `MSG91_*`, `TWILIO_*` | Fails closed on `local_test_sandbox` when `LMS_ENVIRONMENT=production`. Includes `x-device-key-fingerprint` in `corsHeaders`. Uses `'Access-Control-Allow-Origin': '*'`. |
| [otp-send/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/otp-send/index.ts) | `requireAuthenticatedStudent`; enforces unique verified phone (`409`), 30s cooldown & 5/15m limit (`429`) | Shared env + `OTP_HASH_SALT` (fallback `auth.user.id`) | Discloses `simPresenceVerified: false`. Rejects sandbox in prod. Check: fails cleanly `503` on missing SMS config. Discrepancy with Express salt (`OTP_HASH_SALT` vs `DEVICE_HASH_SECRET:userId`). |
| [otp-verify/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/otp-verify/index.ts) | `requireAuthenticatedStudent`; atomic `consumed_at IS NULL` check (`409 OTP_ALREADY_USED`), max-attempts guard | Shared env + `OTP_HASH_SALT` | Maps Postgres `23505` duplicate phone to `409 PHONE_ALREADY_IN_USE`. Increments `attempt_count` safely with `.lt('attempt_count', max)`. |
| [device-challenge/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/device-challenge/index.ts) | `requireAuthenticatedStudent` | Shared env only | Issues 32-byte random hex nonce (2m TTL) in `device_challenges`. Checks DB insert error cleanly. |
| [device-bind/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/device-bind/index.ts) | `requireAuthenticatedStudent` + single-use challenge consume + ECDSA P-256 (`DER`/`IEEE-P1363`) SPKI signature verification + atomic RPC | Shared env + `DEVICE_HASH_SECRET` (**falls back to `SUPABASE_SERVICE_ROLE_KEY`!**) | **Risk (`BLK-03`):** Replace silent `SUPABASE_SERVICE_ROLE_KEY` fallback or ensure `DEVICE_HASH_SECRET` is mandatory on `ycaouelfbmxxooaoytxt`. |
| [session-activate/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/session-activate/index.ts) | `requireAuthenticatedStudent` + active device match + mandatory `x-device-key-fingerprint` check when `keystore_backed` + `rpc_activate_single_session_atomic` | Shared env + `DEVICE_HASH_SECRET` (**fallback risk `BLK-03`**) | Logs `SESSION_KEY_FINGERPRINT_MISMATCH` critical event on mismatch; denies other-device takeover (`403 CONCURRENT_SESSION_DENIED`). |
| [session-heartbeat/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/session-heartbeat/index.ts) | `requireAuthenticatedStudent` + active unrevoked session + active device + mandatory key fingerprint check when `keystore_backed` | Shared env + `DEVICE_HASH_SECRET` (**fallback risk `BLK-03`**) | Checks `{ error: hbErr }` on heartbeat update (`500`). Updates IP continuity smoothly without auto-blocking carrier/hotspot changes. |
| [face-verify/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/face-verify/index.ts) | `requireAuthenticatedStudent` + active `user_devices` check (`403`) + raw image field blocker (`400`) + single-use `challengeNonce` + active `student_face_templates` check (`409`) | Shared env only | Enforces explicit `consentGranted === true` on enroll; thresholds (`liveness >= 0.65`, `similarity >= 0.78`); prototype flags `prototypeMode: true`, `commercialProductionApproved: false`. |
| [device-replacement/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/device-replacement/index.ts) | `requireAuthenticatedStudent` + one-pending guard (`409`) | Shared env + `DEVICE_HASH_SECRET` (**fallback risk `BLK-03`**) | Hashes `newDeviceId` cleanly for admin review (`r.new_device_id_hash`). Note: students whose sole registered device was lost lack an active session unless using pre-authorized session or support escalation. |
| [network-telemetry/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/network-telemetry/index.ts) | `requireAuthenticatedStudent` | Shared env only | **Pre-Deploy Fix (`BLK-02`):** Uses invalid default `'ip_change'` & `'playback'` against `012` CHECK constraint (`'login', 'network_change', 'refresh', 'heartbeat', 'suspicious_attempt'`), ignores DB insert `{ error }`, and accepts unverified `body.deviceId`. |

---

## 5. Required Staging Secrets & Environment Matrix (Names Only — Zero Secret Values)

### 5.1 Supabase Edge Function Secrets (`class10-lms-staging` — `ycaouelfbmxxooaoytxt` ONLY)
- **Platform-Provided / Built-In:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- **Manually Set via `supabase secrets set --project-ref ycaouelfbmxxooaoytxt`:**
  - `LMS_ENVIRONMENT` (`staging` — non-secret flag permitting `local_test_sandbox`)
  - `OTP_PROVIDER` (`local_test_sandbox` — zero-cost / zero-SMS for staging QA)
  - `DEVICE_HASH_SECRET` (**64-char random hex — MUST match Render `class10-lms-staging-api` `DEVICE_HASH_SECRET` verbatim**)
  - `OTP_HASH_SALT` (**64-char random hex — independent staging salt**)
  - *(Leave `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` unset until paid SMS onboarding is explicitly approved)*

### 5.2 Render Backend (`class10-lms-staging-api`) Secret Names
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` *(staging `ycaouelfbmxxooaoytxt` ONLY)*
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DEVICE_HASH_SECRET` *(identical `DEVICE_HASH_SECRET` as Edge Secrets)*
- `RAZORPAY_KEY_ID` (`rzp_test_*`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` *(with `RAZORPAY_MODE=test`)*
- `FRENZINE_INTERNAL_SECRET` / `FRENZINE_WORKER_SECRET` *(shared with `class10-lms-frenzine-staging`)*
- Staging Auth/OTP Non-Secret Flags: `NODE_ENV=production`, `OTP_PROVIDER=local_test_sandbox`, `ALLOW_SANDBOX_OTP_IN_PROD=true` *(Stage 2 QA only; use `ENFORCE_MOBILE_OTP_GATE=false` & `ENFORCE_STRICT_DEVICE_HEADER=false` during Stage 1 initial deploy)*

### 5.3 Frontend / Admin Portal Staging Build Vars (Public Only — Zero Secrets)
- `admin-portal` (`class10-lms-admin-staging`): `VITE_API_BASE_URL`
- Student QA APK (`frontend`): `VITE_API_BASE_URL` *(keep `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and any `VITE_SUPABASE_SERVICE_ROLE_KEY` **unset** during Express staging QA per `BLK-04`)*

---

## 6. Exact Deployment Commands (Approval-Gated — NOT EXECUTED)

> [!CAUTION]
> **DO NOT EXECUTE** any command below until: (1) you explicitly approve staging deployment, (2) `BLK-02` (`student_network_logs.event_kind`) fix is approved/applied if live heartbeat IP logging is needed, (3) a verified staging database backup exists, and (4) `supabase` CLI is authenticated against **ONLY** staging ref `ycaouelfbmxxooaoytxt` (never `hxllgasepsxrpsonljct`).

### Step A — Install/Authenticate Tooling & Verify Target Isolation (Operator Machine)
```powershell
# Verify staging project list and ensure production hxllgasepsxrpsonljct is NEVER linked
npx supabase login
npx supabase link --project-ref ycaouelfbmxxooaoytxt
npx supabase migration list --linked
```

### Step B — Mandatory Pre-Migration Staging Backup (Create Recovery Point First)
1. In **Supabase Dashboard (`class10-lms-staging` / `ycaouelfbmxxooaoytxt`) -> Database -> Backups**, trigger/verify a manual backup or confirm latest PITR/snapshot timestamp before touching schema.
2. Take a local encrypted logical backup from Staging DB (`psql`/`pg_dump` or Supabase CLI dump — storing connection URI in memory only, never writing secrets to workspace):
```powershell
# Replace <STAGING_DB_URL> interactively with class10-lms-staging pooler/direct Postgres URI ONLY
npx supabase db dump --linked --file "staging_ycaouelfbmxxooaoytxt_pre_012_backup.sql"
# Verify dump file is non-empty and inspect migration_011 presence before proceeding
```

### Step C — Migration Dry-Run & Apply (`012_student_identity_and_anti_sharing.sql`)
```powershell
Set-Location "D:\Downloads\Android apk file"

# 1. Inspect pending migrations in dry-run mode (confirm ONLY expected staging migrations appear)
npx supabase db push --linked --dry-run

# 2. Apply migrations cleanly after reviewing dry-run output
npx supabase db push --linked
```

### Step D — Generate Staging Secrets (`DEVICE_HASH_SECRET` Parity) & Deploy 9 Edge Functions
```powershell
# 1. Generate TWO distinct 64-char hex staging secrets in PowerShell memory (do NOT print or commit to repo files)
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$b1 = New-Object byte[] 32; $rng.GetBytes($b1); $STAGE_DEVICE_HASH_SECRET = ([System.BitConverter]::ToString($b1) -replace '-','').ToLower()
$b2 = New-Object byte[] 32; $rng.GetBytes($b2); $STAGE_OTP_HASH_SALT   = ([System.BitConverter]::ToString($b2) -replace '-','').ToLower()

# Paste the SAME $STAGE_DEVICE_HASH_SECRET manually into Render -> class10-lms-staging-api -> Environment -> DEVICE_HASH_SECRET

# 2. Configure staging Supabase Edge Function secrets (ycaouelfbmxxooaoytxt ONLY; zero SMS providers)
npx supabase secrets set --project-ref ycaouelfbmxxooaoytxt `
  LMS_ENVIRONMENT=staging `
  OTP_PROVIDER=local_test_sandbox `
  DEVICE_HASH_SECRET="$STAGE_DEVICE_HASH_SECRET" `
  OTP_HASH_SALT="$STAGE_OTP_HASH_SALT"

# 3. Clear temporary secret variables from shell memory once set
Remove-Variable STAGE_DEVICE_HASH_SECRET, STAGE_OTP_HASH_SALT, b1, b2

# 4. Deploy all 9 Phase B-I Edge Functions (staging ref explicit)
npx supabase functions deploy otp-send otp-verify device-challenge device-bind session-activate session-heartbeat face-verify device-replacement network-telemetry --project-ref ycaouelfbmxxooaoytxt --use-api
```

### Step E — Render Staging Service Configuration (Manual Dashboard Sync — Off Limits to Auto-Deploy Prod)
1. Confirm `class10-lms-staging-api` (`staging` branch), `class10-lms-frenzine-staging`, and `class10-lms-admin-staging` target `https://ycaouelfbmxxooaoytxt.supabase.co`.
2. Verify `DEVICE_HASH_SECRET` matches Supabase Edge Secrets verbatim.
3. **Stage 1 Dark Launch Env:** Set `ENFORCE_MOBILE_OTP_GATE=false`, `ENFORCE_STRICT_DEVICE_HEADER=false`, `OTP_PROVIDER=local_test_sandbox`, `RAZORPAY_MODE=test` -> trigger manual deploy of `class10-lms-staging-api`.
4. **Stage 2 QA Enforcement Env:** After verifying `/health` and migration stability, set `ALLOW_SANDBOX_OTP_IN_PROD=true` (staging QA only), `ENFORCE_MOBILE_OTP_GATE=true`, `ENFORCE_STRICT_DEVICE_HEADER=true`.

---

## 7. Backup and Rollback Plan

1. **Database Rollback (Migration `012`):**
   - Run [012_student_identity_and_anti_sharing.rollback.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/012_student_identity_and_anti_sharing.rollback.sql) against `ycaouelfbmxxooaoytxt` via Supabase SQL Editor or `psql`: drops `012` functions, 6 security tables, indexes, and new columns on `profiles`/`user_devices`/`user_sessions` while preserving existing profiles, subscriptions, offline downloads, and curriculum.
   - **Duplicate Device/Session State Recovery:** Because `012` deactivates duplicate active devices/sessions via `UPDATE`, restore from the pre-migration Step B `staging_ycaouelfbmxxooaoytxt_pre_012_backup.sql` / Supabase Backup snapshot if pre-012 duplicate active rows must also be re-enabled.
2. **Edge Function Rollback:**
   - Remove unused/faulty staging Edge Functions via `npx supabase functions delete <name> --project-ref ycaouelfbmxxooaoytxt` (zero impact on Express API routes when `VITE_SUPABASE_URL` is unset).
3. **Backend API Instant Safe Degradation:**
   - Set `ENFORCE_MOBILE_OTP_GATE=false` and `ENFORCE_STRICT_DEVICE_HEADER=false` in `class10-lms-staging-api`, or click **Rollback to previous deploy** in Render Dashboard for `class10-lms-staging-api`.

---

## 8. Staging Validation Plan — 12 Mandatory Tests (Step 6 — Prepared Only, Synthetic Test Accounts)

Use disposable staging accounts (`qa.stg.a@example.com` / `+919876540101` on `10BD750FUC0006P`, `qa.stg.b@example.com` / `+919876540102` on 2nd device/client, plus a staging `teacher` vs `super_admin` test account). Never test with real student accounts or real SMS.

| # | Scenario | Validation Method on Staging (`ycaouelfbmxxooaoytxt` + Staging API) | Expected Result | Current Status |
|---|---|---|---|---|
| **1** | **Student registration** | Register Student A via staging API (`9876540101`, `AP`, Device 1 metadata) | `201 Created`; `profiles` created with `phone_e164=+919876540101`, `phone_verified=false`, `account_status='active'`. | **Prepared / Not Executed** |
| **2** | **OTP verification (sandbox mode)** | Call `/auth/otp/send` (or `otp-send` Edge Fn) -> inspect `devSandboxOtp` -> test wrong OTP, 30s cooldown, valid verify, & replay | Sandbox returns 6-digit test OTP (no SMS); wrong OTP `400`, cooldown `429`, valid verify sets `phone_verified=true` (`otp_sandbox`), replay `409`/`400`. | **Prepared / Not Executed** |
| **3** | **Device registration & cryptographic challenge** | Request `/devices/challenge`, sign `c10lms:bind:v1:...` using Device 1 Hardware Keystore ECDSA P-256 key, call `/devices/bind` (`device-bind`) | `200`; `user_devices` holds strictly `1` active row (`keystore_backed=true`, `binding_generation=1`, `device_id_hash` matching across Node & Edge). | **Prepared / Not Executed** |
| **4** | **Second-device rejection** | Attempt login/bind for Student A from a 2nd distinct `deviceId` & EC keypair | `403 DEVICE_LIMIT_REACHED`; `SECOND_DEVICE_LOGIN_BLOCKED` logged; Device 1 remains active & uninterrupted. | **Prepared / Not Executed** |
| **5** | **Single active session** | Trigger parallel logins on Device 1 + try `session-activate` / `session-heartbeat` with superseded JWT or mismatched `X-Device-Key-Fingerprint` | Strictly `1` unrevoked row in `user_sessions`; stale JWT returns `401 TOKEN_SUPERSEDED`; mismatched key returns `401`/`403 DEVICE_KEY_MISMATCH`. | **Prepared / Not Executed** |
| **6** | **Device replacement approval** | Student A submits `/devices/replacement-requests` -> `super_admin` approves via Staging Admin Portal -> verify Device 1 & Device 2 | Device 1 & session/lease immediately `401 DEVICE_REVOKED`; Device 1 re-login `403 DEVICE_REVOKED_REPLACEMENT_REQUIRED`; wrong 3rd device rejected; approved Device 2 binds cleanly (`generation=2`). | **Prepared / Not Executed** |
| **7** | **Face enrollment & verification prototype** | Test un-enrolled verify (`409`), consent denial (`403`), CameraX enroll with 3 challenges -> verify live pass (`200`), spoof attempt (`403 SPOOF_DETECTED`), template delete | `student_face_templates` stores encrypted payload & SHA-256 only (zero images); `profiles.face_consent_granted=true`, `face_last_verified_at` updated cleanly (`prototypeMode=true`). | **Prepared / Not Executed** |
| **8** | **Subscription entitlement checks** | Call paid lesson playback / offline lease before payment, after `rzp_test_*` checkout, and after expiring staging `subscriptions.expires_at` | Unpaid & expired return `403 SUBSCRIPTION_REQUIRED` / `SUBSCRIPTION_EXPIRED`; active `rzp_test_*` subscription returns `200` + valid lease. | **Prepared / Not Executed** |
| **9** | **Admin authorization (RBAC)** | Call `/api/v1/admin/device-replacements/:id/decide` using (a) student token, (b) `teacher` admin token, (c) `super_admin` token | Student -> `401`; `teacher` -> `403 ADMIN_PERMISSION_DENIED`; `super_admin` -> `200` + `admin_audit_logs` record written. | **Prepared / Not Executed** |
| **10** | **Offline video lease validation** | Download MP4 lesson on Device 1 -> inspect signed offline lease -> verify expiry/revocation/tamper denial & clean airplane playback | Active device + sub plays encrypted `.enc` offline; expired sub or revoked device fails lease refresh & invalidates local vault cleanly. | **Prepared / Not Executed** |
| **11** | **RLS cross-student data isolation** | Using Student B's authenticated Supabase JWT (`anon` key), query Student A's `profiles`, `user_devices`, `mobile_verification_otps`, `device_challenges`, `student_face_templates`, `student_network_logs`, & Express download endpoints | Cross-student `SELECT` returns `0` rows; vault tables return `42501 permission denied`; Express endpoints return `403`/`404`. | **Prepared / Not Executed** |
| **12** | **Unauthorized RPC execution** | Call `rpc_register_verified_device_atomic`, `rpc_activate_single_session_atomic`, `rpc_decide_device_replacement`, & `has_entitled_learning_access(studentA_uuid)` via Staging PostgREST as `anon` & as Student B | All privileged RPCs return `42501 permission denied for function`; cross-user helper predicate returns `false` (or denied for `anon`). | **Prepared / Not Executed** |

---

## 9. Security Risks Summary

1. **Staging Live Config Unverified Locally (`BLK-05`):** Local environment lacks `supabase`/`render`/`psql` CLIs and operator access tokens; actual live staging `001`–`011` migration status and Render Dashboard secrets must be verified interactively at deployment time.
2. **PostgreSQL `23514` Constraint Bug on IP Transitions (`BLK-02`):** `student_network_logs.event_kind` `CHECK` constraint (`012:303`) rejects `'ip_change'` & `'playback'` sent by both Express and Edge `network-telemetry`. **Fix before running Staging QA.**
3. **Secret Fallback Divergence Risk (`BLK-03`):** 4 Edge Functions fall back to `SUPABASE_SERVICE_ROLE_KEY` if `DEVICE_HASH_SECRET` is missing; enforce identical 64-char hex `DEVICE_HASH_SECRET` on Render & Supabase.
4. **Client Auth-Mode Coupling (`BLK-04`):** Enabling `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` before migrating login UI breaks Edge Function Bearer JWT authentication; keep Direct Supabase mode disabled on client APK builds until dual/Supabase auth is implemented.
5. **Prototype Face Verification & Anti-Tampering Ceiling:** Option 1 CameraX + ML Kit remains prototype/feasibility-only (non-ISO 3D liveness; InsightFace non-commercial weights), and staging runs `INTEGRITY_ENFORCEMENT_MODE=monitor` (`sideload`). Do not enable face-only production login.
6. **Pre-Existing Media Tests Outside Security Scope:** Legacy `phase13_video_url_import.test.js:681` and `phase15_3_internal_transfer_recovery.test.js:499` failures remain untouched.

---

## 10. Pre-Deployment Approval Checklist (STOP GATE)

Complete each confirmation before authorizing deployment execution:

- [ ] **1. Approve `BLK-02` Pre-Deploy Fix (`student_network_logs.event_kind`):** Decide whether to add `'ip_change', 'playback'` in `012` SQL `CHECK` constraint (and add DB error check + device ownership lookup in `network-telemetry`) or normalize to `'network_change'` before deploying `012`.
- [ ] **2. Confirm Staging Auth Mode (`BLK-04`):** Confirm Student Staging QA APK keeps `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` **unset** (Express mode) while Edge Functions are verified via Supabase Auth test tokens, OR approve client dual-auth integration first.
- [ ] **3. Authorize Supabase CLI Login & Backup (`ycaouelfbmxxooaoytxt` ONLY):** Operator signs into `supabase`, takes a verified manual Staging DB backup + `supabase db dump`, and inspects live `supabase migration list`.
- [ ] **4. Approve Applying Migration `012` (`ycaouelfbmxxooaoytxt` ONLY):** Confirm `001`–`011` are applied on `class10-lms-staging` (`hxllgasepsxrpsonljct` verified NOT linked).
- [ ] **5. Approve Generating & Injecting Staging Secrets:** Set matching `DEVICE_HASH_SECRET` on Render `class10-lms-staging-api` & Supabase `ycaouelfbmxxooaoytxt`, plus `LMS_ENVIRONMENT=staging`, `OTP_PROVIDER=local_test_sandbox`, and `ALLOW_SANDBOX_OTP_IN_PROD=true` (Stage 2 QA).
- [ ] **6. Approve Deploying 9 Edge Functions (`ycaouelfbmxxooaoytxt` ONLY).**
- [ ] **7. Approve Building & Installing Non-Prod QA APK on `10BD750FUC0006P`:** Rebuild `app-debug.apk` pointing to Staging API (never production Render) and install to complete Phase N + Phase O Section 8 physical tests.
