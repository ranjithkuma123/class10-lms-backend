# PHASE T — PHYSICAL ANDROID STUDENT LOGIN SECURITY QA REPORT

**Date:** 2026-12-03  
**Scope:** Physical Android device QA of the integrated Class 10 LMS student login identity-verification workflow (`LoginPage.jsx` 6-screen flow, SIM verification abstraction & fallback, CameraX + ML Kit face liveness, Android Keystore ECDSA P-256 device binding, pre-auth security boundaries, and regression checks) building upon [`STUDENT_LOGIN_SIM_AND_FACE_AUTH_MASTER_IMPLEMENTATION_REPORT.md`](file:///d:/Downloads/Android%20apk%20file/STUDENT_LOGIN_SIM_AND_FACE_AUTH_MASTER_IMPLEMENTATION_REPORT.md).  
**Environment Guardrails Followed:** Zero production changes, zero remote Supabase migrations, zero Edge Function deployments, zero remote secrets changes, zero real SMS sends, zero paid provider purchases, and zero Git pushes. All live device API tests ran exclusively against a local preview backend (`http://localhost:4000/api/v1`) tunneled over USB via `adb reverse tcp:4000 tcp:4000` (subsequently removed after QA).

---

## 1. Executive Summary

| Area | Status | Notes |
| :--- | :--- | :--- |
| **Step 1: Physical Device & ADB Detection** | **PASS** | Vivo / iQOO `I2223`, Android `15` (SDK `35`), serial `10BD750FUC0006P`. Existing app data preserved across `adb install -r`. |
| **Step 2: 6-Screen Student Login Flow** | **PASS** | Screens 1 → 2 → 4 → 5 → 6 (Dashboard) verified end-to-end on physical handset; Screen 3 (Face Auth + Liveness + OTP Recovery + CameraX launch) verified on physical handset. |
| **Step 3: SIM Verification** | **LIVE CARRIER BLOCKED / FALLBACK PASS** | Configured provider: `none` (`UnconfiguredSimProvider`). Honest `Carrier Verification Unavailable` UI + OTP fallback to registered `+91 ******1223` verified on phone. Live Jio/Airtel/Vi/BSNL, dual-SIM carrier routing, and Wi-Fi live SNA are **BLOCKED** (no real provider credentials). |
| **Step 4: Face Authentication** | **PARTIAL PASS / HUMAN SPOOF TESTS BLOCKED** | Camera permission denial (`permission_denied`), missing local template check, Screen 3 alignment/liveness UI, OTP-verified identity recovery (`autoBypassed: false`), and live `FLAG_SECURE` CameraX dialog verified on phone. Live human-in-front-of-camera spoof tests (enrolled face, stranger, printed photo, phone screen photo, video replay, poor lighting) could not be performed autonomously without human/physical spoof artifacts (**BLOCKED**); anti-spoof/liveness unit/integration logic verified in automated suites. **Not certified liveness.** |
| **Step 5: Security Boundaries** | **PASS** | Pre-auth `loginChallengeToken` rejected (`401 INVALID_TOKEN`) on student APIs; forged `{ simVerified: true, faceVerified: true }` rejected (`403 SIM_VERIFICATION_REQUIRED`); second device rejected (`403 DEVICE_LIMIT_REACHED`); TEE Keystore ECDSA P-256 signing & `FLAG_SECURE` verified on device. Physical second handset unavailable (**BLOCKED**). |
| **Step 6: Regression & Post-Fix Suites** | **PASS (WITH NOTES)** | Signup → OTP → `/subscription`, dashboard (`6` subjects, `5` lessons), storage stats + private `0700` dirs (`biometrics`, `offline_lessons`), `admin-portal` build (`1608` modules) + local API checks, backend lint + `11` suites (`36/36`), and frontend `8` suites (`26/26`) passed after final Phase T fixes. Interactive physical Media3 playback screen launch was not triggered manually on device (manifest activity registration verified). |
| **Bugs Discovered & Fixed** | **2 FIXED** | (1) Missing named export `SimVerificationProvider` in `backend/src/services/simProviders/index.js`; (2) Missing `X-Login-Challenge-Token` in backend CORS `allowedHeaders` (`backend/src/middleware/security.js`), which broke Capacitor Android login Screen 2 calls. |

---

## 2. Physical Device Details & Hardware Telemetry

Captured directly via `adb devices -l`, package inspection, and Capacitor native plugin calls over WebView CDP on the connected handset:

- **ADB Serial:** `10BD750FUC0006P` (`product:I2223i model:I2223 device:I2223 transport_id:1`)
- **Manufacturer / Brand / Model:** `vivo` / `iQOO` / `I2223`
- **OS / SDK:** Android `15` (SDK `35`), `isVirtual: false`
- **USB Config:** `adb` (USB debugging active)
- **WebView Version:** `157.0.8103.50`
- **Capacitor `Device.getId()`:** `a00ad1585475d79a`
- **Android Package:** `in.class10lms.ssc` (`versionCode=1`, `versionName=1.0.0`, `minSdk=24`, `targetSdk=35`)
- **Pre-QA Installed State Preserved:** Existing package (`lastUpdateTime=2026-12-02 21:41:44`, `signatures=PackageSignatures{70a34f6 version:2, signatures:[bb6dfa23]}`) upgraded via `adb install -r`; existing local cached profile and tokens remained intact (`hasPreservedCachedProfile: true`, `hasPreservedTokens: true`, landed on `/dashboard` on cold launch).
- **Hardware Keystore (`Class10Security.getOrCreateDeviceKeyPair()`):**
  - Alias: `class10_lms_device_identity_ecdsa_v1`
  - Algorithm: `ECDSA_P256_SHA256`
  - `keystoreBacked`: `true`
  - `hardwareAttestationLevel`: `tee`
  - `publicKeyFingerprint`: `5e512d9dc7e48cebcc7d2e19fdc58bfe6d5607befa0cf3ae9db37893e1aa4c16`
  - `signDeviceChallenge()`: `signatureFormat: "der"`, `sigLen: 96`, `hardwareAttestationLevel: "tee"`
- **Network / Protection Telemetry (`Class10Security`):**
  - `getSimNetworkCapabilities()`: `{"networkType": "cellular", "hasCellularTransport": true, "isWifiActive": false, "isRoaming": false}`
  - `getProtectionStatus()`: `flagSecureEnforced: true`, `detectionApiSupported: true`, `androidApiLevel: 35`, `threatType: "NONE"`
- **Face Auth Hardware Telemetry (`Class10FaceAuth.getCapabilities()`):**
  - `available: true`, `hasFrontCamera: true`, `mlKitReady: true`
  - `mobileFaceNetBundled: false`, `miniFasNetBundled: false`, `commercialProductionApproved: false`
  - `modelVersion: "mlkit_geometric_prototype_v1"`

---

## 3. APK Build & Integrity Hashes

The pre-existing APK on disk at `frontend/android/app/build/outputs/apk/debug/app-debug.apk` pointed at the deployed production backend (`https://class10-lms-backend.onrender.com/api/v1`). To comply strictly with the no-production-changes rule during Phase T QA, a local-target QA debug APK (`npm run build:dev` → `1702` modules pointing to `http://localhost:4000/api/v1`, Gradle `assembleDebug` → `BUILD SUCCESSFUL in 1m 5s`, `260 actionable tasks`) was built and installed over `adb reverse tcp:4000 tcp:4000`.

| Artifact | Size (bytes) | SHA-256 | Target API | Installed on Device |
| :--- | :---: | :--- | :--- | :--- |
| Pre-QA Debug APK (prior state) | `49,335,380` | `E16A1F6E3BC2175FBB59D03B61A2A07F99DD2102E94E6A6BD41392BC2E81E6B3` | `https://class10-lms-backend.onrender.com/api/v1` | No (avoided touching prod) |
| **Phase T QA Debug APK** ([`app-debug.apk`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/app-debug.apk)) | **`49,335,155`** | **`5044658874B99658E38F3C8989EBA21608EB9657E9AC60F7034B36AA8D5C2CD0`** | `http://localhost:4000/api/v1` (`adb reverse`) | **Yes (`adb install -r`)** |

- **APK Signer #1 Certificate SHA-256:** `36772e6d32e33df587cdde3d52856de034db0c3af06ddd0c2ef8ac9ae1f6fcb7`
- **Post-QA Restoration Note:** `frontend/capacitor.config.json` was restored to the `prod` profile (`node scripts/configure-capacitor.js prod`), `adb reverse --remove-all` / `adb forward --remove-all` were executed, and `app-debug.apk` on disk currently still holds the `build:dev` (`http://localhost:4000/api/v1`) QA bundle (must be rebuilt with `npm run build` + `npx cap sync android` + `./gradlew assembleDebug` before distributing to staging/production).

---

## 4. Bugs Discovered & Fixed During Phase T

### Bug 1 — Missing `SimVerificationProvider` Named Import in Provider Registry (Critical Boot Blocker)
- **File:** [`backend/src/services/simProviders/index.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/simProviders/index.js)
- **Symptom:** Starting the local preview backend under Node.js `v22.23.2` threw `SyntaxError: Export 'SimVerificationProvider' is not defined in module` because line 1 imported only `UnconfiguredSimProvider` while line 21 re-exported `SimVerificationProvider`.
- **Fix:** Updated line 1 to `import { SimVerificationProvider, UnconfiguredSimProvider } from './SimVerificationProvider.js';`.
- **Verification:** `dev-preview-server.js` booted cleanly on port `4000`; `npm run lint:syntax` passed (`exit 0`).

### Bug 2 — Missing `X-Login-Challenge-Token` Header in Backend CORS `allowedHeaders` (Critical Mobile Blocker)
- **File:** [`backend/src/middleware/security.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/middleware/security.js#L28-L41)
- **Symptom:** On physical Capacitor WebView (`Origin: https://localhost`), Screen 2 (`/api/v1/student/auth/sim/initiate` and `/sim/verify`) failed immediately after Screen 1 login with `Unable to reach server. Please check your internet connection.` because the CORS preflight `OPTIONS` request rejected the custom `X-Login-Challenge-Token` header. *(Unit tests in Supertest without browser `Origin` preflight enforcement did not catch this earlier.)*
- **Fix:** Added `'X-Login-Challenge-Token'` to `allowedHeaders` in [`security.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/middleware/security.js#L28-L41) and added a regression `OPTIONS` preflight test (`Origin: https://localhost`) in [`student_login_sim_face_security.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/student_login_sim_face_security.test.js).
- **Verification:** Re-ran Screen 2–6 live flow on physical device `10BD750FUC0006P` (passed) and backend `Vitest` suite `student_login_sim_face_security.test.js` (passed).

### Supporting QA Harness Adjustment
- [`backend/scripts/dev-preview-server.js`](file:///d:/Downloads/Android%20apk%20file/backend/scripts/dev-preview-server.js#L51-L54): Enabled `ENFORCE_STRICT_DEVICE_HEADER: true`, `ENFORCE_LOGIN_IDENTITY_CHALLENGE: true`, and `SIM_VERIFICATION_PROVIDER: process.env.SIM_VERIFICATION_PROVIDER || 'none'` so physical device testing exercised real strict security headers and honest unconfigured SIM behavior (`none`, never spoofing `LocalMockSimProvider`).

---

## 5. Step-by-Step Test Results & Physical Evidence

### 5.1 Step 2 — 6-Screen Student Login Flow (Physical Device `10BD750FUC0006P`)
Executed against seeded active student `paid@ap10.in` / `Password1234` (`AP10-1E2AD6`, active until `2027-12-03`):

| Screen | Observed UI / Telemetry on `10BD750FUC0006P` | Result |
| :--- | :--- | :--- |
| **Screen 1: Credentials** | Entered `paid@ap10.in` + password, backend issued short-lived `loginChallengeToken` (no access/refresh tokens leaked). | **PASS** |
| **Screen 2: SIM Verification** | Rendered `SCREEN 2 OF 6 · SIM VERIFICATION`, `Registered Mobile: +91 ******1223`, `Status: Carrier Verification Unavailable`, `Provider posture: none (Not Production Ready)`. Completed OTP fallback (`Sandbox OTP: 901420`) to proceed honestly. | **PASS** (Fallback) |
| **Screen 3: Face Authentication** | Verified when enrolled/required (see Section 5.3): `SCREEN 3 OF 6 · FACE AUTHENTICATION`, `"Verify your identity"`, `"Face Alignment Guide"`, randomized instruction `"Liveness Challenge: Turn head left -> Blink both eyes -> Turn head right"`. | **PASS** (UI + CameraX + Recovery) |
| **Screen 4: Device Verification** | Rendered `SCREEN 4 OF 6 · DEVICE VERIFICATION`, `Device: I2223`, `Keystore Level: tee`, `Key Fingerprint: 5e512d9dc7e48c...`; verified TEE ECDSA P-256 signature. | **PASS** |
| **Screen 5: Subscription Validation** | Rendered `SCREEN 5 OF 6 · SUBSCRIPTION VALIDATION`, `Account Status: Active (AP10-1E2AD6)`, `Subscription: Active Class 10 Pass`, `Expires At: 12/3/2027`, `Device Check: Passed (I2223)`. | **PASS** |
| **Screen 6: Student Dashboard** | Routed to `/dashboard`: `"Hello, Ravi!"`, `"Active Class 10 SSC Pass • Valid till 3 Dec 2027"`, `6` Subjects, `5` Published Lessons, synced `7.27 MB` `"AP SSC Class10 Statistics Assumed Mean Method"`. | **PASS** |

*(Note: `FLAG_SECURE` is active on `MainActivity` (`fl=LAYOUT_IN_SCREEN FULLSCREEN SECURE`); `adb shell screencap` confirmed screenshot protection returns a protected/blank `20,605`-byte PNG rather than leaking student UI or biometric frames. Therefore, evidence consists of live DOM/CDP text assertions and `dumpsys window` captures rather than unredacted screenshots.)*

---

### 5.2 Step 3 — SIM Verification Testing

| Test Case | Physical / Configured Result | Status |
| :--- | :--- | :---: |
| **Configured Provider Inspection** | `SIM_VERIFICATION_PROVIDER=none` (`UnconfiguredSimProvider`). Native network probe confirmed device cellular connection (`networkType: "cellular"`, `hasCellularTransport: true`, `isWifiActive: false`, `isRoaming: false`). | **PASS** (Honest Posture) |
| **Honest Fallback / OTP to Registered Number** | Screen 2 displayed `Carrier Verification Unavailable` / `Not Production Ready` (`none`) and required explicit OTP verification (`901420`) sent to registered number `+91 ******1223`. Never faked carrier SIM verification (`LocalMockSimProvider` disabled). | **PASS** |
| **Live Carrier SNA Match / Mismatch (Jio / Airtel / Vi / BSNL)** | No production CPaaS/CAMARA/Vonage credentials or Indian telco onboarding configured in repo/environment. | **BLOCKED** |
| **Dual-SIM Live Carrier Routing** | Dual-SIM carrier network verification requires real carrier SNA API credentials & live cellular operator integration. | **BLOCKED** |
| **Wi-Fi-Only Live Provider Error Handling** | Live provider Wi-Fi rejection tested in automated backend test suite (`student_login_sim_face_security.test.js`); live handset test against real carrier SNA endpoint requires provider credentials. | **BLOCKED** (Live) / **PASS** (Automated) |

---

### 5.3 Step 4 — Face Authentication & CameraX Testing
> **Disclosure:** Do not treat any result below as certified ISO 30107-3 PAD / commercial biometric compliance. Capabilities probe reports `commercialProductionApproved: false`, `mobileFaceNetBundled: false`, `miniFasNetBundled: false`, `modelVersion: "mlkit_geometric_prototype_v1"`.

| Test Case | Observed Behavior / Coverage | Status |
| :--- | :--- | :---: |
| **Camera Permission Denial** | `Class10FaceAuth.startFaceSession` on `10BD750FUC0006P` with `CAMERA` permission ungranted returned `{ outcome: "permission_denied", failureReason: "Camera permission was denied." }`. | **PASS** |
| **Missing Enrolled Template Check** | Screen 3 UI cleanly detected missing on-device template (`"No enrolled face template found on this device."`) and gated progression rather than bypassing. | **PASS** |
| **Live CameraX Capture Dialog Launch** | After `pm grant in.class10lms.ssc android.permission.CAMERA`, live CameraX Dialog opened on `10BD750FUC0006P` (`Window #14 Window{1f7c04e u0 in.class10lms.ssc/in.class10lms.ssc.MainActivity type=2 }`, `fl=LAYOUT_IN_SCREEN FULLSCREEN SECURE`) and timed out/dismissed cleanly after 25s (permission revoked via `pm revoke` post-test). | **PASS** |
| **OTP-Verified Identity Recovery** | From Screen 3 recovery flow, submitted `Sandbox Recovery OTP: 333484` → `"Recovery request recorded with verified mobile OTP. An administrator will review and authorize face re-enrollment or device recovery."` (never auto-bypasses face lock). | **PASS** |
| **Challenge Expiration & Retry Rules** | Enforced server-side in `LoginChallengeService` & `FaceAuthenticationService` (automated pass in `student_login_sim_face_security.test.js`). | **PASS** (Automated) |
| **Enrolled Face / Different Face / Printed Photo / Phone Photo / Video Replay / Poor Lighting (Physical Camera)** | Automated anti-spoof / mismatch logic verified in backend Vitest (`student_login_sim_face_security.test.js`, `phase_fg_face_prototype.test.js`) and Android JVM unit tests (`FaceAntiSpoofEngineTest` in prior phase); **physical camera-in-front-of-human / physical spoof media tests could not be run autonomously without a human operator & physical spoof artifacts.** | **BLOCKED (Physical Human)** / **PASS (Automated Logic)** |

---

### 5.4 Step 5 — Security Enforcement Verification

| Security Control | Test Performed | Observed Outcome | Status |
| :--- | :--- | :--- | :---: |
| **Pre-Auth Token Isolation** | Sent Screen 1 `loginChallengeToken` as `Authorization: Bearer` to `/api/v1/auth/me`, `/api/v1/student/home`, `/api/v1/curriculum/dashboard`. | Rejected with HTTP `401 INVALID_TOKEN`. | **PASS** |
| **Client-Side SIM/Face Bypass Forge Attempt** | Posted `{ simVerified: true, faceVerified: true }` directly to `/api/v1/student/auth/complete` before verifying Screen 2. | Rejected with HTTP `403 SIM_VERIFICATION_REQUIRED`. | **PASS** |
| **Legacy `/auth/login` Bypass Guard** | Called `POST /api/v1/auth/login` directly when identity challenge enforcement is active. | Returned `challengeRequired: true` with zero `tokens`. | **PASS** |
| **Hardware Device Binding & 1-Device Policy** | Authenticated as second device (`second-rogue-device-999`) against `paid@ap10.in` bound to `I2223`. | Blocked with HTTP `403 DEVICE_LIMIT_REACHED`, `boundDeviceName: "I2223"`. | **PASS** *(2nd physical Android phone not attached: `BLOCKED` on hardware pair)* |
| **Server-Side Subscription Check** | Screen 5 + `/api/v1/student/home` validated server-side active window (`AP10-1E2AD6`, expires `2027-12-03`); unpaid signup account routed strictly to `/subscription`. | Enforced server-side (`200` on paid, `/subscription` gate on unpaid). | **PASS** |
| **Local Storage & Biometric Privacy** | `adb shell run-as in.class10lms.ssc ls -la no_backup/` | Private `0700` dirs `biometrics` and `offline_lessons` confirmed; raw biometric images blocked server-side (`phase_fg_face_prototype.test.js`). | **PASS** |
| **`FLAG_SECURE` Protection** | Inspected `MainActivity` & CameraX dialog window flags + `adb shell screencap -p`. | `SECURE` flag active; screencap produced `20,605`-byte protected/blank PNG. | **PASS** |

---

### 5.5 Step 6 — Regression & Post-Fix Automated Verification

| Check | Result | Details |
| :--- | :---: | :--- |
| **Signup + OTP + Plan Routing (Device)** | **PASS** | Created new student (`Phase T QA Student • AP SSC`) → OTP (`711586`) → landed on `/subscription` (`Choose Your Plan`, `UNPAID`, `Monthly Plan ₹200 / 1 Month (30 days)`). |
| **Dashboard & Synced Video Metadata (Device)** | **PASS** | `GET /api/v1/student/home` returned `200`, `studentCode: "AP10-1E2AD6"`, `subjectCount: 6`, `5` published lessons, `7.27 MB` synced lesson. |
| **Offline Vault Storage Plugin (Device)** | **PASS** | `Class10OfflineDownload.getStorageStats()` returned `usedBytes: 0`, `availableBytes: 13141110784`, `safetyBufferBytes: 104857600`. |
| **Media3 Player Registration** | **PARTIAL** | `LmsMedia3PlayerActivity` (`android:exported="false"`) verified in [`AndroidManifest.xml`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/AndroidManifest.xml#L66-L69). Interactive video playback screen launch on device was not manually exercised in this automated QA pass. |
| **Admin Portal Build & API Verification** | **PASS** | `admin-portal` Vite build succeeded (`1608` modules); local Admin API login (`admin@class10lms.in`) listed `2` students (`paid@ap10.in`, `expired@ts10.in`). |
| **Backend Syntax (`npm run lint:syntax`)** | **PASS** | Verified after final Phase T edits (`exit 0`). |
| **Backend Security & Regression Vitest (`11` files)** | **PASS (`36/36`)** | All `11` test files (`36` tests) passed in `73.44s` after final Phase T edits: `phase_b_supabase_security_migration.test.js` (`3/3`), `student_login_sim_face_security.test.js` (`5/5` incl. new CORS test), `phase_j_20_scenarios_security.test.js` (`2/2`), `phase_hi_recovery_and_vault.test.js` (`2/2`), `phase_c_mobile_otp.test.js` (`4/4`), `phase1.auth_devices.test.js` (`7 tests`), `phase_e_single_session.test.js` (`4 tests`), `phase_n_security_validation.test.js` (`2/2`), `phase2_onboarding_and_plans.test.js` (`3/3`), `phase_fg_face_prototype.test.js` (`2/2`), `phase_d_device_binding.test.js` (`2/2`). Exact run summary: `Test Files 11 passed (11), Tests 36 passed (36)`. |
| **Frontend Identity & Regression Vitest (`8` files)** | **PASS (`26/26`)** | All `8` test files (`26` tests) passed in `42.28s` after final Phase T edits: `login_sim_and_face_flow.test.jsx`, `phase_fg_face_prototype.test.jsx`, `phase_hi_recovery_and_vault.test.jsx`, `phase_c_otp_flow.test.jsx`, `phase_d_device_binding.test.jsx`, `phase2_welcome_signup_plans.test.jsx`, `phase4_video_player.test.jsx`, `phase12_offline_video_downloader.test.jsx`. |

---

## 6. Production Blockers

1. **Live SIM Verification Provider (`BLOCKED — NOT PRODUCTION READY`):** `SIM_VERIFICATION_PROVIDER` is `none`. Production deployment requires commercial onboarding & server secrets for a verified Indian Silent Network Authentication (SNA) / CAMARA provider (confirming explicit carrier support across Jio, Airtel, Vi, and BSNL + dual-SIM data-SIM routing), keeping OTP strictly as an explicit non-SIM fallback.
2. **Commercial Biometric / PAD Licensing (`BLOCKED — PROTOTYPE ONLY`):** `Class10FaceAuth.getCapabilities()` reports `commercialProductionApproved: false`, `mobileFaceNetBundled: false`, `miniFasNetBundled: false`. ML Kit geometric prototype is not ISO 30107-3 certified liveness/PAD; production requires commercially licensed face embedding + passive/active anti-spoofing models (e.g., MiniFASNet replacement or commercially licensed SDK) plus physical human QA across spoofs (printed photo, phone screen, video replay, low light).
3. **Multi-Device Physical Verification & Interactive Media3 QA (`RECOMMENDED BEFORE RELEASE`):** Verify single-device enforcement across two physical Android phones and manually play an encrypted lesson in `LmsMedia3PlayerActivity` on-device.
4. **QA APK Clean Rebuild Before Distribution:** Current `frontend/android/app/build/outputs/apk/debug/app-debug.apk` on disk embeds `http://localhost:4000/api/v1` (`build:dev`) for Phase T local QA. Rebuild (`npm run build && npx cap sync android && ./gradlew assembleDebug`) before any real staging/production distribution (already restored `frontend/capacitor.config.json` to `prod`).
