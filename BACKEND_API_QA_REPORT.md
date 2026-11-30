# Backend API QA Report (Node.js + Express REST API)

**Audit Date:** 2026-11-30  
**Component Scope:** `backend/src/` (51 JS files: `server.js`, `app.js`, `config/`, `middleware/`, all 12 `routes/`, all `services/`, `repositories/`, `utils/`)  
**Syntax Verification:** `node --check` passed on **51 / 51** JS files (0 syntax errors).  
**Automated Runtime Tests:** **16 Vitest suites BLOCKED** (`vitest` not installed; no `node_modules`).  
**Domain Score:** **46 / 100**  
**Domain Status:** **FAIL (Multiple P0/P1 Auth, Authorization, Business Logic & Stability Defects)**

---

## 1. Route Surface & Middleware Inventory

All 12 route modules mounted in `backend/src/app.js`:
1. `/api/v1/health` (`health.routes.js`) — Public liveness endpoint (shallow; see `BUG-025`).
2. `/api/v1/auth` (`auth.routes.js`) — Student signup, login, refresh, logout, profile me.
3. `/api/v1/devices` (`devices.routes.js`) — Active device listing, device revocation/replacement.
4. `/api/v1/subscriptions` (`subscriptions.routes.js`) — Current student subscription status & entitlements.
5. `/api/v1/payments` (`payments.routes.js`) — Plans, Razorpay order creation, signature verification, raw-body webhook.
6. `/api/v1/curriculum` (`curriculum.routes.js`) — Subjects, chapters, lessons, progress, **and erroneously exposed video sync (`BUG-006`)**.
7. `/api/v1/playback` (`playback.routes.js`) — Playback authorization, signed video stream, progress ping.
8. `/api/v1/offline-downloads` (`offlineDownloads.routes.js`) — Offline manifest, lease refresh, signed encrypted stream, download audit.
9. `/api/v1/student` (`student.routes.js`) — Dynamic home, study resources, quizzes, exams, notifications, security events.
10. `/api/v1/gamified-quiz` (`gamifiedQuiz.routes.js`) — Interactive in-video MCQ checkpoints.
11. `/api/v1/integrity` (`integrity.routes.js`) — Play Integrity / device attestation challenge-verify flow.
12. `/api/v1/admin` (`admin.routes.js`) — Admin auth, RBAC, CMS, students, subscriptions, analytics, video imports, internal worker upload callback.

---

## 2. Critical & High Backend API Findings

### `BUG-001` [P0 — Critical] Student Login Crashes With `ReferenceError: normalizedEmail is not defined`
- **Location:** `backend/src/services/authService.js:153, 169-170`
- **Evidence:** In `login()`, line 153 defines `const resolvedEmail = ...`, but when a Supabase Auth user exists without a matching row in `profiles`, the fallback profile provisioning block on lines 169–170 references the undeclared identifier `normalizedEmail`.
- **Impact:** Any student created directly in Supabase Auth (or whose initial signup experienced a partial failure between Auth creation and `profiles` insert) crashes with an unhandled `ReferenceError` (HTTP 500) on every login attempt.
- **Remediation:** Replace `normalizedEmail` with `resolvedEmail` on lines 169–170 and add a regression unit test covering an Auth user missing a `profiles` row.

### `BUG-006` [P0 — Critical] Broken Access Control — Any Student Can Trigger Platform Video Storage Sync
- **Location:** `backend/src/routes/curriculum.routes.js:45-58`
- **Evidence:** `POST /api/v1/curriculum/videos/sync` is mounted with only `requireAuth` (student authentication middleware) instead of `requireAdmin` + `requirePermission('videos:manage')`.
- **Impact:** Any authenticated student (even unpaid) can invoke platform-wide video storage synchronization repeatedly, causing disk/DB churn, potential overwrite of video source metadata, and DoS.
- **Remediation:** Remove this endpoint from `curriculum.routes.js` (or gate it behind `requireAdmin` + `requirePermission('videos:manage')` under `/api/v1/admin`).

### `BUG-009` [P1 — High] Student Exam Authorization, Attempt-Limit, Resubmission & Timer Enforcement Missing
- **Location:** `backend/src/services/assessmentService.js:612-690`
- **Evidence:**
  1. `startStudentExam()` does NOT verify an active subscription or board match (`AP` vs `TS`), allowing unpaid students or wrong-board students to start paid exams.
  2. `startStudentExam()` does NOT check existing `exam_attempts` count against `exam.attempts_allowed`.
  3. `submitStudentExam()` does NOT reject attempts where `attempt.status !== 'in_progress'`, allowing infinite resubmission/score tampering on the same attempt ID.
  4. `submitStudentExam()` does NOT enforce `attempt.expires_at`, allowing students to bypass exam time limits indefinitely.
- **Remediation:** Enforce active subscription + board check + `attempts_allowed` before creating an attempt; enforce `attempt.status === 'in_progress'` and `Date.now() <= expires_at + graceMs` atomically on submission.

### `BUG-010` [P1 — High] Signed Video & Download Stream Tokens Ignore Mid-Session Revocation
- **Location:** `backend/src/services/playbackService.js:107-143`, `backend/src/services/offlineDownloadService.js:681-711`
- **Evidence:** Stream endpoints validate the HMAC signature and `exp` timestamp (15–30 minutes TTL) of the signed token, but never re-check whether the student's subscription, device binding, or session has been revoked/refunded since token issuance.
- **Impact:** After an admin revokes a compromised device or a refund cancels a subscription, previously issued signed stream/download URLs continue delivering full video files for up to 30 minutes.
- **Remediation:** Perform a lightweight check against current active session/device/subscription state (or short-TTL cache invalidated on revocation/refund) on stream initiation and Range requests.

### `BUG-012` [P1 — High] `MAX_DEVICES_PER_STUDENT=1` Race Condition & Unlimited Same-Device Sessions
- **Location:** `backend/src/services/deviceService.js:38-89`, `backend/src/services/authService.js:240`, `supabase/migrations/001_initial_schema.sql:78-94`
- **Evidence:**
  1. `registerOrVerifyDevice` counts active devices in JS and then inserts a new row without a transaction or database constraint; two concurrent logins from Device A and Device B can both observe `count = 0` and both succeed.
  2. `authService.js:240` creates a new `auth_sessions` row on login without revoking prior active sessions for the same device, allowing unbounded concurrent tokens if a device ID is spoofed/cloned.
- **Remediation:** Add a PostgreSQL partial unique index `CREATE UNIQUE INDEX uq_student_one_active_device ON student_devices(user_id) WHERE is_active = TRUE;` (when `MAX_DEVICES_PER_STUDENT=1`), handle `23505` conflict as `403 DEVICE_LIMIT_EXCEEDED`, and revoke prior sessions for the same `(user_id, device_id)` on fresh login.

### `BUG-013` [P1 — High] Missing Input Validation Across Admin Routes
- **Location:** `backend/src/routes/admin.routes.js` & `backend/src/services/adminCmsService.js:789-804`
- **Evidence:** While student auth/payment routes use Zod schemas, admin CMS/operations routes pass raw `req.body` directly to services, and `updateResource` skips the 15 MB upload limit check.

### `BUG-016` [P2 — Medium] Hardcoded Dev Fallback Signing Secrets
- **Location:** `backend/src/services/playbackService.js:45`, `backend/src/services/offlineDownloadService.js:49`
- **Evidence:** Both services define hardcoded string fallbacks if signing secret env vars are unset. While `env.js` attempts production env checks, service-level defaults violate fail-closed cryptographic design.
- **Remediation:** Require secrets explicitly via `env.js` and throw on startup in non-test environments if absent; remove hardcoded fallback strings.

### `BUG-017` [P2 — Medium] Global 20 MB JSON Limit, Unbounded In-Memory Maps & CGNAT-Hostile Rate Limiting
- **Location:** `backend/src/app.js:80-87`, `backend/src/routes/student.routes.js:30-31`, `backend/src/middleware/rateLimiters.js:20`
- **Evidence:**
  1. `express.json({ limit: '20mb' })` is applied globally to all endpoints instead of only the admin base64 resource upload route—amplifying memory-exhaustion DoS risk on a 512 MB Render container.
  2. `student.routes.js:30-31` maintains `dedupCache` and `burstBuckets` Maps in memory with no TTL sweep or max-size eviction (unbounded memory leak under sustained traffic).
  3. `rateLimiters.js:20` applies IP-based `MemoryStore` limiting before `requireAuth`. Indian Class 10 students commonly share carrier-grade NAT (Jio/Airtel CGNAT) or school/coaching Wi-Fi IPs, causing widespread false-positive `429` lockouts.
- **Remediation:** Set global JSON limit to `1mb` (with `20mb` scoped only to resource upload route); bound/prune Maps with LRU/TTL; key authenticated limiters by `req.auth.userId` and back with Redis when scaling horizontally.

### `BUG-025` [P2 — Medium] Shallow `/health` Endpoint & Unsafe Process Error Handling
- **Location:** `backend/src/routes/health.routes.js`, `backend/src/server.js`
- **Evidence:**
  - `/api/v1/health` returns static `200 { status: 'ok' }` without verifying Supabase DB connectivity, persistent disk mount writability, or worker reachability.
  - `server.js` catches `unhandledRejection` and logs without triggering controlled shutdown/restart, leaving the process potentially wedged; graceful shutdown lacks a hard timeout.
- **Remediation:** Split `/health/live` (fast liveness) and `/health/ready` (verifies DB `SELECT 1`, persistent disk write/stat, and optional worker health); add clean `SIGTERM`/`SIGINT` drain with 10s force-exit timeout.

---

## 3. CORS, Headers & Error Handling Assessment

- **CORS (`security.js`):** Allowlist-driven via `ALLOWED_ORIGINS` / `CORS_ORIGINS`, correctly rejects arbitrary origins with credentials. Ensure Capacitor Android origin (`https://localhost` / `capacitor://localhost`) is explicitly included in production env config.
- **Helmet (`security.js:12`):** `contentSecurityPolicy: false` disables CSP globally (`BUG-027`).
- **Error Handler (`errorHandler.js`):** Properly masks internal stack traces in production for `AppError` and unexpected errors, returning consistent `{ success: false, error: { code, message } }` shape.
