# Admin Portal QA Report (React + Vite Control Plane & Admin API)

**Audit Date:** 2026-11-30  
**Component Scope:** `admin-portal/src/` + `backend/src/routes/admin.routes.js` + `backend/src/services/admin*.js` + `backend/src/repositories/adminStoreExtension.js`  
**Domain Score:** **48 / 100**  
**Domain Status:** **FAIL (Critical RBAC, Scalability & Accounting Defects)**

---

## 1. Admin Portal Architecture & Module Inventory

Audited modules in `admin-portal/src/`:
- **Auth & Layout:** `App.jsx`, `AdminAuthContext.jsx`, `services/adminApi.js`, `pages/AdminLoginPage.jsx`, `components/AdminLayout.jsx`
- **Academic & CMS:** `DashboardPage.jsx`, `AcademicManagementPage.jsx`, `LessonsPage.jsx`, `VideoLibraryPage.jsx`, `VideoImportPage.jsx`, `ResourcesPage.jsx`
- **Assessments:** `VideoQuizStudioPage.jsx`, `QuestionBankPage.jsx`, `QuizzesAndExamsPage.jsx`
- **Operations & System:** `StudentsPage.jsx`, `OperationsPages.jsx`, `AdminSystemPages.jsx`

**Positive Controls Confirmed:**
- Student JWT tokens are strictly rejected on admin routes (`adminAuthMiddleware.js` validates `token_type === 'admin_access'` and checks server-tracked `admin_sessions` row for revocation/expiry).
- Admin password hashing uses `scrypt` with per-user random salt and constant-time comparison (`adminRbac.js`).
- Mandatory video security floor (`enforceMandatoryVideoSecurityFloor` in `adminStoreExtension.js:40-59`) prevents remote config updates from silently disabling `FLAG_SECURE` when protected playback is enabled.
- Uploaded study material filenames are sanitized with `path.basename`, strict character allowlisting, and canonical directory prefix checks (`adminStoreExtension.js:102-137`).

---

## 2. Critical & High Defects in Admin Portal & Admin Backend

### `BUG-007` [P0 — Critical] Fail-Open RBAC Subject Scope Bypass
- **Location:** `backend/src/services/adminRbac.js:145-155`, `backend/src/services/adminAuthService.js:138`, `backend/src/services/adminCmsService.js:550`
- **Evidence:**
  ```js
  // adminRbac.js:145-155
  export function assertSubjectScope(admin, subjectId) {
    if (admin.role_code === 'super_admin' || admin.role_code === 'content_admin') return;
    const allowed = Array.isArray(admin.assigned_subject_ids) ? admin.assigned_subject_ids : [];
    if (allowed.length > 0 && !allowed.includes(subjectId)) {
      throw new AppError('You are not assigned to this subject', 403, 'SUBJECT_SCOPE_DENIED');
    }
  }
  ```
  Meanwhile, `adminAuthService.js:138` defaults newly created `subject_manager` and `teacher` accounts to `assigned_subject_ids: []`. Furthermore, `adminCmsService.js:550` (`reorderLessons`) does not invoke `assertSubjectScope` at all.
- **Impact:** Any `subject_manager` or `teacher` created without explicitly populated subject IDs automatically receives **unrestricted write/publish access to EVERY subject** across both boards—complete horizontal privilege escalation.
- **Remediation:** Change `assertSubjectScope` to **fail closed**: for scoped roles (`subject_manager`, `teacher`), if `allowed.length === 0 || !allowed.includes(subjectId)`, throw `403 SUBJECT_SCOPE_DENIED`. Also add `assertSubjectScope` inside `reorderLessons` and validate chapter/lesson ownership.

### `BUG-014` [P1 — High] Admin Dashboard Loads 14 Full Database Tables Into Node.js Memory
- **Location:** `backend/src/services/adminOperationsService.js:21-52`
- **Evidence:** `getDashboard()` executes `Promise.all` across `listAllProfiles`, `listAllSubscriptions`, `listAllPayments`, `listAllPlans`, `listSubjects`, `listAllChapters`, `listAllLessons`, `listAllVideoSources`, `listStudyResources`, `listQuestions`, `listQuizzes`, `listExams`, `listAllProgress`, and `listAllMcqAttempts`, performing all aggregations in JavaScript memory.
- **Impact:** On Render's 512 MB Starter instance, moderate growth (e.g., 5,000 students × 50 lessons = 250,000 `lesson_progress` rows) will either trigger **OOM crashes** or hit PostgREST's silent **1,000-row cap** (`BUG-030`), returning grossly inaccurate KPIs and revenue metrics.
- **Remediation:** Replace full-table JavaScript scans with SQL aggregate RPC functions / Postgres views (`COUNT(*)`, `SUM(amount_paise)`, grouped metrics) and paginated queries.

### `BUG-030` [P1 — High] Supabase Admin Repository Silently Drops Filters & Truncates at 1,000 Rows
- **Location:** `backend/src/repositories/adminStoreExtension.js:745-1069`
- **Evidence:**
  - `listAllProfiles`, `listAllSubscriptions`, `listAllPayments`, `listAllProgress`, `listAllMcqAttempts` use unbounded `.select('*')` with no pagination or `.range()`, silently truncating at Supabase's default 1,000-row limit.
  - `listAdminAuditLogs` ignores `action` and `entityType` filters in Supabase mode (lines 745–749) even though `InMemoryDataStore` (lines 301–305) implements them.
  - `listStudyResources` (line 954), `listQuestions` (line 981), `listQuizzes` (line 1014), and `listExams` (line 1062) ignore `board` and/or `search` filters in Supabase mode.
- **Impact:** Production Admin Portal filters for audit logs, question search, and board-specific resources silently return wrong/unfiltered datasets, and all operational lists break silently above 1,000 rows.
- **Remediation:** Implement server-side pagination (`page`, `limit`, `count: 'exact'`) and apply all filter parameters (`board_codes`, `ilike` search, `action`, `entity_type`) in `attachSupabaseAdminMethods`.

### `BUG-013` [P1 — High] Missing Zod Validation on Admin CRUD Routes & Uncapped Resource Update Upload
- **Location:** `backend/src/routes/admin.routes.js` (majority of `POST`/`PUT`/`PATCH` handlers) & `backend/src/services/adminCmsService.js:789-804`
- **Evidence:** Nearly all Admin CMS/Operations/Assessment routes forward raw `req.body` directly into service methods without Zod schema validation. In `adminCmsService.js`, `createResource` enforces `MAX_UPLOAD_BYTES` (15 MB), but `updateResource` (lines 789–804) omits that size check before calling `saveUploadedFile()`.
- **Impact:** Malformed payloads can corrupt JSONB/array columns or trigger unhandled 500 DB errors; an admin update request can write oversized payloads to Render persistent disk (up to Express's global 20 MB JSON limit).
- **Remediation:** Add strict Zod schemas on all admin routes and enforce `MAX_UPLOAD_BYTES` + magic-byte PDF/image validation inside `saveUploadedFile()`.

### `BUG-018` [P2 — Medium] Admin Complimentary Subscriptions Fabricate Captured Razorpay Payment Rows
- **Location:** `backend/src/services/adminOperationsService.js:740-783`
- **Evidence:** Granting a manual/complimentary subscription inserts a row into `payment_transactions` with `status: 'captured'` and `amount_paise: plan.price_paise` alongside a fake Razorpay order/payment ID.
- **Impact:** Revenue dashboards, GST/tax accounting exports, and Razorpay settlement reconciliations overstate cash revenue by counting free/complimentary grants as paid Razorpay captures.
- **Remediation:** Either omit `payment_transactions` insertion for complimentary grants (recording only in `subscriptions` with `grant_source = 'admin_comp'` and `admin_audit_logs`) or record `amount_paise = 0`, `provider = 'admin_manual'`, `status = 'complimentary'`.

### `BUG-027` [P2 — Medium] Admin Session, Token, CSP & Frontend Route-Guard Weaknesses
- **Location:** `adminAuthService.js:172-176`, `admin-portal/src/services/adminApi.js:5`, `admin-portal/src/App.jsx`, `backend/src/middleware/security.js:12`
- **Evidence:**
  1. Changing an admin's password (`adminAuthService.js:172-176`) does not revoke existing active sessions in `admin_sessions`.
  2. `adminApi.js:5` stores the 12-hour Admin Bearer JWT in `localStorage` (`lms_admin_token`), making it readable by any XSS vector, with no refresh-token rotation or idle timeout.
  3. `admin-portal/src/App.jsx` mounts all admin routes behind `<RequireAdmin>` without per-route permission guards; sidebar items are hidden via `can(perm)` in `AdminLayout.jsx`, but direct URL navigation loads pages until backend returns `403`.
  4. `security.js:12` sets `contentSecurityPolicy: false` globally in Helmet.
- **Remediation:** Revoke all admin sessions on password change/deactivation; move admin auth to `HttpOnly; Secure; SameSite=Strict` cookies (or short-lived 15m access + refresh tokens); add route-level `<RequirePermission>` wrappers; enable strict CSP headers.

### `BUG-008` (Admin Build) [P0 — Critical] Admin Portal Render Build Fails (`npm ci` Without `package-lock.json`)
- **Location:** `render.staging.yaml:178` (`buildCommand: npm ci && npm run build` in `admin-portal`)
- **Evidence:** `admin-portal/package-lock.json` does not exist. Running `npm ci` exits non-zero immediately. Also, no `vercel.json` SPA rewrite exists if deployed to Vercel (`BUG-028`).

---

## 3. Admin Portal Test Coverage Gap

- **Automated Tests in `admin-portal/`:** **0 files** (`BUG-029`).
- **Build & Runtime Verification:** BLOCKED in container (no `node_modules`).
- **Recommendation:** Add Vitest + React Testing Library coverage for Admin login, RBAC route guards, Video Import polling/cancellation, Lesson publish workflow, and Subscription management before launch.
