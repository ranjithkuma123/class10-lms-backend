# Face Liveness & Anti-Spoofing Feasibility Report — Phase G

> **System:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)
> **Classification:** Prototype & Feasibility Study ONLY — **No ISO 30107-3 / FIDO Biometric Certification claimed.**

---

## 1. Defense-in-Depth Anti-Spoofing Design (Option 1 Prototype)

1. **Unpredictable Randomized Active Multi-Pose Challenges (`FACE_CHALLENGE_POOL`):**
   - Server issues a cryptographically shuffled 3-step challenge per capture attempt from `['LOOK_LEFT', 'LOOK_RIGHT', 'BLINK_BOTH_EYES', 'SMILE', 'LOOK_UP_SLIGHTLY']` with single-use `challengeNonce` and **90-second expiry**.
   - `BLINK_BOTH_EYES` in [`FaceAntiSpoofEngine.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/FaceAntiSpoofEngine.kt) enforces a genuine two-stage temporal transition (`leftEyeOpenProbability < 0.25 && rightEyeOpenProbability < 0.25` followed by `>= 0.60`), preventing static open-eye printouts from passing.
   - Server rejects challenge reuse (`400 FACE_CHALLENGE_ALREADY_USED`), stale nonces (`400 FACE_CHALLENGE_EXPIRED`), and missing pose steps (`403 FACE_VERIFICATION_FAILED` / `liveness_failed`).

2. **Passive 2D Y-Plane Frame Heuristics (`analyzeYPlaneMetrics` & `evaluatePassiveSpoofSignals`):**
   - **Flat Printed Photo Detection:** Measures gradient edge sharpness (`edgeSharpness < 3.2f`) and temporal Euler-yaw parallax delta (`temporalPoseDelta < 0.8f`) across consecutive frames; uniform matte prints fail with `spoof_suspected`.
   - **Phone/Laptop Screen Replay Detection:** Measures specular clipped pixel ratio (`specularGlareRatio > 0.22f`) caused by glossy display reflections under indoor light, triggering `spoof_suspected`.
   - **Environmental Low-Light Guard:** Separates insufficient ambient illumination (`meanLuma < 38f`) into `poor_lighting` rather than silently accepting noise or mislabeling dark environments.
   - **Multi-Face Guard:** CameraX + ML Kit detector rejects `faces.size > 1` cleanly as `multiple_faces`.

3. **Backend Spoof Thresholding & Forensic Audit:**
   - Even if a spoof produces a high visual similarity score (`similarityScore: 0.86`), [`FaceVerificationService.verifyAttempt`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/faceVerificationService.js) rejects whenever `outcome === 'spoof_suspected'` or `livenessScore < 0.65` -> `403 SPOOF_DETECTED` + high-severity `security_events` (`FACE_SPOOF_ATTACK_DETECTED`) + row in `face_verification_attempts`.

---

## 2. Spoofing Scenarios & Edge Cases Tested

| Attack / Edge Scenario | Mechanism Tested | Observed Verification Result |
|---|---|---|
| Printed photo (low texture + zero 3D parallax) | Kotlin `FaceAntiSpoofEngineTest` (`flatPrintBytes`, `temporalPoseDelta = 0.2f`) | Evaluated in static unit code -> `spoof_suspected` *(JVM Gradle execution pending)* |
| Video/phone screen replay (glare/clipping) | Kotlin `glareBytes` + Backend `phase_fg_face_prototype.test.js` (`similarity=0.86, liveness=0.32`) | **Backend PASSED:** `403 SPOOF_DETECTED`, `FACE_SPOOF_ATTACK_DETECTED` event logged |
| Static open-eye photo vs Blink challenge | Kotlin `isChallengePoseSatisfied("BLINK_BOTH_EYES", sawEyesClosed=false)` | Evaluated in unit test -> returns `false` unless real eye closure transition occurred |
| Challenge replay attack | Backend [`phase_fg_face_prototype.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_fg_face_prototype.test.js) | **PASSED:** `400 FACE_CHALLENGE_ALREADY_USED` |
| Raw image exfiltration attempt | Backend [`phase_fg_face_prototype.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_fg_face_prototype.test.js) (`image: base64...`) | **PASSED:** `400 RAW_BIOMETRIC_IMAGE_FORBIDDEN` |
| Poor lighting / multiple faces / permission denied / camera unavailable / mismatch | Backend `phase_fg_face_prototype.test.js` + Frontend [`phase_fg_face_prototype.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase_fg_face_prototype.test.jsx) | **PASSED:** All return `403` cleanly and UI routes to `/face-failed` (`VerificationFailurePage.jsx`) with recovery tips + Mobile OTP fallback |

---

## 3. Honest 2D Anti-Spoofing Limitations (Required Disclosure)

1. **No 3D Depth / Infrared Hardware:** Standard Android front RGB cameras lack structured-light or ToF depth sensors; 2D anti-spoofing (even with MiniFASNet Apache-2.0 weights) has a non-zero False Accept Rate (FAR) against high-resolution tablet replays crafted with synchronized cut-out blink/turn clips, and elevated False Reject Rate (FRR) on budget phones in dim rural rooms.
2. **No ISO/IEC 30107-3 Certification:** Neither the ML Kit geometric prototype nor standalone Apache-2.0 MiniFASNet is certified under ISO/IEC 30107-3 PAD Levels 1/2.
3. **Production Posture:** Face verification remains strictly **optional and experimental**. Account security does NOT rely solely on face recognition — Mobile OTP (`Phase C`), Android Keystore ECDSA binding (`Phase D`), Single Active Session (`Phase E`), and Admin Replacement (`Phase H`) carry full enforcement weight.
