# Payment & Subscription Security Report (Razorpay & Entitlements)

**Audit Date:** 2026-11-30  
**Component Scope:** `backend/src/routes/payments.routes.js`, `backend/src/services/paymentService.js`, `backend/src/routes/subscriptions.routes.js`, `backend/src/services/adminOperationsService.js`, `frontend/src/pages/SubscriptionPage.jsx`, `frontend/src/pages/CheckoutPage.jsx`, `frontend/src/pages/PaymentResultPage.jsx`, `supabase/migrations/009_subscription_plans_3tier.sql`  
**Domain Score:** **30 / 100**  
**Domain Status:** **CRITICAL FAIL (4 P0 Release Blockers — Do Not Accept Real Money)**

---

## 1. Subscription Plan Rules Verification

Expected commercial plans:
- **₹200** — **30 days** (`20000` paise)
- **₹500** — **180 days** (`50000` paise)
- **₹799** — **365 days** (`79900` paise)

**Audit Findings:**
- `supabase/migrations/009_subscription_plans_3tier.sql` correctly seeds all three active plans (`CLASS10_MONTHLY_200`, `CLASS10_HALF_YEARLY_500`, `CLASS10_ANNUAL_799`) and deactivates the legacy ₹499 plan.
- **Config Drift (`BUG-028`):** `backend/src/config/env.js:24` still defaults `SUBSCRIPTION_PLAN_CODE` to `'CLASS10_ANNUAL_499'`, causing fallback lookups to reference an inactive legacy plan if the environment variable is omitted.

---

## 2. Critical P0 Payment & Subscription Blockers

### `BUG-002` [P0 — Critical] Creating a New/Renewal Order Immediately Locks Out Actively Paying Students
- **Location:** `backend/src/services/paymentService.js:254-301` (`createOrder`) & `getStatus()` / `assertActiveSubscription()`
- **Evidence:** When a student initiates checkout (`POST /api/v1/payments/create-order`), `paymentService.js` unconditionally inserts a **new row** into `subscriptions` with `status: 'pending'` and `created_at: NOW()`. Meanwhile, entitlement checks (`getStatus()`, `assertActiveSubscription()`) fetch `store.getLatestSubscription(userId)` ordered by `created_at DESC`.
- **Exploit / Failure Scenario:**
  1. Student purchases the ₹799 (365-day) plan and has 300 days remaining (`status = 'active'`).
  2. Student taps "Renew" or "Explore Plans" and clicks "Pay" to view Razorpay checkout, then cancels or experiences a UPI failure.
  3. Because the newly inserted `pending` subscription row is newer than their `active` row, **`getLatestSubscription()` now returns `status = 'pending'`**—immediately locking a paying customer out of all lessons, videos, and downloads!
- **Remediation:**
  1. Do **NOT** create a `subscriptions` row when creating a Razorpay order; store `plan_id` / `plan_code` only on `payment_transactions` until payment is cryptographically verified/captured.
  2. Query active entitlements via `status = 'active' AND expires_at > NOW()` (ordered by `expires_at DESC`), not merely the most recently inserted row.
  3. On valid renewal capture while an active subscription exists, **extend** `expires_at = GREATEST(current_expires_at, NOW()) + duration_days` rather than losing remaining paid days.

### `BUG-003` [P0 — Critical] Razorpay Webhook Omits Amount/Currency Verification & Fails to Revoke Refunded Subscriptions
- **Location:** `backend/src/services/paymentService.js:632-638, 665-676, 717-730`
- **Evidence:**
  1. **Missing Amount & Currency Verification on Webhook Capture (`lines 665-676`):** On `payment.captured` / `order.paid` webhook events, the handler verifies HMAC signature (`X-Razorpay-Signature` against raw body — good) and matches `orderId`, but **never verifies** that `paymentEntity.amount === tx.amount_paise` and `paymentEntity.currency === 'INR'`.
  2. **Broken `refund.created` Order Resolution (`lines 632-638, 717-730`):** Razorpay's `refund.created` webhook payload nests the refund under `payload.refund.entity` (containing `payment_id`, NOT `order_id` directly on `refund.entity`). The handler extracts `orderId` only from `paymentEntity?.order_id || orderEntity?.id`, finds `orderId = null`, and returns `{ ignored: true, reason: 'no_order_id' }` **without looking up the transaction by `razorpay_payment_id` and without revoking the refunded subscription**.
- **Impact:** Refunded customers retain full paid access for up to 365 days; partial/mismatched currency webhook events could activate full annual plans.
- **Remediation:**
  1. Strictly assert `Number(paymentEntity.amount) === Number(tx.amount_paise)` and `String(paymentEntity.currency).toUpperCase() === 'INR'` before activating any subscription.
  2. For `refund.created` / `refund.processed` / `payment.dispute.created`, resolve `payment_transactions` by `razorpay_payment_id` (from `payload.refund.entity.payment_id`) when `order_id` is absent, mark transaction `refunded`, revoke the linked subscription, and invalidate offline leases.

### `BUG-004` [P0 — Critical] Non-Atomic Payment Capture + Subscription Activation & Incomplete Webhook Idempotency
- **Location:** `backend/src/services/paymentService.js:356-452, 665-788`
- **Evidence:**
  1. `/payments/verify` and `/payments/webhook` frequently arrive within milliseconds of each other from the Android client and Razorpay servers. Both perform non-transactional read-check-update sequences across `payment_transactions` and `subscriptions`.
  2. If `updatePaymentTransaction(captured)` succeeds and `activateSubscription()` fails (e.g., transient DB error or Render restart), the student is charged real INR while their subscription stays `pending` permanently, and subsequent retries see `tx.status === 'captured'` and skip activation.
  3. Webhook idempotency relies on a single `webhook_event_id` column on `payment_transactions`, which gets overwritten when multiple distinct lifecycle events arrive for the same order (`order.paid` → `payment.captured` → `refund.created`).
- **Remediation:** Move capture + subscription activation/extension into a single PostgreSQL transactional RPC (`SELECT ... FOR UPDATE` on `payment_transactions`), and persist every processed `x-razorpay-event-id` in a dedicated `processed_webhook_events` table with a primary key constraint.

### `BUG-005` [P0 — Critical] Hardcoded "Razorpay Test Mode / NO REAL CHARGE" Banner in Production Student Checkout
- **Location:** `frontend/src/pages/CheckoutPage.jsx:299-320, 411, 477`
- **Evidence:** Production builds unconditionally display `"Razorpay Test Mode"`, `"NO REAL CHARGE"`, and `"No live Razorpay charges are executed in Test Mode"` directly on the checkout screen.
- **Impact:** Severe consumer deception, immediate bank/UPI disputes, Razorpay merchant suspension risk, and payment compliance failure.
- **Remediation:** Condition test-mode banners strictly on backend-returned `isTestMode` (`keyId.startsWith('rzp_test_')`) and display clear live INR billing disclosure + refund/cancellation policy in production.

---

## 3. Additional Payment & Entitlement Findings

- **`BUG-010` (P1 — Mid-Stream Revocation Gap):** Revoking a subscription on refund or admin action does not immediately terminate already-issued 15–30 minute signed video/download tokens.
- **`BUG-018` (P2 — Revenue Accounting Corruption):** `adminOperationsService.js:740-783` inserts synthetic `captured` Razorpay rows with full `plan.price_paise` when admins grant complimentary subscriptions, inflating revenue metrics and breaking Razorpay reconciliation.
- **Positive Controls Verified:**
  - Server-side plan pricing lookup (`paymentService.js` ignores client-supplied amounts during order creation).
  - Raw request body capture (`express.raw`) properly configured on `/api/v1/payments/webhook` for exact HMAC-SHA256 verification.
  - Constant-time HMAC comparison (`crypto.timingSafeEqual`) used for Razorpay signature verification.
  - Frontend never activates a subscription locally without calling backend `/verify` or receiving verified status.
  - **Google Play Billing Policy Note:** Selling digital courses/subscriptions inside an Android APK distributed on **Google Play** requires compliance with Google Play's Payments Policy (Google Play Billing Library for in-app digital content purchases, or User Choice Billing in eligible regions like India where Razorpay may be offered alongside Google Play Billing with required declarations). Direct sideloaded APKs outside Google Play are unaffected, but Play Store submission requires explicit billing policy compliance review.

---

## 4. Untested / Blocked Payment Scenarios

- Live Razorpay sandbox/production checkout modal in Capacitor Android WebView (UPI intent return, Netbanking redirect, card 3DS): **NOT EXECUTED**.
- Live Razorpay webhook retry storm & out-of-order event delivery (`payment.captured` before `/verify`, `refund.created`): **NOT EXECUTED**.
- Backend `phase3_razorpay_payments.test.js` & Frontend `phase3_razorpay_payments.test.jsx`: **BLOCKED** (no `node_modules`).
