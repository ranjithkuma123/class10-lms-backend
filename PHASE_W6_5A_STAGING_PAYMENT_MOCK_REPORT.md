# PHASE W6.5A — SAFE STAGING PAYMENT MOCK REPORT

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Completed At:** 2026-12-03 (`09:45 +05:30` / `04:15Z`)  
**Execution Scope:** Local implementation & automated verification ONLY (zero Render service creation, zero Git push, zero remote deployment, zero production changes).  
**Final Status:** **`LOCAL IMPLEMENTATION COMPLETE — PRODUCTION UNTOUCHED`**

---

## 1. Strict Safety & Environment Gating Verification

| Safety Rule | Implementation & Verified Guarantee | Source Evidence |
|---|---|---|
| **Production Mock Prohibition** | `loadEnv()` and `isStagingMockPaymentEnabled()` unconditionally reject `STAGING_PAYMENT_PROVIDER=mock` whenever `LMS_ENVIRONMENT === 'production'` (or when omitted alongside `NODE_ENV=production`). | [env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js#L168-L195), [stagingMockPaymentProvider.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/stagingMockPaymentProvider.js#L11-L36) |
| **Development Mock Prohibition** | `loadEnv()` rejects `STAGING_PAYMENT_PROVIDER=mock` in `development` (and in `test` unless explicit `ALLOW_STAGING_PAYMENT_MOCK_IN_TEST=true` with `NODE_ENV=test` & `LMS_ENVIRONMENT=test`). | [env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js#L179-L189) |
| **Staging Deployment Allowance (`NODE_ENV=production`)** | Permitted strictly when `LMS_ENVIRONMENT=staging` AND `STAGING_PAYMENT_PROVIDER=mock` (even with `NODE_ENV=production` on Render). Razorpay secrets (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) are not required only in this explicit mode, eliminating fake/placeholder Razorpay keys. | [env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js#L172-L207), [server.js](file:///d:/Downloads/Android%20apk%20file/backend/src/server.js#L23-L34) |
| **Production Razorpay Preservation** | When `STAGING_PAYMENT_PROVIDER` defaults to `'razorpay'` (or in `production`), `loadEnv()` enforces the original `min(8)` validation on all 3 Razorpay keys; `RazorpayGateway`, `PaymentService.verifyPayment()`, and `PaymentService.handleWebhook()` remain untouched. | [env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js#L196-L208), [paymentService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/paymentService.js#L102-L130) |

---

## 2. Implemented Changes & Architecture

| File | Purpose & Behavior |
|---|---|
| [backend/src/services/stagingMockPaymentProvider.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/stagingMockPaymentProvider.js) *(Created)* | Isolated `StagingMockPaymentProvider` class (`provider: 'staging_mock'`). Generates `order_stg_mock_*` orders with server-held `mockServerNonce`, enforces test-account allowlist if `STAGING_MOCK_ALLOWED_EMAILS` is configured, validates ownership & integer `amountPaise`, rejects terminal-failed order replays, and signs/verifies server-side HMAC proof (`JWT_ACCESS_SECRET` + `c10lms:stg_mock:v1`). |
| [backend/src/config/env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js) | Added `STAGING_PAYMENT_PROVIDER` (`razorpay` default \| `mock`) and `STAGING_MOCK_ALLOWED_EMAILS`; enforces fail-closed conditional validation without fake Razorpay credentials. |
| [backend/src/services/paymentService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/paymentService.js) | Kept `RazorpayGateway` untouched; added `_isStagingMockActive()` routing in `createOrder()` (returning `provider: 'staging_mock'`, `razorpayKeyId: null`), added `completeStagingMockPayment()` (server-verified proof, idempotent duplicate capture guard, failed state transition without activating subscription, `PAYMENT_AMOUNT_TAMPERING` security logging), blocked client-forged `/payments/verify` on `order_stg_mock_*` (`403 MOCK_CLIENT_PROOF_REJECTED`), blocked Razorpay webhooks from touching `staging_mock` orders, and exposed `provider` in `formatPaymentTxDto()`. Persists `"provider": "staging_mock"` inside `payment_transactions.raw_webhook_payload` without breaking migrations `001`–`014`. |
| [backend/src/routes/payments.routes.js](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/payments.routes.js) | Added authenticated, rate-limited `POST /api/v1/payments/staging-mock/complete` (`requireAuth`, `paymentLimiter`, `mobileVerificationService.assertMobileVerifiedIfRequired`, Zod body validation). |
| [backend/src/app.js](file:///d:/Downloads/Android%20apk%20file/backend/src/app.js) & [backend/src/server.js](file:///d:/Downloads/Android%20apk%20file/backend/src/server.js) | Instantiates `StagingMockPaymentProvider` strictly when `isStagingMockPaymentEnabled(config)` is true; avoids instantiating `RazorpayGateway` when `staging_mock` is active. |
| [frontend/src/config/env.js](file:///d:/Downloads/Android%20apk%20file/frontend/src/config/env.js), [lmsApi.js](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/lmsApi.js), [CheckoutPage.jsx](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/CheckoutPage.jsx) | Added `APP_CONFIG.isStaging` (`VITE_APP_ENV=staging`), `lmsApi.completeStagingMockPayment()`, and `CheckoutPage` staging simulator buttons strictly gated behind `APP_CONFIG.isStaging && order.provider === 'staging_mock'` (never active in production builds). |
| [backend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example), [frontend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/frontend/.env.staging.example), [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml) | Documented `STAGING_PAYMENT_PROVIDER=mock`, `VITE_APP_ENV=staging`, and optional `RAZORPAY_*` keys when `STAGING_PAYMENT_PROVIDER=mock`. |
| [backend/tests/phase_w6_5a_staging_payment_mock.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase_w6_5a_staging_payment_mock.test.js) & [frontend/src/test/phase_w6_5a_staging_checkout.test.jsx](file:///d:/Downloads/Android%20apk%20file/frontend/src/test/phase_w6_5a_staging_checkout.test.jsx) | Added comprehensive security, replay, tampering, environment-gating, and checkout regression suites. |

---

## 3. Verification Results Executed After Final Code Edit

| Check | Exact Scope & Command | Observed Result |
|---|---|---|
| **Targeted Payment & Staging Regressions** | `backend`: `phase_w6_5a_staging_payment_mock.test.js`, `phase2.subscription_playback.test.js`, `phase3_razorpay_payments.test.js`, `phase8_staging_remediation.test.js`, `phase_p_staging_blockers.test.js` | **5 / 5 files PASSED (`20 / 20` tests)** |
| **Targeted Frontend Staging Tests** | `frontend`: `phase_w6_5a_staging_checkout.test.jsx`, `phase_p_staging_auth_guard.test.jsx` | **2 / 2 files PASSED (`2 / 2` tests)** |
| **Full Backend Suite** | `backend`: `npx vitest run --no-file-parallelism` (`27` files, `82` tests) | **`25 / 27` files PASSED (`80 / 82` tests)** *(Only the `2` pre-existing untouched media tests failed: `phase13_video_url_import` live external Facebook byte count `3402855` vs `2382750` & `phase15_3_internal_transfer_recovery` FFmpeg 9.1 mux checksum; all Razorpay, staging-mock, auth, RLS & migration suites passed `100%`)* |
| **Full Frontend Suite** | `frontend`: `npx vitest run --no-file-parallelism` (`17` files, `48` tests) | **17 / 17 files PASSED (`48 / 48` tests, Exit `0`)** |
| **Admin Portal Build** | `admin-portal`: `npx vite build` | **PASS (`EXIT=0`, `1,608` modules)** |
| **Student Frontend Build & Bundle Audit** | `frontend`: `npx vite build` + scan of `frontend/dist/*.js,*.html` | **PASS (`EXIT=0`, `1,702` modules; zero staging project refs or secrets embedded — only `validateRuntimeConfig()` `"service_role"` check string)** |

---

## 4. Production Isolation & Deployment Boundary Check

- Zero Render services were created or modified (`srv-dc41v1vf3r2c73a29agg` & `srv-dc7k4f61egvs73d25or0` untouched).
- Zero Git commits or pushes occurred (`main` and remote `class10-backend` untouched).
- Zero production Supabase (`hxllgasepsxrpsonljct`) or production Razorpay behavior changed.
- With `STAGING_PAYMENT_PROVIDER=mock`, **staging backend startup no longer requires Razorpay test credentials** to unblock Phase W6.5–W6.8 once explicit approval for Render provisioning + the new `staging` branch is given.
