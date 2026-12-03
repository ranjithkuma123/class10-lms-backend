# PHASE N — PHYSICAL ANDROID DEVICE TESTING & SECURITY VALIDATION REPORT

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Phase Scope:** Phase N verification continuing from [PHASE_L_ANDROID_AND_STAGING_READINESS_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_L_ANDROID_AND_STAGING_READINESS_REPORT.md) and [PHASE_M_ANDROID_BUILD_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_M_ANDROID_BUILD_REPORT.md)  
**Core Security Requirement:** **ONE STUDENT = ONE ACCOUNT = ONE REGISTERED ANDROID DEVICE = ONE ACTIVE SESSION**  
**Safety & Restriction Compliance:**  
- **APK was NOT installed** on the connected Android phone (`10BD750FUC0006P`), honoring *"Do not install the APK without my confirmation."*  
- Zero production/staging deployments, zero remote Supabase/Render mutations, zero remote migrations, zero real SMS dispatches, zero real student accounts, zero plan/storage changes, zero Git pushes, and zero APK publishing occurred.

---

## Executive Summary: Execution Boundary Distinction

To report observed reality transparently, Phase N separates verification into three distinct buckets:

| Verification Category | Status | Scope Covered |
|---|---|---|
| **1. APK Integrity & Static/Bundle Inspection (Step 1 + Step 4)** | **PASSED** | Phase M report/tests verified (`35/35`), fresh APK metadata/SHA-256/`aapt2`/`apksigner` v2 verified, DEX symbols + ML Kit `.so` libs confirmed, secret scan clean across APK & `98` frontend/admin files. |
| **2. Automated Security & Regression Suites (Steps 3–4 Automated Proxies)** | **PASSED (Security Scope)** / **2 Pre-Existing Media Failures** | Added [phase_n_security_validation.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_n_security_validation.test.js) (`2/2` pass). Full `frontend` suite: **`14/14` files, `45/45` tests pass** (`109.17s`). Full `backend` suite: **`22/24` files, `68/70` tests pass** (`158.07s`), with **`8/8` Phases B–N security suites (`21/21` tests) passing 100%** and the **2** pre-existing untouched Phase 13 / 15.3 media test failures unchanged. |
| **3. Physical Android Device Telemetry & Live App Execution (Step 2 + Live Steps 3–4)** | **Step 2 Read-Only PASSED** / **Steps 3–4 Live Hardware BLOCKED** | Connected device `10BD750FUC0006P` (`vivo iQOO I2223`, Android `15` / API `35`) inspected read-only over ADB and confirmed compatible. Interactive UI, CameraX liveness, Hardware Keystore, Media3 offline playback, and 2-device tests on real hardware remain **BLOCKED** pending user approval to build a non-production-URL test APK (or staging target), install onto `10BD750FUC0006P`, and attach/assign a 2nd Android device. |

---

## 1. APK Details & SHA-256 (Step 1)

Inspected directly from Phase M output artifact after verifying [PHASE_M_ANDROID_BUILD_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_M_ANDROID_BUILD_REPORT.md):

| Property | Verified Observed Value |
|---|---|
| **APK Path** | [app-debug.apk](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/app-debug.apk) |
| **Build Outcome (Phase M)** | `.\gradlew.bat testDebugUnitTest`: **`35/35` passed** (`0` failed, `0` skipped, `3m 4s`)<br>`.\gradlew.bat assembleDebug`: **`BUILD SUCCESSFUL`** (`260` tasks, `3m 38s`) |
| **Last Modified Timestamp** | `12/02/2026 19:55:13` *(fresh Phase M build on D: `GRADLE_USER_HOME`)* |
| **File Size** | `49,167,853` bytes (**`46.89 MB`**) |
| **SHA-256** | `6e0bd8d2f80dc8570511ab58efa1f66b7bfa2c8674df022c9c26fafddadd54aa` |
| **Package ID (`aapt2 dump badging`)** | `in.class10lms.ssc` |
| **Version (`aapt2`)** | `versionCode='1'`, `versionName='1.0.0'` |
| **SDK Levels (`aapt2`)** | `minSdkVersion='24'`, `targetSdkVersion='35'`, `compileSdkVersion='36'`, `platformBuildVersionName='16'` |
| **ABIs (`native-code`)** | `'arm64-v8a'`, `'armeabi-v7a'`, `'x86'`, `'x86_64'` |
| **APK Permissions (`aapt2`)** | `INTERNET`, `ACCESS_NETWORK_STATE`, `DETECT_SCREEN_RECORDING`, `CAMERA`, `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` |
| **APK Signing (`apksigner verify`)** | `Verifies` — `APK Signature Scheme v2: true`, `Number of signers: 1` (debug keystore at `.android-home\debug.keystore`) |
| **Phase L & M Code Confirmed Inside APK** | `808` ZIP entries, `11` DEX files (`classes.dex`–`classes11.dex`); DEX strings verified for `Class10FaceAuthPlugin`, `Class10SecurityPlugin`, `FaceAntiSpoofEngine`, `OfflineVideoVault`, `student_face_template_`, `checkOfflineLeaseValid`; ML Kit JNI `libface_detector_v2_jni.so` present across all 4 ABIs; fresh web bundle `assets/public/assets/index-BPrfFQgf.js` (`519,635` bytes). |
| **Embedded API URL & Secret Audit** | Embeds production default `https://class10-lms-backend.onrender.com/api/v1` (from un-overridden Vite default in `env.js`); `'eyJ'` JWT count = `0`; `service_role` literal appears only twice inside client fail-closed guard string (`VITE_SUPABASE_SERVICE_ROLE_KEY must NEVER contain a service_role JWT`); `@supabase/supabase-js` GoTrue library fallback constant `http://localhost:9999` present because `VITE_SUPABASE_URL` is unset (Express REST mode active). |

---

## 2. Device Details & Test Account Profiles (Step 2)

### 2.1 ADB & Physical Device Hardware Telemetry (Read-Only)

- **ADB Binary:** `C:\Users\USER1\AppData\Local\Android\Sdk\platform-tools\adb.exe` (`Android Debug Bridge version 1.0.41`, `Version 37.0.0-14910828`)
- **Connected Physical Devices (`adb devices -l`):** `1` device attached (`10BD750FUC0006P`), `0` additional phones or emulators attached.

| Telemetry Check | Observed Value on `10BD750FUC0006P` | Compatibility Assessment |
|---|---|---|
| **Manufacturer / Brand / Model / Device** | `vivo` / `iQOO` / `I2223` / `I2223` (`product:I2223i`, `transport_id:1`) | Real ARM64 Android phone |
| **Android Version / API Level** | **Android `15`** / **SDK API `35`** (Security Patch: `2026-04-01`) | Matches `minSdk 24` .. `targetSdk 35` (`DETECT_SCREEN_RECORDING` native API 35 supported) |
| **CPU ABIs** | `arm64-v8a,armeabi-v7a,armeabi` | Fully compatible with APK native libs |
| **Available Internal Storage (`df -h /data`)** | `Size 105G`, `Used 93G`, `Avail 12G` (`Use% 89%`) | Compatible (`12 GB` free >> `46.89 MB` APK + test videos) |
| **Camera Availability (`pm list features`)** | `camera`, `camera.any`, `camera.autofocus`, `camera.flash`, `camera.front`, `camera.level.full` | Front & rear autofocus cameras available for CameraX + ML Kit |
| **Biometric / Keystore Hardware** | `hardware.biometrics.face`, `vendor.vivo.hardware.biometrics.face`, `hardware.hardware_keystore=41` | Hardware Keystore (`level 41`) & camera/face hardware present (`ro.hardware.keystore` prop empty) |
| **Network Connectivity (`dumpsys connectivity`)** | Active default network `103 MOBILE[NR] CONNECTED VALIDATED` (`jionet`) + `wlan2` (`10.76.3.3`) + `ims` | Online Cellular 5G (`NR`) + Wi-Fi available for transition & offline tests |
| **Pre-Existing Package Check (`dumpsys package`)** | `in.class10lms.ssc` already on device from earlier build (`lastUpdateTime=2026-12-01 15:24:08`, `versionCode=1`) | Older Dec 1 APK is installed on device; **NOT overwritten** (awaiting user install confirmation) |

### 2.2 Synthetic Test Profiles (Student A & Student B — No Real Student Accounts Used)

Created and exercised cleanly in isolated automated `InMemoryDataStore` runs inside [phase_n_security_validation.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_n_security_validation.test.js), and ready for staging/local-tunnel device QA once approved:

| Profile | Test Email / Handle | Synthetic E.164 Phone | Synthetic Device / Role | Target Environment Scope |
|---|---|---|---|---|
| **Student A (Session / OTP / Face Run)** | `qa.student.a+phasen@example.com` | `+919876540001` | `phasen-device-a-001` (`iQOO Test Device`, EC P-256 DER, TEE) | Local isolated Express (`OTP_PROVIDER=local_test_sandbox`) |
| **Student A (Cross-Tenant Run)** | `qa.student.a.iso@example.com` | `+919876540011` | `phasen-stu-a-dev1` (Unpaid `AP` student) | Local isolated Express (`InMemoryDataStore`) |
| **Student B (Cross-Tenant / Vault Owner)** | `qa.student.b.iso@example.com` | `+919876540022` | `phasen-stu-b-dev1` (Paid `CLASS10_ANNUAL_799` `TS` student) | Local isolated Express (`InMemoryDataStore`) |
| **Low-Priv Admin (RBAC Check)** | `teacher.qa@class10lms.in` | N/A | `role_code: 'teacher'` (lacks `students:write`) | Local isolated Express Admin API |

*(Proposed non-prod handles for manual physical testing once approved: `qa.physical.a@example.com` / `+919876540001` on `10BD750FUC0006P`, and `qa.physical.b@example.com` / `+919876540002` on 2nd Android device against local-tunnel or staging backend with `OTP_PROVIDER=local_test_sandbox`.)*

---

## 3–6. Step 3 Test Matrix (Automated Proxy vs Physical Device Execution)

> [!IMPORTANT]
> Status legend:  
> - **PASS (Automated Proxy):** Verified via real automated backend HTTP/PostgreSQL `PGlite` integration, React JSDOM UI, or Android JVM crypto/anti-spoof unit suites executed after Phase L/M/N edits. Does **not** substitute for real hardware UI/Camera/Media3 execution.  
> - **BLOCKED (Physical Device):** Genuine interactive check on physical device `10BD750FUC0006P` (and/or 2nd device) NOT executed because: (1) APK install requires explicit user confirmation, (2) current `app-debug.apk` embeds the production URL (`https://class10-lms-backend.onrender.com/api/v1`) and Phase N forbids touching production or deploying to staging, and (3) only `1` physical Android device is attached.

### A. Registration and OTP (`local_test_sandbox` Only — Zero Real SMS)

| ID | Test Scenario | Execution Layer | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| **A.1** | New student registration (`+91` E.164 phone, board, password) | Automated (`phase_c`, `phase_n`, `phase_c_otp_flow.test.jsx`) / Physical APK | Account created (`phoneVerified=false`), normalized to `+91...`, gated until OTP verified | **Automated:** Created with `201`, E.164 verified. **Physical:** Not installed/run on `10BD750FUC0006P`. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **A.2** | Mobile OTP verification (`local_test_sandbox`) | Automated (`phase_c`, `phase_n`, `phase_c_otp_flow.test.jsx`) / Physical APK | Valid 6-digit sandbox OTP marks `phone_verified=true` (`otp_sandbox`), unlocks account | **Automated:** `200`, `user.phoneVerified === true`, paid/offline gates unlocked. **Physical:** Blocked pending install/non-prod URL. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **A.3** | Incorrect OTP | Automated (`phase_c`, `phase_j`) / Physical APK | Rejected (`400`), increments `attempt_count`, locks out after max attempts (`429`) | **Automated:** Wrong code rejected (`400`) & lockout enforced in `phase_c` & `phase_j`. **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **A.4** | Expired OTP | Automated (`phase_n`, `phase_c`) / Physical APK | Expired OTP rejected without setting `phone_verified=true` | **Automated (`phase_n`):** Returns `400`, DB `phone_verified` stays `false`. **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **A.5** | Reused OTP (sequential replay + concurrent race) | Automated (`phase_n`, `phase_c`, `otp-verify/index.ts`) / Physical APK | Single consumption only (`400` on replay, `409 OTP_ALREADY_USED` under concurrent race) | **Automated (`phase_n` & `phase_c`):** Sequential replay returned `400`; parallel promise race returned `409 OTP_ALREADY_USED`. **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **A.6** | OTP resend cooldown | Automated (`phase_c`) / Physical APK | Re-sending within cooldown rejected cleanly (`429 OTP_RESEND_COOLDOWN`) | **Automated (`phase_c`):** Rejected `429 OTP_RESEND_COOLDOWN`. **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **A.7** | OTP rate limiting | Automated (`phase_c`, `phase_j`) / Physical APK | Excessive `/auth` / `/otp/send` traffic throttled (`429`) | **Automated (`phase_c` & `phase_j`):** Rate limit enforced (`429`). **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |

### B. Device Binding (`MAX_DEVICES_PER_STUDENT = 1`)

| ID | Test Scenario | Execution Layer | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| **B.1** | Register Student A on Device 1 | Automated (`phase_d`, `phase_b` SQL RPC, `phase_d.test.jsx`) / Physical Keystore on `10BD750FUC0006P` | Hardware ECDSA P-256 key generated, `/devices/challenge` signed, `1` active row bound | **Automated:** Express + PostgreSQL PGlite bind succeeded (`200`), generation `1`. **Physical TEE/StrongBox UI:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **B.2** | Login again on Device 1 | Automated (`phase_d`, `phase_b`, `phase_e`) / Physical APK | Login succeeds (`200`), reuses active Device 1 row without incrementing `MAX=1` | **Automated:** Re-login succeeded cleanly; generation unchanged. **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **B.3** | Attempt Student A login on Device 2 | Automated (`phase_b`, `phase_d`, `phase_j`) / 2nd Physical Device | Blocked (`403 DEVICE_LIMIT_REACHED`); Device 1 remains uninterrupted | **Automated:** Rejected `403 DEVICE_LIMIT_REACHED`; `SECOND_DEVICE_LOGIN_BLOCKED` logged. **Physical:** Blocked (no 2nd device attached & APK not installed). | **Automated: PASS**<br>**Physical: BLOCKED** |
| **B.4** | Attempt to reuse first device identity (spoofed `deviceId` / mismatched key) | Automated (`phase_d`, `phase_e`) / Physical APK | Challenge replay & cloned `X-Device-Id` without valid EC keypair/fingerprint rejected (`400`/`401`) | **Automated:** Challenge replay (`400`) & fingerprint/key mismatch (`401`) blocked. **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **B.5** | Revoked-device behavior | Automated (`phase_d`, `phase_hi`, `phase_j`) / Physical APK | API calls return `401 DEVICE_REVOKED`; login attempt returns `403 DEVICE_REVOKED_REPLACEMENT_REQUIRED` | **Automated:** Enforced in both Express & PostgreSQL PGlite `rpc_register_verified_device_atomic`. **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **B.6** | Approved device replacement (Admin approval -> Device 2 bind) | Automated (`phase_b`, `phase_hi`, `phase_hi.test.jsx`) / Physical Device 1 + Device 2 | Student submits request -> Admin approves -> Device 1 & sessions/leases revoked -> Device 2 binds (`gen=2`); hijack by Device 1 blocked | **Automated:** End-to-end flow passed (`phase_hi` & `phase_b` hijack test). **Physical:** Blocked (requires APK install + 2nd handset + Admin Portal action). | **Automated: PASS**<br>**Physical: BLOCKED** |

### C. Session Enforcement (`ONE ACTIVE SESSION`)

| ID | Test Scenario | Execution Layer | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| **C.1** | Login on Device 1 | Automated (`phase_e`, `phase_b`) / Physical APK | Strictly `1` active unrevoked row in `user_sessions` | **Automated:** Confirmed single active session & prior token superseded (`401`). **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **C.2** | Attempt simultaneous login (Device 2 / parallel calls) | Automated (`phase_e`, `phase_b`) / 2 Physical Devices | Serialized DB activation; `DEVICE_LIMIT_REACHED` blocks Device 2; parallel logins on Device 1 keep `1` active row | **Automated:** Parallel login race leaves strictly `1` active session (`phase_e`). **Physical:** Blocked (no 2nd device/install). | **Automated: PASS**<br>**Physical: BLOCKED** |
| **C.3** | Verify only one active session (`TOKEN_SUPERSEDED`) | Automated (`phase_e`, `phase_b`) / Physical APK | Older access/refresh tokens immediately invalid (`401`); refresh reuse revokes family | **Automated:** Confirmed stale token rejection & refresh reuse detection (`phase_e`). **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **C.4** | Test expired session | Automated (`phase_n_security_validation.test.js`) / Physical APK | `/auth/me` -> `401 SESSION_EXPIRED`, `/session/heartbeat` -> `401 SESSION_EXPIRED`, `/refresh` -> `401 SESSION_REVOKED` | **Automated (`phase_n`):** All 3 endpoints rejected expired session cleanly (`401`). **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **C.5** | Test heartbeat & network transitions | Automated (`phase_hi`, `phase_n`) / Physical APK (`jionet` <-> `wlan2`) | Active session heartbeat succeeds (`200`); legitimate Wi-Fi/cellular switches do not false-block | **Automated:** Normal/hotspot IP switches permitted (`phase_hi`), expired heartbeat blocked (`phase_n`). **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **C.6** | Test missing or invalid device fingerprint header | Automated (`phase_e`, Edge `session-activate`/`heartbeat`) / Physical APK | Stolen JWT with omitted/mismatched `X-Device-Id` or `X-Device-Key-Fingerprint` rejected (`401`) | **Automated:** Express `phase_e` & Edge Function L-SEC-05 audit pass. **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |

### D. Face Verification Prototype (Option 1 — Prototype & Feasibility Testing ONLY; Not ISO 3D Liveness)

| ID | Test Scenario | Execution Layer | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| **D.1** | Face enrollment (explicit consent + 3 pose challenges + local AES template) | Automated (`phase_fg`, `phase_n`, `phase_fg.test.jsx`) / Physical CameraX on `10BD750FUC0006P` | Declining consent blocked (`403`); granting consent enrolls `student_face_templates` ciphertext + `face_enrolled=true`; zero raw images stored | **Automated:** Consent gate, challenge consume, user-scoped template & deletion verified. **Physical CameraX:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **D.2** | Valid face verification | Automated (`phase_fg`) / Physical CameraX on `10BD750FUC0006P` | Fresh nonce + active pose challenges + score >= threshold succeeds (`200`), updates `face_last_verified_at` | **Automated:** Server/Edge challenge & threshold pass verified; `Class10FaceAuthPlugin` present in DEX. **Physical CameraX:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **D.3** | Different face | Automated (`phase_fg`, `FaceAntiSpoofEngineTest.kt`) / 2 Humans on `10BD750FUC0006P` | Embedding similarity `< 0.78` triggers `403 BIOMETRIC_MISMATCH` | **Automated:** Express mismatch reject + JVM threshold checks pass. **Physical CameraX:** Blocked (requires APK + 2nd face). | **Automated: PASS**<br>**Physical: BLOCKED** |
| **D.4** | Photograph replay | Automated (`phase_fg`, `FaceAntiSpoofEngineTest.kt`) / Printed Photo on `10BD750FUC0006P` | Low texture/flat luminance contrast triggers passive anti-spoof rejection (`403 SPOOF_DETECTED`) + security log + OTP fallback | **Automated:** Server `SPOOF_DETECTED` logging & JVM flat-frame rejection verified (`FaceAntiSpoofEngineTest`). **Physical Print Test:** Blocked pending install. | **Automated: PASS (Heuristic)**<br>**Physical: BLOCKED** |
| **D.5** | Video replay (OLED screen) | Automated (`phase_fg`, `FaceAntiSpoofEngineTest.kt`) / Phone-on-Phone Replay | Screen glare / moire / challenge failure triggers `SPOOF_DETECTED` / `liveness_failed` *(prototype heuristic only)* | **Automated:** Server spoof logging & JVM glare-saturation heuristics pass. **Physical OLED Replay:** Blocked pending install. | **Automated: PASS (Heuristic)**<br>**Physical: BLOCKED** |
| **D.6** | Camera permission denied | Automated (`phase_fg`, `phase_fg.test.jsx`) / Android 15 Permission Dialog | Clean fallback to Mobile OTP verification + logs `permission_denied` without crash | **Automated:** Server `permission_denied` outcome logged (`403`), React UI switches to OTP fallback. **Physical Android Dialog:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **D.7** | Poor lighting | Automated (`phase_fg`, `FaceAntiSpoofEngineTest.kt`) / Dark Room on `10BD750FUC0006P` | Luma `< 36` rejects verification safely (`poor_lighting`) without false pass | **Automated (`FaceAntiSpoofEngineTest` + `phase_fg`):** Dark synthetic YUV frame fails cleanly; server logs `poor_lighting`. **Physical Dark Room:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **D.8** | Face not detected | Automated (`phase_n_security_validation.test.js`) / Physical Camera Timeout | Fails safely (`409` if un-enrolled, `403 FACE_VERIFICATION_FAILED` if timeout) and never grants access | **Automated (`phase_n`):** Both states verified cleanly (`409 FACE_NOT_ENROLLED`, `403 FACE_VERIFICATION_FAILED`). **Physical Timeout:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **D.9** | Network interruption during verification | Automated UI Error Handling / Physical Airplane Mode Toggle | Verification fails gracefully and offers retry / Mobile OTP fallback without corrupting auth state | **Physical Mid-Capture Drop:** Never executed on `10BD750FUC0006P` (mocked error fallback only in frontend tests). | **Physical: BLOCKED** *(Requires Device)* |

### E. Offline Video Security (`noBackupFilesDir/offline_lessons/` AES-256-GCM Vault)

| ID | Test Scenario | Execution Layer | Expected Result | Actual Result | Status |
|---|---|---|---|---|---|
| **E.1** | Download an authorized test lesson | Automated (`phase5`, `phase12`, `phase_n`, `phase12.test.jsx`) / Physical APK | Active subscriber acquires signed download URL, HTTP `206` range stream, SHA-256 match | **Automated:** Signed URL, HTTP `206`, SHA-256 verified end-to-end (`phase5`, `phase12`). **Physical Media3 Download:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **E.2** | Play downloaded lesson offline | Automated (`AuthenticatedChunkedCipherTest`, `OfflineCryptoEngineTest`, `phase12.test.jsx`) / Physical Airplane Mode | Media3 plays chunk-decrypted video smoothly without internet when offline lease valid | **Automated:** `9` JVM cipher/range-seek tests (`AuthenticatedChunkedCipherTest` `5`, `OfflineCryptoEngineTest` `4`) + UI playback pass. **Physical Airplane Mode:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **E.3** | Verify encrypted storage | Automated (`OfflineIntegrationAndSecurityTest`, DEX inspection) / Physical `run-as` & External Player Check | Files stored as `.enc` under `noBackupFilesDir/offline_lessons/` with `.nomedia`; unreadable in Gallery/VLC/MX; wrong chunk/student/key fails `AEADBadTagException` | **Automated (`7/7` JVM):** Chunk reorder, truncation, wrong key & cross-student AAD fail `AEADBadTagException`. **Physical Device Inspection:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **E.4** | Test expired offline lease | Automated (`phase_n`, `phase_hi`, `phase5.test.jsx`) / Physical Clock / Expiry Test | Server `/downloads/lease/refresh` returns `403 SUBSCRIPTION_EXPIRED`; offline player (`checkOfflineLeaseValid`) blocks playback on expiry or clock rollback | **Automated:** Server `403 SUBSCRIPTION_EXPIRED` (`phase_n`), UI expired block (`phase5`), DEX `checkOfflineLeaseValid` verified. **Physical Clock/Player Test:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **E.5** | Test revoked device | Automated (`phase_hi`, `phase_j`, `phase_hi.test.jsx`) / Physical APK | Revoked device receives `401 DEVICE_REVOKED`, offline lease refresh denied (`401`), local vault wiped | **Automated:** Server lease wipe + revocation block (`phase_hi`, `phase_j`) and frontend vault clear on `401` (`phase_hi.test.jsx`) verified. **Physical File Deletion Check:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **E.6** | Verify unauthorized access is blocked | Automated (`phase12`, `phase_n`, `OfflineIntegrationAndSecurityTest`) / Physical Cross-Account Test | Student A cannot read/stream/delete Student B's download; unpaid user returns `403`; Student B `.enc` fails decryption with Student A AAD | **Automated:** `phase_n` (`403`/`404` across `status`, `manifest`, `DELETE`) & JVM cross-student AAD check passed. **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |
| **E.7** | Confirm legitimate offline content is not accidentally deleted | Automated (`phase12`, `phase_hi`, `phase12.test.jsx`) / Physical Network/Restart Check | Re-downloading active lesson deduplicates (`duplicatePrevented=true`), cellular<->Wi-Fi switching & normal app restart preserve offline files | **Automated:** Duplicate download preservation (`phase12`), IP handover non-blocking (`phase_hi`), UI restart persistence (`phase12.test.jsx`) pass. **Physical:** Blocked pending install. | **Automated: PASS**<br>**Physical: BLOCKED** |

---

## Step 4 — Security and Regression Checks Verification

All **9** mandatory security controls were verified across automated HTTP/DB/JVM suites and static/APK inspection (live UI on `10BD750FUC0006P` remains pending approved install):

| # | Security / Regression Control | Verification Evidence Observed | Status |
|---|---|---|---|
| **1** | **No student can revoke their own registered device** | `phase_d_device_binding.test.js` (`403`), `phase_b_supabase_security_migration.test.js` (SQL RLS & RPC self-revocation blocked) | **PASS (Automated)** |
| **2** | **Device replacement requires authorized admin approval** | `phase_n_security_validation.test.js` (`teacher` admin -> `403 ADMIN_PERMISSION_DENIED`, student -> `401`), `phase_hi_recovery_and_vault.test.js`, `phase_b` SQL hijack test | **PASS (Automated)** |
| **3** | **Student A cannot access Student B's data** | `phase_n_security_validation.test.js` (Student A blocked from Student B download status/manifest/delete/replacements), `phase_b` Postgres RLS, `OfflineIntegrationAndSecurityTest` AAD isolation | **PASS (Automated)** |
| **4** | **Session validation is server-side** | `phase_e_single_session.test.js`, `phase_n_security_validation.test.js` (`401 SESSION_EXPIRED` & `SESSION_REVOKED`), `phase_b` Postgres `user_sessions` constraints | **PASS (Automated)** |
| **5** | **Subscription entitlement is server-side** | `phase2.subscription_playback.test.js`, `phase4_learning_experience.test.js`, `phase_n_security_validation.test.js` (`403 SUBSCRIPTION_EXPIRED` on lease/manifest), `phase_b` `has_entitled_learning_access` | **PASS (Automated)** |
| **6** | **Face templates are not exposed through admin APIs** | `phase_hi_recovery_and_vault.test.js` & `phase_fg_face_prototype.test.js` (zero raw embeddings/ciphertexts in admin/student responses), `012` SQL `REVOKE ALL ON student_face_templates FROM anon, authenticated` | **PASS (Automated)** |
| **7** | **No raw biometric images are uploaded** | `phase_fg_face_prototype.test.js` rejects `image`, `photo`, `rawImage`, `selfieBase64` (`400`), `FaceAntiSpoofEngine.kt` keeps camera bitmaps/YUV strictly on-device (`student_face_template_<hash>.enc`) | **PASS (Automated)** |
| **8** | **Offline video remains encrypted** | `AuthenticatedChunkedCipherTest` (`5/5`), `OfflineCryptoEngineTest` (`4/4`), `OfflineIntegrationAndSecurityTest` (`7/7` incl. chunk swap/truncation/cross-student fail); `.enc` hardware playback check pending APK install | **PASS (JVM Crypto)**<br>**Physical: BLOCKED** |
| **9** | **No secrets exposed in frontend bundles or APK assets** | `app-debug.apk` `assets/public/assets/index-BPrfFQgf.js` (`0` JWTs `'eyJ'`; only client fail-closed guard string referencing `VITE_SUPABASE_SERVICE_ROLE_KEY`), recursive scan of `98` files in `frontend/dist`, `frontend/src`, `admin-portal/src` (`0` leaked keys/tokens) | **PASS (Bundle/Source)** |

---

## 7. Logs & Test Artifacts Observed

> **No physical-device screenshots exist for Phase N** because `app-debug.apk` was intentionally **not installed** on `10BD750FUC0006P`.

### 7.1 Backend Full Regression (`npx vitest run --no-file-parallelism`)
- **Result:** **`22 / 24` test files passed, `68 / 70` tests passed** (`Duration: 158.07s`).
- **Phases B–N Security Suites (`8 / 8` files, `21 / 21` tests — 100% PASS):**
  - `tests/phase_b_supabase_security_migration.test.js` (`3/3`, `17,214ms`)
  - `tests/phase_c_mobile_otp.test.js` (`4/4`, `1,076ms`)
  - `tests/phase_d_device_binding.test.js` (`2/2`, `540ms`)
  - `tests/phase_e_single_session.test.js` (`4/4`, `1,258ms`)
  - `tests/phase_fg_face_prototype.test.js` (`2/2`, `624ms`)
  - `tests/phase_hi_recovery_and_vault.test.js` (`2/2`, `938ms`)
  - `tests/phase_j_20_scenarios_security.test.js` (`2/2`, `1,858ms`)
  - `tests/phase_n_security_validation.test.js` (`2/2`, `1,001ms`)
- **2 Pre-Existing Untouched Failures (legacy media tests):**
  1. `tests/phase13_video_url_import.test.js:681` — Live Facebook video URL returned `3402855` bytes vs hardcoded `2382750`.
  2. `tests/phase15_3_internal_transfer_recovery.test.js:499` — Local FFmpeg `9.1-full_build` `-movflags +faststart` SHA-256 `da2e2cef383b11c14ef2c56bb9da194994b3f92dd25e4522e019cec224b0ad12` vs hardcoded `b70d9e30b8c1b86bb943db7ffc4de98a3eb9dbb83e0530ad10d53351bea5f13d`.

### 7.2 Frontend Full Regression (`npx vitest run --no-file-parallelism`)
- **Result (`task-9202`):** **`14 / 14` test files passed, `45 / 45` tests passed** (`Duration: 109.17s`, `FRONTEND_VITEST_EXIT=0`).
  *(Note: An earlier chained run under peak disk/CPU load timed out on `phase13_admin_video_import_ui.test.jsx` at `5000ms`; re-running `frontend` sequentially passed `phase13_admin_video_import_ui.test.jsx` in `1,982ms` and all `14/14` files cleanly.)*

### 7.3 Android JVM Unit Tests (Phase M, pre-zero-Kotlin-change Phase N)
- **Result:** **`35 / 35` passed** (`ExampleUnitTest` `1`, `AuthenticatedChunkedCipherTest` `5`, `FaceAntiSpoofEngineTest` `3`, `LmsNavigationPolicyTest` `7`, `OfflineCryptoEngineTest` `4`, `OfflineIntegrationAndSecurityTest` `7`, `ScreenCaptureProtectionManagerTest` `8`).

### 7.4 APK & Bundle Secret Scan Log Summary
- Inspected [app-debug.apk](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/app-debug.apk) via PowerShell + `aapt2.exe` + `apksigner.bat verify --verbose`: Valid v2 debug signature, no leaked credentials.
- Recursive `Select-String` across `98` files in `frontend/dist`, `frontend/src`, and `admin-portal/src`: `1` pattern hit total, confirmed to be the non-secret runtime guard `frontend/src/config/env.js:53` (`if (import.meta.env.VITE_SUPABASE_SERVICE_ROLE_KEY)`).

---

## 8. Security Vulnerabilities Observed

No **new** code-level Critical/High vulnerabilities were introduced after Phase L's `SEC-01`–`SEC-07` fixes, **with one operational APK configuration hazard identified for Phase N hardware testing**:

1. **Test-Target Configuration Hazard in Current `app-debug.apk`:**  
   [app-debug.apk](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/app-debug.apk) embeds **`https://class10-lms-backend.onrender.com/api/v1`** (the default fallback inside `env.js` when `VITE_API_BASE_URL` is unset). Installing and testing this exact debug APK directly on `10BD750FUC0006P` would direct live device traffic at **production Render/Supabase**, violating non-production testing rules. Before interactive device testing, rebuild a QA APK targeting either `http://127.0.0.1:4000/api/v1` (with `adb reverse tcp:4000 tcp:4000`) or an approved staging API URL.
2. **Carried-Over Design/Environmental Items from Phase L (Unchanged):**
   - Express middleware enforces `X-Device-Id` strictly but tolerates omitted `X-Device-Key-Fingerprint` on non-Keystore web browsers; enforcing it whenever `device.keystore_backed === true` on Express routes (matching Edge Functions) would close non-Keystore downgrade attempts on Android sessions.
   - Pre-login replacement UX if Student A permanently loses Device 1 (`403 DEVICE_LIMIT_REACHED` requires manual Admin Portal verification before approval).
   - Edge Functions use wildcard CORS (`'*'`) by default.

---

## 9. Remaining Limitations

1. **Zero Interactive Execution on Physical Hardware (`10BD750FUC0006P`):** Real Android WebView + Capacitor Keystore hardware key generation, Android 15 `DETECT_SCREEN_RECORDING` / `FLAG_SECURE`, CameraX + ML Kit live frame loops (print/OLED spoofs, dark room, permission prompt, no-face timeout), and Media3 chunked offline playback + `.enc` filesystem isolation remain **untested on real hardware** pending user approval to build/install a non-prod-targeted APK.
2. **Single Connected Physical Device (`10BD750FUC0006P`):** Only `1` handset (`vivo iQOO I2223`) is attached via ADB. Simultaneous dual-device conflict testing (`B.3`, `C.2`, `B.6` end-to-end physical Device 1 -> Device 2) requires a 2nd physical Android phone or an emulator alongside `10BD750FUC0006P`.
3. **Face Recognition Prototype & Licensing Ceiling:** Option 1 (`CameraX` + `ML Kit` + passive luminance/glare + active 3-pose challenges) is **not ISO 30107-3 PAD certified** against sophisticated OLED replay/masks, requires Play Integrity (`INTEGRITY_ENFORCEMENT_MODE=enforce`) on store builds to block hooked cameras on rooted devices, and InsightFace MobileFaceNet weights remain **non-commercial research-only** (`commercialProductionApproved: false`).
4. **`2` Pre-Existing Legacy Media Failures:** `phase13_video_url_import.test.js:681` and `phase15_3_internal_transfer_recovery.test.js:499` remain failing due to drifted external Facebook asset size and local FFmpeg `9.1` mux hash mismatch (outside Phases A–N security changes).

---

## 10. Production Readiness Assessment

**Verdict: NOT READY FOR PRODUCTION ROLLOUT** *(**READY FOR APPROVED NON-PROD PHYSICAL DEVICE QA**)*

- **What Is Proven:** Server/DB/Edge transactional security (`MAX=1` device, single active session, E.164 + atomic OTP, RBAC admin-only replacement, encrypted offline chunk AAD cipher, zero leaked keys/tokens, `45/45` frontend tests, `21/21` backend security tests, `35/35` Android JVM tests, clean `46.89 MB` APK build).
- **Mandatory Gates Before Any Production Release:**
  1. **User Approval for Non-Prod Physical Device QA:** Rebuild a QA APK pointing to `http://127.0.0.1:4000/api/v1` (via `adb reverse`) or approved staging API, install onto `10BD750FUC0006P` (plus a 2nd Android device), and execute every `[BLOCKED]` check in Sections **A–E** cleanly with evidence screenshots/logs.
  2. **Staging Deployment & End-to-End Verification:** Apply migrations `011`–`012` + deploy Edge Functions & Render staging backend to staging (`ycaouelfbmxxooaoytxt`) with `OTP_PROVIDER=local_test_sandbox` / SMS adapter QA before touching production.
  3. **Commercial & Play Store Hardening:** Enable Play Integrity enforcement in production, enforce `X-Device-Key-Fingerprint` on Express for `keystore_backed=true` Android devices, and keep face-only login disabled unless commercially cleared weights/certified PAD liveness are onboarded.

---

### Recommended Next Command (Awaiting Your Explicit Approval — Do Not Run Unapproved)

If you approve testing against an isolated **local test backend on port `4000`** with `10BD750FUC0006P` (`adb reverse tcp:4000 tcp:4000`), approve building the non-production QA APK and running:

```powershell
# Only upon your explicit approval:
# 1) Rebuild frontend + Capacitor assets with VITE_API_BASE_URL=http://127.0.0.1:4000/api/v1 and :app:assembleDebug
# 2) adb -s 10BD750FUC0006P reverse tcp:4000 tcp:4000
# 3) adb -s 10BD750FUC0006P install -r "D:\Downloads\Android apk file\frontend\android\app\build\outputs\apk\debug\app-debug.apk"
```
