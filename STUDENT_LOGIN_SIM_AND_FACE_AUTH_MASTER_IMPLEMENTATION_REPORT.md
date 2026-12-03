# STUDENT LOGIN SIM & FACE AUTHENTICATION — MASTER IMPLEMENTATION REPORT

> **System:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)
> **Architecture Preserved:** React + Vite (`frontend/`), Capacitor + Kotlin + AndroidX Media3 (`frontend/android/`), Node.js + Express (`backend/`), Supabase PostgreSQL (`supabase/`), Express HS256 JWT, Android Keystore ECDSA P-256 (`MAX_DEVICES_PER_STUDENT=1`), Server-Side Subscription Verification, Encrypted Offline Video Vault.
> **Deployment Boundary:** **IMPLEMENTED LOCALLY — NOT DEPLOYED.** Zero changes made to production Render, production/staging Supabase databases, Edge Functions, remote secrets, Git remote, or Play Store/APK distribution.

---

## Status Summary Table

| Capability / Component | Classification | Summary |
|---|---|---|
| Pre-Auth Login Challenge State Machine (`StudentLoginService` + `LoginChallengeService`) | **IMPLEMENTED LOCALLY — NOT DEPLOYED** | Enforces 6-screen flow; restricted `login_challenge` JWT rejected (`401`) on all student APIs; `11/11` backend test files (`36/36` tests) pass. |
| SIM Provider Abstraction & Adapters (`SimVerificationProvider`, `CamaraGatewaySimProvider`, `VonageSnaSimProvider`, `LocalMockSimProvider`) | **PROVIDER REQUIRED** *(Live Carrier)* / **IMPLEMENTED AND TESTED** *(Abstraction + Mock + CAMARA Adapter)* | Live Indian carrier SNA requires commercial onboarding/credentials (`CAMARA_*` / `VONAGE_*` / `Bureau` / `Airtel IQ`). `SIM_VERIFICATION_PROVIDER=none` is honest & never fakes success; `LocalMockSimProvider` is strictly blocked in production. |
| Carrier SIM Verification Fallback (Registered-Mobile OTP) | **IMPLEMENTED LOCALLY — NOT DEPLOYED** | Honest fallback (`simVerified: false`, `otpFallbackVerified: true`) restricted to DB-registered number only. |
| Integrated Face Authentication on Student Login (`FaceAuthenticationService` + `Class10FaceAuthPlugin.kt` + `FaceAntiSpoofEngine.kt`) | **PROTOTYPE ONLY** *(Model/PAD)* / **IMPLEMENTED LOCALLY — NOT DEPLOYED** *(Workflow Integration)* | Integrated into Screen 3 of `LoginPage.jsx` with multi-pose + blink + frame-replay detection + OTP-verified recovery. **Not commercially cleared** for biometric-only auth due to non-commercial MobileFaceNet pretrained weights & uncertified 2D PAD. |
| Android Keystore Device Verification & Subscription Check (`DeviceBindingService` + `SubscriptionValidationService`) | **IMPLEMENTED LOCALLY — NOT DEPLOYED** | Enforces `MAX_DEVICES_PER_STUDENT=1`, ECDSA P-256 challenge-response, revoked/cloned device blocks, and server-side subscription checks during login. |
| Database Schema Migration `014` + Rollback | **IMPLEMENTED LOCALLY — NOT DEPLOYED** | Verified via PostgreSQL `PGlite` (`001..014`, idempotent re-run, RLS/REVOKE, and `014` rollback); awaiting explicit approval before remote apply. |
| Physical Android Handset Verification | **BLOCKED** | `adb devices -l` returned `0` attached devices during this session; APK compiled & JVM tests (`35/35`) passed, live phone testing pending device attachment & approval. |

---

## 1. Existing Implementation Audit

Before editing, the complete repository was audited:

- **Express Auth & Device Binding:** [`authService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/authService.js), [`deviceService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceService.js), [`authMiddleware.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/middleware/authMiddleware.js) enforced single-session HS256 JWTs, `X-Device-Id`, Keystore ECDSA P-256 fingerprints, and `MAX_DEVICES_PER_STUDENT=1`.
- **Gap Found in Login Flow:** [`LoginPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/LoginPage.jsx) previously called `POST /api/v1/auth/login`, which issued a full Express JWT immediately after password verification without requiring SIM verification, enrolled face verification, or pre-auth challenge staging.
- **Mobile Verification:** [`mobileVerificationService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/mobileVerificationService.js) implemented E.164 normalization and SMS OTP (`local_test_sandbox`, `msg91`, `twilio`), explicitly documenting `simPresenceVerified: false`. No carrier-backed SIM SNA provider abstraction existed.
- **Face Authentication Prototype:** [`Class10FaceAuthPlugin.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt), [`FaceAntiSpoofEngine.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt), and [`faceVerificationService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/faceVerificationService.js) existed only as standalone pages (`/face-enrollment`, `/face-verify`) reachable after login from Profile/Security Settings — NOT integrated into student login.
  - **Model/License Audit Result:** CameraX `1.5.0-rc01` (Apache-2.0) and Google ML Kit Face Detection `16.1.7` (commercial permitted on-device) are bundled. MiniFASNet (Apache-2.0) and MobileFaceNet `.tflite` binaries are NOT bundled; InsightFace/MS-Celeb-1M/Glint360k pretrained weights remain **non-commercial research only**. On-device prototype fallback uses ML Kit facial-landmark geometric vectors (`mlkit_geometric_prototype_v1`) encrypted under Android Keystore AES-256-GCM.
  - **Liveness Gaps Found:** `LOOK_DOWN_SLIGHTLY` and consecutive identical-frame replay detection (`computeSampledYPlaneDigest`) were missing, and `issueChallenge` did not strictly guarantee head movement alongside blink.

---

## 2. Files Modified

- [`backend/src/config/env.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js) — Added validated environment flags (`ENFORCE_LOGIN_IDENTITY_CHALLENGE`, `SIM_VERIFICATION_PROVIDER`, `SIM_CALLBACK_HMAC_SECRET`, `CAMARA_*`, `VONAGE_*`, `LOGIN_CHALLENGE_TTL_SECONDS`, `SIM_CHALLENGE_TTL_SECONDS`, `FACE_LOGIN_ENFORCEMENT`) and blocked `local_test_mock` in production.
- [`backend/.env.example`](file:///d:/Downloads/Android%20apk%20file/backend/.env.example) — Documented server-only SIM & login challenge environment variables (zero secrets).
- [`backend/src/repositories/supabaseStore.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/repositories/supabaseStore.js) — Added `getProfileByStudentCode` and `getProfileByEmail`.
- [`backend/src/repositories/mobileSecurityStoreExtension.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/repositories/mobileSecurityStoreExtension.js) — Added Supabase & InMemory store methods for `student_login_challenges`, `student_sim_verification_attempts`, `student_identity_verifications`, `student_identity_recovery_requests`, and `student_identity_audit_logs`.
- [`backend/src/services/faceVerificationService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/faceVerificationService.js) — Added `LOOK_DOWN_SLIGHTLY` and enforced multi-pose head movement + blink challenge composition (never blink alone).
- [`backend/src/routes/auth.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/auth.routes.js) — Routed `/api/v1/auth/login` through `studentLoginService.startLogin` whenever `ENFORCE_LOGIN_IDENTITY_CHALLENGE` is active or `useChallengeFlow: true`, blocking legacy bypass.
- [`backend/src/app.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/app.js) — Wired the new identity services and mounted `/api/v1/student/auth` before `/api/v1/student`.
- [`backend/tests/helpers/testHarness.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/helpers/testHarness.js) — Added `getProfileByStudentCode`, `getProfileByEmail`, and test config defaults.
- [`frontend/android/app/src/main/AndroidManifest.xml`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/AndroidManifest.xml) — Added normal permission `CHANGE_NETWORK_STATE` for cellular-pinned SNA HTTP routing (zero `READ_PHONE_STATE`, `READ_PHONE_NUMBERS`, or IMEI access).
- [`frontend/android/app/src/main/java/in/class10lms/ssc/Class10SecurityPlugin.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10SecurityPlugin.kt) — Added `getSimNetworkCapabilities` and `executeCellularVerificationRedirect` using `ConnectivityManager` + `NetworkCapabilities`.
- [`frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt) — Added `LOOK_DOWN_SLIGHTLY`, `computeSampledYPlaneDigest`, and `isFrameReplayDetected`.
- [`frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt) — Added frame-replay detection, `"Verify your identity"` overlay title, step progress, and human-readable challenge prompts.
- [`frontend/android/app/src/test/java/in/class10lms/ssc/FaceAntiSpoofEngineTest.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/test/java/in/class10lms/ssc/FaceAntiSpoofEngineTest.kt) — Added unit assertions for `LOOK_DOWN_SLIGHTLY` and frame-replay digest detection.
- [`frontend/src/services/nativeBridge.js`](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/nativeBridge.js) — Exposed `getSimNetworkCapabilities` and `executeCellularVerificationRedirect`.
- [`frontend/src/services/lmsApi.js`](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/lmsApi.js) — Routed `lmsApi.login` to `/student/auth/login` and added pre-auth methods (`initiateLoginSimVerification`, `verifyLoginSimStatus`, `requestLoginFaceChallenge`, `verifyLoginFaceAttempt`, `requestLoginDeviceChallenge`, `verifyLoginDeviceWithKeystore`, `completeStudentLogin`, `submitLoginRecovery`, `getStudentLoginVerificationStatus`).
- [`frontend/src/context/AuthContext.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/context/AuthContext.jsx) — Updated `login` to pass through pre-auth challenges without storing tokens and added `completePreAuthSession`.
- [`frontend/src/pages/LoginPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/LoginPage.jsx) — Integrated the full 6-screen student login identity verification experience.

---

## 3. Files Created

- [`supabase/migrations/014_login_sim_and_face_identity.sql`](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/014_login_sim_and_face_identity.sql)
- [`supabase/migrations/rollbacks/014_login_sim_and_face_identity.rollback.sql`](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/014_login_sim_and_face_identity.rollback.sql)
- [`backend/src/services/simProviders/SimVerificationProvider.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/simProviders/SimVerificationProvider.js)
- [`backend/src/services/simProviders/CamaraGatewaySimProvider.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/simProviders/CamaraGatewaySimProvider.js)
- [`backend/src/services/simProviders/VonageSnaSimProvider.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/simProviders/VonageSnaSimProvider.js)
- [`backend/src/services/simProviders/LocalMockSimProvider.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/simProviders/LocalMockSimProvider.js)
- [`backend/src/services/simProviders/index.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/simProviders/index.js)
- [`backend/src/services/identityAuditService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/identityAuditService.js)
- [`backend/src/services/loginChallengeService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/loginChallengeService.js)
- [`backend/src/services/simVerificationService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/simVerificationService.js)
- [`backend/src/services/faceAuthenticationService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/faceAuthenticationService.js)
- [`backend/src/services/deviceBindingService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceBindingService.js)
- [`backend/src/services/subscriptionValidationService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/subscriptionValidationService.js)
- [`backend/src/services/studentLoginService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/studentLoginService.js)
- [`backend/src/routes/studentAuth.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/studentAuth.routes.js)
- [`backend/tests/student_login_sim_face_security.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/student_login_sim_face_security.test.js)
- [`frontend/src/test/login_sim_and_face_flow.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/login_sim_and_face_flow.test.jsx)
- [`STUDENT_LOGIN_SIM_AND_FACE_AUTH_MASTER_IMPLEMENTATION_REPORT.md`](file:///d:/Downloads/Android%20apk%20file/STUDENT_LOGIN_SIM_AND_FACE_AUTH_MASTER_IMPLEMENTATION_REPORT.md)

---

## 4. SIM Verification Provider Research

Based on documented vendor & GSMA Open Gateway / CAMARA specifications:

1. **GSMA Open Gateway / CAMARA Number Verification (Jio, Airtel, Vi):**
   - India's three major private MNOs (**Reliance Jio**, **Bharti Airtel**, and **Vodafone Idea / Vi**) launched GSMA Open Gateway **CAMARA Number Verification** and **SIM Swap** APIs at India Mobile Congress.
   - Verification works via an OAuth2/OIDC flow over active 4G/5G cellular data (`POST /number-verification/v0/verify`), returning cryptographic carrier confirmation without trusting client SIM reads or SMS.
2. **Global & Regional Aggregators:**
   - **Twilio Verify Silent Network Auth (SNA):** Standard self-serve Twilio Verify SNA covers North America/Europe/Indonesia and **does NOT provide out-of-the-box native coverage for Indian carriers** (custom enterprise carrier onboarding required). Rejected as an out-of-the-box Indian SNA solution.
   - **Vonage (Ericsson / Aduna) Number Verification:** Provides CAMARA-standardized Number Verification & SIM Swap APIs backed by Indian private telcos via enterprise onboarding.
   - **Airtel IQ Silent Authentication:** Direct carrier network authentication for Airtel subscribers, typically requiring commercial enterprise KYC/agreement.
   - **Bureau (Bureau.id) Silent Mobile Verification (SMV) / IPification:** Indian-market identity aggregators offering NPCI/UPI-aligned SIM verification across Jio, Airtel, and Vi, handling Android dual-SIM data routing and Wi-Fi-to-cellular pinning via native SDKs.

---

## 5. Indian Carrier Support Matrix

| Telecom Operator | GSMA Open Gateway / CAMARA Support | Aggregator Support (Vonage / Bureau / IPification) | Dual-SIM Constraint | Wi-Fi Limitation | Roaming & Data Dependency |
|---|---|---|---|---|---|
| **Reliance Jio** | Documented (CAMARA Number Verification) | Supported via approved aggregators / enterprise onboarding | Must route verification traffic over the Jio data SIM | Wi-Fi traffic bypasses MNO IP enrichment; must pin socket to `TRANSPORT_CELLULAR` | Requires active 4G/5G mobile data; falls back if data off |
| **Bharti Airtel** | Documented (CAMARA + Airtel IQ) | Supported via Airtel IQ / approved aggregators | Must route verification traffic over the Airtel data SIM | Requires `TRANSPORT_CELLULAR` pinning when Wi-Fi is active | Requires active cellular data; international roaming may fall back |
| **Vodafone Idea (Vi)** | Documented (CAMARA Number Verification) | Supported via Vi Business / approved aggregators | Must route verification traffic over the Vi data SIM | Requires `TRANSPORT_CELLULAR` pinning when Wi-Fi is active | Requires active cellular data |
| **BSNL / MTNL** | **Not standardized / No public CAMARA parity** | **Not reliably supported** | N/A | N/A | Must gracefully fall back to registered-mobile OTP |

---

## 6. Provider Pricing and Requirements

- **Pricing:** GSMA Open Gateway / CAMARA Number Verification calls are **not published as fixed public retail rates** in India; global marketplace benchmarks range around **US\$0.04–US\$0.07 (~₹3.50–₹6.00) per verification** before enterprise volume discounts, negotiated via telco or aggregator contracts (e.g., Vonage/Aduna, Bureau, IPification, Airtel IQ). Developer sandboxes are generally free for integration testing.
- **Production Approval & Compliance Requirements:**
  1. Enterprise KYB/KYC onboarding & DLT/regulatory review with the chosen aggregator or MNO.
  2. Explicit student consent disclosure under India's **Digital Personal Data Protection (DPDP) Act** before initiating carrier session lookup.
  3. Server-side OAuth2 client credentials + webhook HMAC signing secrets stored strictly in backend environment variables (never in Vite or Android APK).
  4. **Wi-Fi & Dual-SIM Handling:** Android app pins the verification URL request to `NetworkCapabilities.TRANSPORT_CELLULAR` (`Class10SecurityPlugin.executeCellularVerificationRedirect`) without requesting `READ_PHONE_STATE`, `READ_PHONE_NUMBERS`, or IMEI.

---

## 7. SIM Verification Integration Status

- **Status:** **PROVIDER REQUIRED** *(Live Telecom)* / **IMPLEMENTED AND TESTED** *(Server Abstraction, Security Pipeline, Callback Verification, Fallback & Mock)*.
- **Implemented:**
  - `SimVerificationProvider` interface + `UnconfiguredSimProvider` + `CamaraGatewaySimProvider` + `VonageSnaSimProvider` + `LocalMockSimProvider`.
  - Server retrieves registered `phone_e164` strictly from PostgreSQL, enforces 5/15m rate limit, 120s expiry, HMAC-SHA256 callback verification, replay prevention (`consumeSimVerificationAttempt`), E.164 normalization/comparison, and binds a one-time `sim_sna` assertion to `(loginChallengeId, userId, deviceKeyFingerprint)`.
  - **Honest Non-Production Posture:** When `SIM_VERIFICATION_PROVIDER=none` (default when no live telco keys are configured), the backend explicitly reports `productionReady: false`, never fakes `simVerified: true`, and offers a verified OTP fallback strictly to the student's DB-registered number (`sim_status = 'otp_fallback_verified'`).

---

## 8. Face Model and Licensing Review

| Component | License | Commercial Use Status | Action Taken |
|---|---|---|---|
| CameraX (`1.5.0-rc01`) | Apache License 2.0 | Permitted | Active in APK |
| Google ML Kit Face Detection (`16.1.7`) | Google ML Kit Terms (on-device) | Permitted (free) | Active for landmarks, eye-open, smile, Euler yaw/pitch |
| MiniFASNet (`minivision-ai/Silent-Face-Anti-Spoofing`) | Apache License 2.0 | Permitted with notice | Binary not bundled; passive Y-plane luma/sharpness/glare/frame-replay heuristics active |
| InsightFace / MobileFaceNet Pretrained Weights (`MS-Celeb-1M` / `Glint360k`) | Code: MIT/Apache-2.0; **Weights: NON-COMMERCIAL RESEARCH ONLY** | **BLOCKED for commercial LMS** | Intentionally **excluded** from APK; prototype uses `mlkit_geometric_prototype_v1` (`commercialProductionApproved: false`) |
| **Approved Commercial Replacement Path** | MediaPipe Face Landmarker (`Apache 2.0`) for 478 3D landmarks/blendshapes, OR commercial InsightFace license (`contact@insightface.ai`), OR training MobileFaceNet from scratch on commercially cleared/synthetic datasets, paired with ISO/IEC 30107-3 PAD testing | Cleared path documented | Required before commercial biometric rollout |

---

## 9. Face Enrollment and Verification Implementation

- **Status:** **PROTOTYPE ONLY** *(Model/PAD)* / **IMPLEMENTED LOCALLY — NOT DEPLOYED** *(Integrated Login Enforcement)*.
- **Privacy & Storage:** Zero raw images transmitted (`400 RAW_BIOMETRIC_IMAGE_FORBIDDEN` enforced on both `/api/v1/auth/face/*` and `/api/v1/student/auth/face/*`); on-device embeddings encrypted locally with Android Keystore AES-256-GCM bound to `userId` AAD; `student_face_templates` is `REVOKE ALL` from `anon`/`authenticated`.
- **Liveness:** Randomized 3-step challenge guaranteeing multi-pose head movement (`LOOK_LEFT`, `LOOK_RIGHT`, `LOOK_UP_SLIGHTLY`, `LOOK_DOWN_SLIGHTLY`) **plus** `BLINK_BOTH_EYES` (never blink alone), two-stage eye-closure transition, passive Y-plane glare/flat-print heuristics, and consecutive Y-plane frame-replay digest checks (`FaceAntiSpoofEngine.kt`).
- **Recovery:** Students facing camera failure, appearance change, permission denial, or liveness issues can submit a recovery request via `POST /api/v1/student/auth/recovery`, which **strictly requires verifying an OTP to the DB-registered mobile number** and sets `recovery_pending` for administrator review without auto-bypassing security (`autoBypassed: false`).

---

## 10. Login Page Integration

- **Status:** **IMPLEMENTED LOCALLY — NOT DEPLOYED**.
- Integrated directly into [`LoginPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/LoginPage.jsx) and [`AuthContext.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/context/AuthContext.jsx):
  1. **Screen 1 — Student Login:** Accepts Registration Number (`studentCode`), Email, or Username + Password.
  2. **Screen 2 — SIM Verification:** `"Verifying your registered mobile number"` with masked phone, carrier status, Retry, and honest OTP fallback when carrier unavailable.
  3. **Screen 3 — Face Authentication:** `"Verify your identity"` with alignment guide, lighting instructions, randomized multi-pose + blink prompts, CameraX execution, Retry, and OTP-verified recovery form.
  4. **Screen 4 — Device Verification:** Verifies registered device, Keystore ECDSA P-256 challenge-response signature, and `MAX_DEVICES_PER_STUDENT=1` policy.
  5. **Screen 5 — Subscription Validation:** Displays account status, active/expired/unpaid subscription status, expiry date, and payment eligibility.
  6. **Screen 6 — Authenticated Login:** Calls `POST /api/v1/student/auth/complete`, issues Express HS256 JWT only after all mandatory assertions succeed, and routes to `/dashboard`, `/renewal`, or `/subscription`.

---

## 11. Backend Security Enforcement

- **Status:** **IMPLEMENTED AND TESTED** *(locally in Vitest/Supertest + PGlite)*.
- **Restricted Challenge JWT (`typ: 'login_challenge'`):** Rejected with `401 INVALID_TOKEN` by `createAuthMiddleware` on every protected LMS route (`/api/v1/auth/me`, `/api/v1/curriculum/dashboard`, `/api/v1/student/home`, `/api/v1/playback/*`, `/api/v1/downloads/*`).
- **Anti-Bypass:** Client-sent booleans (`simVerified: true`, `faceVerified: true`) are ignored; `/complete` verifies and atomically consumes DB assertions in `student_identity_verifications` + `student_login_challenges` bound to `(userId, loginChallengeId, deviceKeyFingerprint)`. When `ENFORCE_LOGIN_IDENTITY_CHALLENGE=true`, legacy `POST /api/v1/auth/login` delegates to `studentLoginService.startLogin` and refuses to emit access/refresh JWTs directly.
- **Lockout & Rate Limiting:** 5 failed password attempts trigger a 15-minute `ACCOUNT_TEMPORARILY_LOCKED` lockout; SIM initiation enforces 5 attempts / 15 min (`429 SIM_RATE_LIMITED`); all `/student/auth/*` endpoints apply `authLimiter`.

---

## 12. Database Migrations Prepared

- **Prepared Locally (NOT applied remotely):**
  - [`014_login_sim_and_face_identity.sql`](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/014_login_sim_and_face_identity.sql)
  - [`014_login_sim_and_face_identity.rollback.sql`](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/rollbacks/014_login_sim_and_face_identity.rollback.sql)
- **Entities Added:** `student_login_challenges`, `student_sim_verification_attempts`, `student_identity_verifications`, `student_identity_recovery_requests`, `student_identity_audit_logs`, plus `profiles` SIM/lockout columns and `idx_profiles_student_code_lower`.
- **RLS & Privileges Verified in `PGlite`:** `anon` and `authenticated` have zero access to challenge/SIM/assertion/audit tables; `student_identity_recovery_requests` grants `SELECT`-only to `authenticated` for `auth.uid() = user_id`; `service_role` holds full backend access.

---

## 13. Android Implementation

- **Status:** **IMPLEMENTED LOCALLY — NOT DEPLOYED** (APK built & JVM unit tested; physical handset run pending device connection).
- Updated `Class10SecurityPlugin.kt`, `FaceAntiSpoofEngine.kt`, `Class10FaceAuthPlugin.kt`, and `AndroidManifest.xml`.
- Zero dangerous phone permissions (`READ_PHONE_STATE` / `READ_PHONE_NUMBERS` / IMEI never requested).
- Android Gradle `:app:testDebugUnitTest` + `:app:assembleDebug` completed (`BUILD SUCCESSFUL in 2m 5s`, `283 actionable tasks`).
- Debug APK generated: [`app-debug.apk`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/app-debug.apk) (`49,335,380` bytes, SHA-256: `E16A1F6E3BC2175FBB59D03B61A2A07F99DD2102E94E6A6BD41392BC2E81E6B3`).

---

## 14. Security Test Results

All automated checks below were executed directly after the final edits:

### Backend (`backend/`): `11 / 11` test files passed, `36 / 36` tests passed
- [`student_login_sim_face_security.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/student_login_sim_face_security.test.js): **`5 / 5` passed** (`10.45s`)
  - **SIM Tests (1–12):** Carrier match via `studentCode`, mismatch (`403 SIM_NUMBER_MISMATCH`), SIM removed, no SIM, unsupported carrier (`BSNL`), Wi-Fi-only, mobile data disabled, rate limit (`429`), provider downtime, forged callback (`403 INVALID_CALLBACK_SIGNATURE`), replayed callback (`409 SIM_CALLBACK_REPLAYED`), expired challenge (`400 SIM_CHALLENGE_EXPIRED`), honest OTP fallback (`simVerified: false`, `otpFallbackVerified: true`). *(Note: carrier SNA flows exercised against `LocalMockSimProvider`; `UnconfiguredSimProvider` and unconfigured `CamaraGatewaySimProvider` verified to never fake success.)*
  - **Face Tests (1–12):** Multi-pose + blink challenge guarantee, cross-account challenge block (`400 FACE_CHALLENGE_NOT_FOUND`), valid pass, replay block (`400 FACE_CHALLENGE_ALREADY_USED`), biometric mismatch (`403`), spoof detection (`403 SPOOF_DETECTED`), permission denied, poor lighting, multiple faces, liveness failed, and raw image block (`400 RAW_BIOMETRIC_IMAGE_FORBIDDEN`).
  - **Login Tests (1–10):** Legacy `/auth/login` bypass blocked when `ENFORCE_LOGIN_IDENTITY_CHALLENGE=true`; `loginChallengeToken` rejected (`401`) on `/auth/me`, `/curriculum/dashboard`, `/student/home`; premature `/complete` blocked (`403`); full 6-step flow with Keystore DER signature succeeds; Device 2 blocked (`403 DEVICE_LIMIT_REACHED`); OTP-verified recovery (`autoBypassed: false`); 5-attempt account lockout (`403 ACCOUNT_TEMPORARILY_LOCKED`); audit log sanitized (zero OTPs/templates).
  - **PostgreSQL `PGlite` Migration 014:** `001..014` applied + idempotent re-run + RLS/privilege assertions + `014` rollback verified.
- Regression suites (`phase_b`, `phase_c`, `phase_d`, `phase_e`, `phase_fg`, `phase_hi`, `phase_j`, `phase_n`, `phase1`, `phase2`): **`10 / 10` files, `31 / 31` tests passed**.
- `npm run lint:syntax`: passed (`exit 0`).

### Frontend (`frontend/`): `16 / 16` test files passed, `47 / 47` tests passed
- [`login_sim_and_face_flow.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/login_sim_and_face_flow.test.jsx): **`1 / 1` passed** (`1.06s`) — exercises Screens 1 through 6 end-to-end on `<LoginPage />` with mocked native bridges & APIs.
- All existing `15` frontend regression files (`phase2`..`phase_p`): **`46 / 46` passed**.
- `npm run build` (`vite build && npx cap copy android`): **`1702` modules built (`exit 0`)**.

### Android JVM Unit Tests (`frontend/android/`): `35 / 35` passed (`0` failures, `0` skipped)
- `ExampleUnitTest`: `1/1`
- `AuthenticatedChunkedCipherTest`: `5/5`
- `FaceAntiSpoofEngineTest`: `3/3` (including `LOOK_DOWN_SLIGHTLY` & `computeSampledYPlaneDigest` / `isFrameReplayDetected`)
- `LmsNavigationPolicyTest`: `7/7`
- `OfflineCryptoEngineTest`: `4/4`
- `OfflineIntegrationAndSecurityTest`: `7/7`
- `ScreenCaptureProtectionManagerTest`: `8/8`

---

## 15. Physical Device Test Results

- **Status:** **BLOCKED** (No physical Android device attached during this session).
- `C:\Users\USER1\AppData\Local\Android\Sdk\platform-tools\adb.exe devices -l` returned an empty device list (`List of devices attached`).
- **Pending On-Device Checks:**
  1. Live CameraX + ML Kit front-camera execution across Screens 3 (`LOOK_LEFT`, `LOOK_RIGHT`, `LOOK_UP_SLIGHTLY`, `LOOK_DOWN_SLIGHTLY`, `BLINK_BOTH_EYES`) and frame-replay/printed-photo/OLED-replay tests on Android 13/14/15 hardware.
  2. `Class10SecurityPlugin.getSimNetworkCapabilities` & cellular-pinned HTTP test on real Jio/Airtel/Vi/BSNL SIM cards + Wi-Fi + Airplane mode transitions.
  3. End-to-end Keystore StrongBox/TEE signature verification on Screen 4 against local dev backend (`adb reverse tcp:4000 tcp:4000`).

---

## 16. Remaining Blockers

1. **No Live Indian Carrier SNA Credentials Configured (`PROVIDER REQUIRED`):** Commercial onboarding and credentials for an Indian CAMARA/Open Gateway or SMV aggregator (e.g., Vonage/Aduna, Bureau.id, IPification, or Airtel IQ) are required before live carrier SIM verification is production-ready.
2. **Non-Commercial Biometric Weights & Uncertified 2D Liveness (`PROTOTYPE ONLY`):** Replace `mlkit_geometric_prototype_v1` / non-commercial MobileFaceNet path with commercially licensed embeddings (e.g., MediaPipe Face Landmarker Apache-2.0 or commercially licensed SDK) and run real PAD spoof validation before enabling biometric-only enforcement in commercial production.
3. **Physical Android Device Testing (`BLOCKED`):** Attach physical Android handset(s) and approve installing a local-tunnel/staging QA APK (`VITE_API_BASE_URL=http://127.0.0.1:4000/api/v1`) to execute live camera, SIM network, and Keystore tests.
4. **Remote Deployment Approval (`STOPPED BY RULE`):** Migration `014`, backend deployment, and staging/production env updates await explicit user approval.

---

## 17. Production Readiness Assessment

- **Overall Verdict:** **NOT READY FOR PRODUCTION ROLLOUT** *(Ready for Approved Local Physical-Device QA & Staging Dry-Run)*.
- **Why:**
  1. Server-side pre-auth challenge state machine, anti-bypass enforcement, ECDSA device verification, subscription validation, and 6-screen `LoginPage.jsx` integration are **implemented and passing automated tests**.
  2. **Live Carrier SIM Verification** requires commercial Indian carrier/aggregator credentials (`SIM_VERIFICATION_PROVIDER=none` safely defaults to honest unavailable + registered-mobile OTP fallback).
  3. **Face Authentication** remains **PROTOTYPE ONLY** until commercially cleared weights and physical spoof testing are completed.
  4. **Physical Android Device QA** and **explicit approval for Migration `014` / staging deployment** remain mandatory before release.
