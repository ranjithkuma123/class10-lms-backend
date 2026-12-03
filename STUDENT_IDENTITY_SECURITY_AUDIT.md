# STUDENT IDENTITY & ANTI-ACCOUNT-SHARING SECURITY AUDIT (PHASE A)

**Project:** Ramu Tech Academy — Class 10 SSC LMS (AP & Telangana)  
**Phase Status:** **PHASE A COMPLETE** (Read-Only Codebase Audit & Implementation Plan — Zero Code/Schema Modifications Applied)  
**Primary Policy Target:** `ONE STUDENT = ONE ACCOUNT = ONE REGISTERED ANDROID DEVICE = ONE ACTIVE SESSION`  
**Production Freeze Verified:** Zero reads/writes against production Supabase (`hxllgasepsxrpsonljct`) or production Render (`srv-dc41v1vf3r2c73a29agg`).

---

## 1. Executive Audit Summary & Feature Status Classification

| Domain | Current State | Classification | Primary Finding |
| :--- | :--- | :--- | :--- |
| **Supabase-Direct Mobile Architecture** | Express proxy only (`@supabase/supabase-js` absent from `frontend/`) | **Gap / Architectural Shift Required** | Mobile app calls Express API (`apiClient.js`), which issues custom HS256 JWTs and holds `SUPABASE_SERVICE_ROLE_KEY`. Needs Supabase-direct auth/data + Edge Functions + PostgreSQL RPCs per Section 1. |
| **Mobile Number E.164 & OTP Verification** | Raw optional phone string (`10-15` chars), no OTP | **Not Implemented** | `SignupPage.jsx` / `auth.routes.js` accept unverified phone numbers; `009` index allows duplicate shared phones; no `phone_verified` gating on subscriptions/lessons. |
| **Indian Carrier SIM Verification (Jio/Airtel/Vi/BSNL)** | None | **Requires Paid Third-Party Service** | Android blocks non-system apps from reliable MSISDN reading; Indian carrier SNA/CAMARA APIs require DLT + commercial aggregator contracts and fail on Wi-Fi/BSNL. |
| **Android Keystore Device Binding** | Plain `Device.getId()` (`ANDROID_ID`) HMAC only | **Partially Implemented (Bypassable)** | Uses spoofing-prone `ANDROID_ID` / `localStorage` string + HMAC (`deviceService.js`), non-atomic registration race, self-service device revoke loophole (`ProfileSettingsPage.jsx`), and silent re-activation of revoked devices. |
| **Single Active Session Enforcement** | Soft/windowed session cleanup | **Partially Implemented (Vulnerable)** | Second-device attempt is blocked by `DEVICE_LIMIT_REACHED`, **but** `authMiddleware.js` never validates `X-Device-Id` against `session.device_id`, `authService.js` only revokes sessions within a 10-min concurrent window, and no DB unique active session constraint exists. |
| **Face Enrollment & Anti-Spoofing** | None | **Not Implemented (Phase F Assessed)** | Zero CameraX/ML Kit/embedding/liveness code. On-device TFLite (`MobileFaceNet` + `MiniFASNet` + active multi-pose) is viable at zero fee with documented 2D camera limits; ISO-30107-3 PAD requires paid SDK. |
| **IP & Hotspot Telemetry** | Raw IP string logged (`user_sessions`, `security_events`) | **Partially Implemented** | Stores IP string without network type (`wifi`/`cellular`), carrier/IP-churn heuristics, or admin review queue. |
| **Subscription Entitlement Security** | Server-verified Razorpay & PostgreSQL (`₹200`/`₹500`/`₹799`) | **Implemented (Preserve)** | Migrations `001`/`002`/`009` + `paymentService.js` strictly protect `subscriptions` and `payment_transactions`; must link verification gating without changing prices/plans. |
| **Encrypted Offline Video Vault** | AES-256-GCM 64 KB chunks + Keystore DEK + 7-day lease | **Implemented (Strong Base)** | `AuthenticatedChunkedCipher.kt`, `OfflineVideoVault.kt`, `LmsMedia3PlayerActivity`, `FLAG_SECURE`, `noBackupFilesDir`, clock rollback guard; needs device-revocation key/attestation coupling. |
| **Admin Portal Recovery & Security Workflow** | Student view & video security event table only | **Partially Implemented** | `StudentsPage.jsx` and `AdminSystemPages.jsx` cannot view/revoke bound student devices, inspect active sessions, or approve/reject device replacement requests. |

---

## 2. Detailed Inspection of Existing Implementation

### 2.1 Frontend Authentication, UI & Capacitor Services
- **[LoginPage.jsx](file:///D:/Downloads/Android%20apk%20file/frontend/src/pages/LoginPage.jsx):** Collects `email` (email or username) and `password`; calls `useAuth().login()`, then routes by `subscription?.isActive` (`/dashboard`), `expired` (`/renewal`), or `/subscription`. No OTP/challenge step, no device-mismatch screen, no face verification step, and hardcoded `support@class10lms.in` forgot-password notice.
- **[SignupPage.jsx](file:///D:/Downloads/Android%20apk%20file/frontend/src/pages/SignupPage.jsx):** Collects `fullName`, `phone` (`^[0-9+]{10,15}$`), `email`, `username` (live `/auth/check-username`), AP/TS board, state, district, school, password (`8+ chars`, upper/lower/digit). Registers immediately via `lmsApi.register()` and jumps straight to `/subscription` **without E.164 normalization or OTP verification**.
- **[AuthContext.jsx](file:///D:/Downloads/Android%20apk%20file/frontend/src/context/AuthContext.jsx):** Manages `loading | authenticated | unauthenticated` state, caches `{ user, subscription, device }` in `offline_cached_student_profile` via `setSecureItem()` (Android `EncryptedSharedPreferences` / web `localStorage`) for offline `My Downloads` resilience, handles `onUnauthorizedSession('DEVICE_REVOKED')`, refreshes offline 7-day lease on boot/online, and invokes `offlineDownloadService.clearDownloadsOnLogout()` on logout/revocation.
- **[ProfileSettingsPage.jsx](file:///D:/Downloads/Android%20apk%20file/frontend/src/pages/ProfileSettingsPage.jsx):**
  - Lines `59–74`: Allows `updateProfile({ fullName, phone, board })` — **student can change `phone` without OTP verification**.
  - Lines `339–385`: Displays `Registered Devices` and exposes a self-service **`Revoke` button (`handleRevokeDevice`)** calling `DELETE /devices/:deviceId`, enabling trivial account sharing between two friends (revoke Device 1 -> log in on Device 2 -> repeat).
- **[apiClient.js](file:///D:/Downloads/Android%20apk%20file/frontend/src/services/apiClient.js) & [lmsApi.js](file:///D:/Downloads/Android%20apk%20file/frontend/src/services/lmsApi.js):** Calls custom Node Express endpoints (`/api/v1/auth/*`, `/devices/*`, etc.) with `X-Device-Id`, `X-App-Version`, single-flight refresh rotation (`/auth/refresh`), and `requestPlayIntegrityToken()`. **`@supabase/supabase-js` is not installed in [frontend/package.json](file:///D:/Downloads/Android%20apk%20file/frontend/package.json)**.
- **[env.js](file:///D:/Downloads/Android%20apk%20file/frontend/src/config/env.js):** Enforces strict HTTPS non-loopback `VITE_API_BASE_URL` in production builds; proxies `/api/v1` or `http://localhost:4000/api/v1` in dev.
- **[nativeBridge.js](file:///D:/Downloads/Android%20apk%20file/frontend/src/services/nativeBridge.js):**
  - `Class10Security`, `Class10MediaPlayer`, `Class10OfflineDownload` plugins registered.
  - `getDeviceMetadata()` (lines `156–187`) relies strictly on `Device.getId()` (Capacitor `@capacitor/device` -> `Settings.Secure.ANDROID_ID` on Android) or random `localStorage` `web-*` ID — **no Keystore key pair, no challenge signing**.
  - `setSecureItem` (lines `104–120`) falls back to unencrypted `Preferences` if `Class10Security` throws on Android.

### 2.2 Existing Constants & Configuration Discrepancies
- **`MAX_DEVICES_PER_STUDENT=1`** discovered in:
  - [backend/src/config/env.js](file:///D:/Downloads/Android%20apk%20file/backend/src/config/env.js#L25) (`default(1)`, Zod allows `.min(1).max(5)`)
  - [backend/.env.example](file:///D:/Downloads/Android%20apk%20file/backend/.env.example#L27) (`MAX_DEVICES_PER_STUDENT=1`)
  - [backend/.env.staging.example](file:///D:/Downloads/Android%20apk%20file/backend/.env.staging.example#L30) (`MAX_DEVICES_PER_STUDENT=1`)
  - [backend/tests/helpers/testHarness.js](file:///D:/Downloads/Android%20apk%20file/backend/tests/helpers/testHarness.js#L20) (`MAX_DEVICES_PER_STUDENT: 1`)
  - **Mismatch Alert:** [backend/scripts/dev-preview-server.js](file:///D:/Downloads/Android%20apk%20file/backend/scripts/dev-preview-server.js#L50) overrides `MAX_DEVICES_PER_STUDENT: 3`!
- **`CONCURRENT_SESSION_WINDOW_MINUTES=10`** in `env.js`, `.env.example`, `.env.staging.example`.
- **`SUBSCRIPTION_PLAN_CODE=CLASS10_ANNUAL_799`** (`.env.example` / `.env.staging.example`), while [env.js](file:///D:/Downloads/Android%20apk%20file/backend/src/config/env.js#L24) still defaults to legacy `CLASS10_ANNUAL_499`.
- **No Supabase Edge Functions directory** exists (`supabase/functions/` missing).

### 2.3 Backend Auth, Devices, Playback & Offline Middleware
- **[authService.js](file:///D:/Downloads/Android%20apk%20file/backend/src/services/authService.js):**
  - Uses `SupabaseAuthProvider` (`supabaseAdmin.auth.admin.createUser` with `email_confirm: true`, `supabaseAuth.auth.signInWithPassword`), then mints custom HS256 JWTs (`JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`).
  - **Bug at line 169–170:** If a `login()` succeeds against Supabase Auth for a user without a `profiles` row, code references undefined `normalizedEmail` (`ReferenceError` instead of `resolvedEmail`).
  - **Session/Concurrency Gap (lines 202–244):** Creates a new `user_sessions` row on every login and ONLY revokes older sessions if `concurrentDetected` (`last_activity_at` on a *different* `device_id` within `10` minutes). It does not guarantee a single active session across time windows or block a second device before minting sessions when a race occurs.
  - **Refresh Rotation (`lines 268–354`):** Good refresh-token hash comparison + `REFRESH_TOKEN_REUSE` detection, but relies solely on `rawDeviceId` HMAC without cryptographic proof-of-possession.
- **[deviceService.js](file:///D:/Downloads/Android%20apk%20file/backend/src/services/deviceService.js):**
  - `registerOrTouchDevice()` is **non-atomic** (queries `listUserDevices`, checks `.length >= 1`, then calls `upsertDevice`) — vulnerable to concurrent first-registration race condition.
  - Line `66`: **Re-activates revoked devices automatically** (`if (existing && !existing.is_active) -> is_active: true`) without requiring replacement approval!
  - Line `109`: Allows any student to revoke their own bound device at will via `DELETE /devices/:deviceId`.
- **[authMiddleware.js](file:///D:/Downloads/Android%20apk%20file/backend/src/middleware/authMiddleware.js):**
  - Validates JWT signature, session existence, `is_revoked`, `expires_at`, `token_jti`, and `device.is_active` in DB.
  - **CRITICAL VULNERABILITY:** Never verifies `req.headers['x-device-id']` against `session.device_id` / `payload.did`! Stolen access tokens work from any device/script without even matching `X-Device-Id`.
- **[playbackService.js](file:///D:/Downloads/Android%20apk%20file/backend/src/services/playbackService.js) & [offlineDownloadService.js](file:///D:/Downloads/Android%20apk%20file/backend/src/services/offlineDownloadService.js):**
  - Correctly verify active device + board mapping + active subscription (`assertActiveSubscription`) + optional Play Integrity verdict before minting short-lived HMAC `streamToken` / `downloadToken` / 7-day `offlineLease` capped by subscription expiry.

### 2.4 Android Native Layer (`MainActivity.kt`, Plugins, Manifest & Vault)
- **[AndroidManifest.xml](file:///D:/Downloads/Android%20apk%20file/frontend/android/app/src/main/AndroidManifest.xml):**
  - Permissions: `INTERNET`, `ACCESS_NETWORK_STATE`, `DETECT_SCREEN_RECORDING` (API 35+). No `CAMERA`, `READ_SMS`, `READ_CALL_LOG`, or `READ_PHONE_STATE`.
  - Backup hardened: `android:allowBackup="false"`, `android:fullBackupContent="false"`, `android:usesCleartextTraffic="false"`.
- **[MainActivity.kt](file:///D:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/MainActivity.kt):**
  - Registers `Class10SecurityPlugin`, `Class10MediaPlayerPlugin`, `Class10OfflineDownloadPlugin`.
  - Enforces `FLAG_SECURE`, `ScreenCaptureProtectionManager`, `LmsNavigationPolicy`, blocks `target="_blank"`/`window.open` outside Razorpay 3DS checkout, disables SSL bypass and release WebView debugging (`BuildConfig.DEBUG`).
- **[Class10SecurityPlugin.kt](file:///D:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10SecurityPlugin.kt):**
  - Provides Keystore-backed `EncryptedSharedPreferences` (`class10_lms_secure_prefs`), mandatory `FLAG_SECURE`, screen recording event listeners, and Google Play Integrity (`IntegrityManagerFactory`).
  - **Missing:** Hardware-backed asymmetric device key generation (`EC` P-256 `KeyPairGenerator` in `AndroidKeyStore`, `StrongBox` when available, challenge-signing method) and face verification/camera plugin.
- **[OfflineCryptoEngine.kt](file:///D:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/OfflineCryptoEngine.kt), [AuthenticatedChunkedCipher.kt](file:///D:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/AuthenticatedChunkedCipher.kt), [OfflineVideoVault.kt](file:///D:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/OfflineVideoVault.kt), [EncryptedOfflineDataSource.kt](file:///D:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/EncryptedOfflineDataSource.kt):**
  - Production-grade chunked AES-256-GCM (64 KB plaintext + 16-byte tag, per-chunk IV `[8B salt | 4B chunkIndex]`, context-bound AAD `"c10v2|<lessonId>|<studentId>|<chunkIndex>"`), Keystore-wrapped DEK (`class10_lms_offline_video_master_v1`), `noBackupFilesDir/offline_lessons/`, `.nomedia`, +100 MB `StatFs` safety buffer, 7-day lease + clock rollback guard (`>10 min`).
  - Also builds with `minSdkVersion 24`, `targetSdkVersion 35`, `compileSdkVersion 36`, `androidx.security:security-crypto:1.1.0-alpha06`, `play:integrity:1.4.0`, `media3:1.5.1`.
  - **Gap for 1-device enforcement:** Local vault `openDecryptionCredentials()` checks lease expiry and clock watermark, but does **not** verify that the bound hardware device Keystore keypair matches an active local revocation generation / server revocation state synced when online, nor clear student DEKs if replacement revocation notification arrives.

### 2.5 Supabase Database Schema, RLS & Admin Portal
- **Existing Schema (`001_initial_schema.sql`..`011_video_import_jobs.sql`):**
  - `profiles`: `id` (`auth.users`), `full_name`, `email`, `phone`, `board`, `student_code`, `role`, `username` (`009`), `state` (`009`), `school`, `district`, `medium`, `account_status` (`006`). **Missing:** E.164 normalization, unique verified mobile constraint, `phone_verified`, `phone_verified_at`, `face_enrolled`, `face_enrolled_at`, `face_consent_at`, `security_onboarding_step`.
  - `subscription_plans` (`009`): Active ₹200 (`CLASS10_MONTHLY_200`, 30d), ₹500 (`CLASS10_HALFYEAR_500`, 180d), ₹799 (`CLASS10_ANNUAL_799`, 365d).
  - `subscriptions` & `payment_transactions` (`001`, `002`, `009`): Strictly RLS-protected (`subscriptions_select_own` SELECT only; `payment_transactions` & `has_active_subscription(UUID)` `SECURITY DEFINER`).
  - `user_devices` (`001`): Has `UNIQUE (user_id, device_id_hash)`, **but lacks** `UNIQUE (user_id) WHERE is_active = TRUE`, `public_key_spki`, `key_algorithm`, `attestation_level`, `keystore_backed`, `revoked_by`, `revocation_reason`.
  - `user_sessions` (`001`): **Lacks** `UNIQUE (user_id) WHERE is_revoked = FALSE`, `network_type`, `country_code`, `ip_change_count`, `device_challenge_verified_at`.
  - **Missing Tables:** `mobile_verification_otps` (or Supabase Phone Auth audit link), `device_challenges`, `device_replacement_requests`, `student_face_templates` (strictly backend/Edge-Function-only — zero client or Admin SELECT access to raw templates!), `face_verification_attempts` (status/score/failure reason only for admin visibility).
- **RLS Gap (`002_rls_policies.sql` & `006_admin_portal_cms.sql`):**
  - `profiles`, `subscriptions`, `user_devices`, `lesson_progress`, `mcq_attempts`, `student_video_downloads` only allow `SELECT` (`has_active_subscription` for premium notes/PYQs/formulas). There are **no Supabase RLS policies or Edge Functions/RPCs** yet for direct mobile inserts/updates (saving lesson progress, submitting MCQs, initiating Razorpay verification, registering cryptographic devices, or checking single active session directly via Supabase).
- **[Admin Portal](file:///D:/Downloads/Android%20apk%20file/admin-portal/src/pages/StudentsPage.jsx):**
  - Shows 360° student learning progress & allows status toggle (`active`/`suspended`), password reset, and direct notifications, **even though backend `getStudentDetail()` returns `devices`**, `StudentsPage.jsx` never displays bound devices, active sessions, replacement requests, suspicious IP/concurrent login flags, or face failure telemetry.

---

## 3. Feasibility & External Provider Assessment (Phases C & F)

### 3.1 Indian Telecom SIM Verification & OTP (Jio, Airtel, Vi, BSNL)
1. **Why Direct Android Telephony/SIM Reading Cannot Be Used:**
   - Android 10+ restricts privileged SIM/IMSI/ICCID APIs (`READ_PRIVILEGED_PHONE_STATE`) to carrier/system-signed apps.
   - `TelephonyManager.getLine1Number()` / `SubscriptionManager` routinely returns empty/null strings on Indian Jio/Airtel/Vi/BSNL prepaid & dual-SIM phones and can be edited/spoofed on some handsets.
   - Master Prompt Section 3 explicitly forbids requesting `READ_SMS`, `READ_CALL_LOG`, or `READ_PHONE_STATE` merely to obtain phone numbers.
2. **Carrier-Backed Silent Network Auth (SNA) / Number Verification in India:**
   - **Jio / Airtel / Vi:** Available only via commercial CPaaS/GSMA Open Gateway aggregators (e.g., Twilio Verify SNA, Vonage Network APIs, Tanla, Route Mobile, Bureau, Setu). Requires **mandatory TRAI DLT entity/header/template registration**, business KYC, commercial onboarding, and per-transaction fees (~₹0.25–₹1.50/check). Also fails whenever the student uses **Wi-Fi** or a hotspot rather than the SIM's direct cellular data connection.
   - **BSNL:** No unified public self-serve CAMARA/SNA API coverage across circles; OTP fallback is mandatory.
3. **Recommended Architecture (Zero Unapproved Purchases):**
   - Implement **E.164 normalization (`+91` default for 10-digit Indian `[6-9]\d{9}` inputs) + OTP verification workflow** via Supabase Edge Functions (`otp-send`, `otp-verify`, configurable `SMS_PROVIDER` adapter: `supabase_phone` / `twilio` / `msg91` / `local_test_sandbox` for dev & staging QA).
   - Explicitly record and disclose that **OTP proves control/possession of the E.164 mobile number at verification time, NOT physical SIM insertion in the phone**.

### 3.2 Face Authentication, Liveness & Anti-Spoofing (Phase F)
1. **Constraint Compliance:**
   - **Never** substitute `BiometricPrompt` (which only validates the phone OS owner, not the enrolled LMS student).
   - **Never** claim blink-only or single-frame comparison is production-grade liveness.
   - **Privacy-by-Design:** No raw face photos uploaded by default; encrypted embeddings restricted from Admin Portal & other students; explicit consent + self-delete/recovery policy.
2. **Two Validated Paths (User Decision Gate Before Phase G):**

| Option | Stack | Anti-Spoofing & Liveness Depth | Cost / Vendor Lock-In | Documented Limitations |
| :--- | :--- | :--- | :--- | :--- |
| **Option 1 (Default Local/On-Device ML Stack)** | Android **CameraX** + **Google ML Kit Face Detection** (face bounds, eye-open, Euler angles) + **MobileFaceNet TFLite** (encrypted 192/512-d L2 embedding) + **MiniFASNet (Silent-Face-Anti-Spoofing) TFLite** passive texture/moire detector + **randomized active multi-pose challenges** (blink + left/right yaw + smile/nod sequence) | Resists casual printed photos, static screenshots, wrong person, poor lighting, multi-face frames; checks `LENS_FACING_FRONT` physical camera metadata + Play Integrity root/tamper state | **$0 / Free** (bundled Apache-2.0 / MIT / Google ML Kit unbundled or bundled models; zero external image upload) | Monocular 2D front camera **without** IR/depth hardware is NOT ISO-30107-3 PAD Level 2 certified; determined attackers using high-FPS 4K OLED video replay or virtual-camera hooks on rooted devices remain residual risks. |
| **Option 2 (Commercial Certified PAD SDK)** | **HyperVerge / Signzy / FaceTec / AWS Rekognition Face Liveness** | ISO/IEC 30107-3 Level 1/2 certified 3D/challenge-response liveness & camera-injection defense | **Paid** (per-verification fees + commercial KYC/vendor key approval required; typically streams encrypted frames to vendor cloud) | Requires commercial contract, API billing, and policy review for cloud frame streaming. |

---

## 4. Architecture & Migration Plan (Phases B -> K)

> [!IMPORTANT]
> **Direct-Supabase Target Architecture (Preserving Offline Video & Razorpay Integrity):**  
> - **Mobile App (`frontend/` + Android):** Installs `@supabase/supabase-js` with custom Capacitor adapter storing Supabase Auth tokens exclusively inside Android Keystore `EncryptedSharedPreferences` (`Class10SecurityPlugin`). Reads student catalog/profile/progress/devices/subscriptions via **Supabase PostgREST + strict RLS**, and performs all security-sensitive mutations via **Supabase Edge Functions + PostgreSQL `SECURITY DEFINER` transactional RPCs** (no Node.js authentication server needed, and **zero** service-role key on device!).  
> - **Razorpay & Private Persistent-Disk MP4 Server (`backend/` or Edge Functions):** `backend/` continues serving private MP4 chunk streaming & Frenzine worker ingestion (Section 15: *"Do not change the current video storage architecture"*), updated to validate **Supabase JWT + active DB session + Keystore device binding** rather than running an independent auth server, while all **identity/OTP/device/session/recovery logic** lives canonically in **Supabase Edge Functions + PostgreSQL**.

### Phase-by-Phase Execution Plan

1. **PHASE B — Database & RLS Schema (`012_student_identity_and_anti_sharing.sql` + Rollback)**
   - Extend `profiles`: `phone_e164 TEXT UNIQUE` (partial unique index for verified E.164 numbers), `phone_verified BOOLEAN DEFAULT FALSE`, `phone_verified_at TIMESTAMPTZ`, `face_enrolled BOOLEAN DEFAULT FALSE`, `face_enrolled_at TIMESTAMPTZ`, `face_consent_at TIMESTAMPTZ`, `identity_status`.
   - Extend `user_devices`: `public_key_spki TEXT`, `key_algorithm TEXT`, `keystore_hardware_backed BOOLEAN`, `attestation_summary JSONB`, `revoked_by UUID`, `revocation_reason TEXT`, plus **partial unique index `uq_user_devices_single_active ON public.user_devices(user_id) WHERE is_active = TRUE`** enforcing `MAX_DEVICES_PER_STUDENT = 1` at the PostgreSQL layer!
   - Extend `user_sessions`: **partial unique index `uq_user_sessions_single_active ON public.user_sessions(user_id) WHERE is_revoked = FALSE`**, plus `network_type`, `country_code`, `ip_change_count`, `device_attestation_ok`, `session_nonce`.
   - New tables (strict RLS + `REVOKE ALL` where sensitive):
     - `mobile_verification_otps` (Edge-Function-only hashed OTP + E.164 + attempt counter + rate-limit lock + expiry).
     - `device_challenges` (short-lived random challenges for ECDSA P-256 signature verification, preventing replay!).
     - `device_replacement_requests` (student reason, old/new device metadata, OTP re-verification flag, admin reviewer, decision, timestamps).
     - `student_face_templates` (`user_id`, `device_id`, AES-256-GCM encrypted embedding ciphertext/binding metadata — `REVOKE ALL` from `anon`, `authenticated`, and Admin UI!).
     - `face_verification_attempts` (`user_id`, `device_id`, `attempt_type`, `outcome`, `confidence_score`, `liveness_passed`, `failure_reason`, `ip_address` — metadata only, zero photos!).
     - `student_network_logs` (public IP, network type `wifi`/`cellular`/`hotspot`, country, login timestamp, churn anomaly flags).
   - PostgreSQL `SECURITY DEFINER` Transactional Functions:
     - `rpc_bind_first_device_atomic(...)` (locks user row `FOR UPDATE`, binds first Keystore public key, rejects second device with `DEVICE_ALREADY_BOUND` without disturbing Device 1).
     - `rpc_activate_single_session_atomic(...)` (locks user row, rejects unauthorized device, revokes stale sessions ONLY on the *same* verified Keystore device or after approved replacement, logs `security_events`).
     - `rpc_approve_device_replacement(...)` / `rpc_revoke_device_admin(...)`.

2. **PHASE C — Mobile Number Normalization & OTP Verification (`Edge Functions` + UI)**
   - Add E.164 normalizer (`+91XXXXXXXXXX`) and provider-agnostic OTP Edge Functions (`otp-send`, `otp-verify`) with per-phone/per-user rate limits, 5-attempt lockout, 5-minute TTL, hashed OTP storage (`SHA-256` + salt), and explicit `"No SMS/SIM permission requested"` privacy notice.
   - Gate `SubscriptionPage`, `CheckoutPage`, and protected curriculum behind `phone_verified = TRUE` server-side (Edge Function + RLS `has_verified_identity(auth.uid())`).
   - Remove unverified phone editing from `ProfileSettingsPage.jsx`; phone changes require fresh OTP verification.

3. **PHASE D — Android Keystore Hardware-Backed Device Binding (`Kotlin` + `Edge Functions`)**
   - Upgrade `Class10SecurityPlugin.kt` (or dedicated `Class10DeviceIdentityPlugin`):
     - Generate non-exportable `EC` P-256 keypair inside `AndroidKeyStore` (`PURPOSE_SIGN`, `DIGEST_SHA256`, `setIsStrongBoxBacked(true)` when supported with TEE fallback) per student/install.
     - Request random 32-byte server challenge from `device-challenge` Edge Function; sign `SHA256withECDSA(challenge || userId || sessionNonce || timestamp)` natively in Android Keystore; submit public key SPKI + signature + Play Integrity token + device metadata to `device-bind` Edge Function.
     - Server verifies ECDSA P-256 signature with WebCrypto `SubtleCrypto`, executes `rpc_bind_first_device_atomic()`, binds single device, rejects second device without touching Device 1, and removes self-service `Revoke` button from `ProfileSettingsPage.jsx`.

4. **PHASE E — Single Active Session & Request Binding**
   - Enforce atomic single active session (`user_sessions`), heartbeat/refresh checks, bound `session_id` + `device_id` + Keystore signature checks on critical Edge Function/API calls, logout/revocation invalidation, and concurrent-login event auditing.
   - Update Android & React error states to show Device Mismatch, Existing-Device Warning, and Recovery screens cleanly instead of ambiguous errors.

5. **PHASE F & G — Face Enrollment, Liveness & Verification (`Pending Decision Gate`)**
   - Upon approval of Option 1 (on-device CameraX + ML Kit + MobileFaceNet + MiniFASNet + active challenge) vs Option 2 (paid certified PAD SDK), implement:
     - Camera permission flow + explicit biometric consent & retention/deletion policy UI.
     - Multi-sample enrollment, quality checks (lighting, single face, centering, sharpness), liveness + anti-spoofing evaluation, Keystore-encrypted template storage + verification audit logging, and fallback recovery path on failure.

6. **PHASE H — IP & Hotspot Monitoring + Admin Portal Recovery Workflow**
   - Capture public IP + country header (e.g., `CF-IPCountry` / `X-Forwarded-For` / `NetworkContext` connection type `wifi` vs `cellular`) into `student_network_logs`; flag impossible travel / rapid multi-city IP churn / high concurrent blocked attempts **without** auto-blocking mobile hotspot or college Wi-Fi switches.
   - Build Student Device Replacement Request & Recovery UI + Admin Portal tabs for Bound Devices, Active Sessions, Replacement Requests (Approve/Reject + mandatory reason + audit trail), Suspicious Logins, and Face Failure Metadata (zero biometric template/photo exposure).

7. **PHASE I — Offline Video Security Coupling**
   - Bind `OfflineVideoVault.kt` lease validation & DEK unwrapping check cleanly to the registered Android Keystore device identity & server revocation status; wipe student DEKs & encrypted lessons immediately upon remote device-revocation notice (`DEVICE_REVOKED`), while keeping 64 KB AES-256-GCM chunked Media3 playback and existing valid downloads unbroken.

8. **PHASE J & K — Comprehensive 20-Scenario Security Testing, Latency Benchmarks & Reporting**
   - Execute Vitest, Android JUnit, Playwright, and Supabase/PostgreSQL race/concurrency security tests covering all 20 attack scenarios in Section 13 and latency/rate-limit targets in Section 14, and produce all remaining 11 required reports (`MOBILE_NUMBER_VERIFICATION_REPORT.md` .. `FINAL_IMPLEMENTATION_SUMMARY.md`).

---

## 5. Questions & Approvals Needed Before Modifying Code (Phase B Onward)

Before I begin modifying SQL migrations, Edge Functions, Kotlin plugins, and React screens, please confirm:

1. **Architecture Scope (`backend/` vs Direct Supabase):**
   - Confirm migrating Student Authentication, Sessions, Devices, OTP, Face Verification, Recovery, and Profile/Course reads to **Supabase Auth + Edge Functions + PostgreSQL RPCs/RLS**, while updating (and NOT permanently relying on for auth) `backend/` solely if needed for Razorpay webhook & private-disk offline MP4 streaming compatibility.
2. **SMS OTP Provider & Carrier SIM Verification (Phase C):**
   - Do you approve building the **E.164 OTP flow** using Supabase/adapter architecture (with local/staging deterministic test mode + optional **MSG91 / Twilio / Supabase Phone Auth** env hooks) **without** purchasing paid GSMA Silent Network Auth (Jio/Airtel/Vi) right now, OR do you want pricing/integration steps for an Indian CPaaS carrier SNA provider first?
3. **Face Liveness Solution Choice (Phase F -> G):**
   - Choose **Option 1** (Free On-Device ML: `CameraX + ML Kit Face Detection + MobileFaceNet TFLite + MiniFASNet anti-spoofing + randomized active multi-pose challenges`, with transparent monocular 2D anti-spoofing limitations documented), **or** **Option 2** (Commercial ISO-30107-3 PAD SDK such as `HyperVerge`, `FaceTec`, or `AWS Rekognition Face Liveness`, requiring your external vendor account & approval).
4. **Target Database for Staging Migration Testing:**
   - Confirm testing migrations (`012_*`) strictly against **local PostgreSQL / `@electric-sql/pglite` / Supabase local or staging `class10-lms-staging` (`ycaouelfbmxxooaoytxt`) only when authorized** — never production `hxllgasepsxrpsonljct`.
