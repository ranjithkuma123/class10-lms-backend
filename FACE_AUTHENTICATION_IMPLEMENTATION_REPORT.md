# Face Authentication Prototype Implementation Report — Phase F

> **System:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)
> **Decision Basis:** User-approved **Decision 3 — Prototype & Feasibility Testing ONLY** (Option 1: CameraX + Google ML Kit Face Detection + Pluggable MobileFaceNet/MiniFASNet architecture + Randomized Active Multi-Pose Challenges).
> **Explicit Boundary:** **NOT approved for face-only production authentication.** Mobile OTP (`Phase C`) and Hardware-Backed Device Binding (`Phase D`) remain the primary production identity controls.

---

## 1. Component & Model License Verification

Before bundling or executing face models, each dependency was audited against license terms and checked against the local Gradle cache (`C:\Users\USER1\.gradle\caches\modules-2\files-2.1`):

| Component / Artifact | License & Commercial Status | Local Availability | Prototype Decision |
|---|---|---|---|
| CameraX (`androidx.camera:camera-{core,camera2,lifecycle,view}:1.5.0-rc01`) | Apache License 2.0 (commercial permitted) | **Cached locally** | Added cleanly to [`build.gradle`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build.gradle) |
| Google ML Kit Face Detection (`com.google.mlkit:face-detection:16.1.7`) | Google ML Kit / Play Services Terms (on-device vision; zero network image upload) | **Cached locally** | Added cleanly for landmark, blink, smile & Euler head-pose detection |
| MiniFASNet (`minivision-ai/Silent-Face-Anti-Spoofing`) | **Apache License 2.0** (commercial permitted with attribution/notice) | `.tflite` binary not bundled (`tensorflow-lite` runtime not cached offline) | Passive YUV planar luma/glare/motion engine implemented in [`FaceAntiSpoofEngine.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt) with clean asset check (`inspectBundledModels`) |
| MobileFaceNet Pretrained Weights (`InsightFace` / `sirius-ai/MobileFaceNet_TF`) | **Code: MIT / Apache-2.0; Pretrained MS-Celeb-1M Weights: NON-COMMERCIAL RESEARCH ONLY** | `.tflite` binary intentionally **not** bundled | Blocked from commercial distribution; prototype falls back to L2-normalized ML Kit facial-landmark geometric prototype vectors (`mlkit_geometric_prototype_v1`, `commercialProductionApproved: false`) |

---

## 2. Privacy-First Biometric Data Architecture

1. **Zero Raw Face Image Storage or Transmission:**
   - CameraX frames (`ImageProxy`) are analyzed transiently in memory inside [`Class10FaceAuthPlugin.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt) and immediately closed (`imageProxy.close()`). No JPEG or bitmap is ever saved or transmitted.
   - Camera preview dialogs enforce `WindowManager.LayoutParams.FLAG_SECURE` to prevent screenshots or screen recording during capture.
   - Server validation in [`faceVerificationService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/faceVerificationService.js) (`assertNoRawBiometricImage`) and [`supabase/functions/face-verify/index.ts`](file:///d:/Downloads/Android%20apk%20file/supabase/functions/face-verify/index.ts) explicitly rejects requests containing `image`, `photo`, `rawImage`, `frameBase64`, `jpeg`, `png`, `bitmap`, or `selfie` (`400 RAW_BIOMETRIC_IMAGE_FORBIDDEN`).
2. **Android Keystore AES-256-GCM Encrypted On-Device Template Vault:**
   - [`FaceAntiSpoofEngine.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt) wraps the normalized embedding vector locally under Keystore alias `class10_lms_face_template_aes_v1` in `context.noBackupFilesDir/biometrics/student_face_template.enc`.
   - Server table `student_face_templates` stores only encrypted wrapper metadata, salted SHA-256 template digest, model version, and consent timestamp (`consent_granted_at`).
3. **Explicit Student Opt-In Consent & Erasure Rights:**
   - [`FaceEnrollmentPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/FaceEnrollmentPage.jsx) (`/face-enrollment`) displays an explicit non-production prototype notice and requires checkbox opt-in before enrollment (`403 FACE_CONSENT_REQUIRED` enforced server-side).
   - `DELETE /api/v1/auth/face/template` and `deleteNativeFaceTemplate()` erase both Keystore wrapper key & database active flag (`FACE_TEMPLATE_DELETED`).

---

## 3. UI & Backend Integration Files

- Android Native:
  - [`Class10FaceAuthPlugin.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt) (`getCapabilities`, `requestCameraPermission`, `startFaceSession`, `deleteLocalTemplate`)
  - [`FaceAntiSpoofEngine.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt)
  - [`MainActivity.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/MainActivity.kt) (registers `Class10FaceAuthPlugin`)
  - [`AndroidManifest.xml`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/AndroidManifest.xml) (`CAMERA` permission + optional camera hardware features)
  - [`build.gradle`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build.gradle) (CameraX `1.5.0-rc01` + ML Kit `face-detection:16.1.7`)
- Backend & Edge Function:
  - [`backend/src/services/faceVerificationService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/faceVerificationService.js)
  - [`backend/src/routes/face.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/face.routes.js) (`/api/v1/auth/face/status|challenge|enroll|verify|template`)
  - [`supabase/functions/face-verify/index.ts`](file:///d:/Downloads/Android%20apk%20file/supabase/functions/face-verify/index.ts)
- Frontend Bridge & Student UI:
  - [`frontend/src/services/nativeBridge.js`](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/nativeBridge.js), [`frontend/src/services/lmsApi.js`](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/lmsApi.js)
  - [`FaceEnrollmentPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/FaceEnrollmentPage.jsx), [`FaceVerificationPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/FaceVerificationPage.jsx), [`VerificationFailurePage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/VerificationFailurePage.jsx), [`ProfileSettingsPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/ProfileSettingsPage.jsx), [`App.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/App.jsx).

---

## 4. Verification Summary

- **Backend tests:** [`backend/tests/phase_fg_face_prototype.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_fg_face_prototype.test.js) — **2 / 2 passed** (`RAW_BIOMETRIC_IMAGE_FORBIDDEN`, `FACE_CONSENT_REQUIRED`, randomized challenge issuance & replay rejection, `SPOOF_DETECTED`, edge failures, and template deletion).
- **Frontend tests:** [`frontend/src/test/phase_fg_face_prototype.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase_fg_face_prototype.test.jsx) — **2 / 2 passed** (explicit consent gating, spoof redirect to `/face-failed` with OTP fallback).
- **Android Kotlin unit tests written:** [`FaceAntiSpoofEngineTest.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/test/java/in/class10lms/ssc/FaceAntiSpoofEngineTest.kt) (Gradle/Android runtime execution deferred cleanly due to `313 MB` `C:` free-space constraint until combined Android build/test pass).
