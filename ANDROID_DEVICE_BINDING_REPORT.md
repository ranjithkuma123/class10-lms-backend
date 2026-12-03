# Android Device Binding Report — Phase D

> **System:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)
> **Primary Security Invariant:** `ONE STUDENT = ONE REGISTERED ANDROID DEVICE` (`MAX_DEVICES_PER_STUDENT=1`), backed by Android Keystore ECDSA P-256 hardware keypairs, single-use server challenges, clone detection, and admin-controlled replacement.

---

## 1. Key Cryptographic Architecture

### A. Android Keystore Hardware Keypair (`Class10SecurityPlugin.kt`)
- Updated [`Class10SecurityPlugin.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10SecurityPlugin.kt):
  - Generates a non-exportable ECDSA P-256 (`secp256r1`) keypair under alias `class10_lms_device_identity_ecdsa_v1` in `"AndroidKeyStore"`.
  - Requests StrongBox backing when running Android 9+ (API >= 28) with `PackageManager.FEATURE_STRONGBOX_KEYSTORE`, falling back safely to TEE-backed AndroidKeyStore if StrongBox is unavailable.
  - Inspects `KeyInfo` (`securityLevel` on API >= 31, `isInsideSecureHardware` on API 24–30) and reports accurate `hardwareAttestationLevel`: `'strongbox'`, `'tee'`, or `'software_or_unknown'`, plus `keystoreBacked` boolean.
  - Exposes Capacitor `@PluginMethod` entrypoints:
    - `getOrCreateDeviceKeyPair` -> returns Base64 X.509 SPKI public key (`publicKeySpki`), SHA-256 hex `publicKeyFingerprint`, `keystoreBacked`, and `hardwareAttestationLevel`.
    - `signDeviceChallenge` -> signs UTF-8 server challenge payload with `SHA256withECDSA`, returning Base64 ASN.1 DER signature (`signatureFormat: "der"`).

### B. Web / Hybrid Capacitor Bridge (`nativeBridge.js` & `lmsApi.js`)
- [`nativeBridge.js`](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/nativeBridge.js):
  - `getOrCreateDeviceKeyPair()` and `signDeviceChallenge(payload)` invoke `Class10Security` on Android and fall back to browser WebCrypto ECDSA P-256 (`ieee-p1363`, `hardwareAttestationLevel: 'web_ephemeral'`) in browser/dev environments.
  - `getDeviceMetadata()` attaches `publicKeySpki`, `publicKeyFingerprint`, `keystoreBacked`, and `hardwareAttestationLevel` cleanly when available.
  - Canonical payload builder `buildDeviceBindPayloadString` binds `{challengeNonce, userId, deviceId, publicKeyFingerprint}` under `c10lms:bind:v1:...`.
- [`lmsApi.js`](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/lmsApi.js):
  - Added `requestDeviceChallenge()`, `bindVerifiedDevice()`, and `bindCurrentDevice()`, routing to Supabase Edge Functions when `APP_CONFIG.isDirectSupabaseEnabled` or `/api/v1/devices/*` otherwise.

### C. Supabase Edge Functions & Transactional Database Enforcement
- [`supabase/functions/_shared/security.ts`](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts) — Added WebCrypto HMAC-SHA256 `hmacSha256Hex`, `computeSpkiFingerprintHex`, `derEcdsaToP1363`, and `verifyDeviceEcdsaP256Signature` (verifying both Android ASN.1 DER and WebCrypto IEEE P1363 signatures).
- [`supabase/functions/device-challenge/index.ts`](file:///d:/Downloads/Android%20apk%20file/supabase/functions/device-challenge/index.ts) — Issues 256-bit single-use challenges into `device_challenges` with 2-minute expiry.
- [`supabase/functions/device-bind/index.ts`](file:///d:/Downloads/Android%20apk%20file/supabase/functions/device-bind/index.ts) — Atomically consumes challenge nonce, verifies ECDSA P-256 signature against reconstructed canonical payload, and invokes PostgreSQL `rpc_register_verified_device_atomic` from Migration `012`.

---

## 2. Vulnerabilities Remediated in Node.js Backend (`deviceService.js` & Routes)

| Vulnerability Found in Phase A | Fix Implemented in Phase D | Location |
|---|---|---|
| Revoked device could self-reactivate automatically on login/register (`is_active: true, revoked_at: null`) | Explicitly blocked; logs `REVOKED_DEVICE_REBIND_BLOCKED` and returns `403 DEVICE_REVOKED_REPLACEMENT_REQUIRED` | [`deviceService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceService.js) |
| Students could call `DELETE /api/v1/devices/:id` to self-revoke Device 1 and bypass 1-device cap repeatedly | Disabled student self-revocation; logs `STUDENT_SELF_REVOKE_ATTEMPT_BLOCKED` and returns `403 DEVICE_SELF_REVOKE_DISABLED` | [`devices.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/devices.routes.js) |
| Plain string `deviceId` spoofing / `ANDROID_ID` cloning | Verified `publicKeyFingerprint` against active hardware-bound device; mismatched key triggers `403 DEVICE_KEY_MISMATCH` + `DEVICE_KEY_MISMATCH_CLONE_SUSPECT` critical security event | [`deviceService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceService.js), [`deviceCrypto.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/utils/deviceCrypto.js) |
| Missing admin device revocation endpoint | Added `AdminOperationsService.revokeStudentDevice` + `POST /api/v1/admin/students/:id/devices/:deviceId/revoke` | [`adminOperationsService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/adminOperationsService.js), [`admin.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/admin.routes.js) |

---

## 3. Student UI Screens Implemented
- [`frontend/src/pages/DeviceRegistrationPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/DeviceRegistrationPage.jsx) (`/device-binding`) — Shows device model, StrongBox/TEE/Web attestation level, ECDSA fingerprint preview, and performs challenge-response binding.
- [`frontend/src/pages/DeviceMismatchPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/DeviceMismatchPage.jsx) (`/device-mismatch`) — Explains mismatch or revoked device state and directs to `/device-replacement`.
- [`frontend/src/pages/ExistingDeviceWarningPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/ExistingDeviceWarningPage.jsx) (`/existing-device-warning`) — Handles `DEVICE_LIMIT_REACHED`, shows authorized primary device, confirms legitimate session stays protected, and guides replacement workflow.
- [`frontend/src/pages/LoginPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/LoginPage.jsx) — Routes cleanly to `/verify-mobile`, `/existing-device-warning`, or `/device-mismatch` based on backend error codes.
- [`frontend/src/pages/ProfileSettingsPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/ProfileSettingsPage.jsx) — Removed student `Revoke` button; shows `Max 1 Device`, hardware Keystore badge (`Keystore Hardware Locked`), and `Request Change` button.

---

## 4. Executed Test Results (Observed Runs)

### Backend (`cd backend && npx vitest run ...`) — **13 / 13 passed**
- [`backend/tests/phase_d_device_binding.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_d_device_binding.test.js) — **2 / 2 passed**:
  1. Verifies server challenge issuance, ASN.1 DER (Android) & IEEE P1363 (WebCrypto) ECDSA P-256 verification, rejects invalid signature (`401 INVALID_DEVICE_SIGNATURE`), blocks challenge replay (`400 CHALLENGE_ALREADY_USED`), and detects `ANDROID_ID` cloning (`403 DEVICE_KEY_MISMATCH` + `DEVICE_KEY_MISMATCH_CLONE_SUSPECT`).
  2. Verifies Device 2 login fails with `403 DEVICE_LIMIT_REACHED` (`replacementRequired: true`, `boundDeviceName`) **without disrupting Device 1's active token**, confirms student self-revoke returns `403 DEVICE_SELF_REVOKE_DISABLED`, confirms admin revocation revokes Device 1 token immediately, confirms revoked Device 1 cannot self-reactivate (`403 DEVICE_REVOKED_REPLACEMENT_REQUIRED`), and allows new Device 2 after admin revocation.
- [`backend/tests/phase_c_mobile_otp.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_c_mobile_otp.test.js) — **4 / 4 passed**.
- [`backend/tests/phase1.auth_devices.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase1.auth_devices.test.js) — **7 / 7 passed** (updated `DELETE /devices/:id` test case to match disabled student self-revoke + admin revocation policy).

### Frontend (`cd frontend && npx vitest run ...`) — **13 / 13 passed**
- [`frontend/src/test/phase_d_device_binding.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase_d_device_binding.test.jsx) — **3 / 3 passed**:
  1. `/device-binding` displays TEE hardware keystore status, invokes `bindCurrentDevice`, and unlocks `/subscription`.
  2. Login `DEVICE_LIMIT_REACHED` routes to `ExistingDeviceWarningPage` displaying `Authorized Device: Pixel 7`.
  3. `ProfileSettingsPage` hides any student `Revoke` button and renders `Keystore Hardware Locked` + `Request Change`.
- [`frontend/src/test/phase_c_otp_flow.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase_c_otp_flow.test.jsx) — **3 / 3 passed**.
- [`frontend/src/test/phase2_welcome_signup_plans.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase2_welcome_signup_plans.test.jsx) — **3 / 3 passed**.
- [`frontend/src/test/phase6_auth_lifecycle.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase6_auth_lifecycle.test.jsx) — **2 / 2 passed**.
- [`frontend/src/test/phase5_e2e_journey.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase5_e2e_journey.test.jsx) — **2 / 2 passed**.

### Honest Coverage Boundary
- Native Kotlin [`Class10SecurityPlugin.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10SecurityPlugin.kt) edits were verified statically alongside ASN.1 DER verification tests on Node.js, **not yet compiled via Gradle APK build or executed on physical Android hardware** in Phase D (`C:` had `316 MB` free during this phase; Gradle compilation will be verified after remaining Kotlin plugins in Phases F–I).
