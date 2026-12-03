# PHASE W1 — PRE-DEPLOYMENT STAGING AUDIT REPORT

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Audit Date:** 2026-12-03 (`09:00 +05:30` / `03:30Z`)  
**Target Staging Environment:**
- **Supabase Project:** `class10-lms-staging` | **Ref:** `ycaouelfbmxxooaoytxt` | **Region:** `ap-northeast-2` | **Status:** `ACTIVE_HEALTHY` (`PostgreSQL 17.12`)
- **Render Staging Blueprint:** [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml) (`class10-lms-staging-api`, `class10-lms-frenzine-staging`, `class10-lms-admin-staging`)

**Production Isolation Confirmation:**
- Zero commands, queries, reads, writes, deploys, or backups touched **Production Supabase (`hxllgasepsxrpsonljct`)** or **Production Render (`srv-dc41v1vf3r2c73a29agg`)**.
- Zero secret values, tokens, passwords, or API keys were printed in terminal logs or included in this report.

---

## 1. Environment & Target Identity Verification

| Check | Result | Observed Evidence |
|---|---|---|
| **Supabase CLI Version** | **PASS (`v3.5.0`)** | Executed via `D:\Docker\npm-cache\_npx\aa8e5c70f9d8d161\node_modules\@supabase\cli-windows-x64\bin\supabase.exe` |
| **Local Supabase Link** | **VERIFIED STAGING** | [linked-project.json](file:///d:/Downloads/Android%20apk%20file/supabase/.temp/linked-project.json) points exclusively to `ref: "ycaouelfbmxxooaoytxt"`, `name: "class10-lms-staging"`, `organization_id: "suvnnvlnarnfpjnavdvi"`. Note: no [supabase/config.toml](file:///d:/Downloads/Android%20apk%20file/supabase/config.toml) exists locally. |
| **Live Supabase Project (`ycaouelfbmxxooaoytxt`)** | **VERIFIED HEALTHY** | `supabase projects list -o json` confirms `id: ycaouelfbmxxooaoytxt`, `name: class10-lms-staging`, `region: ap-northeast-2`, `status: ACTIVE_HEALTHY`. |
| **Live PostgreSQL Engine** | **PostgreSQL 17.12** | `PostgreSQL 17.12 on aarch64-unknown-linux-gnu` via read-only `supabase_read_only_user` query on `postgres`. |
| **Current Staging DB State** | **UNINITIALIZED (`0/14`)** | `0` application tables in `public`, `0` RLS policies, `supabase_migrations.schema_migrations` does not exist (`false`), `0` `auth.users`, `0` `storage.buckets`. Only default platform function `public.rls_auto_enable()` exists. |
| **Pre-Deployment Fresh Backup (W2)** | **PASSED** | Saved under `D:\Backups\class10lms-staging\` at `20261203T033020Z` (`pg_dump 17.12`): `.dump` (`7,416` B, verified via `pg_restore --list` with `24` TOC entries) + `.sql` (`5,096` B). |

---

## 2. Production Contamination & Build Endpoint Audit

| Audit Check | Status | Details & Evidence |
|---|---|---|
| **Local `.env` / Secret Files** | **PASS (Clean)** | Recursive scan found **only** template files (`.env.example`, `backend/.env.example`, `backend/.env.staging.example`, `frontend/.env.example`, `frontend/.env.staging.example`, `admin-portal/.env.example`, and `frenzine downly`). Zero `.env` secret files committed or present locally. |
| **Process / Shell Environment Secrets** | **CONFIRMED UNSET** | `RENDER_API_KEY`: `False`, `SUPABASE_ACCESS_TOKEN`: `False`, `SUPABASE_DB_PASSWORD`: `False`. Supabase CLI uses OS Credential Manager (`ycaouelfbmxxooaoytxt`). |
| **Repo References to Prod IDs** | **PASS (Zero in Config)** | Zero occurrences of `hxllgasepsxrpsonljct` or `srv-dc41v1vf3r2c73a29agg` exist in `backend/src`, `frontend/src`, `admin-portal/src`, `supabase/`, or `render.staging.yaml`. |
| **Frontend Staging Env Template** | **PASS** | [frontend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/frontend/.env.staging.example) sets `VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1` and keeps `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` commented out (`BLK-04` unified Express mode). |
| **Admin Portal Staging Env Template** | **PASS** | [admin-portal/.env.example](file:///d:/Downloads/Android%20apk%20file/admin-portal/.env.example) sets `VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1/admin`. |
| **Current Android Asset Bundle (`index-CCSdQXx-.js`)** | **ACTION REQUIRED BEFORE STAGING APK BUILD** | Inspected `frontend/android/app/src/main/assets/public/assets/index-CCSdQXx-.js`: it currently embeds fallback URL `https://class10-lms-backend.onrender.com/api/v1` (from [frontend/src/config/env.js](file:///d:/Downloads/Android%20apk%20file/frontend/src/config/env.js#L1)) because `VITE_API_BASE_URL` was not injected into that build. **Must rebuild frontend & Android staging APK with explicit staging `VITE_API_BASE_URL` after staging backend URL is live.** |
| **Play Store / Production Signing** | **SAFE** | [PHASE_U_FINAL_SECURITY_AND_STAGING_READINESS_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_U_FINAL_SECURITY_AND_STAGING_READINESS_REPORT.md) confirms `isProduction: NOT READY`; only debug signing exists locally; zero production APK release keys are stored in repo. |

---

## 3. Render Staging Configuration & Live Availability Audit

Inspected [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml), [PHASE_15_2_RENDER_CONFIGURATION.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_2_RENDER_CONFIGURATION.md), [PHASE_15_3_RENDER_REGION_AND_LATENCY_PLAN.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_3_RENDER_REGION_AND_LATENCY_PLAN.md), and performed read-only DNS / HTTP probes:

| Component / Check | Observed Status | Details |
|---|---|---|
| **Local `render` CLI & `RENDER_API_KEY`** | **NOT INSTALLED / UNSET** | `Get-Command render` returned empty; `$env:RENDER_API_KEY` is `False`; zero `.render` config directories exist. Cannot deploy or inspect Render via CLI/API from this machine yet. |
| **Git Remotes & Current Branch** | **CHECK BRANCH ALIGNMENT** | Current branch is `render-deploy-main` (`class10-backend -> https://github.com/ranjithkuma123/class10-lms-backend.git`, `origin -> https://github.com/ranjithkuma123/lmsportalapkramutecheducation.git`). [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml) declares `branch: main` and `autoDeployTrigger: off` on all 3 services. |
| **`class10-lms-staging-api` (`*.onrender.com`)** | **NOT PROVISIONED (`HTTP 404`)** | `GET https://class10-lms-staging-api.onrender.com/health` returned `HTTP 404` with header `x-render-routing=no-server`. Same for `class10-lms-backend-staging.onrender.com` (`404 no-server`). |
| **`class10-lms-admin-staging` (`*.onrender.com`)** | **NOT PROVISIONED (`HTTP 404`)** | `GET https://class10-lms-admin-staging.onrender.com/` returned `HTTP 404` with `x-render-routing=no-server`. |
| **`staging-api.class10lms.in` Custom DNS** | **NOT CONFIGURED (`NXDOMAIN`)** | `Resolve-DnsName staging-api.class10lms.in` failed (`DNS name does not exist`). `render.staging.yaml` sets `PUBLIC_API_BASE_URL=https://staging-api.class10lms.in`, which will need updating to the actual `https://*.onrender.com` URL unless custom DNS CNAME is created. |
| **Render Blueprint Security & Flags** | **VERIFIED** | Sets `NODE_ENV=production`, `LMS_ENVIRONMENT=staging`, `SUPABASE_URL=https://ycaouelfbmxxooaoytxt.supabase.co`, `OTP_PROVIDER=local_test_sandbox`, `ENFORCE_MOBILE_OTP_GATE=true`, `ENFORCE_STRICT_DEVICE_HEADER=true`, `ENFORCE_LOGIN_IDENTITY_CHALLENGE=true`, `SIM_VERIFICATION_PROVIDER=none`, `FACE_LOGIN_ENFORCEMENT=required_if_enrolled`, `INTEGRITY_DISTRIBUTION_MODE=sideload`, `INTEGRITY_ENFORCEMENT_MODE=monitor`, `MAX_DEVICES_PER_STUDENT=1`, `SUBSCRIPTION_PLAN_CODE=CLASS10_ANNUAL_799`. |

---

## 4. Supabase Secrets & Edge Functions Audit

| Audit Area | Live Status (`ycaouelfbmxxooaoytxt`) | Code & Config Findings |
|---|---|---|
| **Edge Functions Deployed** | **`0` Functions (`[]`)** | `supabase functions list --remote=ycaouelfbmxxooaoytxt` returned `{"functions":[]}`. Local repo contains `9` Edge Functions + `_shared/security.ts`. |
| **Custom Edge Secrets Configured** | **`0` Secrets (`[]`)** | `supabase secrets list --remote=ycaouelfbmxxooaoytxt -o json` returned `[]`. |
| **Required Staging Edge Secrets (If Edge Functions Deployed)** | **MISSING ON REMOTE** | Must configure on `ycaouelfbmxxooaoytxt` before invoking any Edge Function: `LMS_ENVIRONMENT=staging`, `OTP_PROVIDER=local_test_sandbox`, `DEVICE_HASH_SECRET` (`>= 32` chars, identical to Render backend), `OTP_HASH_SALT` (`>= 32` chars, identical to Render backend). Leave `MSG91_*` / `TWILIO_*` unset. |
| **Edge Auth Model vs Express HS256 Auth** | **VERIFIED (`BLK-04` Guarded)** | [_shared/security.ts](file:///d:/Downloads/Android%20apk%20file/supabase/functions/_shared/security.ts#L241-L257) verifies student JWTs via `supabaseAuth.auth.getUser(jwt)` (Supabase Auth), whereas Express backend issues Express HS256 JWTs (`JWT_ACCESS_SECRET`). Because staging keeps `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` unset ([frontend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/frontend/.env.staging.example)), `APP_CONFIG.isDirectSupabaseEnabled` stays `false` and all student/APK calls route through Express cleanly. |
| **Edge Fail-Closed Secret & Environment Checks** | **VERIFIED** | `_shared/security.ts` defaults omitted `LMS_ENVIRONMENT` to `'production'`, rejects `local_test_sandbox` in `'production'`, enforces `DEVICE_HASH_SECRET` & `OTP_HASH_SALT` `>= 32` chars with no `SUPABASE_SERVICE_ROLE_KEY` fallback, and restricts raw biometric fields in `face-verify`. |

---

## 5. Required Staging Secrets & Missing Inputs Checklist (Names Only — Zero Secret Values)

### A. Staging Supabase Edge Secrets (`ycaouelfbmxxooaoytxt`)
- `LMS_ENVIRONMENT=staging` — **MISSING remotely**
- `OTP_PROVIDER=local_test_sandbox` — **MISSING remotely**
- `DEVICE_HASH_SECRET` (`>= 32` chars, shared with Render backend) — **MISSING remotely**
- `OTP_HASH_SALT` (`>= 32` chars, shared with Render backend) — **MISSING remotely**

### B. Staging Render Backend (`class10-lms-staging-api` — per [backend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example) & [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml))
- **Render Provisioning / Auth:** `RENDER_API_KEY` or manual Render Dashboard blueprint import (**MISSING / service not created yet**).
- **Supabase Keys for `ycaouelfbmxxooaoytxt`:** `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (**not fetched into workspace; provide into Render env securely at deploy time**).
- **Cryptographic Secrets (`>= 32` chars):** `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DEVICE_HASH_SECRET`, `OTP_HASH_SALT`.
- **Test Payments (`RAZORPAY_MODE=test`):** `RAZORPAY_KEY_ID` (`rzp_test_*`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
- **Internal Frenzine Worker Secret:** `FRENZINE_INTERNAL_SECRET` (`>= 32` chars, shared between `class10-lms-staging-api` and `class10-lms-frenzine-staging`).
- **CORS & Public Base URL:** Exact `https://<staging-admin>.onrender.com` origin in `ALLOWED_ORIGINS` and active Render URL in `PUBLIC_API_BASE_URL` (until `staging-api.class10lms.in` DNS CNAME is provisioned).
- **Live Carrier SIM SNA Credentials:** Absent (`SIM_VERIFICATION_PROVIDER=none` — honest OTP fallback; live carrier SIM SNA remains `BLOCKED` until commercial CAMARA/Vonage credentials are provisioned).

---

## 6. Express Backend Authentication, RLS, RPC & Storage Configuration Audit

1. **Express Backend HS256 Authentication ([authMiddleware.js](file:///d:/Downloads/Android%20apk%20file/backend/src/middleware/authMiddleware.js), [authService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/authService.js), [studentAuth.routes.js](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/studentAuth.routes.js), [studentLoginService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/studentLoginService.js)):**
   - Access JWT (`JWT_ACCESS_SECRET`) validates `typ === 'access'`, active non-revoked/non-expired `user_sessions` row, `session.token_jti === payload.jti`, `payload.did === session.device_id`, active `user_devices` row, `X-Device-Id` HMAC match, and strict `X-Device-Key-Fingerprint` enforcement whenever `device.keystore_backed` is true (Phase U remediation verified).
   - Login flow routes enforce pre-auth challenge verification (`createLoginChallengeMiddleware`) checking header-to-body `deviceId` and `publicKeyFingerprint` consistency before SIM/Face/Device checks finalize a session, plus 5-attempt / 15-minute lockout.
2. **Database RLS & RPC Security (`001`–`014` + `013` Remediation):**
   - Summarized in full in [PHASE_W_MIGRATION_REVIEW.md](file:///d:/Downloads/Android%20apk%20file/PHASE_W_MIGRATION_REVIEW.md). All `52` application tables enable RLS, revoke `PUBLIC`/`anon`/`authenticated` writes (`REVOKE INSERT, UPDATE, DELETE` or full vault `REVOKE ALL`), enforce `ALTER DEFAULT PRIVILEGES`, restrict `SECURITY DEFINER` RPCs (`rpc_register_verified_device_atomic`, `rpc_activate_single_session_atomic`, `rpc_decide_device_replacement`, `rpc_bootstrap_staging_super_admin`) to `service_role`, and trigger `guard_profile_role_escalation` against privilege escalation.
   - Live Supabase `db advisors` on uninitialized `ycaouelfbmxxooaoytxt` currently reports `2` warnings on platform `public.rls_auto_enable()`, which Migration `013` explicitly remediates via `REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated`.
3. **Storage Architecture ([offlineStorageService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/offlineStorageService.js)):**
   - Enforces `OFFLINE_VIDEO_STORAGE_PROVIDER=persistent_disk` (`/var/data/class10lms/offline_videos`, `10 GB` disk `class10lms-staging-disk`) strictly isolated from `RESOURCES_UPLOAD_DIR` (`/var/data/class10lms/resources`) and `OFFLINE_VIDEO_TEMP_DIR` (`/var/data/class10lms/tmp_jobs`).
   - Third-party cloud object storage is explicitly disabled (`CLOUD_STORAGE_DISABLED`); live staging `storage.buckets` count is `0` as intended.

---

## 7. Pre-Deployment Audit Conclusion

- **Supabase Staging Database & Migrations (`ycaouelfbmxxooaoytxt`):** **READY FOR APPROVAL-GATED MIGRATION (`001`–`014`)** — target verified, fresh backup verified (`pg_restore --list` PASSED), `0` production contamination, `14/14` dry-run migrations clean.
- **Render Staging Backend / Worker / Admin & Staging APK Rebuild:** **GATED ON INFRASTRUCTURE ACCESS & SECRETS** — Render staging services (`class10-lms-staging-api`, `class10-lms-frenzine-staging`, `class10-lms-admin-staging`) do not exist remotely yet (`HTTP 404 no-server`, no `RENDER_API_KEY`, `staging-api.class10lms.in` DNS absent), and staging secrets (`SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, Razorpay test keys, JWT/HMAC secrets) must be supplied to provision Render and rebuild the staging APK without the fallback production API URL.
- **Deployment Execution Status:** **STOPPED AT W4 APPROVAL GATE** — zero remote writes or deployments executed.
