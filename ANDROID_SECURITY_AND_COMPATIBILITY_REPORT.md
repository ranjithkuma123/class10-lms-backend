# Android Security, Native Media3 & Compatibility Report

**Audit Date:** 2026-11-30  
**Component Scope:** All 12 Kotlin source files under `frontend/android/app/src/main/java/in/class10lms/ssc/`, `AndroidManifest.xml`, `res/xml/network_security_config.xml`, `res/xml/file_paths.xml`, `proguard-rules.pro`, `build.gradle`, `app/build.gradle`, `app/capacitor.build.gradle`, and 6 JVM test files.  
**Domain Score:** **60 / 100**  
**Domain Status:** **CONDITIONAL FAIL (1 P0 Lease Bypass + 5 P2 Native/Build Defects; Physical Device Testing Blocked)**

---

## 1. Security Architecture Verification Matrix

| Expected Security Control | Actual Implementation Inspected | Verification Status | Evidence & Notes |
|---|---|---|---|
| **AES-256-GCM Authenticated Encryption** | `AuthenticatedChunkedCipher.kt` | **PASS** | Uses `AES/GCM/NoPadding`, 12-byte random IV + 16-byte GCM auth tag per chunk, deterministic chunk index + lesson/student AAD binding. |
| **64 KB Encrypted Chunks** | `AuthenticatedChunkedCipher.kt` (`CHUNK_SIZE = 65536`) | **PASS** | Physical chunk size = `12 (IV) + plaintextLen + 16 (GCM tag)`. Legacy CTR reader kept for fallback. |
| **Android Keystore-Protected DEKs** | `OfflineCryptoEngine.kt` | **PASS** | Hardware-backed Android Keystore master key (`AES/GCM/NoPadding`, 256-bit) wraps per-lesson random 256-bit DEKs stored encrypted. |
| **App-Private `noBackupFilesDir/offline_lessons/`** | `OfflineVideoVault.kt` | **PASS** | Stores `.enc` vault files inside `context.noBackupFilesDir/offline_lessons/`; creates `.nomedia`; invisible to Gallery & standard File Managers on non-rooted Android. |
| **Encrypted Metadata** | `OfflineVideoVault.kt` | **PASS** | Uses `EncryptedSharedPreferences` (`MasterKey` AES256_SIV / AES256_GCM). Note deprecated alpha library (`BUG-022`). |
| **Server-Signed 7-Day Offline Lease (Capped by Subscription)** | `OfflineVideoVault.kt:222-281`, `LmsMedia3PlayerActivity.kt` | **CRITICAL FAIL (`BUG-011`)** | **Vault NEVER verifies `leaseToken` cryptographic signature/payload; trusts raw JS-supplied `leaseExpiresAtEpochMs`, FAILS OPEN (`valid = true`) when `0L`, and `LmsMedia3PlayerActivity` only checks lease in `onCreate()`, not `onResume()`.** |
| **Clock Rollback Protection** | `OfflineVideoVault.kt` | **PASS (with caveat)** | Compares `SystemClock.elapsedRealtime()` monotonic delta against wall-clock `System.currentTimeMillis()` and detects backward jumps > tolerance. Note: full device reboot resets `elapsedRealtime()`, mitigated partially by persisting max observed UTC timestamp. |
| **Media3 In-Memory Decrypting DataSource** | `EncryptedOfflineDataSource.kt` | **PASS (Perf Issue `BUG-021`)** | Decrypts 64 KB GCM chunks strictly in memory into Media3 ExoPlayer buffers; never writes plaintext MP4 to disk. Missing single-chunk cache causes 4x–8x redundant decrypts (`BUG-021`). |
| **External Player Prevention (VLC / MX Player)** | `OfflineVideoVault.kt`, `AndroidManifest.xml`, `file_paths.xml` | **PASS** | No `ACTION_VIEW` intents emitted; `FileProvider` does not expose `noBackupFilesDir/offline_lessons/`; raw `.enc` bytes are unplayable ciphertext even if copied via ADB root. |
| **Android Backup Disabled** | `AndroidManifest.xml:33-34` | **PARTIAL FAIL (`BUG-022`)** | Sets `android:allowBackup="false"` and `android:fullBackupContent="false"`, but **omits `android:dataExtractionRules`** required on Android 12+ (API 31+) to block device-to-device (D2D) transfers. |
| **Screenshot & Screen-Recording Protection** | `MainActivity.kt`, `LmsMedia3PlayerActivity.kt`, `ScreenCaptureProtectionManager.kt` | **PASS (Honest Limitations Noted)** | Enforces `WindowManager.LayoutParams.FLAG_SECURE`, Android 14 `ScreenCaptureCallback`, Android 15 `addScreenRecordingCallback`, `DisplayManager` virtual/presentation display detection, and pauses Media3 + shows warning overlay. |

> **Honest Security Boundary Statement:** As required by real-world mobile security engineering, **NO Android application can completely prevent piracy on rooted/Magisk-hooked devices (Frida/Xposed memory dumping or `FLAG_SECURE` bypass modules) or external physical camera recording of the screen**. The forensic dynamic student watermark (`DynamicWatermark` + native overlay) serves as a deterrence/traceability layer, not an absolute hardware DRM guarantee.

---

## 2. Detailed Android Defects

### `BUG-011` [P0 — Critical] Android Offline Lease Fails Open & Trusts Unverified Client Expiry
- **Location:** `frontend/android/app/src/main/java/in/class10lms/ssc/OfflineVideoVault.kt:222-281`, `LmsMedia3PlayerActivity.kt`, `frontend/src/services/offlineDownloadService.js:735-742`
- **Evidence:**
  1. `OfflineVideoVault.kt` stores `leaseToken` as an opaque string alongside `leaseExpiresAtEpochMs` passed from WebView JS. It never cryptographically verifies the server signature of `leaseToken` (e.g., Ed25519/RSA public key pinned in native code) or extracts `exp`, `studentId`, `lessonId`, `deviceId` from the verified payload.
  2. When `effectiveExp == 0L`, `validateOfflineLease()` returns `valid = true` (fail-open).
  3. `LmsMedia3PlayerActivity` checks lease validity only during `onCreate()`; a student can pause playback, leave the activity alive in background past lease expiry or clock rollback, and resume via `onResume()` without re-validation.
- **Impact:** Offline subscription enforcement can be bypassed via trivial metadata/JS tampering, or accidentally bypassed whenever lease expiry fails to persist (`0L`).
- **Remediation:**
  1. Switch server offline lease tokens to **asymmetric Ed25519 (or ES256/RS256) signed JWTs** so Android can embed the **public verification key** natively (never embedding an HMAC secret in the APK!).
  2. Verify signature + `sub === studentId` + `lessonId` + `deviceId` + `exp` inside `OfflineVideoVault.kt`.
  3. **Fail closed** whenever `leaseToken` is missing/invalid or `effectiveExp <= 0L`.
  4. Re-validate lease and clock rollback in `LmsMedia3PlayerActivity.onResume()` and periodically during playback.

### `BUG-019` [P2 — Medium] Downloads Executed on Activity-Scoped Executor Instead of WorkManager / Foreground Service
- **Location:** `frontend/android/app/src/main/java/in/class10lms/ssc/Class10OfflineDownloadPlugin.kt:55, 63-74`
- **Evidence:** Downloads run on a plugin-owned `ExecutorService` tied to the Capacitor Activity lifecycle; `handleOnDestroy()` cancels all active downloads.
- **Impact:** Switching apps, receiving a phone call, or OS background memory reclamation on low-RAM Android devices (2–4 GB) aborts multi-hundred-MB lesson downloads. While chunk-boundary resume exists, UX reliability suffers severely on Indian mobile networks.
- **Remediation:** Migrate download execution to **AndroidX WorkManager** (`CoroutineWorker`) with `ForegroundInfo` (`FOREGROUND_SERVICE_TYPE_DATA_SYNC`, declared in Manifest with Play Policy justification) and persistent notification progress.

### `BUG-021` [P2 — Medium] Redundant AES-256-GCM Chunk Decryptions in `EncryptedOfflineDataSource.kt`
- **Location:** `frontend/android/app/src/main/java/in/class10lms/ssc/EncryptedOfflineDataSource.kt:136-162`
- **Evidence:** Each `read(buffer, offset, length)` call from Media3 ExoPlayer (typically 8 KB–16 KB reads) locates the enclosing 64 KB encrypted chunk, reads it from disk, and runs a full AES-256-GCM decryption without caching the decrypted 64 KB chunk in memory for the next sequential `read()`.
- **Impact:** Every 64 KB chunk is read and GCM-decrypted **4× to 8× redundantly**, increasing CPU usage, heat, and battery drain during 1-hour lectures on budget Class 10 student phones.
- **Remediation:** Keep a single 64 KB `cachedChunkIndex` + `cachedPlaintextChunk` buffer inside `EncryptedOfflineDataSource` (cleared in `close()`), reducing decryptions by up to 87%.

### `BUG-022` [P2 — Medium] Missing `dataExtractionRules` (API 31+) & Deprecated Alpha `security-crypto`
- **Location:** `frontend/android/app/src/main/AndroidManifest.xml:33-34`, `frontend/android/app/build.gradle`
- **Evidence:**
  - `android:allowBackup="false"` does not prevent Android 12+ (API 31+) D2D transfers unless `android:dataExtractionRules="@xml/data_extraction_rules"` explicitly excludes `sharedpref`, `database`, `root`, and `file` domains.
  - `androidx.security:security-crypto:1.1.0-alpha06` is deprecated by Jetpack and known for Keystore `AEADBadTagException` crashes on certain OEM devices (Xiaomi/Realme/Samsung) after backup/restore or OEM updates.
- **Remediation:** Add `res/xml/data_extraction_rules.xml` excluding all offline vault files and encrypted prefs; migrate from `security-crypto` alpha to direct Android Keystore + Tink AEAD (`com.google.crypto.tink:tink-android`) or DataStore encrypted via Keystore.

### `BUG-023` [P2 — Medium] Java 17 vs Java 21 Conflict & Silent Unsigned Release APK
- **Location:** `frontend/android/app/build.gradle`, `frontend/android/app/capacitor.build.gradle`
- **Evidence:**
  - `app/build.gradle` configures `JavaVersion.VERSION_17`, while `capacitor.build.gradle` specifies `JavaVersion.VERSION_21`—causing compilation or toolchain warnings/failures depending on JDK/Gradle version.
  - `app/build.gradle` silently skips `signingConfig` if `keystore.properties` is absent, allowing CI to emit an unsigned release APK without failing the build.
- **Remediation:** Align Java source/target compatibility consistently (Java 17 or 21 across both files) and fail release Gradle tasks explicitly when release signing credentials are missing.

### `BUG-024` [P2 — Medium] Download Error Progress Mismatch, Storage Pre-Check Drift & Unpinned HTTPS Hosts
- **Location:** `Class10OfflineDownloadPlugin.kt:90, 501-518`, `LmsMedia3PlayerActivity.kt:308`, `LmsNavigationPolicy.kt:216`
- **Evidence:**
  1. On download error (`lines 501-518`), `bytesDownloaded` reports raw physical ciphertext file length instead of plaintext bytes, causing progress jumps/mismatch on resume.
  2. Free-space pre-check compares plaintext size without accounting for AES-GCM overhead (`+28 bytes` per 64 KB chunk + temp buffer headroom).
  3. Both `Class10OfflineDownloadPlugin.kt:90` and `LmsMedia3PlayerActivity.kt:308` accept *any* `https://` URL rather than pinning allowed hosts to the configured LMS API host.
  4. `LmsNavigationPolicy.kt:216` permits `isLocalhost` without guarding with `BuildConfig.DEBUG`.
- **Remediation:** Convert physical ciphertext bytes to plaintext byte count on error reporting; add 5% + GCM overhead margin to storage check; enforce host allowlisting to the LMS API origin; gate `isLocalhost` behind `BuildConfig.DEBUG`.

---

## 3. Google Play Policy & Compatibility Checklist

- **Permissions (`AndroidManifest.xml`):** Requests minimal permissions (`INTERNET`, `ACCESS_NETWORK_STATE`). Does **NOT** request prohibited broad storage permissions (`READ_EXTERNAL_STORAGE`, `READ_MEDIA_VIDEO`, `MANAGE_EXTERNAL_STORAGE`) — **COMPLIANT** with Play Policy.
- **Network Security (`network_security_config.xml`):** Cleartext traffic disabled globally; loopback cleartext permitted only for debug/local hosts. Verify production release strips all cleartext domains.
- **ProGuard/R8 (`proguard-rules.pro`):** Keep rules present for Capacitor plugins and Media3; **NOT VERIFIED** via actual `assembleRelease` execution in this container.
- **Physical Device & Android 10–15 Matrix:** **NOT EXECUTED** (no ADB/emulator in container). Must be verified on physical hardware before Play Store or direct APK distribution.
