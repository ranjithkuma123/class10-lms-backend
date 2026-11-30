# Bug & Fix Priority Register — Class 10 SSC LMS

**Audit Date:** 2026-11-30  
**Total Verified Findings:** **30** (**9 P0 Critical**, **8 P1 High**, **12 P2 Medium**, **1 P3 Low**)  
**Status of All Items:** `OPEN (Read-Only Audit — No Source Code Modified)`

---

## 1. P0 — Critical Release Blockers (9 Defects — Mandatory Fix Before Any Launch)

| Bug ID | Subsystem | Exact Location | Defect Description | Concrete Fix |
|---|---|---|---|---|
| **BUG-001** | Backend Auth | `backend/src/services/authService.js:153, 169-170` | Undefined identifier `normalizedEmail` throws `ReferenceError` (HTTP 500) when a Supabase Auth user logs in without a `profiles` row. | Replace `normalizedEmail` with `resolvedEmail` (line 153) and add regression test. |
| **BUG-002** | Payments / Subscriptions | `backend/src/services/paymentService.js:254-301` | `createOrder` inserts a new `subscriptions` row (`status='pending'`), shadowing an active paid subscription via `getLatestSubscription()` and locking out paying students on abandoned/failed renewals. | Do not insert `subscriptions` on order creation; query active entitlement via `status='active' AND expires_at > NOW()`; extend `expires_at` on renewal capture. |
| **BUG-003** | Payments / Webhooks | `backend/src/services/paymentService.js:632-638, 665-676, 717-730` | Webhook capture skips `amount_paise`/currency validation; `refund.created` fails to resolve `orderId` (expects `order_id` instead of looking up `refund.entity.payment_id`) and never revokes refunded subscriptions. | Assert `amount === tx.amount_paise && currency === 'INR'` on capture; resolve transactions by `razorpay_payment_id` for refund/dispute events and revoke subscription. |
| **BUG-004** | Payments / DB Atomicity | `backend/src/services/paymentService.js:356-452, 665-788` | Non-atomic updates across `payment_transactions` and `subscriptions` under concurrent `/verify` + `/webhook`; single `webhook_event_id` column overwrites prior event IDs. | Implement atomic PostgreSQL RPC (`SELECT ... FOR UPDATE`) for capture+activation and add `processed_webhook_events(event_id PRIMARY KEY)` table. |
| **BUG-005** | Student Frontend | `frontend/src/pages/CheckoutPage.jsx:299-320, 411, 477` | Hardcoded `"Razorpay Test Mode"`, `"NO REAL CHARGE"`, and test-mode warnings unconditionally displayed in production checkout. | Drive test-mode badge strictly from backend `isTestMode` (`keyId.startsWith('rzp_test_')`) and display accurate live INR checkout copy. |
| **BUG-006** | Backend Access Control | `backend/src/routes/curriculum.routes.js:45-58` | `POST /api/v1/curriculum/videos/sync` protected only by student `requireAuth` instead of `requireAdmin`. | Remove from student `curriculum.routes.js` or gate behind `requireAdmin` + `requirePermission('videos:manage')`. |
| **BUG-007** | Admin RBAC | `backend/src/services/adminRbac.js:145-155`, `adminAuthService.js:138`, `adminCmsService.js:550` | Fail-open `assertSubjectScope`: empty `assigned_subject_ids: []` grants full access to ALL subjects for `subject_manager`/`teacher`; `reorderLessons` omits scope check. | Fail closed (`if (allowed.length === 0 || !allowed.includes(subjectId)) throw 403`) and add `assertSubjectScope` to `reorderLessons`. |
| **BUG-008** | Build / Supply Chain | `backend/Dockerfile:23-24`, `render.staging.yaml:178` (Repo-wide) | Zero `package-lock.json` files exist anywhere in repo; `COPY package-lock.json` and `npm ci` fail immediately. | Generate, audit (`npm audit`), and commit `package-lock.json` in `backend/`, `frontend/`, and `admin-portal/`. |
| **BUG-011** | Android Offline Security | `OfflineVideoVault.kt:222-281`, `LmsMedia3PlayerActivity.kt`, `frontend/src/services/offlineDownloadService.js:735-742` | Vault trusts JS-supplied `leaseExpiresAtEpochMs` without verifying server `leaseToken` signature, fails open (`valid = true`) when `0L`, and skips lease check in `onResume()`. | Sign leases with asymmetric Ed25519/ES256 keypair, verify signature+claims natively with pinned public key, fail closed when `<= 0L`, and re-check in `onResume()`. |

---

## 2. P1 — High Severity Defects (8 Defects — Fix Before Production Launch)

| Bug ID | Subsystem | Exact Location | Defect Description | Concrete Fix |
|---|---|---|---|---|
| **BUG-009** | Backend Exams | `backend/src/services/assessmentService.js:612-690` | `startStudentExam` skips subscription, board, and `attempts_allowed` checks; `submitStudentExam` skips `status === 'in_progress'` (infinite resubmission) and `expires_at` timer enforcement. | Enforce active subscription, board match, attempt quota, in-progress guard, and `expires_at` server-side deadline. |
| **BUG-010** | Video / Download Auth | `playbackService.js:107-143`, `offlineDownloadService.js:681-711` | Signed stream/download tokens (15–30 min TTL) do not re-verify subscription, device, or session revocation during streaming. | Re-check active subscription/device/session state (or revocation cache) before serving stream chunks. |
| **BUG-012** | Device Restriction | `deviceService.js:38-89`, `authService.js:240`, `001_initial_schema.sql:78-94` | Non-atomic check-then-insert race on `MAX_DEVICES_PER_STUDENT=1` (no partial unique index); same-device re-login never revokes prior sessions. | Add `UNIQUE INDEX ON student_devices(user_id) WHERE is_active = TRUE`, map `23505` to `403`, and revoke prior sessions for same `(user_id, device_id)`. |
| **BUG-013** | Admin Validation | `backend/src/routes/admin.routes.js`, `adminCmsService.js:789-804` | Raw `req.body` passed without Zod validation across admin CRUD routes; `updateResource` omits 15 MB `MAX_UPLOAD_BYTES` check. | Add Zod validation middleware to all admin routes and enforce size + magic-byte checks inside `saveUploadedFile()`. |
| **BUG-014** | Performance / OOM | `adminOperationsService.js:21-52`, `studentDynamicService.js:20-50` | Admin Dashboard loads 14 full DB tables into Node.js memory; Student Home executes 13+ queries; `getLessonsForStudent` executes `2*N` N+1 queries. | Move dashboard analytics to Postgres SQL RPCs; batch/join Student Home & lesson queries. |
| **BUG-026** | Frenzine Worker Security | `frenzine downly/.../worker_service.py:60-132, 396-406`, `app.py:499,772,836` | SSRF redirect/DNS-rebinding bypass before `yt-dlp`; `callback_upload_url` not pinned to `BACKEND_INTERNAL_URL`; raw `str(e)` leaked in 500 JSON responses. | Enforce domain allowlist + redirect-hop IP verification; pin callback origin to `BACKEND_INTERNAL_URL`; sanitize 500 error responses. |
| **BUG-028** | Deployment & DB Config | `env.js:24`, `005_video_provider_sync.sql:24`, `001`–`008` migrations, root configs | No prod `render.yaml`, no `vercel.json` SPA rewrites, `SUBSCRIPTION_PLAN_CODE` defaults to inactive `CLASS10_ANNUAL_499`, `persistent_disk` missing from provider constraint, `001`–`008` lack rollbacks, `profiles.email` lacks `UNIQUE`, missing `updated_at` triggers. | Add prod `render.yaml` & `vercel.json`, update default to `CLASS10_ANNUAL_799`, add migration `012` fixing constraints/indexes/triggers, and document rollbacks. |
| **BUG-030** | Supabase Parity & Scale | `backend/src/repositories/adminStoreExtension.js:745-1069` | Supabase repository drops `board`/`search`/`action`/`entityType` filters and `scheduled` publish evaluation (masked by InMemory tests), and unbounded `.select('*')` silently truncates at 1,000 rows. | Restore full filter parity, implement `.range()` pagination + exact counts, and add PostgreSQL/Supabase staging integration tests. |

---

## 3. P2 — Medium Severity Defects (12 Defects — Hardening & Stability)

| Bug ID | Subsystem | Exact Location | Defect Summary | Recommended Fix |
|---|---|---|---|---|
| **BUG-015** | Offline Downloads | `offlineDownloadService.js:496, 648` | Signed download token placed in `?token=` URL query string (logged in proxies). | Use `X-Download-Token` header exclusively for native downloads. |
| **BUG-016** | Backend Crypto | `playbackService.js:45`, `offlineDownloadService.js:49` | Hardcoded dev fallback signing secret strings in service files. | Remove hardcoded fallbacks; enforce startup failure via `env.js`. |
| **BUG-017** | Backend Resilience | `app.js:80-87`, `student.routes.js:30-31`, `rateLimiters.js:20` | Global 20 MB JSON limit; unbounded `dedupCache`/`burstBuckets` Maps; pre-auth IP rate limiter throttles Indian CGNAT/school Wi-Fi. | Scope 20 MB limit to upload route; bound Maps with TTL/LRU; key authenticated rate limits by `userId`. |
| **BUG-018** | Admin Accounting | `adminOperationsService.js:740-783` | Complimentary admin grants fabricate `captured` Razorpay `payment_transactions` with full `price_paise`. | Record complimentary grants with `amount_paise = 0`, `provider = 'admin_manual'` or omit from `payment_transactions`. |
| **BUG-019** | Android Downloads | `Class10OfflineDownloadPlugin.kt:55, 63-74` | Activity-scoped `ExecutorService` cancels downloads in `handleOnDestroy()`. | Migrate to WorkManager + `ForegroundInfo` (`DATA_SYNC`). |
| **BUG-020** | Student Frontend | `frontend/src/services/offlineDownloadService.js:178-196` | Native download listeners close over initial `studentId` (breaks multi-account switching). | Include `studentId` in native event payload and tear down listeners on logout. |
| **BUG-021** | Android Media3 Perf | `EncryptedOfflineDataSource.kt:136-162` | No 64 KB decrypted-chunk cache causes 4×–8× redundant AES-GCM decrypts per sequential read. | Cache last decrypted 64 KB chunk in memory (wipe on `close()`). |
| **BUG-022** | Android Backup & Crypto | `AndroidManifest.xml:33-34`, `app/build.gradle` | Missing `android:dataExtractionRules` for API 31+ D2D exclusion; deprecated `security-crypto:1.1.0-alpha06`. | Add `data_extraction_rules.xml`; migrate from alpha `security-crypto` to Keystore + Tink/DataStore. |
| **BUG-023** | Android Build | `app/build.gradle`, `app/capacitor.build.gradle` | Java 17 vs Java 21 mismatch; missing `keystore.properties` silently emits unsigned release APK. | Standardize Java version and fail release builds if signing config is missing. |
| **BUG-024** | Android Hardening | `Class10OfflineDownloadPlugin.kt:90, 501-518`, `LmsMedia3PlayerActivity.kt:308`, `LmsNavigationPolicy.kt:216` | Error reports ciphertext bytes as plaintext; storage check ignores GCM overhead; unpinned HTTPS origins; `isLocalhost` lacks `BuildConfig.DEBUG` guard. | Fix plaintext byte math + overhead buffer; pin API host allowlist; guard `isLocalhost` with `BuildConfig.DEBUG`. |
| **BUG-025** | Ops & Scaling | `videoImportService.js`, `integrityService.js`, `health.routes.js`, `server.js` | Single-process in-memory queues/caches; shallow `/health`; swallowed `unhandledRejection`; no shutdown drain timeout. | Add `/health/ready` (DB+disk check), proper graceful shutdown + crash-on-unhandledRejection, and document single-node/Redis scaling path. |
| **BUG-027** | Admin Security | `adminAuthService.js:172-176`, `adminApi.js:5`, `security.js:12`, `admin-portal/src/App.jsx` | Password change doesn't revoke admin sessions; 12h JWT in `localStorage`; Helmet CSP disabled; Admin SPA routes lack client permission guards. | Revoke all sessions on password change; use `HttpOnly` cookies or short-TTL+refresh; enable CSP; add `<RequirePermission>` route guards. |

---

## 4. P3 — Low Severity & Hygiene Register (1 Grouped Entry — 6 Minor Items)

| Bug ID | Subsystem | Exact Location | Items Included |
|---|---|---|---|
| **BUG-029** | UX & Hygiene | `supabaseAuthProvider.js:17`, `LoginPage.jsx:23, 247`, `PaymentResultPage.jsx:84`, `InAppVideoPlayer.jsx:37`, `admin-portal/` | (1) Auto-confirms student email (`email_confirm: true`) without verification; (2) `rememberMe` checkbox has no effect; (3) Forgot Password has no self-service flow; (4) `PaymentResultPage` post-payment logout retention policy review; (5) Stale `AES-256-CTR` comment in `InAppVideoPlayer.jsx`; (6) Zero automated tests in `admin-portal/`. |

---

## 5. Recommended Remediation Sequence

1. **Wave 1 (P0 Blockers — ~3–5 days):** `BUG-008`, `BUG-001`, `BUG-002`, `BUG-003`, `BUG-004`, `BUG-005`, `BUG-006`, `BUG-007`, `BUG-011`.
2. **Wave 2 (P1 High Risks — ~4–6 days):** `BUG-030`, `BUG-014`, `BUG-009`, `BUG-012`, `BUG-010`, `BUG-013`, `BUG-026`, `BUG-028`.
3. **Wave 3 (P2 Hardening — ~4–5 days):** `BUG-019`, `BUG-021`, `BUG-022`, `BUG-023`, `BUG-024`, `BUG-015`, `BUG-016`, `BUG-017`, `BUG-018`, `BUG-020`, `BUG-025`, `BUG-027`.
4. **Wave 4 (P3 Polish & Test Expansion — ~2 days):** `BUG-029` + full staging & physical Android device certification.
