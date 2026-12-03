# Mobile Number Verification Report — Phase C

> **System:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)
> **Decision Basis:** User-approved Decision 1 (Direct Supabase Auth/Edge Functions/RPCs + retained Node.js backend) & Decision 2 (Standard E.164 OTP Provider Adapter, no paid carrier SIM/SNA checks, no SMS/Call Log/SIM permissions).

---

## 1. Security Objective & Honest Scope Boundary

1. **One Verified Mobile Number Per Student Account:** Each student mobile number is normalized strictly to E.164 (`+91[6-9][0-9]{9}` for India 10-digit numbers or `^\+[1-9][0-9]{7,14}$`), hashed/salted on OTP issuance, and allowed to be verified on **at most one active account** (`PHONE_ALREADY_IN_USE` conflict check + unique partial index `uq_profiles_verified_phone_e164` from Migration `012`).
2. **Honest Distinction — OTP Possession vs. Physical SIM Presence:**
   - Standard OTP verification confirms **possession/access to the mobile number at verification time**.
   - **It does NOT verify physical SIM card presence in the Android handset** (`simPresenceVerified: false`, `verificationBasis: 'otp_number_possession'`).
   - No paid Silent Network Authentication (SNA) or carrier SIM-swap APIs are enabled at this stage.
3. **Android Permission Minimization:**
   - Verified in [`AndroidManifest.xml`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/AndroidManifest.xml): only `INTERNET`, `ACCESS_NETWORK_STATE`, and `DETECT_SCREEN_RECORDING` are declared.
   - Zero `READ_SMS`, `RECEIVE_SMS`, `READ_CALL_LOG`, `READ_PHONE_STATE`, or `READ_PHONE_NUMBERS` permissions are requested. Students enter the 6-digit OTP manually on `/verify-otp`.

---

## 2. Architecture & Files Implemented

### A. E.164 Normalization & Masking
- [`backend/src/utils/phoneE164.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/utils/phoneE164.js) — `normalizePhoneToE164`, `isValidE164Phone`, `maskPhoneE164`.
- [`frontend/src/utils/phoneE164.js`](file:///d:/Downloads/Android%20apk%20file/frontend/src/utils/phoneE164.js) — `normalizePhoneToE164`, `tryNormalizePhoneToE164`, `maskPhoneE164`.
- Normalizes `9876543210`, `09876543210`, `91 98765-43210`, and `00...` international prefixes deterministically; rejects invalid Indian prefixes (e.g., `+911234567890`) and malformed lengths.

### B. Direct Supabase Mobile Client & Edge Functions
- [`frontend/src/services/supabaseClient.js`](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/supabaseClient.js) — Initializes `@supabase/supabase-js` using `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` **only** (never service-role keys), backed by Android Keystore EncryptedSharedPreferences via `nativeBridge` (`getSecureItem`/`setSecureItem`/`removeSecureItem`), plus `invokeSupabaseEdgeFunction`.
- [`supabase/functions/otp-send/index.ts`](file:///d:/Downloads/Android%20apk%20file/supabase/functions/otp-send/index.ts) — Edge Function for sending E.164 OTPs with 30s cooldown, 5 sends/15 min rate limit, SHA-256 salted OTP storage in `mobile_verification_otps`, and adapter dispatch.
- [`supabase/functions/otp-verify/index.ts`](file:///d:/Downloads/Android%20apk%20file/supabase/functions/otp-verify/index.ts) — Edge Function verifying 6-digit OTPs using constant-time hex comparison, tracking failed attempts (`max_attempts = 5`), checking uniqueness across verified accounts, updating `profiles`, and writing `security_events`.

### C. Node.js Backend Adapter, Routes & Enforcement Gate
- [`backend/src/services/mobileVerificationService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/mobileVerificationService.js) — Provider adapter supporting `local_test_sandbox` (dev/test only; blocked in `NODE_ENV=production` unless explicitly overridden), `msg91`, and `twilio` (fails explicitly with `503 OTP_PROVIDER_NOT_CONFIGURED` if credentials are missing rather than silently passing).
- [`backend/src/repositories/mobileSecurityStoreExtension.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/repositories/mobileSecurityStoreExtension.js) — Repository methods for OTP issuance/throttling (`getProfileByVerifiedPhoneE164`, `listRecentOtpsForUser`, `createMobileOtp`, `getLatestActiveOtp`, `updateMobileOtp`) across both `SupabaseDataStore` and `InMemoryDataStore`.
- [`backend/src/routes/auth.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/auth.routes.js):
  - `POST /api/v1/auth/otp/send` (`sendOtpSchema`)
  - `POST /api/v1/auth/otp/verify` (`verifyOtpSchema`)
  - `PATCH /api/v1/auth/me` blocks unverified phone changes with `403 PHONE_CHANGE_REQUIRES_OTP`.
- [`backend/src/services/authService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/authService.js) — Sets `phone_verified: false` on registration until OTP completes, exposes `phoneE164`, `phoneVerified`, `phoneVerifiedAt`, `phoneVerificationMethod`, `faceEnrolled` in DTOs, and fixes `resolvedEmail` resolution when profile row email lookup falls back during login.
- **Verification Gate (`ENFORCE_MOBILE_OTP_GATE=true`):**
  - [`backend/src/routes/subscriptions.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/subscriptions.routes.js) (`/select-plan`)
  - [`backend/src/routes/payments.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/payments.routes.js) (`/create-order`)
  - [`backend/src/services/playbackService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/playbackService.js) (`authorizePlayback`)
  - [`backend/src/services/offlineDownloadService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/offlineDownloadService.js) (`initiateDownload` / `_assertEntitledAccess`)
  - All block unverified students with `403 MOBILE_VERIFICATION_REQUIRED`.

### D. Student UI & Routing Integration
- [`frontend/src/pages/SignupPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/SignupPage.jsx) — Displays live formatted E.164 preview, notes manual OTP verification without SMS/SIM permissions, normalizes before calling `register()`, and auto-dispatches OTP to route into `/verify-otp`.
- [`frontend/src/pages/MobileVerificationPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/MobileVerificationPage.jsx) (`/verify-mobile`) — E.164 input, privacy guarantee notice, honest non-SIM disclosure, and OTP trigger.
- [`frontend/src/pages/OtpVerificationPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/OtpVerificationPage.jsx) (`/verify-otp`) — Masked number display, 6-digit OTP input (`autoComplete="one-time-code"`), 30s resend cooldown button, sandbox notice when `providerMode === 'local_test_sandbox'`, and profile refresh upon verification.
- [`frontend/src/pages/ProfileSettingsPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/ProfileSettingsPage.jsx) — Replaces free-text phone edits with OTP-verified badge and `"Change via OTP"` / `"Verify via OTP"` navigation to `/verify-mobile`.
- [`frontend/src/App.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/App.jsx) — Mounts `/verify-mobile` & `/verify-otp` and enforces `user?.phoneVerified === false` routing redirect in `resolveAuthenticatedHome`, `ProtectedRoute`, and `SubscriptionRequiredRoute` (while keeping `undefined` mocks in legacy tests intact).
- Environment templates updated: [`backend/.env.example`](file:///d:/Downloads/Android%20apk%20file/backend/.env.example), [`backend/.env.staging.example`](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example), [`frontend/.env.example`](file:///d:/Downloads/Android%20apk%20file/frontend/.env.example), [`frontend/.env.staging.example`](file:///d:/Downloads/Android%20apk%20file/frontend/.env.staging.example).

---

## 3. Anti-Abuse & Rate-Limit Controls Implemented

| Control | Value / Behavior | Enforcement Layer |
|---|---|---|
| Resend Cooldown | 30 seconds between sends (`429 OTP_COOLDOWN_ACTIVE`) | Edge Function + `MobileVerificationService` |
| Send Burst Limit | Max 5 sends per 15 minutes per user (`429 OTP_RATE_LIMITED`) | Edge Function + `MobileVerificationService` |
| Wrong-OTP Lockout | Max 5 attempts per challenge (`429 OTP_ATTEMPTS_EXCEEDED`) | Edge Function + `MobileVerificationService` |
| OTP Expiry | 5 minutes (300s) | Edge Function + `MobileVerificationService` |
| Hashing | SHA-256 over user-salted + E.164 phone + 6-digit code, verified via timing-safe comparison | `sha256Hex` + `timingSafeEqualHex` |
| Duplicate Account Hijack | Blocks verify & send with `409 PHONE_ALREADY_IN_USE` + DB unique index | `mobileVerificationService` + Migration `012` |
| Unverified Phone Edit | Blocks `PATCH /api/v1/auth/me` phone mutations (`403 PHONE_CHANGE_REQUIRES_OTP`) | `auth.routes.js` + UI `ProfileSettingsPage` |

---

## 4. Executed Test Results (Observed Runs)

### Backend (`cd backend && npx vitest run ...`)
- [`backend/tests/phase_c_mobile_otp.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_c_mobile_otp.test.js) — **4 / 4 passed**:
  1. E.164 normalization & malformed Indian/international rejection (`normalizePhoneToE164`, `isValidE164Phone`, `maskPhoneE164`).
  2. Gating unverified signup across `/subscriptions/select-plan`, `/payments/create-order`, `/playback/authorize`, `/lessons/:lessonId/download` (`403 MOBILE_VERIFICATION_REQUIRED`), then unlocking after `/auth/otp/send` + `/auth/otp/verify`.
  3. 30s resend cooldown (`429 OTP_COOLDOWN_ACTIVE`), 5 failed OTP attempts -> `429 OTP_ATTEMPTS_EXCEEDED`, `PATCH /me` block (`403 PHONE_CHANGE_REQUIRES_OTP`), duplicate verified number block (`409 PHONE_ALREADY_IN_USE`), and 5/15m send rate limit (`429 OTP_RATE_LIMITED`).
  4. Unconfigured `msg91` provider returns `503 OTP_PROVIDER_NOT_CONFIGURED`; login succeeds cleanly even when profile lookup fallback uses `resolvedEmail`.
- [`backend/tests/phase1.auth_devices.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase1.auth_devices.test.js) — **7 / 7 passed**.
- [`backend/tests/phase6_storage_and_playback_bridge.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase6_storage_and_playback_bridge.test.js) — **1 / 1 passed**.

### Frontend (`cd frontend && npx vitest run ...`)
- [`frontend/src/test/phase_c_otp_flow.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase_c_otp_flow.test.jsx) — **3 / 3 passed**:
  1. Signup form E.164 normalization preview, normalized `register({ phone: '+919876543210' })`, OTP screen (`Resend OTP in 30s` cooldown disabled, sandbox code display), verification, and unlock to `/subscription`.
  2. Authenticated unverified student navigation to `/subscription` redirects cleanly to `/verify-mobile`.
  3. `ProfileSettingsPage` displays `OTP Verified` and `"Change via OTP"` without free-text unverified phone edits.
- [`frontend/src/test/phase2_welcome_signup_plans.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase2_welcome_signup_plans.test.jsx) — **3 / 3 passed**.
- [`frontend/src/test/phase6_auth_lifecycle.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase6_auth_lifecycle.test.jsx) — **2 / 2 passed**.
- [`frontend/src/test/phase5_e2e_journey.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase5_e2e_journey.test.jsx) — **2 / 2 passed**.

### Note on Untested Production Targets
- Live SMS delivery (`msg91` / `twilio`) and live Supabase Deno Edge Function HTTP invocation against hosted Supabase were **not** executed against production credentials (sandbox mode only; production delivery remains pending explicit provider credentials and deployment approval).
