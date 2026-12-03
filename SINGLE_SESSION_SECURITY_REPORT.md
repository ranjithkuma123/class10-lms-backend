# Single Active Session Security Report — Phase E

> **System:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)
> **Security Invariant:** `ONE STUDENT = ONE REGISTERED DEVICE = ONE ACTIVE SESSION`, enforcing strict server-side device-header & Keystore-fingerprint binding on every request, atomic previous-session invalidation, and zero disruption to legitimate mobile network transitions.

---

## 1. Vulnerabilities Remediated in Phase E

| Vulnerability Identified (Phase A Audit) | Remediation Implemented (Phase E) | Location |
|---|---|---|
| Access tokens were accepted without checking `X-Device-Id` or hardware key fingerprint (`authMiddleware.js` only checked `session.device_id`) | Verifies `payload.did` claim, verifies `X-Device-Id` HMAC hash against `device.device_id_hash`, validates `X-Device-Key-Fingerprint` when present, and enforces `ENFORCE_STRICT_DEVICE_HEADER` requirement (`401 DEVICE_HEADER_REQUIRED` / `DEVICE_SESSION_MISMATCH` / `DEVICE_KEY_MISMATCH`) | [`backend/src/middleware/authMiddleware.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/middleware/authMiddleware.js) |
| Prior active sessions older than `CONCURRENT_SESSION_WINDOW_MINUTES` were NOT revoked on new login, and new session insertion happened BEFORE revoking old sessions | `_createAuthenticatedSession` serializes per user via `_withUserSessionLock`, rejects different-device active sessions (`403 CONCURRENT_SESSION_DENIED`), and revokes ALL prior active sessions for `userId` BEFORE inserting the new session when `MAX_DEVICES_PER_STUDENT === 1` | [`backend/src/services/authService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/authService.js) |
| Direct Supabase mobile mode lacked transactional session activation & heartbeat enforcement | Added `session-activate` Edge Function (wrapping PostgreSQL `rpc_activate_single_session_atomic`) and `session-heartbeat` Edge Function validating session/device/key fingerprint continuity | [`supabase/functions/session-activate/index.ts`](file:///d:/Downloads/Android%20apk%20file/supabase/functions/session-activate/index.ts), [`supabase/functions/session-heartbeat/index.ts`](file:///d:/Downloads/Android%20apk%20file/supabase/functions/session-heartbeat/index.ts) |
| Mobile client did not forward hardware Keystore key fingerprint or trigger auto-logout on device/session mismatch codes | Attached `X-Device-Key-Fingerprint` header on `apiRequest()` and `/auth/refresh`; triggers forced local token wipe + `AuthContext` security alert on `DEVICE_SESSION_MISMATCH`, `DEVICE_KEY_MISMATCH`, `DEVICE_HEADER_REQUIRED`, and `TOKEN_SUPERSEDED` | [`frontend/src/services/apiClient.js`](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/apiClient.js), [`frontend/src/context/AuthContext.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/context/AuthContext.jsx) |

---

## 2. Session Lifecycle & Attack Defenses

### A. Device 1 Active vs. Device 2 Login / Token Theft
1. **Device 2 Login Attempt:** Rejected at device binding layer (`403 DEVICE_LIMIT_REACHED`) and defense-in-depth session layer (`403 CONCURRENT_SESSION_DENIED`), while **Device 1's active session stays intact and uninterrupted**.
2. **Stolen Access Token Replayed from Device 2 (`X-Device-Id` mismatch):** Immediately rejected (`401 DEVICE_SESSION_MISMATCH`) and audited as critical `SESSION_DEVICE_HEADER_MISMATCH`.
3. **Spoofed `ANDROID_ID` + Wrong Keystore Fingerprint:** Immediately rejected (`401 DEVICE_KEY_MISMATCH`) and audited as critical `SESSION_KEY_FINGERPRINT_MISMATCH`.
4. **Omitted `X-Device-Id` Header (when `ENFORCE_STRICT_DEVICE_HEADER=true`):** Immediately rejected (`401 DEVICE_HEADER_REQUIRED`) and audited as `DEVICE_HEADER_MISSING`.

### B. Same-Device Re-Authentication & Concurrency Serialization
- Under `MAX_DEVICES_PER_STUDENT=1`, logging in again on the authorized device acquires `_withUserSessionLock(userId)` (in Node.js) or `FOR UPDATE` row lock (in PostgreSQL `rpc_activate_single_session_atomic`), revokes all prior unrevoked sessions (`single_active_session_superseded`), and activates exactly **one** new session (`token_jti` + hashed refresh token).
- Refresh token reuse triggers immediate full-session revocation (`401 TOKEN_REUSE_DETECTED`) and invalidates all outstanding access tokens associated with that `session_id`.

### C. Carrier IP Switching & Mobile Hotspot Continuity
- Added `POST /api/v1/auth/session/heartbeat` (`AuthService.sessionHeartbeat`) and Supabase Edge Function `session-heartbeat` plus `lmsApi.sessionHeartbeat`.
- Transitions between home Wi-Fi (`49.205.x.x`) and cellular/hotspot (`106.210.x.x`) record IP transitions cleanly (`student_network_logs`) and flag only extreme rapid multi-IP churn (`>= 4` changes) without auto-blocking normal student mobility.

---

## 3. Executed Test Results (Observed Runs)

### Backend (`cd backend && npx vitest run ...`) — **17 / 17 passed**
- [`backend/tests/phase_e_single_session.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_e_single_session.test.js) — **4 / 4 passed**:
  1. Rejects missing `X-Device-Id` (`401 DEVICE_HEADER_REQUIRED`), stolen token + wrong `X-Device-Id` (`401 DEVICE_SESSION_MISMATCH` + critical audit), and wrong `X-Device-Key-Fingerprint` (`401 DEVICE_KEY_MISMATCH` + critical audit), while valid Device 1 succeeds.
  2. Revokes prior session on same-device re-login even after 3 hours (outside concurrent window -> `401 SESSION_REVOKED`), protects valid Device 1 session when Device 2 attempts login (`403 DEVICE_LIMIT_REACHED`), and keeps session active across Wi-Fi -> cellular IP transitions on `/auth/session/heartbeat`.
  3. Rejects cross-device refresh attempts (`403`), rotates refresh tokens on Device 1, and revokes entire session upon refresh token reuse (`401 TOKEN_REUSE_DETECTED`, invalidating rotated access token too).
  4. Serializes parallel `Promise.all` login bursts so strictly **1** active session exists.
- [`backend/tests/phase_d_device_binding.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_d_device_binding.test.js) — **2 / 2 passed**.
- [`backend/tests/phase_c_mobile_otp.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_c_mobile_otp.test.js) — **4 / 4 passed**.
- [`backend/tests/phase1.auth_devices.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase1.auth_devices.test.js) — **7 / 7 passed**.

### Frontend (`cd frontend && npx vitest run ...`) — **11 / 11 passed**
- [`frontend/src/test/phase_d_device_binding.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase_d_device_binding.test.jsx) — **3 / 3 passed**.
- [`frontend/src/test/phase_c_otp_flow.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase_c_otp_flow.test.jsx) — **3 / 3 passed**.
- [`frontend/src/test/phase2_welcome_signup_plans.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase2_welcome_signup_plans.test.jsx) — **3 / 3 passed**.
- [`frontend/src/test/phase6_auth_lifecycle.test.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase6_auth_lifecycle.test.jsx) — **2 / 2 passed**.

*(Note: Direct hosted Supabase Edge Function HTTP execution for `session-activate` / `session-heartbeat` was not run against remote production Supabase, consistent with local-only staging verification constraints.)*
