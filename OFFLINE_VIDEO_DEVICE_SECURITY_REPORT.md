# Offline Video Vault & Device Security Report — Phase I

> **System:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)
> **Preserved Architecture:** Existing AES-256-GCM 64 KB chunked authenticated Media3 offline vault (`OfflineCryptoEngine.kt`, `AuthenticatedChunkedCipher.kt`, `OfflineVideoVault.kt`) inside `context.noBackupFilesDir/offline_lessons/`.

---

## 1. Security Coupling Applied Without Breaking Existing Offline Playback

| Security Control | Implementation Details | Target File |
|---|---|---|
| Hardware Key Fingerprint Embedded in Server Offline Lease | `signOfflineLease()` now signs `dkf` (`device.public_key_fingerprint`) into HMAC-SHA256 lease token payload (`typ: 'offline_lease'`). | [`backend/src/services/offlineDownloadService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/offlineDownloadService.js) |
| Mobile OTP & Active Device Gate on Lease Refresh | `refreshOfflineLease()` requires verified phone when `ENFORCE_MOBILE_OTP_GATE=true` and active registered device (`DEVICE_NOT_REGISTERED` / `DEVICE_REVOKED`). | [`backend/src/services/offlineDownloadService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/offlineDownloadService.js) |
| Android Keystore Fingerprint Verification at DEK Unwrap | `OfflineVideoVault.saveStudentOfflineLease()` captures ECDSA alias `class10_lms_device_identity_ecdsa_v1` SHA-256 fingerprint; `checkOfflineLeaseValid()` rejects cloned/foreign Keystore identities; `openDecryptionCredentials()` enforces `checkOfflineLeaseValid()` immediately BEFORE unwrapping the AES DEK via `AndroidKeystoreKeyWrapper.unwrapDek()`. | [`OfflineVideoVault.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/OfflineVideoVault.kt) |
| Immediate Vault Wipe on Online Revocation Detection | `frontend/src/services/offlineDownloadService.js` wipes local encrypted downloads & expires local lease on `401/403` `DEVICE_REVOKED`, `DEVICE_NOT_REGISTERED`, `DEVICE_SESSION_MISMATCH`, `DEVICE_KEY_MISMATCH`, `SESSION_REVOKED`, or `ACCOUNT_DISABLED`, while leaving legitimate offline downloads untouched during genuine network outages (`status: 0` / `NETWORK_OFFLINE`). | [`frontend/src/services/offlineDownloadService.js`](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/offlineDownloadService.js) |

---

## 2. Offline Threat Scenarios Mitigated

1. **Copying Encrypted Vault + Preferences to a Second Device:** Even if an attacker extracts `noBackupFilesDir/offline_lessons/` and `EncryptedSharedPreferences`, the AES MasterKey (`AndroidKeyStore`) cannot move off the source chip AND the stored `boundKeyFingerprint` fails comparison against the target device's Keystore ECDSA alias (`openDecryptionCredentials()` throws `SecurityException`).
2. **Revoked or Replaced Old Handset Re-Connecting Online:** When Admin revokes Device 1 or approves replacement to Device 2, the next `/api/v1/downloads/lease/refresh` or `/api/v1/auth/me` call returns `401`, wiping Device 1's local encrypted downloads and Keystore lease immediately.
3. **Airplane Mode / Offline Commute Compatibility:** Because hardware Keystore fingerprint, lease timestamp, and clock-rollback detection (`> 10 min` backward shift) evaluate strictly offline without requiring internet, legitimate students keep watching previously downloaded encrypted lessons smoothly offline until their 7-day lease or subscription expires.

---

## 3. Executed Test Results (Observed Runs)

- **Backend Vault & Replacement Tests (`phase_hi_recovery_and_vault.test.js` & `phase6_storage_and_playback_bridge.test.js`):** **PASSED** — verified signed `dkf` fingerprint inside `offlineLease.token`, immediate `401` rejection on revoked device lease refresh, and intact `> 100 MB` streaming MP4 upload + SHA-256 + offline manifest flow.
- **Frontend Vault Coupling Tests (`phase_hi_recovery_and_vault.test.jsx` & `phase5_e2e_journey.test.jsx`):** **PASSED** — verified `401 DEVICE_REVOKED` triggers `clearDownloadsOnLogout` + `expireLocalOfflineLease`, whereas `NETWORK_OFFLINE` preserves offline playback cleanly.
- **Note on Android On-Device Vault Execution:** Native Kotlin changes in [`OfflineVideoVault.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/OfflineVideoVault.kt) were reviewed statically against `AndroidKeyStore` APIs; Gradle Android build/instrumentation execution stays covered in the final Phase J/K verification summary.
