# Student Application QA Report (React + Capacitor Web & Android Shell)

**Audit Date:** 2026-11-30  
**Component Scope:** `frontend/src/` (Pages, Contexts, Services, Offline & Video Components, Routing, API Client)  
**Domain Score:** **52 / 100**  
**Domain Status:** **FAIL (Release-Blocking Defects Present)**

---

## 1. End-to-End Student Journey Audit

Target flow: **Welcome → Signup → Subscription Plan → Payment → Payment Success → Login → Dashboard → Subjects → Chapters → Lessons → Video Player**

| Stage | Primary Files Audited | Static Assessment | Findings |
|---|---|---|---|
| **Welcome & Routing** | `App.jsx`, `AppLayout.jsx`, `config/env.js` | PASS with caveats | Clean lazy/route separation; guarded routes enforce auth state. |
| **Signup** | `SignupPage.jsx`, `AuthContext.jsx` | PARTIAL PASS | Client validation present; duplicate account handled via backend `409`. Backend auto-confirms email (`BUG-029`). |
| **Subscription Plan Selection** | `SubscriptionPage.jsx` | PASS | Fetches live `/api/v1/payments/plans` (₹200/30d, ₹500/180d, ₹799/365d). |
| **Payment Checkout** | `CheckoutPage.jsx` | **CRITICAL FAIL** | **Hardcoded `"Razorpay Test Mode"` / `"NO REAL CHARGE"` banners and CTA copy** (`BUG-005`). Initiating renewal order breaks existing active subscription (`BUG-002`). |
| **Payment Success** | `PaymentResultPage.jsx` | PARTIAL PASS | Polls/verifies backend order status before showing success. Forces logout with `retentionPolicy: 'keep_encrypted_bound_to_student'` (`BUG-029`). |
| **Login & Session Persistence** | `LoginPage.jsx`, `apiClient.js`, `AuthContext.jsx` | **FAIL** | Backend crashes with 500 for auth users missing `profiles` row (`BUG-001`). `rememberMe` checkbox is non-functional (`BUG-029`). Forgot Password shows static support text only (`BUG-029`). Refresh-token rotation handled in `apiClient.js`. |
| **Dashboard / Home** | `DashboardPage.jsx` | PARTIAL PASS | Displays greeting, quick access, subjects, streak/progress; backed by slow 13+-query endpoint (`BUG-014`). |
| **Subjects & Chapters** | `CoursesPage.jsx`, `SubjectDetailPage.jsx`, `ChapterDetailPage.jsx` | PARTIAL PASS | Clean navigation hierarchy; subject/chapter locking reflects subscription flag. |
| **Lesson & Offline Download** | `LessonPlayerPage.jsx`, `LessonDetailsScreen.jsx`, `VideoDownloadButton.jsx`, `MyDownloadsScreen.jsx`, `offlineDownloadService.js` | **FAIL** | Correctly enforces `Download Video` → progress/pause/cancel → `Watch Now` state machine. However, native event listener binds stale `studentId` closure (`BUG-020`), lease check fails open when `0` (`BUG-011`), and Android downloads cancel on Activity destroy (`BUG-019`). |
| **Video Playback (Online & Offline)** | `LMSVideoPlayer.jsx`, `InAppVideoPlayer.jsx` | PARTIAL PASS | Private streams launch Native Media3 on Android and custom HTML5 `<video controlsList="nodownload">` on web; dynamic watermark & screen-capture pause overlay integrated. Legacy `youtube_unlisted` fallback remains in `LMSVideoPlayer.jsx`. |
| **Quizzes, Progress, Revision & Profile** | `QuizPage.jsx`, `ProgressPage.jsx`, `RevisionZonePage.jsx`, `ProfileSettingsPage.jsx` | PARTIAL PASS | Functional UI; exam endpoints lack server-side subscription, attempt-limit & timer guards (`BUG-009`). |

---

## 2. Detailed Defect Findings (Student Frontend)

### `BUG-005` [P0 — Critical] Hardcoded "Razorpay Test Mode / NO REAL CHARGE" Banner & Copy in Production Checkout
- **Location:** `frontend/src/pages/CheckoutPage.jsx:299-320, 411, 477`
- **Evidence:** The checkout page unconditionally renders UI banners and notices stating `"Razorpay Test Mode"`, `"NO REAL CHARGE"`, and `"No live Razorpay charges are executed in Test Mode"` regardless of `import.meta.env.MODE` or Razorpay key prefix (`rzp_live_` vs `rzp_test_`).
- **Impact:** In production with live Razorpay keys, paying students and parents are explicitly told they will NOT be charged while real INR payments are debited—creating immediate payment disputes, chargebacks, consumer-protection liability, and Google Play policy risk.
- **Remediation:** Derive test-mode indicator strictly from backend order response (`isTestMode: keyId.startsWith('rzp_test_')`) and remove all hardcoded `"NO REAL CHARGE"` / `"Test Mode"` copy when live keys are active.

### `BUG-020` [P2 — Medium] Stale `studentId` Closure in Native Offline Download Event Listener
- **Location:** `frontend/src/services/offlineDownloadService.js:178-196`
- **Evidence:** Native Capacitor event listeners (`downloadProgress`, `downloadState`) are registered once using a module-level guard and capture the initial `studentId` in the callback closure.
- **Impact:** If Student A logs out and Student B logs into the same Android device/session without force-killing the app, download progress and completion events emit under Student A's ID instead of Student B's ID, causing UI freeze at 0% or missing `Watch Now` transitions.
- **Remediation:** Pass `studentId` in the native event payload from `Class10OfflineDownloadPlugin.kt` and read `evt.studentId` directly rather than closing over a single session variable, or tear down and re-register listeners on logout/login.

### `BUG-011` (Frontend Component) [P0 — Critical] Fail-Open Offline Lease Check
- **Location:** `frontend/src/services/offlineDownloadService.js:735-742`
- **Evidence:** When `leaseExpiresAtEpochMs` is missing or `0`, `isOfflineLeaseValid()` returns `{ valid: true }` instead of failing closed.
- **Impact:** Combined with the matching fail-open bug in `OfflineVideoVault.kt`, corrupted or stripped lease metadata grants indefinite offline access even after subscription expiry.
- **Remediation:** Fail closed (`valid: false`, reason `'OFFLINE_LEASE_MISSING'`) whenever `leaseExpiresAtEpochMs <= 0` or `leaseToken` is empty.

### `BUG-029` [P3 — Low] Minor Student UX & Hygiene Defects
1. **Non-Functional `rememberMe` Checkbox (`LoginPage.jsx:23`):** State is toggled in UI but never transmitted to `/auth/login` or used to alter token persistence TTL/storage.
2. **No Self-Service Password Reset (`LoginPage.jsx:247`):** "Forgot Password?" only displays static instructions to contact support—high support burden for Class 10 students.
3. **Post-Payment Logout Policy (`PaymentResultPage.jsx:84`):** Passes `retentionPolicy: 'keep_encrypted_bound_to_student'` during post-payment logout flow; confirm intended behavior if user switches accounts immediately after checkout.
4. **Stale Encryption Comment (`InAppVideoPlayer.jsx:37`):** Docblock references `"AES-256-CTR"` while native vault uses AES-256-GCM 64 KB chunks.

---

## 3. Security & Privacy Checks (Student App)

- **Auth Token Storage:** `apiClient.js` uses Capacitor Preferences on native Android and browser storage on web; auto-refreshes expired access tokens on `401` with single-flight promise deduplication.
- **No Direct External Video URLs:** Verified `LessonDetailsScreen.jsx` and `InAppVideoPlayer.jsx` never expose Facebook, Frenzine Downly, or raw storage filesystem paths to students.
- **URL Validation (`LMSVideoPlayer.jsx:49-67`):** `isAllowedOwnStreamUrl` restricts HTTP loopback (`localhost`/`10.0.2.2`) to dev/test builds and requires `https://` or `/api/` in production. However, it still allows *any* `https://` origin rather than pinning to `APP_CONFIG.apiBaseUrl` (see `BUG-024`).
- **XSS / Raw HTML:** No `dangerouslySetInnerHTML` usages found in audited student pages.

---

## 4. Blocked Runtime Verification

- **Vitest Suite (`frontend/src/test/`, 10 files):** BLOCKED (no `node_modules`).
- **Responsive Mobile WebView & Keyboard/Safe-Area Testing:** NOT EXECUTED (requires browser/emulator).
- **Razorpay Checkout SDK Modal on Android WebView:** NOT EXECUTED (requires physical device + staging backend).
