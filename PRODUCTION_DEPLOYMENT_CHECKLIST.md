# Production Deployment Checklist — Class 10 SSC LMS

**Audit Date:** 2026-11-30  
**Target Production Services (Do NOT deploy until every P0 & P1 gate below is PASSED):**
- Production Supabase Project: `hxllgasepsxrpsonljct`
- Production Render Service: `srv-dc41v1vf3r2c73a29agg`

---

## 1. Code & Security Remediation Gate (Mandatory Pre-Deploy)

- [ ] **BUG-001** fixed: `authService.js` uses `resolvedEmail` (verified via test for Auth user missing `profiles`).
- [ ] **BUG-002** fixed: Order creation no longer inserts `pending` `subscriptions`; active paid users cannot be locked out by abandoned renewals; renewals extend `expires_at`.
- [ ] **BUG-003** fixed: Razorpay webhook validates exact `amount_paise` + `INR` and revokes subscriptions on `refund.created` / `refund.processed` via `payment_id` lookup.
- [ ] **BUG-004** fixed: Atomic PostgreSQL RPC activates subscriptions inside a single transaction + `processed_webhook_events` deduplication table deployed.
- [ ] **BUG-005** fixed: Hardcoded `"Razorpay Test Mode / NO REAL CHARGE"` banners removed from production `CheckoutPage.jsx`.
- [ ] **BUG-006** fixed: `POST /api/v1/curriculum/videos/sync` removed from student routes (or restricted to `requireAdmin`).
- [ ] **BUG-007** fixed: `assertSubjectScope` fails closed when `assigned_subject_ids` is empty; `reorderLessons` enforces subject scope.
- [ ] **BUG-008** fixed: `package-lock.json` committed for `backend/`, `frontend/`, and `admin-portal/`; Docker & Render `npm ci` builds succeed cleanly.
- [ ] **BUG-011** fixed: Offline leases signed with asymmetric Ed25519/ES256 key, verified natively in `OfflineVideoVault.kt`, fail-closed on `0L`/missing token, re-checked in `LmsMedia3PlayerActivity.onResume()`.
- [ ] **All 8 P1 High defects fixed:** `BUG-009` (exams), `BUG-010` (stream revocation), `BUG-012` (device unique index + session revocation), `BUG-013` (Zod + upload limit), `BUG-014` (SQL RPC analytics & Student Home batching), `BUG-026` (worker SSRF & callback pin), `BUG-028` (config/schema hygiene), `BUG-030` (Supabase pagination & filter parity).

---

## 2. Automated Test & Security Scan Gate (Staging)

- [ ] `cd backend && npm ci && npm audit --omit=dev && npm test` — 100% PASS, 0 Critical/High CVEs.
- [ ] New **Supabase Staging Integration Tests** pass against staging DB (`ycaouelfbmxxooaoytxt`) verifying board filters, search, scheduled publish, pagination >1,000 rows, atomic payment RPC, and single-device unique constraint race.
- [ ] `cd frontend && npm ci && npm audit --omit=dev && npm test && npm run build` — 100% PASS.
- [ ] `cd admin-portal && npm ci && npm audit --omit=dev && npm test && npm run build` — 100% PASS (including new Admin Portal unit tests).
- [ ] `cd "frenzine downly/frenzine downly" && pip install -r requirements.txt && pip-audit -r requirements.txt && pytest -v` — 100% PASS.
- [ ] `cd frontend/android && gradle :app:testDebugUnitTest :app:assembleRelease` (and `:app:bundleRelease` for Play Store) — 100% PASS with production upload keystore.
- [ ] Docker image builds pass locally/CI for both `backend/Dockerfile` and `frenzine downly/frenzine downly/Dockerfile`.

---

## 3. Infrastructure & Environment Configuration Gate

### 3.1 Supabase (`hxllgasepsxrpsonljct`)
- [ ] Take manual pre-migration database snapshot / confirm Point-in-Time Recovery (PITR) is active.
- [ ] Apply tested migrations (`001`–`012+`) cleanly in order; verify all RLS policies active on every table.
- [ ] Verify 3 commercial plans active in `subscription_plans`: ₹200 (30d), ₹500 (180d), ₹799 (365d), and legacy ₹499 inactive.
- [ ] Seed initial Super Admin account with high-entropy password (NOT `Admin@1234`) and verify audit logging.

### 3.2 Render Backend (`srv-dc41v1vf3r2c73a29agg`) & Private Worker
- [ ] Upgrade backend tier to ≥2 GB RAM (Render Standard) and persistent disk to ≥100 GB (`/var/data`) with disk usage alerting at 75% / 85% / 95%.
- [ ] Deploy Frenzine Downly as a **Render Private Service** (zero public internet exposure, ≥1–2 GB RAM), pinned to `BACKEND_INTERNAL_URL`.
- [ ] Set all production env vars: `NODE_ENV=production`, `MAX_DEVICES_PER_STUDENT=1`, `SUBSCRIPTION_PLAN_CODE=CLASS10_ANNUAL_799`, fresh 256-bit JWT/signing/worker secrets, Ed25519 private lease signing key, `RAZORPAY_KEY_ID=rzp_live_*`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, strict `ALLOWED_ORIGINS`.
- [ ] Configure Render health check path to `/api/v1/health/ready` (verifying DB + disk writability).

### 3.3 Admin Portal & Student Web (Vercel / Render Static)
- [ ] Add `vercel.json` SPA rewrites (or verify Render rewrite rules) so deep links never 404.
- [ ] Set `VITE_API_BASE_URL` to production HTTPS Render API URL.
- [ ] Verify strict CSP, HSTS, `X-Frame-Options: DENY`, and `X-Content-Type-Options: nosniff` headers.

### 3.4 Razorpay Live Dashboard
- [ ] Enable live webhook endpoint `https://<prod-api>/api/v1/payments/webhook` with matching `RAZORPAY_WEBHOOK_SECRET`.
- [ ] Subscribe strictly to: `payment.captured`, `order.paid`, `payment.failed`, `refund.created`, `refund.processed`.
- [ ] Execute a live ₹1 (or ₹200) end-to-end smoke transaction + full refund and confirm automatic activation and automatic revocation.

---

## 4. Physical Android Device Certification Gate

Test signed release APK on at least **3 physical devices** (e.g., Android 10/11 budget 3 GB RAM, Android 12/13 mid-range, Android 14/15 flagship):
- [ ] Fresh install → Welcome → Signup → Plan Select → Checkout (verify **NO Test Mode banner**) → Payment → Login → Dashboard → Video playback.
- [ ] Second device login rejected (`MAX_DEVICES_PER_STUDENT=1`); device replacement/revocation invalidates Device 1 immediately.
- [ ] Offline download: `Download Video` → live progress → Pause → app background/kill → Resume at chunk boundary → `Watch Now`.
- [ ] Offline security: File Manager & Gallery show zero playable videos; copying `.enc` fails in VLC/MX Player; Airplane Mode playback succeeds within 7-day lease; setting system clock backward triggers rollback lockout; expired lease blocks playback even after `onResume()`.
- [ ] Screen protection: Screenshot blocked (`FLAG_SECURE`), screen recording pauses video and shows warning overlay, dynamic student watermark visible.
- [ ] Google Play Policy: Verify Google Play Billing / User Choice Billing compliance if distributing via Google Play Store.

---

## 5. Post-Launch Monitoring & Rollback Plan

- [ ] Configure uptime monitoring + Slack/PagerDuty alerts on `/api/v1/health/ready`, 5xx error rate (>1%), Razorpay webhook failures, disk usage (>80%), and OOM restarts.
- [ ] Keep previous Render container image tag & Supabase PITR timestamp recorded for <15-minute rollback.
- [ ] Schedule monthly `yt-dlp` worker compatibility check and quarterly dependency/CVE audit.
