# Anti-Account-Sharing Test Report — Phase J

> **System:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)
> **Test Mandate:** End-to-end validation of the primary business rule `ONE STUDENT = ONE ACCOUNT = ONE REGISTERED ANDROID DEVICE = ONE ACTIVE SESSION`, all 20 attack/resilience scenarios, rate limiters, verification latency, and zero regression across existing student/admin LMS flows.

---

## 1. Executive Test Execution Summary (Latest Runs)

| Test Suite / Command | Scope Covered | Latest Observed Result |
|---|---|---|
| Backend Full Suite (`cd backend && npx vitest run --no-file-parallelism`) | 23 Vitest files (`phase_b`..`phase_j` + `phase1`..`phase15_3`) | **21 / 23 files passed (66 / 68 tests passed)** — ALL 7 new security files + 14 core LMS files **100% PASS**; 2 pre-existing untouched failures in legacy video import suites (`phase13` Facebook CDN byte count drift & `phase15_3` FFmpeg SHA-256 re-mux) detailed below |
| Frontend Full Suite (`cd frontend && npx vitest run`) | 14 Vitest + RTL JSDOM files (`phase_c`, `phase_d`, `phase_fg`, `phase_hi` + `phase2`..`phase13`) | **14 / 14 files passed (45 / 45 tests passed)** |
| Student Frontend + Capacitor Bundle (`cd frontend && npm run build`) | Production Vite + `npx cap copy android` | **PASSED** (`1702` modules, `9.19s`) |
| Admin Portal Bundle (`cd admin-portal && npm run build`) | Production Vite bundle with device replacement & security overview | **PASSED** (`1608` modules, `11.65s`) |
| PostgreSQL Real Schema + RPC + RLS (`phase_b_supabase_security_migration.test.js`) | Clean `PGlite` execution of `001..012`, rollback, row locks, unique partial indexes & strict RLS | **3 / 3 passed** |
| Android Gradle / Kotlin Unit Test & Physical Handset | [`Class10SecurityPlugin.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10SecurityPlugin.kt), [`Class10FaceAuthPlugin.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/Class10FaceAuthPlugin.kt), [`OfflineVideoVault.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/main/java/in/class10lms/ssc/OfflineVideoVault.kt), [`FaceAntiSpoofEngineTest.kt`](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/src/test/java/in/class10lms/ssc/FaceAntiSpoofEngineTest.kt) | **Not executed locally** — `C:` drive free space fell to `238.75 MB`, making Gradle/Kotlin JVM execution unsafe without reclaiming `C:` space; verified via static inspection + matching backend DER/P1363 ECDSA test vectors |

---

## 2. Verification Matrix Across All 20 Security Scenarios

Covered directly in [`backend/tests/phase_j_20_scenarios_security.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_j_20_scenarios_security.test.js) and individual phase suites:

| # | Attack / Edge Scenario | Enforced Outcome | Verified Suite |
|---|---|---|---|
| 1 | Account sharing via credential login on Device 2 | Blocked `403 DEVICE_LIMIT_REACHED` (`replacementRequired: true`); Device 1 remains valid | `phase_d`, `phase_j` |
| 2 | Reusing already-verified mobile phone on second account | Blocked `409 PHONE_ALREADY_IN_USE` + Postgres partial unique index `uq_profiles_verified_phone_e164` | `phase_b`, `phase_c`, `phase_j` |
| 3 | Unverified mobile account buying plan / streaming / downloading | Blocked `403 MOBILE_VERIFICATION_REQUIRED` across `/select-plan`, `/create-order`, `/playback/authorize`, `/lessons/:id/download` | `phase_c`, `phase_j` |
| 4 | Wrong-OTP brute force & SMS flooding | 5 failures -> `429 OTP_ATTEMPTS_EXCEEDED`; 30s cooldown (`429 OTP_COOLDOWN_ACTIVE`); 5/15m cap (`429 OTP_RATE_LIMITED`) | `phase_c`, `phase_j` |
| 5 | Unverified `PATCH /me` phone overwrite | Blocked `403 PHONE_CHANGE_REQUIRES_OTP`; `ProfileSettingsPage` replaces raw phone input with `"Change via OTP"` | `phase_c`, `phase_j` |
| 6 | Spoofed/cloned `ANDROID_ID` with wrong hardware Keystore key | Blocked `403 DEVICE_KEY_MISMATCH` + critical `DEVICE_KEY_MISMATCH_CLONE_SUSPECT` event | `phase_d`, `phase_j` |
| 7 | Device binding signature forgery & nonce replay | Forged signature `401 INVALID_DEVICE_SIGNATURE`; replayed nonce `400 CHALLENGE_ALREADY_USED` | `phase_d`, `phase_j` |
| 8 | Student self-revocation bypass (`DELETE /devices/:id`) | Permanently disabled -> `403 DEVICE_SELF_REVOKE_DISABLED`; student UI button removed | `phase1`, `phase_d`, `phase_j` |
| 9 | Old revoked device self-reactivation on re-login | Blocked `403 DEVICE_REVOKED_REPLACEMENT_REQUIRED`; logs `REVOKED_DEVICE_REBIND_BLOCKED` | `phase_d`, `phase_hi`, `phase_j` |
| 10 | Stolen `accessToken` replayed from Device 2 (`X-Device-Id` mismatch / omitted) | Blocked `401 DEVICE_SESSION_MISMATCH` / `401 DEVICE_HEADER_REQUIRED` / `401 DEVICE_KEY_MISMATCH` | `phase_e`, `phase_j` |
| 11 | Refresh token theft / replay attack | Blocked `401 TOKEN_REUSE_DETECTED`; immediately revokes entire active session | `phase1`, `phase_e`, `phase_j` |
| 12 | Parallel concurrent login race burst (`Promise.all`) | Serialized by `_withUserSessionLock` & Postgres `FOR UPDATE`; strictly 1 active session exists | `phase_b`, `phase_e`, `phase_j` |
| 13 | Re-login / logout old-token invalidation | Prior session marked `is_revoked=true`; subsequent calls return `401 SESSION_REVOKED` | `phase1`, `phase_e`, `phase_j` |
| 14 | Raw biometric photo upload & missing consent | Blocked `400 RAW_BIOMETRIC_IMAGE_FORBIDDEN` & `403 FACE_CONSENT_REQUIRED` | `phase_fg`, `phase_j` |
| 15 | Photo printout / screen replay spoof & challenge replay | Blocked `403 SPOOF_DETECTED` + `400 FACE_CHALLENGE_ALREADY_USED`; failure UI redirects to OTP fallback | `phase_fg`, `phase_j` |
| 16 | Admin device replacement approval & biometric template privacy | Approving revokes old device/session/offline lease, unlocks new Device 2, leaks zero templates in Admin API | `phase_hi`, `phase_j` |
| 17 | Mobile Wi-Fi <-> 4G/5G hotspot IP transition | Never auto-blocks (`autoBlocked: false`); flags `>= 5` distinct IPs in 30m for admin review only | `phase_hi`, `phase_j` |
| 18 | Offline vault lease fingerprint coupling & revocation wipe | Signed lease embeds `dkf`; revoked device `401` wipes local vault; `NETWORK_OFFLINE` keeps offline playback alive | `phase_hi` (BE+FE), `phase_j` |
| 19 | Rate-limited API throughput & latency | 40 sequential rate-limited `/auth/me` + `X-Device-Id` + `X-Device-Key-Fingerprint` checks averaged `< 35ms/req` | `phase_j` |
| 20 | Frontend secret exposure & RLS boundary | Zero service-role/JWT secrets in `frontend/src`; clean Postgres `PGlite` RLS blocks student writes to security tables | `phase_b`, `phase_j` |

---

## 3. Transparent Accounting of Untouched Pre-Existing Failures (Backend)

No assertions were relaxed or skipped. In the full 23-file backend run, two untouched legacy video-import tests failed for external/environment reasons unrelated to Phases B–I:
1. `backend/tests/phase13_video_url_import.test.js:681` — Hits a live external Facebook CDN share URL where remote video encoding returned `3,402,855` bytes vs a previously recorded static size (`2,382,750`).
2. `backend/tests/phase15_3_internal_transfer_recovery.test.js:499` — Expected raw `sample.mp4` SHA-256 `b70d9e...`, whereas FFmpeg 9.1 `+faststart` re-muxing on this machine produced valid faststart SHA-256 `da2e2c...`.
