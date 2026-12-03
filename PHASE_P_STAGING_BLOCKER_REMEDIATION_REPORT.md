# PHASE P — STAGING BLOCKER REMEDIATION REPORT

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Continued From:** [PHASE_O_SUPABASE_STAGING_DEPLOYMENT_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_O_SUPABASE_STAGING_DEPLOYMENT_REPORT.md)  
**Production Safety Confirmation:** Zero remote migrations, zero Edge Function deployments, zero remote Supabase/Render secret modifications, zero real SMS dispatches, zero production (`hxllgasepsxrpsonljct` / `srv-dc41v1vf3r2c73a29agg`) contacts, and zero Git pushes / APK publications occurred.

---

## 1. Each Blocker & Its Resolution (`BLK-01` – `BLK-06`)

### `BLK-01` — OTP Staging Configuration & Sandbox Isolation (`RESOLVED LOCALLY`)
- **Problem:** [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml) sets `NODE_ENV=production` while [env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js) overloaded `NODE_ENV=production` to default OTP enforcement to `true` while blocking `local_test_sandbox` unless `ALLOW_SANDBOX_OTP_IN_PROD=true` was used; simultaneously Edge [_shared/security.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts) previously defaulted omitted `LMS_ENVIRONMENT` to `'staging'`.
- **Resolution Implemented:**
  - Introduced explicit `LMS_ENVIRONMENT` (`development | test | staging | production`) across Express [env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js), [mobileVerificationService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/mobileVerificationService.js), Edge [_shared/security.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts), [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml), [backend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example), and [backend/.env.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.example).
  - **Fail-Closed Production Rule:** In Express `loadEnv()`, `OTP_PROVIDER` now defaults to `'msg91'` (never `'local_test_sandbox'`) when `LMS_ENVIRONMENT=production`, and setting either `OTP_PROVIDER=local_test_sandbox` or `ALLOW_SANDBOX_OTP_IN_PROD=true` in production throws a startup configuration error. `MobileVerificationService._dispatchOtp()` also unconditionally blocks `local_test_sandbox` in `LMS_ENVIRONMENT=production`.
  - **Edge Fail-Closed Rule:** `_shared/security.ts` now defaults omitted `LMS_ENVIRONMENT` to `'production'` (previously `'staging'`) and omits `'local_test_sandbox'` as a fallback in production, permitting sandbox OTP **only** when `LMS_ENVIRONMENT` is explicitly `'development'`, `'test'`, or `'staging'`.
  - **Staging Convenience (No Paid SMS Needed):** Under `NODE_ENV=production` + `LMS_ENVIRONMENT=staging` + `OTP_PROVIDER=local_test_sandbox`, Express & Edge Functions serve sandbox verification cleanly with zero paid SMS providers.

### `BLK-02` — Network Event Kind PostgreSQL Constraint & Safe Error Handling (`RESOLVED LOCALLY`)
- **Problem:** [012_student_identity_and_anti_sharing.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/012_student_identity_and_anti_sharing.sql#L302-L303) previously restricted `student_network_logs.event_kind` to `('login', 'network_change', 'refresh', 'heartbeat', 'suspicious_attempt')`, causing `'ip_change'` and `'playback'` events from [authService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/authService.js), [devices.routes.js](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/devices.routes.js), [deviceReplacementService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceReplacementService.js), and [network-telemetry/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/network-telemetry/index.ts) to fail `SQLSTATE 23514` (`check_violation`), while `network-telemetry` ignored DB insert errors and unverified `deviceId` inputs.
- **Resolution Implemented:**
  - Created shared constants module [networkEvents.js](file:///d:/Downloads/Android%20apk%20file/backend/src/utils/networkEvents.js) defining all 7 canonical `ALLOWED_NETWORK_EVENT_KINDS`: `'login'`, `'network_change'`, `'ip_change'`, `'refresh'`, `'heartbeat'`, `'playback'`, `'suspicious_attempt'`, plus `ALLOWED_NETWORK_TYPES` (`wifi`, `cellular`, `ethernet`, `unknown`).
  - Updated [012_student_identity_and_anti_sharing.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/012_student_identity_and_anti_sharing.sql#L297-L343) with named `CONSTRAINT chk_student_network_logs_event_kind CHECK (...)` supporting all 7 values and an idempotent `DO $$` upgrade block to migrate any pre-existing narrower constraint safely.
  - Updated [devices.routes.js](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/devices.routes.js) schema and [deviceReplacementService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceReplacementService.js) + [authService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/authService.js) (`_safeLogNetworkEvent`) to validate event kinds, catch DB errors safely, emit sanitized warning logs (zero secrets/URIs leaked), and prevent telemetry failures from crashing login/heartbeat/playback.
  - Hardened [network-telemetry/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/network-telemetry/index.ts) to validate `eventKind` (`400 INVALID_EVENT_KIND`), verify `deviceId` ownership on `user_devices`, inspect `{ error: insertErr }` / `{ error: secErr }`, log only sanitized Postgres error codes, and return explicit `500 NETWORK_TELEMETRY_FAILED` if DB insert fails.

### `BLK-03` — Secret Consistency & Fail-Closed Handling (`RESOLVED LOCALLY`)
- **Problem:** Four Edge Functions (`device-bind`, `device-replacement`, `session-activate`, `session-heartbeat`) silently fell back to `SUPABASE_SERVICE_ROLE_KEY` if `DEVICE_HASH_SECRET` was missing; OTP hashing differed between Express (`SHA-256("${DEVICE_HASH_SECRET || 'otp-dev-salt'}:${userId}:${phone}:${otp}")`) and Edge (`SHA-256("${OTP_HASH_SALT || auth.user.id}:${phone}:${otp}")`), making Express/Edge OTP hashes incompatible and allowing unconfigured secret fallbacks.
- **Resolution Implemented:**
  - **Removed ALL Fallbacks to `SUPABASE_SERVICE_ROLE_KEY`, `'otp-dev-salt'`, and bare `auth.user.id`.**
  - Standardized **Device ID HMAC** across both Express ([crypto.js](file:///d:/Downloads/Android%20apk%20file/backend/src/utils/crypto.js) `hmacSha256Hex`) and Edge ([_shared/security.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts) `hashDeviceIdentifierHex`): `HMAC-SHA256(DEVICE_HASH_SECRET, rawDeviceId.trim())` requiring `DEVICE_HASH_SECRET.length >= 32`.
  - Standardized **Canonical OTP Hash** across Express ([crypto.js](file:///d:/Downloads/Android%20apk%20file/backend/src/utils/crypto.js) `computeOtpHashHex`) & Edge ([_shared/security.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts) `computeOtpHashHex`) bit-for-bit:
    `HMAC-SHA256(OTP_HASH_SALT, "c10lms:otp:v1:${userId}:${phoneE164}:${otp}")` requiring `OTP_HASH_SALT.length >= 32`.
  - Updated all 6 Edge Functions (`otp-send`, `otp-verify`, `device-bind`, `device-replacement`, `session-activate`, `session-heartbeat`) + `MobileVerificationService` + Express `hmacSha256Hex` to fail securely (`503 SERVER_CONFIG_ERROR`) when `DEVICE_HASH_SECRET` or `OTP_HASH_SALT` is missing or `< 32` chars; updated `env.js` to require `OTP_HASH_SALT` (`>= 32` chars) in `LMS_ENVIRONMENT=staging`.
  - Zero secret values exist in code, tests, Vite bundles, or reports.

### `BLK-04` — Authentication Architecture & Phased Migration Plan (`RESOLVED LOCALLY + PLAN PREPARED`)
- **Problem:** [frontend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/frontend/.env.staging.example) previously uncommented `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY`, flipping `APP_CONFIG.isDirectSupabaseEnabled = true` (`lmsApi.js` routes OTP/device/face/heartbeat calls to Edge Functions expecting Supabase Auth JWTs), while student login/registration ([lmsApi.js](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/lmsApi.js#L19-L60)) still hits Express `/api/v1/auth/*` issuing HS256 JWTs (`client.auth.getSession()` remains empty -> `401`).
- **Immediate Safe Guard Implemented:**
  - Commented out `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in [frontend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/frontend/.env.staging.example) and added [phase_p_staging_auth_guard.test.jsx](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase_p_staging_auth_guard.test.jsx) verifying `APP_CONFIG.isDirectSupabaseEnabled === false` so Express registration, HS256 JWTs, OTP, device binding, face auth, and offline downloads remain 100% unified without dual incompatible tokens.
- **Compatible Migration Plan (Without Breaking Express Auth):**
  1. **Current State Inspected:** [SupabaseAuthProvider](file:///d:/Downloads/Android%20apk%20file/backend/src/services/supabaseAuthProvider.js) ALREADY creates/authenticates students in Supabase `auth.users` (`admin.createUser` / `signInWithPassword`) so every `profiles.id` equals a Supabase `auth.users.id` UUID, while Express `AuthService.issueTokens()` mints custom HS256 JWTs tracked in `public.user_sessions`.
  2. **Phase 1 (Current Staging Cutover — Unified Express Mode):** Keep `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` unset on all student web/APK builds (`isDirectSupabaseEnabled = false`). Deploy Edge Functions to `ycaouelfbmxxooaoytxt` and validate them cleanly via direct Supabase Auth QA JWTs, while student APK traffic uses Express cleanly with shared `DEVICE_HASH_SECRET` & `OTP_HASH_SALT`.
  3. **Phase 2 (Single Auth Source Preparation):** Extend Express `SupabaseAuthProvider.verifyCredentials` / `/auth/login` or migrate frontend login (`lmsApi.login`) to sign into Supabase Auth first (`supabase.auth.signInWithPassword`) cleanly and obtain one canonical Supabase JWT (`sub = auth.users.id`), OR configure Express `authMiddleware` to verify Supabase JWTs alongside `public.user_sessions.supabase_session_id`.
  4. **Phase 3 (Dual-Verified Staging Rollout):** Enable `session-activate` Edge Function + verify `supabase_session_id` parity on Express `/downloads/*` and `/playback/*` endpoints in a dedicated Staging integration suite so revocation and `MAX_DEVICES=1` remain enforced across both Direct Edge and Express media routes.
  5. **Phase 4 (Direct Supabase Switchover):** Only after Phase 3 parity tests pass, populate `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` in frontend builds.

### `BLK-05` — Staging Readiness & Verification Checklist (`PREPARED`)
- See **Section 5** below for the complete, production-isolated operator verification checklist covering project identity (`ycaouelfbmxxooaoytxt` ONLY), migration history (`001`–`011` -> backup -> `012`), RLS policies, secret names & parity, Edge Function settings (`LMS_ENVIRONMENT=staging`, `OTP_PROVIDER=local_test_sandbox`), and Render/Supabase backups.

### `BLK-06` — Physical Device Testing Status (`VERIFIED ACCURATELY AGAINST PHASE N`)
Reviewed [PHASE_N_PHYSICAL_ANDROID_TEST_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_N_PHYSICAL_ANDROID_TEST_REPORT.md) transparently — zero unperformed hardware checks are claimed as passed:
- **Performed on Physical Hardware (Read-Only ADB Only on `10BD750FUC0006P`):** Connected `vivo iQOO I2223` (Android `15`, API `35`), `12 GB` free on `/data`, `arm64-v8a`/`armeabi-v7a`, front/rear autofocus camera features, Hardware Keystore level `41`, Cellular `5G NR` + `wlan2`, pre-existing Dec 1 APK untouched.
- **Pending Manual Physical Device Execution (`BLOCKED` in Phase N until Staging/Local QA APK Install Approval):**
  - Fresh APK installation (`in.class10lms.ssc` — note Phase N APK still needs non-prod rebuild targeting Staging or `adb reverse` port `4000`, AND remember Phase P also updated `frontend/dist` + Edge/backend code; rebuild APK after Phase P/Q approval!).
  - Interactive Sections **A.1–A.7** (Sandbox OTP flows on phone UI/keyboard), **B.1–B.6** (Hardware Keystore TEE/StrongBox ECDSA bind, 2nd-handset `403`, admin replacement across Device 1 + 2nd phone), **C.1–C.6** (Single active session, live heartbeat Wi-Fi <-> 5G transitions), **D.1–D.9** (Live CameraX + ML Kit consent/enrollment/challenges, different face, matte photo & OLED video spoof attempts, denied OS camera permission, dark room, no-face timeout, mid-capture network drop), and **E.1–E.7** (Encrypted `noBackupFilesDir/offline_lessons/*.enc` playback in Media3 under Airplane Mode, VLC/MX Player rejection, `FLAG_SECURE` black screenshot, clock rollback / expired lease denial, revoked-device vault wipe, and non-deletion during normal restart/network switches).

---

## 2. Files Created & Modified in Phase P

| Type | File Path | Purpose of Change |
|---|---|---|
| **Created** | [networkEvents.js](file:///d:/Downloads/Android%20apk%20file/backend/src/utils/networkEvents.js) | Canonical 7-value `ALLOWED_NETWORK_EVENT_KINDS` & `normalizeNetworkType` helpers |
| **Created** | [phase_p_staging_blockers.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_p_staging_blockers.test.js) | Regression suite covering `BLK-01`, `BLK-02` (SQL PGlite + Express + DB failure), & `BLK-03` |
| **Created** | [phase_p_staging_auth_guard.test.jsx](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase_p_staging_auth_guard.test.jsx) | Regression test verifying unified Express auth default & clean staging env template (`BLK-04`) |
| **Modified** | [env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js) | Added `LMS_ENVIRONMENT` & `OTP_HASH_SALT`; blocked sandbox OTP & override flags in production |
| **Modified** | [crypto.js](file:///d:/Downloads/Android%20apk%20file/backend/src/utils/crypto.js) | Added `requireSecretValue`, fail-closed `hmacSha256Hex`, & canonical `computeOtpHashHex` |
| **Modified** | [mobileVerificationService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/mobileVerificationService.js) | Enforced fail-closed `_getOtpSecret()` (`503`), canonical OTP HMAC hash, & production sandbox block |
| **Modified** | [authService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/authService.js) | Added `_safeLogNetworkEvent` with allowlist check + sanitized DB error logging on login/heartbeat |
| **Modified** | [deviceReplacementService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceReplacementService.js) | Enforced `ALLOWED_NETWORK_EVENT_KIND_SET` & sanitized DB error handling in `logNetworkTelemetry` |
| **Modified** | [devices.routes.js](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/devices.routes.js) | Used shared `ALLOWED_NETWORK_EVENT_KINDS` & `ALLOWED_NETWORK_TYPES` in `/network-log` schema |
| **Modified** | [testHarness.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/helpers/testHarness.js) | Added `LMS_ENVIRONMENT: 'test'` & `OTP_HASH_SALT` to `makeTestConfig()` |
| **Modified** | [012_student_identity_and_anti_sharing.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/012_student_identity_and_anti_sharing.sql) | Expanded `student_network_logs.event_kind` CHECK to 7 kinds + idempotent `DO $$` constraint upgrade |
| **Modified** | [_shared/security.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts) | Fail-closed `LMS_ENVIRONMENT` default (`'production'`), `ALLOWED_NETWORK_EVENT_KINDS`, `requireConfiguredSecret`, `hashDeviceIdentifierHex`, `computeOtpHashHex` |
| **Modified** | [otp-send/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/otp-send/index.ts), [otp-verify/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/otp-verify/index.ts) | Switched to canonical `computeOtpHashHex`; removed `auth.user.id` salt fallback; fail-closed `503` |
| **Modified** | [device-bind/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/device-bind/index.ts), [device-replacement/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/device-replacement/index.ts), [session-activate/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/session-activate/index.ts), [session-heartbeat/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/session-heartbeat/index.ts) | Switched to `hashDeviceIdentifierHex`; removed `SUPABASE_SERVICE_ROLE_KEY` fallback; fail-closed `503` |
| **Modified** | [network-telemetry/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/network-telemetry/index.ts) | Validated 7 `eventKind` values (`400`), verified device ownership, handled DB `insertErr`/`secErr` cleanly (`500`) |
| **Modified** | [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml), [backend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example), [backend/.env.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.example), [frontend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/frontend/.env.staging.example) | Added `LMS_ENVIRONMENT`, `OTP_HASH_SALT`, `OTP_PROVIDER=local_test_sandbox`; disabled `VITE_SUPABASE_*` in staging template (`BLK-04`) |

*(Running `frontend` production build also refreshed generated assets under `frontend/dist/` and `frontend/android/app/src/main/assets/public/` + `capacitor.config.json`.)*

---

## 3. Tests Executed After Final Edit & Observed Results (`task-9464`)

All automated checks below were executed **after the final Phase P code edit**, with **zero failures and zero skipped assertions**:

| Check Category | Exact Command / Scope | Result | Notes |
|---|---|---|---|
| **Edge Function TypeScript Syntax** | `esbuild <file> --format=esm --log-level=error` across all **10** files (`9` Edge Functions + `_shared/security.ts`) | **10 / 10 PASS** (`Exit=0`) | Verified updated imports, strict secret helpers, and `network-telemetry` types |
| **Backend Security, Env & SQL PGlite Migrations** | `npx vitest run --no-file-parallelism` on **11** test files:<br>`phase1.auth_devices`, `phase8_staging_remediation`, `phase_b_supabase_security_migration`, `phase_c_mobile_otp`, `phase_d_device_binding`, `phase_e_single_session`, `phase_fg_face_prototype`, `phase_hi_recovery_and_vault`, `phase_j_20_scenarios_security`, `phase_n_security_validation`, `phase_p_staging_blockers` | **11 / 11 files PASSED**<br>**35 / 35 tests PASSED**<br>(`65.87s`, `Exit=0`) | Includes real PostgreSQL `PGlite` runs of `001`–`012`, idempotent re-run + constraint upgrade + `012` rollback, all `7` `event_kind` SQL/HTTP inserts, DB failure isolation, Node <-> WebCrypto hash parity, and `loadEnv` prod/staging enforcement |
| **Frontend Full Suite** | `cd frontend && npx vitest run --no-file-parallelism` (**15** files) | **15 / 15 files PASSED**<br>**46 / 46 tests PASSED**<br>(`108.71s`, `Exit=0`) | Includes new [phase_p_staging_auth_guard.test.jsx](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase_p_staging_auth_guard.test.jsx) plus all OTP, device binding, face auth, & offline download tests |
| **Production Frontend Build & Secret Scan** | `cd frontend && npm run build` + `Select-String` over `frontend/dist` (`*.js, *.html`) | **PASS** (`BUILD_EXIT=0`, `9.70s` Vite, `131.20ms` Cap copy) | `1702` modules bundled (`8` JS/HTML dist files); **`JWT_HITS=0`**, **`SERVICE_ROLE_HITS=0`** |

*(Note: Unrelated legacy media suites `phase13_video_url_import.test.js` & `phase15_3_internal_transfer_recovery.test.js` — which fail on external Facebook byte count & local FFmpeg `9.1` mux checksum per Phase N — were outside this targeted run and remain untouched.)*

---

## 4. Remaining Risks

1. **Unverified Live Staging Remote State (`ycaouelfbmxxooaoytxt`):** Local workstation still lacks `supabase`/`render`/`psql` CLIs and staging tokens, so live remote schema (`001`–`011` status), RLS policies, and Render Dashboard secrets must be verified at operator deployment time.
2. **Pre-Built Phase M APK Needs Staging Rebuild After Phase P:** Because `frontend/dist` & `capacitor.config.json` were refreshed and Phase M's [app-debug.apk](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/app-debug.apk) still points to the production Render fallback URL, a fresh staging QA APK (`VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1`) is needed before physical testing on `10BD750FUC0006P`.
3. **Physical Hardware Execution & Second Device Required:** Real TEE/StrongBox Keystore signatures, Android 15 screenshot/recording detection, CameraX + ML Kit spoof lighting checks, and Media3 encrypted offline playback remain unexecuted on `10BD750FUC0006P`, and dual-device scenarios need a 2nd Android handset/emulator.
4. **Express Keystore Header Flexibility & Prototype Face Limits:** Express middleware keeps `X-Device-Key-Fingerprint` optional when omitted for web browsers (unlike Edge Functions which mandate it for `keystore_backed=true`), and Option 1 2D face verification remains prototype-only (`commercialProductionApproved: false`, non-ISO 3D PAD).

---

## 5. Updated Staging Deployment Verification Checklist (`ycaouelfbmxxooaoytxt` ONLY)

- [ ] **1. Staging Project Identity:** Verify CLI/Dashboard link points strictly to **`class10-lms-staging` (`ycaouelfbmxxooaoytxt`, `ap-northeast-2`)** — confirm `hxllgasepsxrpsonljct` & `srv-dc41v1vf3r2c73a29agg` are NOT linked or targeted.
- [ ] **2. Migration History Check:** Run `npx supabase migration list --linked` on `ycaouelfbmxxooaoytxt` and verify `001`–`011` are already applied (never skip ordering).
- [ ] **3. Pre-Migration Backup Confirmed:** Create/verify Staging DB snapshot in Supabase Dashboard AND execute `npx supabase db dump --linked --file "staging_ycaouelfbmxxooaoytxt_pre_012_backup.sql"` (confirm non-empty SQL dump).
- [ ] **4. Existing Schema & Dry-Run Check:** Execute `npx supabase db push --linked --dry-run` on `ycaouelfbmxxooaoytxt` and inspect planned DDL (`012_student_identity_and_anti_sharing.sql` incl. `chk_student_network_logs_event_kind`).
- [ ] **5. RLS Policy & RPC Verification (Post-`012`):** Verify RLS enabled on `mobile_verification_otps`, `device_challenges`, `device_replacement_requests`, `student_face_templates`, `face_verification_attempts`, `student_network_logs`; `anon`/`authenticated` have zero access to vault tables or `rpc_*_atomic` functions.
- [ ] **6. Required Secrets & Exact Parity (`ycaouelfbmxxooaoytxt` + `class10-lms-staging-api`):**
  - Generate and set **identical** 64-char hex `DEVICE_HASH_SECRET` on Render `class10-lms-staging-api` & Supabase Edge secrets (`ycaouelfbmxxooaoytxt`).
  - Generate and set **identical** 64-char hex `OTP_HASH_SALT` on Render `class10-lms-staging-api` & Supabase Edge secrets (`ycaouelfbmxxooaoytxt`).
  - Set `LMS_ENVIRONMENT=staging`, `OTP_PROVIDER=local_test_sandbox`, `ENFORCE_MOBILE_OTP_GATE=true`, `ENFORCE_STRICT_DEVICE_HEADER=true`, `RAZORPAY_MODE=test` (zero MSG91/Twilio paid keys configured).
- [ ] **7. Edge Function Configuration (`9` Functions):** Deploy `otp-send`, `otp-verify`, `device-challenge`, `device-bind`, `session-activate`, `session-heartbeat`, `face-verify`, `device-replacement`, `network-telemetry` to `ycaouelfbmxxooaoytxt --use-api`.
- [ ] **8. Frontend Auth Alignment Guard:** Verify `class10-lms-admin-staging` and Student QA APK build have `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` **unset** (`VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1` only).
- [ ] **9. Post-Deploy Validation:** Run the 12 synthetic staging QA scenarios from [PHASE_O_SUPABASE_STAGING_DEPLOYMENT_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_O_SUPABASE_STAGING_DEPLOYMENT_REPORT.md) (including Edge HTTP verification with test Supabase Auth JWTs and physical APK checks on `10BD750FUC0006P` + 2nd phone).

---

## 6. Exact Next Steps (Awaiting Explicit User Approval)

1. Review this remediation report and confirm approval to proceed with Staging authentication (`npx supabase login`, `npx supabase link --project-ref ycaouelfbmxxooaoytxt`) and Step B backup.
2. Execute `db push --linked --dry-run` -> `db push --linked` on `ycaouelfbmxxooaoytxt` after backup verification.
3. Configure matching staging secrets (`DEVICE_HASH_SECRET`, `OTP_HASH_SALT`, `LMS_ENVIRONMENT=staging`, `OTP_PROVIDER=local_test_sandbox`) across Render & Supabase Edge Secrets, deploy all 9 Edge Functions, and trigger manual deploy of `class10-lms-staging-api`.
4. Upon your separate confirmation for Android install, rebuild the staging QA APK (`VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1`, `GRADLE_USER_HOME` on `D:`) and execute physical hardware tests on `10BD750FUC0006P` + 2nd Android device.
