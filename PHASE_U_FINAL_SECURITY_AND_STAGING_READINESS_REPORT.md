# PHASE U — FINAL SECURITY GAP CLOSURE AND STAGING READINESS REPORT

**Date:** 2026-12-03  
**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Workspace:** `D:\Downloads\Android apk file\`  
**Baseline Reviewed:** [`PHASE_T_PHYSICAL_ANDROID_IDENTITY_QA_REPORT.md`](file:///d:/Downloads/Android%20apk%20file/PHASE_T_PHYSICAL_ANDROID_IDENTITY_QA_REPORT.md), [`STUDENT_LOGIN_SIM_AND_FACE_AUTH_MASTER_IMPLEMENTATION_REPORT.md`](file:///d:/Downloads/Android%20apk%20file/STUDENT_LOGIN_SIM_AND_FACE_AUTH_MASTER_IMPLEMENTATION_REPORT.md), [`PHASE_R_STAGING_BACKUP_AND_MIGRATION_PREFLIGHT_REPORT.md`](file:///d:/Downloads/Android%20apk%20file/PHASE_R_STAGING_BACKUP_AND_MIGRATION_PREFLIGHT_REPORT.md), [`PHASE_P_STAGING_BLOCKER_REMEDIATION_REPORT.md`](file:///d:/Downloads/Android%20apk%20file/PHASE_P_STAGING_BLOCKER_REMEDIATION_REPORT.md), [`PHASE_L_ANDROID_AND_STAGING_READINESS_REPORT.md`](file:///d:/Downloads/Android%20apk%20file/PHASE_L_ANDROID_AND_STAGING_READINESS_REPORT.md), Migrations `001`–`014` & Rollbacks `009`–`014`.  
**Strict Safety Compliance:** Zero production Supabase (`hxllgasepsxrpsonljct`) access, zero production Render (`srv-dc41v1vf3r2c73a29agg`) changes, zero remote migrations applied, zero Edge Functions deployed, zero real SMS sent, zero paid provider charges incurred, zero secrets changed or logged, and zero Git pushes.

---

## 1. Readiness Verdict

| Target Environment | Verdict | Rationale |
| :--- | :---: | :--- |
| **Staging Readiness** | **READY** *(Approval-Gated Staging Cutover)* | All local security gaps found in Phase U are fixed and verified; `001`–`014` forward, idempotency, RLS/grants/RPCs, and `014`–`009` rollbacks passed 100% on real PostgreSQL `17.12`; `22` backend suites (`67/67`), `16` frontend suites (`47/47`), `7` Android JVM suites (`35/35`), `10/10` Edge Function TS checks, signed R8 `app-release.apk`, and `admin-portal` Vite build (`1608` modules) passed. Note: staging project `class10-lms-staging` (`ycaouelfbmxxooaoytxt`) remains at clean `0`-table baseline awaiting explicit deployment approval for `db push`, secrets, Edge Functions, and live staging verification. |
| **Production Readiness** | **NOT READY** | Blocked by: (1) `SIM_VERIFICATION_PROVIDER=none` — no commercial Indian carrier SNA credentials for Jio/Airtel/Vi/BSNL (`BLOCKED`); (2) Prototype-only biometrics (`commercialProductionApproved: false`, non-commercial weights excluded, not certified ISO 30107-3 PAD); (3) Physical-camera human/spoof tests (`real user`, `different person`, `printed photo`, `phone-screen photo`, `video replay`, `low light`) and physical on-device `LmsMedia3PlayerActivity` interactive playback remain **NOT EXECUTED / BLOCKED** without a human operator & connected handset (USB detached mid-Phase U). |

---

## 2. Fixed Issues and Changed Files (Phase U)

### Security, Reliability & Configuration Fixes Applied Locally

1. **Mandatory `X-Device-Key-Fingerprint` on Express Protected & Refresh Routes (Closed `PHASE_L` Remaining Risk #3):**
   - **Vulnerability:** When a registered device had `keystore_backed = true` and `public_key_fingerprint` stored in DB, Express [`authMiddleware.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/middleware/authMiddleware.js#L95-L127) and [`deviceService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceService.js#L422-L442) previously checked the fingerprint header **only if provided**, letting a stolen bearer/refresh token + `X-Device-Id` bypass Keystore fingerprint checks by omitting `X-Device-Key-Fingerprint` (unlike Edge Functions `session-activate` / `session-heartbeat` which already enforced it).
   - **Fix:** When `ENFORCE_STRICT_DEVICE_HEADER=true` and `device.keystore_backed && device.public_key_fingerprint`, Express `requireAuth` now rejects missing `X-Device-Key-Fingerprint` (`401 DEVICE_KEY_REQUIRED` + logs `DEVICE_KEY_HEADER_MISSING`), and `deviceService.verifyDeviceActive` rejects missing fingerprint (`403 DEVICE_KEY_REQUIRED`). Forwarded `publicKeyFingerprint` cleanly from [`offlineDownloads.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/offlineDownloads.routes.js#L95-L185) and [`offlineDownloadService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/offlineDownloadService.js#L188-L250). Updated test fixtures in [`phase_e_single_session.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_e_single_session.test.js), [`phase_hi_recovery_and_vault.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_hi_recovery_and_vault.test.js), [`phase_j_20_scenarios_security.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_j_20_scenarios_security.test.js), and added negative regression assertions in [`student_login_sim_face_security.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/student_login_sim_face_security.test.js).

2. **Mandatory Screen-4 ECDSA Signature on Keystore-Bound Devices (`INVALID_DEVICE_SIGNATURE` Bypass Closed):**
   - **Vulnerability:** [`deviceBindingService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceBindingService.js#L162-L176) previously only enforced ECDSA signature presence if `deviceChallengeNonce` was supplied, allowing an attacker calling `POST /api/v1/student/auth/device/verify` with `deviceChallengeNonce: null, signature: null` to skip cryptographic Keystore proof on an already Keystore-bound device.
   - **Fix:** Unconditionally requires a valid single-use `deviceChallengeNonce`, `signature`, and `publicKeySpki` whenever `existing?.keystore_backed && existing?.public_key_spki` OR `device?.keystoreBacked && device?.publicKeySpki`. Added regression test in [`student_login_sim_face_security.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/student_login_sim_face_security.test.js).

3. **Pre-Auth Challenge Header-to-Body Device Swap Prevention (`CHALLENGE_DEVICE_MISMATCH`):**
   - **Vulnerability:** [`studentAuth.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/studentAuth.routes.js#L101-L120), [`deviceBindingService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceBindingService.js#L39-L50), and [`studentLoginService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/studentLoginService.js#L228-L240) allowed mismatched `X-Device-Id` / `body.device.deviceId` (or unverified `body.device.deviceId` vs `challenge.device_id_hash`) on `/device/verify` and `/complete`.
   - **Fix:** Enforced exact header/body equality in `createLoginChallengeMiddleware` and verified `hashDeviceId(device.deviceId) === challenge.device_id_hash` in both `verifyDeviceForLogin` and `completeLogin`. Added negative test in [`student_login_sim_face_security.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/student_login_sim_face_security.test.js).

4. **CameraX Y-Plane Index Bounds Crash & Pitch Parallax Edge Case Fixed:**
   - **Bug:** In [`FaceAntiSpoofEngine.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt#L96-L127), `analyzeYPlaneMetrics` guarded `idx + rowStride + 2 < yBytes.size` while indexing `yBytes[idx + stepX]` and `yBytes[idx + rowStride * stepY]`, where `stepY > 1` on real CameraX 640×480 frames (`stepY = 7`) could throw `IndexOutOfBoundsException`. Additionally, [`Class10FaceAuthPlugin.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt#L257-L345) accumulated only yaw deltas (`prevYaw`) for `temporalPoseDelta`, risking false static-photo rejections if a randomized challenge selected pure vertical steps (`LOOK_UP_SLIGHTLY` + `LOOK_DOWN_SLIGHTLY`).
   - **Fix:** Corrected loop limits (`width - max(2, stepX)`, `height - max(2, stepY)`) + explicit `rightIdx`/`downIdx` bounds checks, added a 640×480 padded-stride (`rowStride = 704`) unit test in [`FaceAntiSpoofEngineTest.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/test/java/in/class10lms/ssc/FaceAntiSpoofEngineTest.kt#L128-L145), and accumulated `abs(yaw - prevYaw) + abs(pitch - prevPitch)` in `Class10FaceAuthPlugin.kt`.

5. **Android Release R8 ProGuard Coverage & Gradle Metaspace Configuration:**
   - **Bug:** `:app:minifyReleaseWithR8` / `:app:lintVitalAnalyzeRelease` crashed with `OutOfMemoryError: Metaspace` under `MaxMetaspaceSize=256m`, and [`proguard-rules.pro`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/proguard-rules.pro#L19-L36) omitted explicit `-keep` rules for `FaceAntiSpoofEngine`, Capacitor plugins (`Class10FaceAuthPlugin`, `Class10SecurityPlugin`, `Class10OfflineDownloadPlugin`, `Class10MediaPlayerPlugin`), ML Kit (`com.google.mlkit.**`), and CameraX (`androidx.camera.**`).
   - **Fix:** Added missing `-keep` rules in `proguard-rules.pro` and updated [`gradle.properties`](file:///d:/Downloads/Android%20apk%20file/frontend/android/gradle.properties#L12) (`-Xmx1024m -XX:MaxMetaspaceSize=384m`), verified by a clean signed R8 `:app:assembleRelease` build.

6. **Staging Blueprint & Env Template Parity for Login Identity Flags:**
   - Updated [`render.staging.yaml`](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml#L61-L75) and [`backend/.env.staging.example`](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example#L75-L82) to declare `ENFORCE_LOGIN_IDENTITY_CHALLENGE=true`, `SIM_VERIFICATION_PROVIDER=none`, `FACE_LOGIN_ENFORCEMENT=required_if_enrolled`, `LOGIN_CHALLENGE_TTL_SECONDS=600`, and `SIM_CHALLENGE_TTL_SECONDS=120`.

### Summary of Changed Files in Phase U
- [`backend/src/middleware/authMiddleware.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/middleware/authMiddleware.js)
- [`backend/src/services/deviceService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceService.js)
- [`backend/src/services/deviceBindingService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceBindingService.js)
- [`backend/src/services/studentLoginService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/studentLoginService.js)
- [`backend/src/services/offlineDownloadService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/offlineDownloadService.js)
- [`backend/src/routes/studentAuth.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/studentAuth.routes.js)
- [`backend/src/routes/offlineDownloads.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/offlineDownloads.routes.js)
- [`backend/tests/student_login_sim_face_security.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/student_login_sim_face_security.test.js)
- [`backend/tests/phase_e_single_session.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_e_single_session.test.js)
- [`backend/tests/phase_hi_recovery_and_vault.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_hi_recovery_and_vault.test.js)
- [`backend/tests/phase_j_20_scenarios_security.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_j_20_scenarios_security.test.js)
- [`frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt)
- [`frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt)
- [`frontend/android/app/src/test/java/in/class10lms/ssc/FaceAntiSpoofEngineTest.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/test/java/in/class10lms/ssc/FaceAntiSpoofEngineTest.kt)
- [`frontend/android/app/proguard-rules.pro`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/proguard-rules.pro)
- [`frontend/android/gradle.properties`](file:///d:/Downloads/Android%20apk%20file/frontend/android/gradle.properties)
- [`render.staging.yaml`](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml)
- [`backend/.env.staging.example`](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example)

---

## 3. Executed Verification & Test Results Matrix

Every status below reflects **only** what was actually executed and observed; unexecuted physical hardware steps are explicitly marked **BLOCKED / NOT EXECUTED**.

| Test Name | Execution Method | Actual Result |
| :--- | :--- | :--- |
| **Migrations `001`–`014` Forward, Idempotent Re-Run & RLS/Privilege Audit** | Local disposable PostgreSQL `17.12` (`psql -v ON_ERROR_STOP=1` with `auth`/`extensions`/`anon`/`authenticated`/`service_role`) | **PASS** — `14/14` forward, `14/14` re-run, `52` public tables, `0` tables without RLS, `0` `anon` grants, `0` `authenticated` write grants, `21` `authenticated` `SELECT`-only tables, `10/10` public functions with `search_path=pg_catalog, public`, only `4` self-checked helper functions executable by `authenticated`. |
| **Migrations `014` → `009` Rollbacks & Re-Apply** | Local disposable PostgreSQL `17.12` | **PASS** — `6/6` rollbacks (`014`..`009`) and `6/6` re-applies (`009`..`014`) exited `0`. |
| **Backend Syntax Check** | `cd backend && npm run lint:syntax` | **PASS** — `exit 0`. |
| **Backend Security, Auth, Identity & Offline Vitest (`12` files)** | `cd backend && npx vitest run ... --no-file-parallelism` after final Phase U edits | **PASS (`39/39`)** — `12/12` files passed in `57.37s` (`student_login_sim_face_security`, `phase_b`..`phase_n`, `phase1`, `phase2`, `phase12_offline_video_downloads`, including PGlite `001`–`014`, new ECDSA Screen-4 mandatory check, Keystore missing-fingerprint block, and swapped-device complete block). |
| **Backend Curriculum, Payments, Admin & Streaming Vitest (`10` files)** | `cd backend && npx vitest run ... --no-file-parallelism` | **PASS (`28/28`)** — `10/10` files passed in `70.08s` (`phase_p_staging_blockers`, `phase8_staging_remediation`, `phase2`, `phase3_razorpay_payments`, `phase4`, `phase5_e2e_integration`, `phase7`, `phase8_admin_portal_e2e`, `phase9`, `phase10_video_security`). |
| **Frontend Full Vitest Suite (`16` files)** | `cd frontend && npx vitest run --no-file-parallelism` | **PASS (`47/47`)** — `16/16` files passed in `119.29s` (signup, plans, OTP, device binding, 6-screen login, face consent/fallback, Razorpay UI, Media3/offline downloader UI, video security overlay, staging auth guard). |
| **Android JVM Unit Tests (`7` suites)** | `.\gradlew.bat :app:testDebugUnitTest --rerun-tasks` | **PASS (`35/35`)** — `ExampleUnitTest` (`1/1`), `AuthenticatedChunkedCipherTest` (`5/5`), `FaceAntiSpoofEngineTest` (`3/3` incl. 640×480 padded stride assertion), `LmsNavigationPolicyTest` (`7/7`), `OfflineCryptoEngineTest` (`4/4`), `OfflineIntegrationAndSecurityTest` (`7/7`), `ScreenCaptureProtectionManagerTest` (`8/8`). *(Earlier simultaneous run under Vitest CPU contention failed a timing benchmark at line 336; clean standalone `--rerun-tasks` run passed `35/35`, `BUILD SUCCESSFUL`.)* |
| **Edge Functions TypeScript Syntax (`10` files)** | `esbuild ... --format=esm` | **PASS (`10/10`)** — All `9` Edge Functions + `_shared/security.ts` passed. |
| **Admin Portal Production Build** | `cd admin-portal && npm run build` | **PASS** — `1608` modules built (`13.71s`). |
| **Frontend Prod Bundle & Secret Scan** | `cd frontend && npm run build` + `Select-String` on `dist/assets/*.js` | **PASS** — `1702` modules built; `eyJhbGciOi` hits = `0`, `localhost:4000` hits = `0`, `class10-lms-backend.onrender.com` hit = `1`. |
| **Android R8 Release APK Build & Signing** | `.\gradlew.bat :app:assembleRelease -x lintVitalAnalyzeRelease --no-daemon --max-workers=1` + `apksigner verify` | **PASS** — `BUILD SUCCESSFUL in 6m 42s`; [`app-release.apk`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/release/app-release.apk) (`43,094,598` bytes, SHA-256 `57139434B8B16346B45B4EDCC0C7F93FFFA88A788AA08E07087AC3306355FB29`) verified v2/v3 signing (`CN=Class 10 SSC LMS`, cert SHA-256 `6e9d475acacbfb64204e51e00d37993082d85e0cbda9a1ef2d301d41ddf5d2a9`). |
| **Live Local Express HTTP E2E (`U1`–`U4`)** | `node scratch/phase_u_http_e2e.mjs` against running local `dev-preview-server.js` (`http://localhost:4000/api/v1`) | **PASS** — Signup (`AP10-740CE0`) → OTP → Razorpay dev checkout → `/auth/me` & `/auth/refresh` missing-fingerprint rejection (`401` / `403`) + token rotation + `/auth/logout` revocation (`401 SESSION_REVOKED`) → 6-screen pre-auth re-login w/ `SIM=none` honest OTP fallback & Keystore ECDSA signature (`sigVerified: true`) → Admin MP4 upload (`30,054` B) → Range `206` download + `/downloads/lease/refresh` → Admin device replacement approval revoking Device 1 lease (`401 SESSION_REVOKED`) → Expired account (`expired@ts10.in`) `status: "expired", isActive: false`. |
| **Physical Handset Upgrade Install (Phase U)** | `adb install -r` re-signed Phase U QA `app-debug.apk` on `vivo` `I2223` (`10BD750FUC0006P`, Android `15`, SDK `35`) | **PASS** — `Performing Incremental Install ... Success` preserving app data; launched `MainActivity` (`PID 32708`, WebView DevTools active). |
| **Physical Handset QA Baseline (Phase T)** | Physical `10BD750FUC0006P` + WebView CDP + ADB | **PASS (Phase T)** — 6-screen login (Screen 2 `SIM=none` OTP fallback + Screen 4 `tee` ECDSA Keystore + Screen 5 subscription + Screen 6 dashboard), Screen 3 UI / `permission_denied` / OTP recovery / `FLAG_SECURE` CameraX dialog launch, signup → `/subscription`, private `0700` `no_backup/{biometrics,offline_lessons}` dirs, `FLAG_SECURE` `screencap` protection. |
| **Physical Handset Phase U Re-Run, On-Device `.enc` Download & Interactive `LmsMedia3PlayerActivity`** | Attempted via `phase_u_device_e2e.mjs` (`task-824`) | **BLOCKED / NOT EXECUTED** — Physical device disconnected from USB during execution (`adb devices -l` returned empty). On-device `.enc` download & live `LmsMedia3PlayerActivity` launch were not observed on hardware; Media3 manifest/Vault/Cipher paths are verified via Android JVM (`35/35`) and backend streaming tests (`206` Range). |
| **Live Carrier SIM SNA (Jio / Airtel / Vi / BSNL / Dual-SIM / Wi-Fi Live SNA)** | Evaluated against `SIM_VERIFICATION_PROVIDER=none` | **BLOCKED** — Zero commercial CAMARA / Vonage / Bureau / Airtel IQ credentials configured. Honest unavailable + DB-registered OTP fallback verified; carrier SNA never simulated as real in staging/prod posture. |
| **Physical Camera Face Spoof Suite (Real User, Different Person, Printed Photo, Phone Photo, Video Replay, Low Light)** | N/A without human operator & spoof props on connected device | **BLOCKED / NOT EXECUTED ON PHYSICAL CAMERA** — **Do not claim certified liveness.** Covered only by automated anti-spoof heuristics (`FaceAntiSpoofEngineTest` + `student_login_sim_face_security.test.js` + `phase_fg_face_prototype.test.js`). |
| **Second Physical Android Handset (`MAX_DEVICES=1` Dual-Phone)** | Single attached handset only | **BLOCKED (2nd Physical Handset)** — Verified via HTTP API against real device-bound accounts & Supertest suites. |

*(Post-QA state: Restored `frontend` via `npm run build` (`prod`) and rebuilt final [`app-debug.apk`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/app-debug.apk) (`49,247,820` bytes, SHA-256 `98F06953CE7924BC41377791F2A42FDBC3DF0F43FDC63776866F4E60C436E229`, signed by `.android-home/debug.keystore`) embedding the `prod` configuration.)*

---

## 4. Migration-by-Migration Review (`001`–`014` & Rollbacks)

Verified cleanly on isolated local PostgreSQL `17.12` (`52` public tables, `0` tables missing RLS, `0` `anon` grants, `0` `authenticated` write grants):

| Migration | Scope & Tables | RLS / Grants / Indexes / RPCs / Rollback Review |
| :--- | :--- | :--- |
| `001_initial_schema.sql` | Core `18` tables (`profiles`, `subscriptions`, `user_devices`, `user_sessions`, `subjects`, `chapters`, `lessons`, `lesson_video_sources`, `payment_transactions`, etc.), `set_updated_at()` trigger | Safe; `013` remediates `set_updated_at()` mutable `search_path` (`pg_catalog, public`) & revokes public execution. **No `.rollback.sql` (`001` baseline).** |
| `002_rls_policies.sql` | Enables RLS across `18` core tables, `REVOKE ALL` on `6` vault tables, `has_active_subscription(UUID)` | `013` remediates `has_active_subscription(UUID)` by adding `(auth.uid() IS NULL OR auth.uid() = p_user_id)` ownership guard, `search_path = pg_catalog, public`, and revoking `PUBLIC`/`anon`. **No `.rollback.sql`.** |
| `003_seed_ap_ts_syllabus_template.sql` | Idempotent `ON CONFLICT` catalog & legacy `CLASS10_ANNUAL_499` plan | Safe; `009` sets legacy ₹499 inactive cleanly. **No `.rollback.sql`.** |
| `004_private_stream_provider.sql` | Widens `lesson_video_sources` provider constraint + `stream_url` | Safe before `005`. **No `.rollback.sql`.** |
| `005_video_provider_sync.sql` | Widens `lesson_video_sources` provider check (`pikpak_local`, `cloudflare_r2`, etc.) | Replaces `004` check cleanly (drops `drm_widevine`/`drm_fairplay`). **No `.rollback.sql`.** |
| `006_admin_portal_cms.sql` | `16` CMS/Admin/Exam tables, RLS, `REVOKE ALL` on admin/question tables, `8` RBAC roles (`admin_users` = `0`) | Safe; `013` explicitly `REVOKE ALL` on CMS tables (`boards`, `topics`, `study_resources`, `notifications`, etc.) and adds `rpc_bootstrap_staging_super_admin`. **No `.rollback.sql`.** |
| `007_gamified_video_mcq.sql` | Gamification profiles, achievements, lesson MCQ attempts (`FOR SELECT` RLS) | `013` enforces strict `SELECT`-only for `authenticated` and `REVOKE ALL` from `anon`. **No `.rollback.sql`.** |
| `008_offline_video_downloads.sql` | `lesson_video_assets` (`REVOKE ALL`) & `student_video_downloads` (`SELECT` self only + partial unique index) | Clean `REVOKE INSERT, UPDATE, DELETE` & self-scoped RLS. **No `.rollback.sql`.** |
| `009_phase2_registration_and_plans.sql` | `username` (`uq_profiles_username_lower`), `state`, seeds active ₹200/₹500/₹799 plans | Forward, idempotent re-run, and **`009.rollback.sql` PASS** on PG `17.12`. |
| `010_phase4_learning_experience.sql` | `lesson_concepts`, `lesson_revision_points`, PYQs/notes/progress columns + entitled RLS | Forward, idempotent re-run, and **`010.rollback.sql` PASS** on PG `17.12`. |
| `011_video_import_jobs.sql` | `video_import_jobs` (`REVOKE ALL` from client roles) + unique partial active-job index | Forward, idempotent re-run, and **`011.rollback.sql` PASS** on PG `17.12`. |
| `012_student_identity_and_anti_sharing.sql` | `6` identity/device/biometric/network tables + partial unique indexes (`MAX=1` verified phone/active device/active session) + `7`-kind `chk_student_network_logs_event_kind` + `3` atomic `SECURITY DEFINER` RPCs | Verified in PG `17.12` + PGlite: `rpc_*_atomic` restricted strictly to `service_role`; replacement ticket requires exact `new_device_id_hash` match; **`012.rollback.sql` PASS**. |
| `013_security_remediation_and_grants.sql` | Hardens `set_updated_at()`, `has_active_subscription()`, `012` RPC `search_path = pg_catalog, public`, `ALTER DEFAULT PRIVILEGES ... REVOKE ALL`, strict `27` vault + `20` read-only table grants, `guard_profile_role_escalation()` trigger, `rpc_bootstrap_staging_super_admin()` | Forward, idempotent re-run, and **`013.rollback.sql` PASS** on PG `17.12` (restoring prior function signatures/search_path cleanly without data loss). |
| `014_login_sim_and_face_identity.sql` | `student_login_challenges`, `student_sim_verification_attempts`, `student_identity_verifications`, `student_identity_recovery_requests`, `student_identity_audit_logs`, `idx_profiles_student_code_lower`, lockout & SIM columns | RLS enabled on all `5` tables; vault tables `REVOKE ALL` from `anon`/`authenticated`; `student_identity_recovery_requests` `SELECT`-only own rows for `authenticated`; forward, idempotent re-run, and **`014.rollback.sql` PASS** on PG `17.12` + PGlite. |

---

## 5. Review Highlights: Express Auth & Android Release Configuration

- **Express HS256 Authentication Consistency:** Login (`/student/auth/*` + `/auth/login` delegated when `ENFORCE_LOGIN_IDENTITY_CHALLENGE=true`), Refresh (`/auth/refresh` rotating `refresh_token_hash` & `token_jti`, revoking session on reuse), Logout (`/auth/logout` revoking active/all sessions), and Protected APIs (`createAuthMiddleware`) now consistently bind sessions to `(userId, sessionId, deviceId, token_jti, X-Device-Id, X-Device-Key-Fingerprint)` with strict `keystore_backed` fingerprint parity matching Edge Functions.
- **Android Release Configuration:** [`AndroidManifest.xml`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/AndroidManifest.xml) sets `allowBackup="false"`, `fullBackupContent="false"`, `usesCleartextTraffic="false"`, [`network_security_config.xml`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/res/xml/network_security_config.xml) blocks cleartext across all domains, zero `READ_PHONE_STATE`/`READ_PHONE_NUMBERS`/IMEI permissions exist, `LmsMedia3PlayerActivity` is `exported="false"`, `capacitor.config.json` `prod` profile sets `androidScheme: "https"`, `cleartext: false`, `webContentsDebuggingEnabled: false`, [`env.js`](file:///d:/Downloads/Android%20apk%20file/frontend/src/config/env.js) forbids `localhost` and `service_role` in `prod` (`https://class10-lms-backend.onrender.com/api/v1`), and [`build.gradle`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build.gradle) configures R8 (`minifyEnabled true`, `shrinkResources true`, `debuggable false`) + release signing via gitignored [`keystore.properties`](file:///d:/Downloads/Android%20apk%20file/frontend/android/.gitignore).

---

## 6. Security Risk Register

| ID | Risk | Severity | Current Mitigation / Residual Exposure | Status |
| :--- | :--- | :---: | :--- | :---: |
| **RSK-01** | No commercial Indian carrier SNA provider configured | **Critical (Prod Blocker)** | `SIM_VERIFICATION_PROVIDER=none`; honest UI disclosure & DB-registered OTP fallback (`simVerified: false`). Real Jio/Airtel/Vi SIM ownership cannot be proved yet. | **OPEN** |
| **RSK-02** | Prototype 2D face auth & excluded commercial weights | **Critical (Prod Blocker)** | `mlkit_geometric_prototype_v1`, `commercialProductionApproved: false`, zero raw photos transmitted, hardware-AES template + multi-pose/blink + frame-replay checks. **Not** ISO 30107-3 PAD; live physical camera spoof suite unexecuted without human operator. | **OPEN** |
| **RSK-03** | Client-side biometric trust on rooted devices | **Medium** | Challenge nonce bound to `userId` & Keystore `deviceKeyFingerprint`; requires `INTEGRITY_ENFORCEMENT_MODE=enforce` on Play Store builds. | **MITIGATED (Config-Gated)** |
| **RSK-04** | Express `FaceVerificationService.challenges` stored in Node RAM | **Low** | Single-instance Map with 90s TTL & single-use consumption (`400` on restart/multi-instance scale-out). Recommend moving login face challenges into `device_challenges` table before multi-instance autoscaling. | **OPEN (Non-Blocking)** |
| **RSK-05** | Wildcard CORS (`*`) & `jwt` sync in Supabase Edge `_shared/security.ts` | **Low** | Backend APIs use Express strict `ALLOWED_ORIGINS`; frontend keeps `isDirectSupabaseEnabled = false` (`BLK-04`). Restrict Edge CORS before Phase 4 direct-Supabase switchover. | **MITIGATED** |
| **RSK-06** | Legacy test files with external video URL / FFmpeg determinism variance (`phase13`, `phase15_3`) | **Low (Non-Security)** | Unrelated to identity/auth; flagged since Phase L and excluded from security suite runs. | **ACCEPTED** |
| **RSK-07** | Physical 2nd Android handset & interactive `LmsMedia3PlayerActivity` hardware verification | **Medium** | HTTP/JVM/API coverage passes; physical USB disconnect interrupted Phase U on-device `.enc` download + Media3 playback verification. | **BLOCKED (Device Detached)** |

---

## 7. Remaining Blockers

1. **Staging Approval Gate (Non-Code):** `class10-lms-staging` (`ycaouelfbmxxooaoytxt`) still awaits explicit operator approval to push `001`–`014`, configure identical staging secrets (`DEVICE_HASH_SECRET`, `OTP_HASH_SALT`), seed initial staging `super_admin` via `rpc_bootstrap_staging_super_admin`, and deploy Edge Functions + Render staging services (`render.staging.yaml`).
2. **Physical Device Re-Attachment & Human Face QA (`BLOCKED` for Production):** Re-attach `10BD750FUC0006P` (+ a 2nd Android device) and execute live physical-camera tests (enrolled student, stranger, printed photo, phone-screen photo, video replay, low light) + interactive on-device `.enc` download + `LmsMedia3PlayerActivity` playback.
3. **Commercial Telecom SNA Onboarding (`BLOCKED` for Production):** Provision CAMARA/Open Gateway / aggregator credentials covering Jio, Airtel, Vi (and BSNL OTP fallback).
4. **Commercial Biometric & PAD Model Replacement (`BLOCKED` for Production):** Replace `mlkit_geometric_prototype_v1` with commercially cleared embeddings + certified anti-spoofing before commercial biometric enforcement.

---

## 8. Exact Next Steps (In Order)

1. **Pre-Deploy Staging Sanity (`ycaouelfbmxxooaoytxt` ONLY):** Confirm CLI points strictly to `class10-lms-staging` (`ycaouelfbmxxooaoytxt`, never `hxllgasepsxrpsonljct`), verify pre-migration backup (`staging_ycaouelfbmxxooaoytxt_202612021733.dump`), and run `supabase db push --remote=ycaouelfbmxxooaoytxt --dry-run`.
2. **Apply Staging Schema (`001`–`014`) & Secrets (On Approval):** Execute sequential `db push`, verify all `52` tables have RLS enabled & zero `anon` grants, seed 1 synthetic staging `super_admin` via `rpc_bootstrap_staging_super_admin`, and set matching `DEVICE_HASH_SECRET` / `OTP_HASH_SALT` (`>= 32` chars) + `LMS_ENVIRONMENT=staging`, `OTP_PROVIDER=local_test_sandbox`, `SIM_VERIFICATION_PROVIDER=none`, `ENFORCE_LOGIN_IDENTITY_CHALLENGE=true` on staging Edge Functions & `class10-lms-staging-api`.
3. **Human Physical Android Staging QA:** Build a staging QA APK (`frontend/.env.staging.example`), install on `10BD750FUC0006P` + a 2nd Android handset, verify live CameraX enrollment + human/spoof tests (with operator), encrypted `.enc` download, `LmsMedia3PlayerActivity` playback + `FLAG_SECURE`, and 2-device replacement revocation against Staging.
4. **Before Any Production Rollout:** Complete commercial Indian SNA carrier onboarding, integrate commercially licensed face/PAD SDK/weights, switch `SIM_VERIFICATION_PROVIDER` + `OTP_PROVIDER` away from sandbox/none, enable Play Integrity `enforce` mode, and migrate `FaceVerificationService` challenges from RAM to PostgreSQL before scaling beyond 1 Express worker.
