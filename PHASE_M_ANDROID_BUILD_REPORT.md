# PHASE M — ANDROID BUILD REPORT (USING `D:` DRIVE)

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Scope:** Execute Android Gradle unit tests (`testDebugUnitTest`) and assemble a fresh debug APK (`assembleDebug`) using `D:` drive for Gradle cache without deleting files on `C:` or modifying staging/production infrastructure.  
**Safety Confirmation:** Zero changes to Supabase or Render, zero migrations executed, zero SMS dispatches, zero production config changes, zero files deleted to free disk space, and zero APK publication/distribution performed.

---

## 1. Gradle Cache Relocation & Disk Space Measurements

- **Relocated Gradle Home (`GRADLE_USER_HOME`):** `D:\Downloads\Android apk file\.gradle-home`
  - Redirected alongside `ANDROID_USER_HOME = D:\Downloads\Android apk file\.android-home`, `TEMP = D:\Docker\tmp`, `TMP = D:\Docker\tmp`, and `'-Djava.io.tmpdir=D:\Docker\tmp'`.
  - Verified Gradle populated `D:\Downloads\Android apk file\.gradle-home` directly (cache size grew from `864.61 MB` to **`1,094.97 MB`**, downloading and caching `androidx.camera` and `com.google.mlkit` binaries on `D:`).
  - Existing `C:\Users\USER1\.gradle\caches` was **left intact** and never modified or deleted.

### Drive Free Space Before vs After

| Measurement Point | `C:` Free Space | `D:` Free Space | Notes |
|---|---:|---:|---|
| **Phase M Start (Pre-Check)** | **`136.27 MB`** (`0.13 GB`) | **`15,366.20 MB`** (`15.01 GB`) | Before Gradle commands |
| **Before `testDebugUnitTest`** | `108.21 MB` (`0.11 GB`) | `15,365.68 MB` (`15.01 GB`) | `GRADLE_USER_HOME` on `D:` |
| **After `testDebugUnitTest`** | `135.10 MB` (`0.13 GB`) | `15,260.29 MB` (`14.90 GB`) | `~105.4 MB` written to `D:` |
| **After `assembleDebug`** | `129.98 MB` (`0.13 GB`) | `15,014.42 MB` (`14.66 GB`) | `~245.9 MB` additional for DEX/APK |
| **Post-Verification Final Check** | **`126.12 MB`** (`0.12 GB`) | **`15,014.42 MB`** (`14.66 GB`) | Total `D:` delta: **`351.78 MB`**; zero `C:` exhaustion |

---

## 2. Verified Android Toolchain

| Component | Observed Configuration | Source / Verification |
|---|---|---|
| **Java 17** | `openjdk version "17.0.18" 2026-01-20 LTS` (`C:\Program Files\Microsoft\jdk-17.0.18.8-hotspot`) | Confirmed in `java -version` and `gradlew --version` (`Launcher JVM: 17.0.18`) |
| **Gradle Wrapper** | **`8.11.1`** (`gradle-8.11.1-bin.zip`, Groovy `3.0.22`) | [gradle-wrapper.properties](file:///d:/Downloads/Android%20apk%20file/frontend/android/gradle/wrapper/gradle-wrapper.properties) & `.\gradlew.bat --version` |
| **Android SDK** | `C:\Users\USER1\AppData\Local\Android\Sdk` (Platforms: `android-36`, `android-36.1`; Build-Tools: `34.0.0`, `35.0.0`, `36.0.0`, `36.1.0`) | `compileSdkVersion = 36`, `targetSdkVersion = 35`, `minSdkVersion = 24`, `buildToolsVersion "35.0.0"` ([variables.gradle](file:///d:/Downloads/Android%20apk%20file/frontend/android/variables.gradle)) |
| **Android Gradle Plugin** | **`8.7.2`** (`com.android.tools.build:gradle:8.7.2`) | [build.gradle](file:///d:/Downloads/Android%20apk%20file/frontend/android/build.gradle#L11) |
| **Kotlin** | **`2.0.21`** (`org.jetbrains.kotlin:kotlin-gradle-plugin:2.0.21`) | [build.gradle](file:///d:/Downloads/Android%20apk%20file/frontend/android/build.gradle#L4) |
| **CameraX & ML Kit** | `androidx.camera:camera-{core,camera2,lifecycle,view}:1.5.0-rc01`, `com.google.mlkit:face-detection:16.1.7` | [app/build.gradle](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build.gradle#L99-L103); resolved & cached in `D:\Downloads\Android apk file\.gradle-home\caches\modules-2\files-2.1` |

---

## 3. Unit Test Results (`.\gradlew.bat testDebugUnitTest`)

- **Directory:** `D:\Downloads\Android apk file\frontend\android`
- **Result:** **`BUILD SUCCESSFUL` in `3m 4s`** (`Exit=0`; `144 actionable tasks: 14 executed, 130 up-to-date`)
- **Totals (XML Reports in `app/build/test-results/testDebugUnitTest/`):** **`35 / 35` passed, `0` failures, `0` errors, `0` skipped**

| Test Class | Tests | Failures | Errors | Skipped | Duration |
|---|---:|---:|---:|---:|---:|
| `com.getcapacitor.myapp.ExampleUnitTest` | `1` | `0` | `0` | `0` | `0.000s` |
| `in.class10lms.ssc.AuthenticatedChunkedCipherTest` | `5` | `0` | `0` | `0` | `4.003s` |
| `in.class10lms.ssc.FaceAntiSpoofEngineTest` | `3` | `0` | `0` | `0` | `0.010s` |
| `in.class10lms.ssc.LmsNavigationPolicyTest` | `7` | `0` | `0` | `0` | `0.058s` |
| `in.class10lms.ssc.OfflineCryptoEngineTest` | `4` | `0` | `0` | `0` | `0.407s` |
| `in.class10lms.ssc.OfflineIntegrationAndSecurityTest` | `7` | `0` | `0` | `0` | `1.208s` |
| `in.class10lms.ssc.ScreenCaptureProtectionManagerTest` | `8` | `0` | `0` | `0` | `0.012s` |
| **Total** | **`35`** | **`0`** | **`0`** | **`0`** | **`5.698s`** *(test execution)* |

---

## 4. APK Build & Verification Result (`.\gradlew.bat assembleDebug`)

- **Build Result:** **`BUILD SUCCESSFUL` in `3m 38s`** (`Exit=0`; `260 actionable tasks: 10 executed, 250 up-to-date`)
- **Exact APK Path:** [app-debug.apk](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/app-debug.apk) (`D:\Downloads\Android apk file\frontend\android\app\build\outputs\apk\debug\app-debug.apk`)
- **APK Size:** **`49,167,853` bytes (`46.89 MB`)** *(includes bundled ML Kit Face Detection multi-ABI native `.so` binaries across `arm64-v8a`, `armeabi-v7a`, `x86`, and `x86_64` alongside CameraX & Media3)*
- **Timestamp (`LastWriteTime`):** **`12/02/2026 19:55:13`**
- **SHA-256:** `6e0bd8d2f80dc8570511ab58efa1f66b7bfa2c8674df022c9c26fafddadd54aa`
- **Manifest Metadata ([output-metadata.json](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/output-metadata.json)):** `applicationId = in.class10lms.ssc`, `variantName = debug`, `versionCode = 1`, `versionName = 1.0.0`, `minSdkVersionForDexing = 24`.
- **Signature Verification (`apksigner verify --verbose`):** **`Verifies`** (APK Signature Scheme v2: `true`, signers: `1`, debug keystore at `D:\Downloads\Android apk file\.android-home\debug.keystore`).

### Verified APK Contents
- **ZIP Entries:** `808` entries, including `11` DEX files (`classes.dex` – `classes11.dex`).
- **Latest Phase L Web Bundle:** Confirmed `assets/public/assets/index-BPrfFQgf.js` (`519,635` bytes), `vendor-Kfsk-8l4.js` (`163,809` bytes), and `icons-BNed_r6m.js` (`42,751` bytes) embedded inside APK.
- **Native Libraries Sample:** `lib/arm64-v8a/libface_detector_v2_jni.so` (`8,520,960` bytes), `lib/armeabi-v7a/libface_detector_v2_jni.so` (`5,388,224` bytes), `lib/x86/libface_detector_v2_jni.so` (`9,658,172` bytes), `lib/x86_64/libface_detector_v2_jni.so` (`9,685,400` bytes), plus CameraX image/surface JNI libs.
- **Latest Phase L Kotlin Symbols Compiled in APK DEX:** Confirmed presence of `Class10FaceAuthPlugin`, `Class10SecurityPlugin`, `FaceAntiSpoofEngine`, `OfflineVideoVault`, `student_face_template_` (Phase L per-user biometric namespace/AAD update), and `checkOfflineLeaseValid` inside `classes*.dex`.

---

## 5. Any Remaining Errors / Notes

- **Remaining Build Errors:** **None.** Both `:app:testDebugUnitTest` and `:app:assembleDebug` completed with exit code `0`.
- **Diagnostic Issues Resolved During Execution:**
  1. Initial shell probe (`ANDROID_PREFS_ROOT` + `ANDROID_USER_HOME` both set) caused AGP `AndroidLocationsBuildService.AndroidDirectoryCreator` to fail; resolved cleanly by unsetting `ANDROID_PREFS_ROOT` and using `ANDROID_USER_HOME` alone.
  2. Initial unquoted `-Djava.io.tmpdir=...` was split by PowerShell on `.` as a project selector; resolved cleanly using single-quoted `'-D...'` arguments.
- **Pending Non-Build Items (Out of Phase M Scope):**
  - `C:` drive free space remains low (`126.12 MB`), so future Android builds should continue using `GRADLE_USER_HOME=D:\Downloads\Android apk file\.gradle-home`.
  - Physical-device manual verification (`PD-01`–`PD-12` from [PHASE_L_ANDROID_AND_STAGING_READINESS_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_L_ANDROID_AND_STAGING_READINESS_REPORT.md)) and staging deployment (`ycaouelfbmxxooaoytxt`) await your explicit approval.
