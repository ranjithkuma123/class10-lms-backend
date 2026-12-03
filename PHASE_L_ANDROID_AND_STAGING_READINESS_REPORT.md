# PHASE L — ANDROID BUILD, SECURITY REVIEW & STAGING READINESS REPORT

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Phase Scope:** Phase L validation after local implementation of Phases A–K  
**Production Safety Confirmation:** Zero changes made to production Supabase (`hxllgasepsxrpsonljct`) or production Render (`srv-dc41v1vf3r2c73a29agg`). No remote deployments, remote migrations, live SMS dispatches, Git pushes, or APK publications were executed.

---

## 1. Android Build Result

### Status: **BLOCKED / STOPPED DUE TO INSUFFICIENT `C:` DRIVE SPACE**

Per Phase L Task 1 Rules 6 & 7 (*"Do not delete important files to free disk space. If disk space is insufficient, stop and report the exact requirement."*), Gradle execution (`:app:testDebugUnitTest` and `:app:assembleDebug`) was **not run** and is reported transparently as unverified on this machine.

### Observed Environment & Disk Measurements

| Check | Observed Value | Compatibility / Status |
|---|---|---|
| **`C:` Drive Free Space** | **`401.14–420.29 MB`** at initial check; dipped to **`112.77–115.52 MB`** during local Node/Vitest runs (`102.24 GB` capacity) | **INSUFFICIENT** |
| **`D:` Drive Free Space** | **`15,366.24 MB` (`15.01 GB`)** free (`120.49 GB` used) | Healthy (`TEMP`/`TMP` redirected to `D:\Docker\tmp`) |
| **Java / JDK (`JAVA_HOME`)** | `C:\Program Files\Microsoft\jdk-17.0.18.8-hotspot` (`openjdk version "17.0.18" 2026-01-20 LTS`) | Compatible with AGP `8.7.2`, Kotlin `2.0.21`, Gradle `8.11.1` *(Note: IDE background extensions also spawned Gradle daemons under RedHat JRE 25)* |
| **Android SDK (`ANDROID_HOME`)** | `C:\Users\USER1\AppData\Local\Android\Sdk` (no `frontend/android/local.properties`); Platforms: `android-36`, `android-36.1`; Build-Tools: `34.0.0`, `35.0.0`, `36.0.0`, `36.1.0` | Compatible (`compileSdkVersion = 36`, `targetSdkVersion = 35`, `minSdkVersion = 24`, `buildToolsVersion "35.0.0"`, `android.suppressUnsupportedCompileSdk=36`) |
| **Gradle Wrapper & Cache** | `gradle-8.11.1-bin.zip`; `C:\Users\USER1\.gradle`: `wrapper = 1621.08 MB`, `caches = 4250.19 MB`, `daemon = 195.76 MB`, `native = 5.55 MB` | Wrapper present, but new dependencies incomplete on `C:` |
| **Pre-existing APK Artifact** | [app-debug.apk](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/app-debug.apk) (`9,930,189` bytes, `01-Dec-26 3:02:38 PM`) | **STALE** — built before `02-Dec-26` Phases C–K Kotlin edits (`Class10SecurityPlugin.kt`, `Class10FaceAuthPlugin.kt`, `FaceAntiSpoofEngine.kt`, `MainActivity.kt`, `OfflineVideoVault.kt`) |

### Exact Disk Requirement & Technical Cause
- Inspection of `C:\Users\USER1\.gradle\caches\modules-2\files-2.1` revealed that `androidx.camera:*:1.5.0-rc01` and `com.google.mlkit:face-detection:16.1.7` currently contain **only `.pom` / `.module` metadata (`0.16 MB` total)** — **zero `.aar` / `.jar` binary archives** and **zero unpacked AAR transforms** (`0` matches in `caches\8.11.1\transforms`).
- Compiling Phases C–K Kotlin code and assembling `app-debug.apk` requires:
  1. Resolving and caching CameraX + ML Kit AARs (including multi-ABI `libface_detector_v2_jni.so` native binaries),
  2. Extracting unpacked transforms into `GRADLE_USER_HOME/caches/8.11.1/transforms`,
  3. Kotlin `2.0.21` compilation + AAPT2 resource merging + D8 DEXing + `app/build/` outputs, and
  4. Safe NTFS/Windows OS headroom (`>= 500 MB`) so `C:` does not hit `0 MB`.
- **Minimum Required Free Space on `C:`:** **`>= 2.0 GB` (`~2,048 MB`)** before running `:app:testDebugUnitTest :app:assembleDebug` against the default `C:\Users\USER1\.gradle` home *(or explicit approval to configure `GRADLE_USER_HOME` on `D:`, where `.gradle-home/` is already gitignored and `15.01 GB` is available)*.

### Web Bundle & Static Kotlin Checks Completed
- **Frontend Production Bundle + Capacitor Copy (`frontend` `npm run build` after final edit):** **PASSED** (`Exit=0`, `1702` Vite modules transformed in `12.24s`; `npx cap copy android` completed in `250.01ms` updating [capacitor.config.json](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/assets/capacitor.config.json) and `assets/public`).
- **Static Kotlin & Manifest Audit:** Verified [AndroidManifest.xml](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/AndroidManifest.xml) (`CAMERA` permission, `uses-feature required="false"`, `allowBackup="false"`, `usesCleartextTraffic="false"`), [MainActivity.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/MainActivity.kt) (`registerPlugin(Class10SecurityPlugin::class.java)` and `Class10FaceAuthPlugin::class.java`), [Class10SecurityPlugin.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10SecurityPlugin.kt), [Class10FaceAuthPlugin.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt), [FaceAntiSpoofEngine.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt), and [OfflineVideoVault.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/OfflineVideoVault.kt). **Static inspection only** — Gradle compilation has not yet executed on these post-edit files.

---

## 2. Unit Test Results

Every test suite below was **re-executed after the final Phase L security edits**:

| Suite | Command | Latest Result | Scope & Exact Failure Details |
|---|---|---|---|
| **Android JVM Unit Tests** | `./gradlew.bat :app:testDebugUnitTest` | **NOT RUN (Blocked)** | Stopped due to `C:` free space (`112.77–406.25 MB` vs `>= 2.0 GB` required). `FaceAntiSpoofEngineTest.kt` and other Kotlin JVM tests remain unexecuted after Phases C–K and L edits. |
| **Backend Integration & Security Suites** | `cd backend && npx vitest run --no-file-parallelism` | **21 / 23 files passed, 66 / 68 tests passed** (`143.69s`) | **All 7 Phases B–J suites passed 100%** (19/19 tests, incl. PostgreSQL `PGlite` `001`–`012` migrations, RLS, RPCs, OTP race test, replacement hijack test, and face challenge enforcement). **2 pre-existing untouched failures:**<br>1) [phase13_video_url_import.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase13_video_url_import.test.js#L681) — live Facebook video size returned `3402855` vs hardcoded `2382750`.<br>2) [phase15_3_internal_transfer_recovery.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase15_3_internal_transfer_recovery.test.js#L499) — local FFmpeg `9.1-full_build` `-movflags +faststart` mux SHA-256 `da2e2cef...` vs hardcoded `b70d9e30...`. |
| **Frontend React/Vitest Suite** | `cd frontend && npx vitest run` | **14 / 14 files passed, 45 / 45 tests passed** (`64.71s`) | Covers `phase2`–`phase13`, `phase_c` (OTP), `phase_d` (device binding), `phase_fg` (face auth UI/fallbacks), `phase_hi` (replacement/vault), `OfflineVideoVault` JS flows (mocked native/API layers where appropriate). |
| **Syntax Checks (Backend JS & Edge TS)** | `node --check` + `esbuild --format=esm` | **PASS** | Verified modified backend JS files (`app.js`, `server.js`, `mobileSecurityStoreExtension.js`, `mobileVerificationService.js`, `faceVerificationService.js`) and all `10` TypeScript files under [supabase/functions/](file:///d:/Downloads/Android%20apk%20file/supabase/functions). |

### Phases B–J Breakdown (Observed After Final Edit)
- [phase_b_supabase_security_migration.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_b_supabase_security_migration.test.js): `3/3` passed (`15,664ms`) — `001`..`012` migration, idempotency, `012` rollback & re-apply, RPC locking, RLS denial, replacement hijack prevention.
- [phase_c_mobile_otp.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_c_mobile_otp.test.js): `4/4` passed (`1,243ms`) — E.164 normalization, OTP gate, rate limits, concurrent atomic consumption.
- [phase_d_device_binding.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_d_device_binding.test.js): `2/2` passed (`517ms`) — ECDSA P-256 DER & P1363 challenge bind, replay block, no self-revoke, revoked-device lock.
- [phase_e_single_session.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_e_single_session.test.js): `4/4` passed (`760ms`) — single session across time, parallel login serialization, refresh token reuse detection, `X-Device-Id` / `X-Device-Key-Fingerprint` enforcement.
- [phase_fg_face_prototype.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_fg_face_prototype.test.js): `2/2` passed (`555ms`) — consent gate, raw-image block, challenge requirement on pass, spoof/light/multiple-face outcomes, template deletion.
- [phase_hi_recovery_and_vault.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_hi_recovery_and_vault.test.js): `2/2` passed (`1,548ms`) — admin device replacement decision, revocation + lease wipe, hotspot non-blocking, template non-exposure.
- [phase_j_20_scenarios_security.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_j_20_scenarios_security.test.js): `2/2` passed (`1,952ms`) — end-to-end 20-scenario security regression & rate-limit/latency assertions.

---

## 3. Security Vulnerabilities Found (Task 2 Review)

| ID | Severity | Component / Location | Vulnerability Summary |
|---|---|---|---|
| **SEC-01** | **Critical** | [012_student_identity_and_anti_sharing.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/012_student_identity_and_anti_sharing.sql#L11-L22), [faceVerificationService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/faceVerificationService.js#L205-L210), [face-verify/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/face-verify/index.ts#L65-L69) | **Missing Postgres Column `face_consent_granted` + Silent Edge Update Failure:** Backend and Edge Function read/wrote `profiles.face_consent_granted`, which did not exist on `public.profiles` in `001`–`012`. Against real Supabase PostgreSQL, PostgREST would reject enroll/delete updates (`PGRST204`), and `face-verify/index.ts` failed to check errors on `student_face_templates.upsert` and `profiles.update`, nor did it persist `face_consent_at` or `face_last_verified_at`. |
| **SEC-02** | **High** | [face-verify/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/face-verify/index.ts), [faceVerificationService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/faceVerificationService.js#L252-L286), [lmsApi.js](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/lmsApi.js#L170-L175) | **Challenge-Less Face Verification Bypass & Replay (`verify`):** Supabase Edge Function `face-verify` had no `challenge` action, did not verify/consume a single-use `challengeNonce`, did not require an active enrolled `student_face_templates` row on `verify`, and accepted unvalidated `body.deviceId` strings. In Express `FaceVerificationService.verifyAttempt()`, `challengeNonce` was optional (`if (challengeNonce)`), letting an attacker submit `outcome: 'passed'` with high scores and no challenge nonce. |
| **SEC-03** | **High** | [otp-verify/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/otp-verify/index.ts#L98-L120), [mobileVerificationService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/mobileVerificationService.js#L254-L256) | **OTP Replay Race Condition:** Both Edge `otp-verify` and Express `verifyOtp` updated `consumed_at` unconditionally without an atomic `consumed_at IS NULL` precondition check. Concurrent verification requests with the same 6-digit code could race past initial read checks; wrong-attempt increments also lacked an `.lt('attempt_count', max_attempts)` guard, and Postgres unique violation `23505` returned HTTP `500` instead of `409`. |
| **SEC-04** | **High** | [012_student_identity_and_anti_sharing.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/012_student_identity_and_anti_sharing.sql#L522-L559) | **Revoked-Device Self-Rebind / Hijack Window During Approved Replacement:** After `rpc_decide_device_replacement(..., 'approved')` revokes Device 1 and leaves a `device_replacement_requests` row with `status = 'approved'`, `rpc_register_verified_device_atomic` checked only `EXISTS (... status = 'approved')` without verifying `r.new_device_id_hash = p_device_id_hash`. Revoked Device 1 (or an unapproved third phone) could bind in the window before Device 2 signed in, hijacking the approval. |
| **SEC-05** | **High** | [session-activate/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/session-activate/index.ts#L48-L65), [session-heartbeat/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/session-heartbeat/index.ts#L53-L59), [_shared/security.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts#L3-L7) | **Keystore Fingerprint Header Omission Bypass in Edge Functions & Missing CORS Header:** `session-activate` and `session-heartbeat` checked `boundDevice.public_key_fingerprint !== keyFingerprint` **only if `keyFingerprint` was non-empty**, allowing a client replaying a copied `deviceId` string to bypass hardware Keystore verification by omitting `x-device-key-fingerprint`. `_shared/security.ts` also omitted `x-device-key-fingerprint` from `Access-Control-Allow-Headers`. |
| **SEC-06** | **Medium** | [FaceAntiSpoofEngine.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt#L304-L390), [Class10FaceAuthPlugin.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt#L51-L140) | **Unscoped Local Biometric Template File:** Encrypted local face template (`student_face_template.enc`) was neither filename-scoped nor AAD-bound to `userId` on load/check/delete, allowing a previous student's local file on a shared device to be read during another account's `hasEnrolledTemplate` / `loadEncryptedTemplate`. |
| **SEC-07** | **Medium** | [012_student_identity_and_anti_sharing.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/012_student_identity_and_anti_sharing.sql#L369-L415) | **`SECURITY DEFINER` Boolean Oracle Risk:** `has_verified_identity(UUID)`, `has_active_registered_device(UUID)`, and `has_entitled_learning_access(UUID)` lacked `auth.uid() = p_user_id` self-checks and `REVOKE ... FROM PUBLIC, anon`, letting any authenticated/anon client probe another student's verification/device/subscription status via RPC. |

*(Audit also confirmed NO `SERVICE_ROLE_KEY` exposure in `frontend/`, `admin-portal/`, or Android sources; NO student self-device-revocation allowed; NO raw biometric photo fields stored or accepted; `OfflineVideoVault.kt` stores ciphertext solely inside `context.noBackupFilesDir/offline_lessons/` with `.nomedia` and hardware-bound offline leases.)*

---

## 4. Fixes Performed

1. **Migration `012` & Rollback Hardening ([012_student_identity_and_anti_sharing.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/012_student_identity_and_anti_sharing.sql), [012.rollback.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/012_student_identity_and_anti_sharing.rollback.sql)):**
   - Added `face_consent_granted BOOLEAN NOT NULL DEFAULT FALSE` column to `public.profiles` (and matching `DROP COLUMN IF EXISTS` in rollback).
   - Bound `has_verified_identity`, `has_active_registered_device`, and `has_entitled_learning_access` to `(auth.uid() IS NULL OR auth.uid() = p_user_id)` and revoked `PUBLIC` / `anon` execute grants while granting `authenticated` / `service_role`.
   - Tightened `rpc_register_verified_device_atomic` so revoked or third-party devices cannot consume an `'approved'` replacement ticket targeting a specific `new_device_id_hash`.
   - Added regression tests in [phase_b_supabase_security_migration.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_b_supabase_security_migration.test.js#L273-L299).

2. **Atomic OTP Consumption & Conflict Handling ([otp-verify/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/otp-verify/index.ts), [mobileSecurityStoreExtension.js](file:///d:/Downloads/Android%20apk%20file/backend/src/repositories/mobileSecurityStoreExtension.js#L125-L145), [mobileVerificationService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/mobileVerificationService.js#L254-L265)):**
   - Added atomic `consumeMobileOtp` (`consumed_at IS NULL` guard) in both Supabase Edge Function and Express store/service so concurrent verification attempts return `409 OTP_ALREADY_USED`.
   - Guarded attempt increment with `.lt('attempt_count', challenge.max_attempts)` and mapped Postgres `23505` duplicate phone error to `409 PHONE_ALREADY_IN_USE`.
   - Added regression test in [phase_c_mobile_otp.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_c_mobile_otp.test.js#L285-L304).

3. **Face Verification Challenge & Schema Enforcement ([face-verify/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/face-verify/index.ts), [faceVerificationService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/faceVerificationService.js#L205-L377), [lmsApi.js](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/lmsApi.js#L170-L176)):**
   - Added `action: 'challenge'` in `face-verify/index.ts` persisted to `device_challenges`, active device ownership check, active `student_face_templates` check on `verify`, single-use `challengeNonce` consumption whenever `outcome === 'passed'`, `face_consent_at` / `face_last_verified_at` updates, and DB error checks; wired `lmsApi.requestFaceChallenge` to `face-verify` when direct Supabase mode is active.
   - Updated Express `FaceVerificationService.verifyAttempt` to reject `outcome === 'passed'` without a valid `challengeNonce` (`400 FACE_CHALLENGE_REQUIRED`) while keeping failure telemetry loggable, and updated `face_consent_at` / `face_last_verified_at` fields cleanly.
   - Added regression test in [phase_fg_face_prototype.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_fg_face_prototype.test.js#L183-L215).

4. **Edge Session Keystore Enforcement & CORS Header ([_shared/security.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts#L3-L7), [session-activate/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/session-activate/index.ts#L48-L65), [session-heartbeat/index.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/session-heartbeat/index.ts#L53-L69)):**
   - Enforced mandatory `x-device-key-fingerprint` match whenever `boundDevice.keystore_backed && boundDevice.public_key_fingerprint`, added `.error` checking on heartbeat update, and added `x-device-key-fingerprint` to `corsHeaders`.

5. **Per-User Biometric Local Storage Scoping ([FaceAntiSpoofEngine.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt#L304-L416), [Class10FaceAuthPlugin.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt#L51-L175)):**
   - Scoped template files per SHA-256(`userId`) namespace and bound `userId` as AES-256-GCM AAD during encrypt/decrypt so another user cannot unlock or read a prior user's local template file; removed redundant button click handler in `Class10FaceAuthPlugin.kt`.

---

## 5. Remaining Risks

1. **Uncompiled Android Kotlin Edits & Insufficient `C:` Space:** Phases C–K and Phase L Kotlin code ([FaceAntiSpoofEngine.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt), [Class10FaceAuthPlugin.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt), [Class10SecurityPlugin.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10SecurityPlugin.kt), [OfflineVideoVault.kt](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/OfflineVideoVault.kt)) has **not** yet passed Gradle compilation (`assembleDebug`) or `:app:testDebugUnitTest` due to `112.77–406.25 MB` free space on `C:` and missing local CameraX/MLKit `.aar` binaries.
2. **2D Face Prototype Trust & Licensing Boundaries (Decision 3):**
   - On-device passive luminance/glare + active pose verification improves defense against casual static printouts, but **is not ISO-certified 3D liveness** and can still be vulnerable to high-refresh OLED replay attacks or physical masks.
   - No raw photos ever leave the device; consequently, the backend/Edge Function validates a fresh server `challengeNonce` and Keystore/JWT identity, **not** raw camera pixels — a rooted device hooking CameraX/MLKit could still submit synthetic high scores unless Play Integrity hardware verdicts are enforced (`INTEGRITY_ENFORCEMENT_MODE=enforce` on Play Store release).
   - InsightFace/MS-Celeb-1M MobileFaceNet weights remain **non-commercial research only** (`commercialProductionApproved: false`); production face recognition requires commercially cleared weights or trained models.
3. **Express Mixed-Client Header Posture (`X-Device-Key-Fingerprint`):** Express [authMiddleware.js](file:///d:/Downloads/Android%20apk%20file/backend/src/middleware/authMiddleware.js#L92-L109) checks `X-Device-Key-Fingerprint` when sent (and strictly enforces `X-Device-Id` when `ENFORCE_STRICT_DEVICE_HEADER=true`), but omits enforcement if `X-Device-Key-Fingerprint` is empty to keep non-Keystore web browsers compatible. In Android-only production, consider adding strict enforcement when `device.keystore_backed === true` on Express routes as well.
4. **Lost-Device Replacement Ergonomics:** Submitting a replacement request via `/devices/replacement-requests` or Edge Function `device-replacement` currently requires `requireAuthenticatedStudent` (an active Bearer session). If a student's only registered Device 1 was permanently lost/destroyed and they lack a cached valid token, Device 2 login fails at `403 DEVICE_LIMIT_REACHED` without issuing a session — operational support via Admin Portal (`revokeStudentDevice` + manual review after phone verification) or a future OTP-verified pre-login replacement endpoint is needed.
5. **Edge Function Wildcard CORS & Proxy Header Extraction:** [security.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts#L3-L7) uses `'Access-Control-Allow-Origin': '*'` and extracts first `x-forwarded-for` IP hop for logging (`network-telemetry` never auto-blocks, avoiding DoS via IP spoofing). Restricting Edge CORS to explicit origins is safer if browser clients invoke Edge Functions directly.
6. **Unauthorized Session Logout Vault Wipe vs Token Expiry UX:** [AuthContext.jsx](file:///d:/Downloads/Android%20apk%20file/frontend/src/context/AuthContext.jsx#L99-L103) invokes `clearDownloadsOnLogout()` for all listed `401` reasons including `SESSION_EXPIRED`. While protecting shared phones under `wipe_on_logout`, students whose refresh token expires after 7 days must re-download encrypted lessons upon re-login (`expireLocalOfflineLease()` alone already prevents offline playback until re-authenticated).
7. **2 Pre-Existing Legacy Backend Test Failures:** External Facebook stream size drift (`phase13_video_url_import.test.js:681`) and FFmpeg `9.1` `-movflags +faststart` deterministic hash drift (`phase15_3_internal_transfer_recovery.test.js:499`).

---

## 6. Physical-Device Test Checklist (Manual QA — Not Yet Executed on Hardware)

Prerequisites: Staging API deployed, QA Android APK built from latest assets & Kotlin, physical Android device (API 29–35, StrongBox/TEE preferred) + second physical Android device for multi-device checks. **Do not mark passing until observed on physical devices.**

| # | Scenario | Action on Physical Device(s) | Expected Verifiable Outcome |
|---|---|---|---|
| **PD-01** | **First-Time Registration** | Register new student with 10-digit Indian phone (`9876543210`), board, username, password on Device 1 | Account created (`phoneE164 = +919876543210`, `phoneVerified = false`); plan selection & checkout remain gated (`403 MOBILE_VERIFICATION_REQUIRED`) if OTP gate enabled. |
| **PD-02** | **OTP Verification** | Trigger `otp/send`, test 30s resend cooldown, test 5 wrong OTP attempts (verify `429` lockout), verify valid 6-digit OTP; test linking same phone to a 2nd account | Cooldown & 5-attempt lockout enforced; valid OTP unlocks account (`phone_verification_method = otp_sandbox` in staging or `otp_sms`); 2nd account fails `409 PHONE_ALREADY_IN_USE`; verify `simPresenceVerified: false` disclosed cleanly. |
| **PD-03** | **Device Registration (`MAX=1`)** | Complete `/devices/bind` right after OTP verification on Device 1; check `/devices` & Supabase `user_devices` | Android Keystore generates non-exportable `secp256r1` ECDSA key (`strongbox` or `tee`), challenge signature verifies, `user_devices` shows `1` active row (`keystore_backed = true`, `binding_generation = 1`). |
| **PD-04** | **Login From Registered Device** | Log out (or clear memory) and log back in on Device 1 with same credentials | Succeeds (`200`); `binding_generation` remains `1`; `user_sessions` holds strictly `1` active unrevoked row; prior Device 1 token returns `401 TOKEN_SUPERSEDED`. |
| **PD-05** | **Login From Second Device** | Attempt login with exact same student credentials on physical Device 2 | Blocked (`403 DEVICE_LIMIT_REACHED`) naming Device 1; **Device 1 remains logged in and able to play lessons uninterrupted**; `SECOND_DEVICE_LOGIN_BLOCKED` logged. |
| **PD-06** | **Simultaneous Sessions / Replay** | Replay captured Device 1 `Authorization` Bearer JWT + copied `X-Device-Id` from Device 2/curl; also trigger simultaneous login requests on Device 1 | Mismatched `X-Device-Id` or missing/mismatched `X-Device-Key-Fingerprint` rejected (`401 DEVICE_SESSION_MISMATCH` / `DEVICE_KEY_MISMATCH`); concurrent logins leave strictly 1 active row in `user_sessions`. |
| **PD-07** | **Admin Device Replacement** | On Device 1 submit request -> Admin inspects Security Overview in Admin Portal (verify zero biometric templates leaked) -> Admin Approves -> check old Device 1 login & API calls -> bind Device 2 | On Admin approval, Device 1 & session are immediately revoked; Device 1 API calls return `401 DEVICE_REVOKED`, offline lease invalidates, and old Device 1 login returns `403 DEVICE_REVOKED_REPLACEMENT_REQUIRED`; Device 2 binds cleanly at `binding_generation = 2`. |
| **PD-08** | **Face Enrollment & Verification** | On Device 2 open `/face-enroll` -> verify declining consent blocks capture -> grant consent & `CAMERA` permission -> complete 3 random pose challenges -> test `/face-verify` match | `student_face_templates` stores ciphertext + hash only (zero JPEGs/PNGs on device or network); `profiles.face_enrolled = true`, `face_consent_at` & `face_last_verified_at` populated; verify matching live face passes. |
| **PD-09** | **Face Spoof, Lighting & Multi-Face** | Present (a) printed matte photo of student, (b) bright smartphone video replay showing glare/looping frames, (c) dark room `<36` luma, (d) 2 people in frame, (e) wrong student face | Matte print / replay video trigger `SPOOF_DETECTED` (`403`) + `FACE_SPOOF_ATTACK_DETECTED` event + OTP fallback screen; dark frame reports `poor_lighting`; 2 faces report `multiple_faces`; sibling face reports `BIOMETRIC_MISMATCH`. |
| **PD-10** | **Offline Video Download & Playback** | Purchase staging plan (`rzp_test_*`) -> download MP4 lesson -> confirm `noBackupFilesDir/offline_lessons/*.enc` & `.nomedia` -> try opening `.enc` in VLC/MX Player -> take screenshot -> turn on Airplane Mode, restart app, play & seek | Encrypted `.enc` hidden from Gallery & unplayable in VLC/MX Player; `FLAG_SECURE` produces black screenshot + pauses on screen-recording/cast with moving watermark; Airplane Mode playback + seek succeed smoothly. |
| **PD-11** | **Subscription Expiry Behavior** | Set student staging subscription `expires_at` to `NOW() - 1 hour` (or test near-expiry lease), refresh online/offline | `/downloads/lease/refresh` returns `403 SUBSCRIPTION_EXPIRED`; offline player blocks playback when lease expires (`checkOfflineLeaseValid`); clock rollback `>10 min` offline also triggers lease denial. |
| **PD-12** | **Revoked-Device Behavior** | Admin revokes active registered device while student has active session & downloaded videos | Next API call or heartbeat returns `401 DEVICE_REVOKED`; frontend wipes encrypted vault + expires offline lease; Media3 refuses local decryption (`Offline access on this device was revoked`). |

---

## 7. Staging Deployment Readiness (Check Only — Not Deployed)

**Target Staging Environment:**
- **Supabase:** Project `class10-lms-staging` — ref **`ycaouelfbmxxooaoytxt`** (`https://ycaouelfbmxxooaoytxt.supabase.co`, region `ap-northeast-2`).
- **Render:** `class10-lms-staging-api` (`web`, Docker, `singapore`, `/var/data/class10lms`), `class10-lms-frenzine-staging` (`pserv`, Docker, `singapore`), `class10-lms-admin-staging` (`static`) defined in [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml).

### Staging Configuration Findings & Required Pre-Deploy Adjustments

1. **CRITICAL Rollout / Flag Conflict (`NODE_ENV=production` in Staging):**
   - Both [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml#L31-L32) and [backend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example#L8) set `NODE_ENV=production`.
   - In [env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js#L133-L140), `ENFORCE_MOBILE_OTP_GATE` and `ENFORCE_STRICT_DEVICE_HEADER` default to `true` whenever `NODE_ENV=production`, while `OTP_PROVIDER` defaults to `'local_test_sandbox'` (`ALLOW_SANDBOX_OTP_IN_PROD=false`).
   - **Impact if deployed unchanged:** Unverified staging accounts would immediately receive `403 MOBILE_VERIFICATION_REQUIRED`, AND `/api/v1/auth/otp/send` would fail with `503 OTP_PROVIDER_NOT_CONFIGURED` (`SANDBOX` disabled under `NODE_ENV=production`)!
   - **Recommended Staging Rollout Settings:**
     - **Stage 1 (Dark Launch — migrations & backward compatibility check):** Set `ENFORCE_MOBILE_OTP_GATE=false` and `ENFORCE_STRICT_DEVICE_HEADER=false` explicitly on `class10-lms-staging-api` so existing staging workflows operate without breaking prior users while new tables/endpoints soak cleanly.
     - **Stage 2 (Staging QA Verification — no paid SMS charges):** Set `OTP_PROVIDER=local_test_sandbox`, **`ALLOW_SANDBOX_OTP_IN_PROD=true`** *(staging ONLY — strictly forbidden in prod!)*, and enable `ENFORCE_MOBILE_OTP_GATE=true` + `ENFORCE_STRICT_DEVICE_HEADER=true` explicitly for Phase C–K QA.
     - **Stage 3 (SMS Pre-Prod):** Configure `OTP_PROVIDER=msg91` or `twilio` + provider secrets, remove `ALLOW_SANDBOX_OTP_IN_PROD`.

2. **Database Migrations (`001`..`012`) & Permissions Compatibility:**
   - Verified sequentially on PostgreSQL `PGlite` (`001_initial_schema.sql` through `012_student_identity_and_anti_sharing.sql`, plus idempotent re-run, `012` rollback, and re-apply).
   - **Migration `012` Non-Destructive Legacy Normalization:** Lines `82–93` and `128–139` automatically retain each user's most recently active device/session and mark duplicate legacy rows inactive/revoked (`migration_012_enforce_single_*`) before creating unique partial indexes (`uq_user_devices_single_active_per_user`, `uq_user_sessions_single_active_per_user`, `uq_profiles_phone_e164_verified`).
   - **DB Role & RLS Isolation Verified:**
     - Vault tables `mobile_verification_otps`, `device_challenges`, `student_face_templates`, `user_sessions`, `security_events`, `admin_*`, `lesson_video_sources`, `lesson_video_assets`, `video_import_jobs` have RLS enabled and `REVOKE ALL ... FROM anon, authenticated` (`service_role` only).
     - Privileged RPCs (`rpc_register_verified_device_atomic`, `rpc_activate_single_session_atomic`, `rpc_decide_device_replacement`) have `REVOKE ALL ... FROM PUBLIC, anon, authenticated` and `GRANT EXECUTE ... TO service_role`.
     - Helper predicates (`has_verified_identity`, `has_active_registered_device`, `has_entitled_learning_access`) require `auth.uid() = p_user_id` for `authenticated` callers and deny `anon`.

3. **Environment Variables & Edge Function Secrets Missing from Older Staging Blueprints:**
   - [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml) currently uses `branch: main` *(Phase 15.2 spec references `staging`)* and lacks Phase C–K backend variables (`OTP_PROVIDER`, `ALLOW_SANDBOX_OTP_IN_PROD`, `ENFORCE_MOBILE_OTP_GATE`, `ENFORCE_STRICT_DEVICE_HEADER`).
   - [frontend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/frontend/.env.staging.example) contains placeholder `your-staging-project-ref.supabase.co`; keep `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` **unset** during Express staging unless all 9 Edge Functions and Supabase Auth user sync are deployed together onto `ycaouelfbmxxooaoytxt` (`APP_CONFIG.isDirectSupabaseEnabled` switches OTP/device-bind/face/replacement calls to Edge Functions automatically whenever both vars are populated).
   - **Required Edge Function Secrets (Target `ycaouelfbmxxooaoytxt` Only — Never Commit):**
     - `SUPABASE_URL` (`https://ycaouelfbmxxooaoytxt.supabase.co`, auto/platform)
     - `SUPABASE_ANON_KEY` (auto/platform)
     - `SUPABASE_SERVICE_ROLE_KEY` (auto/platform)
     - `DEVICE_HASH_SECRET` (must match Render backend `DEVICE_HASH_SECRET` exactly so `device_id_hash` matches across Node & Edge Functions!)
     - `OTP_HASH_SALT` (`>= 32` chars random hex)
     - `OTP_PROVIDER` (`local_test_sandbox` for staging QA without paid SMS, then `msg91`/`twilio`)
     - `LMS_ENVIRONMENT` (`staging` — ensures `otp-send` permits `local_test_sandbox` while still blocking it in `production`)
     - Optional later (only after explicit SMS onboarding): `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` or `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`.

4. **CORS & Transport Readiness:**
   - Render Express [security.js](file:///d:/Downloads/Android%20apk%20file/backend/src/middleware/security.js#L16-L42) allows all Phase C–K headers (`X-Device-Id`, `X-Device-Key-Fingerprint`, `X-Network-Type`, `X-App-Version`, `X-Play-Integrity-Token`). Ensure Render `ALLOWED_ORIGINS` includes `https://app.class10lms.in,https://localhost,<exact-class10-lms-admin-staging-url>`.
   - Supabase Edge Functions [_shared/security.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts#L3-L7) now permit `x-device-key-fingerprint` in `Access-Control-Allow-Headers` (`*` origin; tighten before public browser Edge invocation if needed).

---

## 8. Exact Commands Needed for the Next Approved Step

**Do NOT run any deployment, migration, or `D:` cache setup command without explicit user approval.**

### Step A — Unblock Local Android Build & Kotlin Unit Tests (`Task 1` Completion)

Choose **ONE** approved option:
- **Option 1 (Free `>= 2.0 GB` on `C:`, then run online once to cache CameraX/MLKit AARs):**
  ```powershell
  $env:TEMP = "D:\Docker\tmp"; $env:TMP = "D:\Docker\tmp"
  Set-Location "D:\Downloads\Android apk file\frontend\android"
  .\gradlew.bat :app:testDebugUnitTest :app:assembleDebug --no-daemon -Dkotlin.compiler.execution.strategy="in-process" -Djava.io.tmpdir="D:\Docker\tmp"
  ```
- **Option 2 (If user approves relocating `GRADLE_USER_HOME` to `D:` where `15.01 GB` is free; note `.gradle-home/` is gitignored):**
  ```powershell
  $env:GRADLE_USER_HOME = "D:\Downloads\Android apk file\.gradle-home"
  $env:TEMP = "D:\Docker\tmp"; $env:TMP = "D:\Docker\tmp"
  Set-Location "D:\Downloads\Android apk file\frontend\android"
  .\gradlew.bat :app:testDebugUnitTest :app:assembleDebug --no-daemon -Dkotlin.compiler.execution.strategy="in-process" -Djava.io.tmpdir="D:\Docker\tmp"
  ```

### Step B — Staging Supabase Migration (`ycaouelfbmxxooaoytxt` ONLY, When Approved)

```powershell
# 1. Verify Supabase CLI project link is staging ref ONLY (NEVER hxllgasepsxrpsonljct)
supabase link --project-ref ycaouelfbmxxooaoytxt
supabase db push --dry-run

# 2. Apply unapplied migrations (011 & 012) to staging ONLY after dry-run review
supabase db push
```

### Step C — Staging Edge Function Secrets & Deployment (`ycaouelfbmxxooaoytxt` ONLY, When Approved)

```powershell
# 1. Generate staging-only secrets & ensure DEVICE_HASH_SECRET matches Render staging backend
supabase secrets set --project-ref ycaouelfbmxxooaoytxt `
  LMS_ENVIRONMENT=staging `
  OTP_PROVIDER=local_test_sandbox `
  OTP_HASH_SALT="<generated-64-char-hex>" `
  DEVICE_HASH_SECRET="<same-64-char-hex-as-staging-backend>"

# 2. Deploy all 9 Phase B-I Edge Functions to staging project ycaouelfbmxxooaoytxt ONLY
supabase functions deploy otp-send otp-verify device-challenge device-bind session-activate session-heartbeat face-verify device-replacement network-telemetry --project-ref ycaouelfbmxxooaoytxt
```

### Step D — Staging QA Verification Health Check (After Approved Render & Supabase Deploy)

```powershell
# Verify staging backend health (never production api.class10lms.in)
curl.exe -sf https://staging-api.class10lms.in/health

# Run frontend & backend unit tests cleanly with D: temp dir
$env:TEMP = "D:\Docker\tmp"; $env:TMP = "D:\Docker\tmp"
Set-Location "D:\Downloads\Android apk file\backend"; npx vitest run --no-file-parallelism
Set-Location "D:\Downloads\Android apk file\frontend"; npx vitest run
```
