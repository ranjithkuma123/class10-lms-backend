# Deployment & Infrastructure Configuration Audit

**Audit Date:** 2026-11-30  
**Scope:** `render.staging.yaml`, `backend/Dockerfile`, `frenzine downly/frenzine downly/Dockerfile`, `.env.example`, `backend/src/config/env.js`, `frontend/capacitor.config.json`, `frontend/src/config/env.js`, `admin-portal/src/services/adminApi.js`, `supabase/migrations/`  
**Protected Production Services (Untouched):**
- Production Supabase: `hxllgasepsxrpsonljct`
- Production Render Service: `srv-dc41v1vf3r2c73a29agg`  
**Domain Score:** **40 / 100**  
**Domain Status:** **FAIL (Broken Docker/Render Builds, Missing Production Manifests & SPA Rewrites, Legacy Env Defaults)**

---

## 1. Deployment Blocking Defects

### `BUG-008` [P0 — Critical] Docker & Render Builds Guaranteed to Fail (Missing `package-lock.json`)
- **Backend Docker (`backend/Dockerfile:23-24`):**
  ```dockerfile
  COPY package.json package-lock.json ./
  RUN npm ci --omit=dev
  ```
  Fails immediately because `backend/package-lock.json` does not exist.
- **Render Admin Portal Static Site (`render.staging.yaml:178`):**
  ```yaml
  buildCommand: npm ci && npm run build
  ```
  Fails immediately because `admin-portal/package-lock.json` does not exist.
- **Remediation:** Generate and commit deterministic `package-lock.json` files for `backend/`, `frontend/`, and `admin-portal/`.

### `BUG-028` [P1 — High] Missing Production Render/Vercel Manifests & Legacy Plan Default
1. **No Production `render.yaml`:** Only `render.staging.yaml` (targeting staging Supabase `ycaouelfbmxxooaoytxt`) exists in the repository. Production Render service `srv-dc41v1vf3r2c73a29agg` has no infrastructure-as-code blueprint in version control—increasing configuration drift risk.
2. **No `vercel.json` SPA Rewrite Rules:** Neither `frontend/` nor `admin-portal/` includes a `vercel.json` with `{ "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }`. Direct browser refreshes on deep routes (e.g., `/video-import`, `/lessons`, `/checkout`, `/payment-result`) on Vercel will return **HTTP 404 Not Found**. (Note: `render.staging.yaml` defines rewrite rules for Render static hosting, but Vercel deployments require `vercel.json`.)
3. **Legacy Subscription Plan Default (`backend/src/config/env.js:24`):** Defaults `SUBSCRIPTION_PLAN_CODE` to `'CLASS10_ANNUAL_499'`—an inactive legacy plan deactivated by migration `009_subscription_plans_3tier.sql`. Should default to `'CLASS10_ANNUAL_799'`.
4. **Missing Rollback Scripts (`001`–`008`):** Only migrations `009`, `010`, and `011` have corresponding files in `supabase/migrations/rollbacks/`.

### `BUG-025` [P2 — Medium] Health Probes, Single-Disk Scaling & Process Shutdown Gaps
- **Shallow `/api/v1/health` (`health.routes.js`):** Render health checks pass even if Supabase credentials are broken, the database is unreachable, or `/var/data` persistent disk failed to mount read-write.
- **Swallowed `unhandledRejection` (`server.js`):** Prevents Render from automatically restarting a corrupted Node.js process.
- **10 GB Staging Disk (`render.staging.yaml`):** Too small for a full Class 10 multi-subject video catalog (see `PERFORMANCE_AND_SCALABILITY_REPORT.md`).
- **Single-Instance Architecture:** Both backend persistent disk and Frenzine Downly `--workers 1` in-memory job manager prevent zero-downtime horizontal scaling.

---

## 2. Environment Variable Matrix Verification

| Variable | Component | Verified Usage | Production Readiness Check |
|---|---|---|---|
| `NODE_ENV` | Backend | Controls error masking, strict secret enforcement | Must be `production` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` | Backend | Supabase PostgreSQL & Auth Admin client | Must point to `hxllgasepsxrpsonljct` in prod; never exposed to clients |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ADMIN_JWT_SECRET` | Backend | Student & Admin JWT signing | Must be unique 256-bit random secrets |
| `PLAYBACK_SIGNING_SECRET`, `OFFLINE_DOWNLOAD_SIGNING_SECRET` | Backend | Signed video/download URLs & leases | Remove dev fallbacks (`BUG-016`); upgrade offline lease to asymmetric Ed25519 keypair (`BUG-011`) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Backend | Live INR billing & webhook HMAC | Must use `rzp_live_*` in prod; verify webhook subscribed to `payment.captured`, `order.paid`, `payment.failed`, `refund.created`, `refund.processed` |
| `MAX_DEVICES_PER_STUDENT` | Backend | Enforces 1 device per student | Must be `1` (plus DB partial unique index `BUG-012`) |
| `SUBSCRIPTION_PLAN_CODE` | Backend | Default fallback plan | Update default from `CLASS10_ANNUAL_499` to `CLASS10_ANNUAL_799` (`BUG-028`) |
| `ALLOWED_ORIGINS` / `CORS_ORIGINS` | Backend | CORS allowlist | Must include prod Admin URL, prod Student Web URL, `https://localhost`, `capacitor://localhost` |
| `OFFLINE_VIDEO_STORAGE_DIR`, `RESOURCES_UPLOAD_DIR` | Backend | Persistent disk directories | Must reside on mounted Render disk (`/var/data/...`) |
| `VIDEO_IMPORT_WORKER_URL`, `VIDEO_IMPORT_WORKER_SECRET` | Backend ↔ Worker | Internal Render private network URL + HMAC secret | Worker must pin `BACKEND_INTERNAL_URL` (`BUG-026`) and remain **private (non-public)** on Render |
| `VITE_API_BASE_URL` | Frontend & Admin Portal | Compile-time API origin | Must be HTTPS production Render API URL (no `localhost` in release APK) |

---

## 3. Container & Platform Hygiene Observations

- **Frenzine Downly Network Isolation:** Ensure the Frenzine Downly worker is deployed strictly as a **Render Private Service** (no public internet ingress), reachable only by the Backend API via internal Render DNS, with `X-Worker-Secret` authentication enforced on every endpoint.
- **Capacitor Config (`frontend/capacitor.config.json`):** Uses `androidScheme: 'https'` (ensures secure `https://localhost` WebView origin). Confirm `server.url` is NOT set to a dev IP in production builds.
- **Root `/metadata.json`:** Platform metadata file used by Google AI Studio for workspace identity—not part of Render/Vercel/Android runtime deployments.
- **CI/CD Pipelines:** No `.github/workflows/` automated CI pipeline was detected in the repository. Adding CI gates (lint, `npm ci`, unit tests, `docker build`, Android debug/unit test build) is strongly recommended before commercial launch.
