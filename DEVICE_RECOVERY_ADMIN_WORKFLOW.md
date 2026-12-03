# Device Recovery & Admin Approval Workflow — Phase H

> **System:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)
> **Primary Rule:** Lost, damaged, or upgraded handsets **cannot** be unbound via student self-revocation. Replacement requires an explicit student request + Admin approval workflow with full auditability.

---

## 1. End-to-End Device Replacement Lifecycle

```
Student on Device 1 (lost/new phone)
   │
   ▼  POST /api/v1/devices/replacement-requests  (or Edge Function: device-replacement)
   │  • Records old_device_id, new device fingerprint/metadata, otp_verified flag
   │  • Blocks duplicate concurrent pending requests (409 REPLACEMENT_ALREADY_PENDING)
   │  • Logs security_events: DEVICE_REPLACEMENT_REQUESTED
   ▼
Admin Reviews Queue (Admin Portal -> Students Modal OR Security Queue)
   │  GET  /api/v1/admin/security-overview
   │  GET  /api/v1/admin/students/:id
   │
   ├── Reject  ──▶ status='rejected'; Device 1 stays active & untouched.
   │
   └── Approve ──▶ POST /api/v1/admin/device-replacements/:requestId/decide
                   (or Supabase PostgreSQL RPC: rpc_decide_device_replacement)
                   1. Marks old active device(s) is_active = FALSE (approved_device_replacement)
                   2. Revokes ALL active sessions for student immediately
                   3. Writes admin_audit_logs + security_events (ADMIN_DEVICE_REPLACEMENT_APPROVED)
                   4. Old Device 1 returns 401 on API calls & 403 DEVICE_REVOKED_REPLACEMENT_REQUIRED on login
                   5. New Device 2 binds cleanly (next binding_generation) & activates fresh session
```

---

## 2. Implemented Files (Student UI, Admin Portal, Backend & Edge Functions)

### A. Supabase Edge Functions & Backend Services
- [`supabase/functions/device-replacement/index.ts`](file:///d:/Downloads/Android%20apk%20file/supabase/functions/device-replacement/index.ts) — Student replacement request submission on Direct Supabase path.
- [`supabase/functions/network-telemetry/index.ts`](file:///d:/Downloads/Android%20apk%20file/supabase/functions/network-telemetry/index.ts) — Records network/IP switches (`wifi`, `cellular`, `ethernet`) without auto-blocking mobile hotspots, flagging only `>= 5` distinct IPs or `>= 2` countries in 30 minutes (`autoBlocked: false`).
- [`backend/src/services/deviceReplacementService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/deviceReplacementService.js) — Handles `submitStudentRequest`, `logNetworkTelemetry`, `adminListRequests`, `adminDecideRequest`, and `getAdminSecurityOverview`.
- [`backend/src/routes/devices.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/devices.routes.js) — Mounts `GET /api/v1/devices/replacement-requests`, `POST /api/v1/devices/replacement-requests`, and `POST /api/v1/devices/network-log`.
- [`backend/src/routes/admin.routes.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/admin.routes.js) & [`backend/src/services/adminOperationsService.js`](file:///d:/Downloads/Android%20apk%20file/backend/src/services/adminOperationsService.js) — Mounts `GET /api/v1/admin/security-overview`, `POST /api/v1/admin/device-replacements/:requestId/decide`, and `POST /api/v1/admin/students/:id/devices/:deviceId/revoke`, and enriches `GET /api/v1/admin/students/:id` with devices, sessions, replacement history, network logs, and non-biometric face attempt metadata.

### B. Student App Recovery & Security UI
- [`frontend/src/pages/DeviceReplacementRequestPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/DeviceReplacementRequestPage.jsx) (`/device-replacement`)
- [`frontend/src/pages/RecoveryInstructionsPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/RecoveryInstructionsPage.jsx) (`/recovery-instructions`)
- [`frontend/src/pages/SecuritySettingsPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/SecuritySettingsPage.jsx) (`/security-settings`)
- [`frontend/src/pages/ProfileSettingsPage.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/ProfileSettingsPage.jsx) & [`frontend/src/App.jsx`](file:///d:/Downloads/Android%20apk%20file/frontend/src/App.jsx)

### C. Admin Portal Security UI
- [`admin-portal/src/services/adminApi.js`](file:///d:/Downloads/Android%20apk%20file/admin-portal/src/services/adminApi.js) — Added `revokeStudentDevice`, `getSecurityOverview`, `decideDeviceReplacement`.
- [`admin-portal/src/pages/StudentsPage.jsx`](file:///d:/Downloads/Android%20apk%20file/admin-portal/src/pages/StudentsPage.jsx) — Student modal now displays bound device Keystore attestation level, active session count, `Revoke Device`, inline Replacement Approve/Reject controls, and non-biometric face outcome summaries.
- [`admin-portal/src/pages/AdminSystemPages.jsx`](file:///d:/Downloads/Android%20apk%20file/admin-portal/src/pages/AdminSystemPages.jsx) — Added centralized **Device Replacement Queue & Suspicious Network Observations** panel in App & Security Configuration.

---

## 3. Biometric Privacy Guarantee in Admin Views

- Admin APIs (`getAdminSecurityOverview` & `getStudentDetail`) return **only** attempt outcome strings (`passed`, `spoof_suspected`, `mismatch`, `poor_lighting`), similarity/liveness float metrics, and timestamps.
- `encrypted_template_b64`, `template_sha256`, and raw photographs are strictly omitted from all Admin endpoints (verified explicitly by automated assertions in [`phase_hi_recovery_and_vault.test.js`](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_hi_recovery_and_vault.test.js)).

---

## 4. Verification Results (Observed Runs)

- **Backend (`phase_hi_recovery_and_vault.test.js`):** **2 / 2 passed** (full submission -> admin approval -> old device/session/offline lease revocation -> old device self-reactivation block -> new device binding; plus non-blocking Wi-Fi/hotspot telemetry and rapid IP churn flagging).
- **Frontend (`phase_hi_recovery_and_vault.test.jsx`):** **2 / 2 passed** (`/device-replacement` form submission & pending badge).
- **Admin Portal Production Build (`cd admin-portal && npm run build`):** **Succeeded cleanly** (`✓ built in 11.65s`, 1608 modules).
