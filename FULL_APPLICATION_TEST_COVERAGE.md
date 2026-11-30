# Full Application Test Coverage & Verification Matrix

**Audit Date:** 2026-11-30  
**Environment Audited:** Linux container (Node.js `v22.23.4`, npm `10.9.9`, Python `3.11.2`, FFmpeg/FFprobe `4.4.2`, Gradle `9.3.1`, Android SDK 36; NO ADB, NO Android Emulator, NO `node_modules`, NO Python virtualenv).

---

## 1. Execution Summary (Verified vs Blocked)

This audit strictly distinguishes **executed checks**, **static code inspection**, and **blocked/unexecuted runtime tests**. No test results are fabricated.

| Verification Layer | Total Discovered | Executed & Passed | Executed & Failed | Blocked / Not Executed | Blocking Reason |
|---|---:|---:|---:|---:|---|
| Backend JS Syntax (`node --check`) | 51 files | **51** | 0 | 0 | Executed directly |
| Worker Python Syntax (`py_compile`) | 2 files | **2** | 0 | 0 | Executed directly |
| Static Secret & Hardcoded URL Scan | Entire Repo | **1** | 0 | 0 | Executed directly |
| Backend Vitest Suites (`backend/tests/`) | 16 files | 0 | 0 | **16 BLOCKED** | `ERR_MODULE_NOT_FOUND: vitest` (no `node_modules`) |
| Student Frontend Vitest Suites (`frontend/src/test/`) | 10 files | 0 | 0 | **10 BLOCKED** | No `node_modules` installed |
| Android JVM Unit Tests (`frontend/android/app/src/test/`) | 6 files | 0 | 0 | **6 BLOCKED** | `capacitor.settings.gradle` requires `../node_modules/@capacitor/*` |
| Worker Python Unit Tests (`frenzine downly/.../tests/`) | 1 file | 0 | 0 | **1 BLOCKED** | `ModuleNotFoundError: No module named 'flask'` |
| Admin Portal Unit/UI Tests (`admin-portal/`) | **0 files** | 0 | 0 | **0 (MISSING)** | No test suite exists in `admin-portal/` |
| Staging E2E / Razorpay Live / Physical Android Device | — | 0 | 0 | **NOT EXECUTED** | No ADB/emulator; staging/prod untouched by policy |

---

## 2. Existing Automated Test Suite Inventory

### 2.1 Backend Tests (`backend/tests/` — 16 Suites + 1 Harness)
All backend tests use `vitest` + `supertest` against **`InMemoryDataStore`** (via `backend/tests/helpers/testHarness.js`), **NOT** against real PostgreSQL/Supabase.

| File | Primary Coverage | Status in Audit Env | Critical Blind Spot Identified |
|---|---|---|---|
| `phase1.auth_devices.test.js` | Signup, login, single-device enforcement | BLOCKED (`vitest`) | Does not test Auth user missing `profiles` row (`BUG-001`) or concurrent device insert race (`BUG-012`) |
| `phase2_onboarding_and_plans.test.js` | Onboarding & ₹200/₹500/₹799 plans | BLOCKED (`vitest`) | Runs on InMemory store; misses legacy `env.js` plan default (`BUG-028`) |
| `phase2.subscription_playback.test.js` | Subscription gating & signed playback | BLOCKED (`vitest`) | Does not test mid-stream revocation (`BUG-010`) |
| `phase3_razorpay_payments.test.js` | Order creation, HMAC verify, webhook | BLOCKED (`vitest`) | Does not test active subscriber creating new order (`BUG-002`), webhook amount mismatch, or `refund.created` (`BUG-003`) |
| `phase4_learning_experience.test.js` | Curriculum, progress, quizzes | BLOCKED (`vitest`) | Misses exam subscription/attempt/timer bypasses (`BUG-009`) |
| `phase5_e2e_integration.test.js` | End-to-end student journey | BLOCKED (`vitest`) | InMemory only |
| `phase6.performance_load.test.js` | In-memory latency smoke test | BLOCKED (`vitest`) | Does not test Supabase 1,000-row truncation (`BUG-030`) or 14-table scan (`BUG-014`) |
| `phase6_storage_and_playback_bridge.test.js` | Private disk video storage & streaming | BLOCKED (`vitest`) | Does not test student access to `/curriculum/videos/sync` (`BUG-006`) |
| `phase7_video_sync_and_stream.test.js` | Video sync & Range streaming | BLOCKED (`vitest`) | InMemory only |
| `phase8_admin_portal_e2e.test.js` | Admin auth, RBAC, CMS, analytics | BLOCKED (`vitest`) | Misses fail-open `assigned_subject_ids: []` (`BUG-007`) and Supabase filter drift (`BUG-030`) |
| `phase8_staging_remediation.test.js` | Staging hardening regression | BLOCKED (`vitest`) | InMemory only |
| `phase9_gamified_video_mcq.test.js` | Interactive video MCQ checkpoints | BLOCKED (`vitest`) | InMemory only |
| `phase10_video_security.test.js` | Watermark & security event logging | BLOCKED (`vitest`) | InMemory only |
| `phase12_offline_video_downloads.test.js` | Offline manifest, signed stream, lease | BLOCKED (`vitest`) | Misses fail-open lease `0L` (`BUG-011`) and token-in-query-string (`BUG-015`) |
| `phase13_video_url_import.test.js` | Admin URL import orchestration | BLOCKED (`vitest`) | Mocks worker HTTP; does not test real FFmpeg/SSRF (`BUG-026`) |
| `phase15_3_internal_transfer_recovery.test.js` | 64 KB upload stream & recovery | BLOCKED (`vitest`) | InMemory only |

> **Architectural Testing Gap:** Because 100% of backend tests execute against `InMemoryDataStore` instead of Supabase PostgreSQL, critical production-only bugs in `attachSupabaseAdminMethods` (`BUG-030`: dropped `board`/`search`/`action` filters, missing `scheduled` publish evaluation, and silent 1,000-row PostgREST truncation) pass CI undetected.

### 2.2 Student Frontend Tests (`frontend/src/test/` — 10 Suites)
- `phase2_welcome_signup_plans.test.jsx`
- `phase3_learning.test.jsx`
- `phase3_razorpay_payments.test.jsx`
- `phase4_learning_experience.test.jsx`
- `phase4_video_player.test.jsx`
- `phase5_e2e_journey.test.jsx`
- `phase6_auth_lifecycle.test.jsx`
- `phase10_security_and_gamified_mcq.test.jsx`
- `phase12_offline_video_downloader.test.jsx`
- `phase13_admin_video_import_ui.test.jsx`
- **Status:** All 10 BLOCKED (no `frontend/node_modules`). Note that `phase3_razorpay_payments.test.jsx` did not flag the hardcoded `"Razorpay Test Mode / NO REAL CHARGE"` production UI (`BUG-005`).

### 2.3 Android Native JVM Unit Tests (`frontend/android/app/src/test/` — 6 Files)
- `AuthenticatedChunkedCipherTest.kt`
- `OfflineCryptoEngineTest.kt`
- `OfflineIntegrationAndSecurityTest.kt`
- `LmsNavigationPolicyTest.kt`
- `ScreenCaptureProtectionManagerTest.kt`
- `ExampleUnitTest.java`
- **Status:** BLOCKED (Capacitor Gradle includes `../node_modules/@capacitor/*` projects). Note: No instrumented/physical-device tests exist for real Android Keystore `StrongBox`/TEE, `FLAG_SECURE`, Android 14 `ScreenCaptureCallback`, or WorkManager background resilience.

### 2.4 Frenzine Downly Worker Tests (`frenzine downly/frenzine downly/tests/` — 1 File)
- `test_worker.py` — **BLOCKED** (`ModuleNotFoundError: No module named 'flask'`).

### 2.5 Admin Portal Tests (`admin-portal/`)
- **0 test files exist.** No Vitest, Jest, or Playwright suite is configured in `admin-portal/package.json`.

---

## 3. End-to-End Business Rule Traceability Matrix

| Business Requirement | Code Audit Status | Verification Result | Related Bugs |
|---|---|---|---|
| Plans: ₹200 (30d), ₹500 (180d), ₹799 (365d) | Verified in `009_subscription_plans_3tier.sql` & `paymentService.js` | **PARTIAL FAIL** — Plans exist, but `env.js` defaults to legacy `499`, checkout displays Test Mode banner, renewal locks out active student | `BUG-002`, `BUG-005`, `BUG-028` |
| Server-side payment verification only | Verified in `payments.routes.js` & `paymentService.js` | **FAIL** — HMAC checked on `/verify`, but webhook omits amount/currency check, refunds broken, non-atomic activation | `BUG-003`, `BUG-004` |
| Full Student Journey (Welcome → Video Player) | Verified across `frontend/src/pages/*` & `backend/src/routes/*` | **FAIL** — Login crashes if profile missing; checkout shows Test Mode; exams bypass subscription | `BUG-001`, `BUG-005`, `BUG-009` |
| One device per student (`MAX_DEVICES_PER_STUDENT=1`) | Verified in `deviceService.js` & `001_initial_schema.sql` | **PARTIAL FAIL** — Logic exists, but race condition (no partial unique DB index) & unlimited same-device sessions | `BUG-012` |
| Offline Video: AES-256-GCM 64 KB + Keystore + `noBackupFilesDir` | Verified in `AuthenticatedChunkedCipher.kt`, `OfflineCryptoEngine.kt`, `OfflineVideoVault.kt` | **PASS (Crypto Core)** / **FAIL (Lease & Lifecycle)** — Core crypto is sound, but lease fails open & unverified; no WorkManager | `BUG-011`, `BUG-019`, `BUG-021`, `BUG-022` |
| Offline UI: Download → Pause/Resume/Cancel/Retry → Watch Now | Verified in `LessonDetailsScreen.jsx`, `VideoDownloadButton.jsx`, `Class10OfflineDownloadPlugin.kt` | **PARTIAL PASS** — UI state machine correct; error metrics & multi-account listener have bugs | `BUG-019`, `BUG-020`, `BUG-024` |
| Video Ingestion: Admin-only Frenzine → 64 KB stream → Backend disk | Verified in `videoImportService.js`, `worker_service.py`, `admin.routes.js` | **PARTIAL FAIL** — Architecture avoids S3/R2/Supabase Storage and isolates students, but worker has SSRF/callback gaps and student sync route leak | `BUG-006`, `BUG-026` |
| Android Backup Disabled & Screen Capture Protection | Verified in `AndroidManifest.xml`, `MainActivity.kt`, `LmsMedia3PlayerActivity.kt`, `ScreenCaptureProtectionManager.kt` | **PARTIAL PASS** — `allowBackup=false` + `FLAG_SECURE` + API 34/35 hooks present, but missing `dataExtractionRules` for API 31+ D2D transfers | `BUG-022` |

---

## 4. Mandatory Test Execution Gate Before Release

Before any release approval, the following commands MUST be executed cleanly in CI / staging with 100% pass rate:
1. `cd backend && npm ci && npm test` (plus new Supabase staging integration tests covering `attachSupabaseAdminMethods`).
2. `cd frontend && npm ci && npm test && npm run build`.
3. `cd admin-portal && npm ci && npm run build` (plus newly added Admin RBAC/CMS unit tests).
4. `cd "frenzine downly/frenzine downly" && pip install -r requirements.txt && pytest -v`.
5. `cd frontend/android && gradle :app:testDebugUnitTest :app:assembleRelease` (with valid `keystore.properties`).
6. Physical Android device matrix QA (Android 10, 12, 14, 15; low-RAM 2–3 GB device + modern device) covering download pause/resume/kill, airplane-mode playback, clock rollback, lease expiry, `FLAG_SECURE`, and Razorpay real-money ₹1/live sandbox checkout & refund.
