# PHASE W6 — RENDER STAGING PROVISIONING, ADMIN SETUP & ANDROID BUILD REPORT

**Project:** Ramu Tech Academy — Class 10 SSC LMS (`in.class10lms.ssc`)  
**Prepared At:** 2026-12-03 (`09:22 +05:30` / `03:52Z`)  
**Authorized Staging Supabase:** `class10-lms-staging` (`ref: ycaouelfbmxxooaoytxt`, `ap-northeast-2`, `PostgreSQL 17.12`)  
**Strictly Untouched Production Targets:** Supabase `hxllgasepsxrpsonljct` | Render `srv-dc41v1vf3r2c73a29agg`  
**Final Status:** **`PREPARATION COMPLETE — APPROVAL REQUIRED`**  
*(Stopped cleanly at **Phase W6.4 Deployment Approval Gate**. Remote Render provisioning `W6.5`, staging `super_admin` creation `W6.6`, and staging Android build `W6.7` have **NOT** been executed.)*

---

## 1. Phase W6.1 — Render Account, Services & Git Branch Audit

| Audit Item | Observed Status | Evidence & Findings |
|---|---|---|
| **Render CLI (`render`)** | **NOT INSTALLED (`0`)** | `Get-Command render` returned empty; no `.render` config directories exist locally. |
| **Render API Auth (`RENDER_API_KEY`)** | **AUTHENTICATED (In-Session)** | Verified read-only against Render API: workspace **`Ranjith's workspace`** (`tea-dbntr4u417fc73eo1spg`, `rk5759706@gmail.com`). API key is kept strictly in memory only and never logged or written to disk. |
| **Live Render Services Audit** | **NO STAGING SERVICES YET** | Confirmed `0` staging services (`class10-lms-staging-api`, `class10-lms-frenzine-staging`, `class10-lms-admin-staging`) exist on Render. **CRITICAL:** Observed active service `srv-dc7k4f61egvs73d25or0` (`class10-lms-backend`) with `autoDeploy: yes` on `https://github.com/ranjithkuma123/class10-lms-backend` branch **`main`**. |
| **Blueprint ([render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml))** | **AUDITED (Branch Update Needed)** | Defines 3 services in `singapore` (`autoDeployTrigger: off`), see Section 2 below. Currently specifies `branch: main` (plus uncommitted Phase U identity env vars); **must be switched to a dedicated `staging` branch** before deploying so `class10-lms-backend` (`main`, `autoDeploy: yes`) is never triggered. |
| **Git Remote & Branch Resolution** | **RESOLVED -> USE `staging` BRANCH** | `origin` (`lmsportalapkramutecheducation.git`) returns **`Repository not found`**. Active remote is `class10-backend` (`https://github.com/ranjithkuma123/class10-lms-backend.git`). Because `class10-backend/main` auto-deploys `class10-lms-backend`, staging MUST create & push a separate **`staging`** branch on `class10-backend` (with explicit user approval) containing the Phase U/W fixes. |

### Verified Render Service Definitions ([render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml))

| Service Name | Type / Plan | Runtime & Context / Root | Start / Build & Health Check | Dependencies & Notes |
|---|---|---|---|---|
| **`class10-lms-staging-api`** | `web` / **`starter`** (`~$7/mo`) + **`10 GB` disk** (`~$2.50/mo`) | `docker`, context `backend`, [backend/Dockerfile](file:///d:/Downloads/Android%20apk%20file/backend/Dockerfile) (`Node 22.14.0` + `ffmpeg`) | Build: `npm ci --omit=dev` (Dockerfile)<br>Start: `CMD ["node", "src/server.js"]` (`PORT=10000`)<br>Health: `/health` | Mounts `class10lms-staging-disk` at `/var/data/class10lms`; consumes `FRENZINE_WORKER_HOSTPORT` via `fromService(pserv: class10-lms-frenzine-staging)`. |
| **`class10-lms-frenzine-staging`** | `pserv` (Private Service) / **`starter`** (`~$7/mo`) | `docker`, context `frenzine downly/frenzine downly`, [Dockerfile](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/Dockerfile) (`Python 3.13` + `ffmpeg`) | Build: `pip install -r requirements.txt`<br>Start: `gunicorn --workers 1 --threads 4 --timeout 660 --graceful-timeout 30` (`PORT=5000`)<br>Health: Dockerfile `/healthz` | Zero public URL; `FRENZINE_DISABLE_PUBLIC_UI=true`; targets `BACKEND_INTERNAL_URL=http://class10-lms-staging-api:10000`; `worker_service.py` accepts `FRENZINE_INTERNAL_SECRET` (`L283, L436`). |
| **`class10-lms-admin-staging`** | `web` / **`static`** (`$0/mo`) | `static`, `rootDir: admin-portal` | Build: `npm ci && npm run build`<br>Publish: `dist` (`/* -> /index.html` SPA rewrite) | Build-time `VITE_API_BASE_URL` (zero secrets). Requires Render URL until `staging-api.class10lms.in` DNS CNAME exists. |

*(Estimated paid Render staging infrastructure cost per [PHASE_15_2_RENDER_CONFIGURATION.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_2_RENDER_CONFIGURATION.md): **`~$16.50/month`** across 2 Starter containers + 10 GB Persistent Disk; paid Render billing is required because Render Free tier does not support Persistent Disks or Private Services.)*

---

## 2. Phase W6.2 — Staging Secrets & Environment Validation

- **Production Isolation Check:** Zero occurrences of production Supabase ref (`hxllgasepsxrpsonljct`), production Render ID (`srv-dc41v1vf3r2c73a29agg`), or live Razorpay keys (`rzp_live_*`) exist in `render.staging.yaml`, [backend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example), [frontend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/frontend/.env.staging.example), [admin-portal/.env.example](file:///d:/Downloads/Android%20apk%20file/admin-portal/.env.example), or [frenzine downly/.env.example](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/.env.example).
- **Frontend & APK Isolation Readiness:** [frontend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/frontend/.env.staging.example) leaves `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` commented out (`BLK-04` unified Express HS256 auth). Existing release outputs ([app-release.apk](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/release/app-release.apk), `43,094,598` B; [app-release.aab](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/bundle/release/app-release.aab), `6,342,997` B) and [app-debug.apk](file:///d:/Downloads/Android%20apk%20file/frontend/android/app/build/outputs/apk/debug/app-debug.apk) (`49,247,820` B) remain untouched; W6.7 will build using `VITE_API_BASE_URL=<live staging Render API URL>` + `VITE_APP_ENV=staging` into a distinctly identified staging APK path without overwriting production outputs.

### Missing / Pending Staging Secrets & Configuration (Names Only — Zero Secret Values)
1. **Render Provisioning Access:** Authenticated for `Ranjith's workspace` (`tea-dbntr4u417fc73eo1spg`), **pending explicit approval** to create the 3 paid staging services (`~$16.50/mo`: Starter backend + 10 GB disk + Starter Frenzine Private Service + free Admin Static Site) and push a dedicated `staging` branch to `class10-backend`.
2. **Backend Supabase Keys (`ycaouelfbmxxooaoytxt`):** Staging project URL (`https://ycaouelfbmxxooaoytxt.supabase.co`) and `sb_publishable_*` key provided; `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` for `ycaouelfbmxxooaoytxt` are retrievable via authenticated Supabase CLI cleanly into memory at deploy time without logging.
3. **Shared HMAC Secrets (`>= 32` chars):** `DEVICE_HASH_SECRET` and `OTP_HASH_SALT` — **note:** W5 generated write-only values on `ycaouelfbmxxooaoytxt` Edge secrets without saving plaintext locally, so W6.5 should apply a freshly generated matching pair identically to BOTH Render `class10-lms-staging-api` and Supabase `ycaouelfbmxxooaoytxt` Edge secrets to guarantee hash parity.
4. **Backend JWT & Worker Secrets (`>= 32` chars):** Fresh staging-only `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `FRENZINE_INTERNAL_SECRET` (shared with `class10-lms-frenzine-staging`).
5. **Razorpay Test Mode (`RAZORPAY_MODE=test` — Mandatory for Startup):** [backend/src/config/env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js#L29-L32) requires `RAZORPAY_KEY_ID` (`rzp_test_*`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` (`min(8)` chars each) at server startup (**missing — must be supplied from Razorpay Test Dashboard**).
6. **Live Staging Hostnames / CORS:** Assign `PUBLIC_API_BASE_URL`, `VITE_API_BASE_URL` (frontend + admin portal), and `ALLOWED_ORIGINS` using the actual Render `https://*.onrender.com` URLs generated at provisioning (since `staging-api.class10lms.in` DNS does not exist yet).
7. **Live Carrier SIM SNA:** Remains disabled (`SIM_VERIFICATION_PROVIDER=none`, `OTP_PROVIDER=local_test_sandbox`; zero `MSG91_*`/`TWILIO_*` configured).

---

## 3. Phase W6.3 — Staging `super_admin` Provisioning Preflight

Verified live against `ycaouelfbmxxooaoytxt` (`supabase db query --read-only`) and [013_security_remediation_and_grants.sql](file:///d:/Downloads/Android%20apk%20file/supabase/migrations/013_security_remediation_and_grants.sql#L232-L403):

| Preflight Check | Observed Result |
|---|---|
| **Function Signature** | `public.rpc_bootstrap_staging_super_admin(p_auth_user_id uuid, p_email text, p_full_name text, p_password_hash text, p_reason text DEFAULT 'initial_staging_super_admin_bootstrap', p_ip_address text DEFAULT NULL)` -> `TABLE(outcome text, admin_id uuid, email text, role_code text)` |
| **Security & Search Path** | `SECURITY DEFINER`, `SET search_path = pg_catalog, public` |
| **Execution Grants (`proacl`)** | `postgres=X/postgres`, **`service_role=X/postgres` ONLY** (`PUBLIC`, `anon`, `authenticated` explicitly revoked) |
| **Duplicate Prevention** | Uses `pg_advisory_xact_lock(hashtext('c10lms:bootstrap_super_admin:v1'))` and aborts (`SQLSTATE 42501`) if `COUNT(*) > 0` active `super_admin` rows exist in `public.admin_users`. |
| **Auth & Password Guards** | Requires confirmed, non-deleted, non-banned `auth.users` row matching `(p_auth_user_id, lower(trim(p_email)))` and `p_password_hash ~ '^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$'` (matching `hashPassword()` in [adminRbac.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/adminRbac.js#L158)). |
| **Audit & Anti-Promotion** | Inserts immutable `admin_audit_logs` (`BOOTSTRAP_SUPER_ADMIN`) & `security_events` (`SUPER_ADMIN_PROVISIONED`); `trg_profiles_guard_role_escalation` active on `public.profiles`. |
| **Current Staging DB State** | `admin_users_count: 0`, `active_super_admins: 0`, `has_super_admin_role: 1`. **Safe to call once explicit approval + authorized admin email are provided.** |

### Secure Staging Admin Provisioning Procedure (For Approved W6.6 Only)
1. Operator approves one real staging admin **email** and **full name** (never hardcoded/committed; password supplied out-of-band or randomly generated in-memory and delivered directly to the operator without logging).
2. Using `ycaouelfbmxxooaoytxt` `service_role` in memory, create the confirmed Supabase Auth user (`admin.auth.admin.createUser({ email, password, email_confirm: true })`) and compute `scrypt:<salt32>:<hash128>` via `hashPassword()`.
3. Call `POST /rest/v1/rpc/rpc_bootstrap_staging_super_admin` with `service_role` key.
4. Verify `public.admin_users` = `1` (`role_code = 'super_admin'`), `admin_audit_logs` entry recorded, and verify a student account cannot invoke `rpc_bootstrap_staging_super_admin` (`403`) or alter `profiles.role` (`trg_profiles_guard_role_escalation`).

---

## 4. Phase W6.4 — Approval Gate & Rollback Procedure

- **Execution Status:** Stopped at **W6.4 Deployment Approval Gate**; W6.5 (Render provisioning), W6.6 (`super_admin` bootstrap), and W6.7 (staging Android build) are **NOT EXECUTED**.
- **Rollback Procedure:**
  - **Render Rollback:** Suspend or delete only the three newly created staging services (`class10-lms-staging-api`, `class10-lms-frenzine-staging`, `class10-lms-admin-staging`); never touch `srv-dc41v1vf3r2c73a29agg`.
  - **Admin Rollback:** Delete the single bootstrapped staging `admin_users` row + corresponding `auth.users` row on `ycaouelfbmxxooaoytxt` (or restore W2 backup [staging_ycaouelfbmxxooaoytxt_20261203T033020Z.dump](file:///D:/Backups/class10lms-staging/staging_ycaouelfbmxxooaoytxt_20261203T033020Z.dump)).
  - **Android APK Rollback:** Staging APK is kept isolated from `app-release.apk` / `app-release.aab`; uninstall debug staging package from test device (`adb uninstall in.class10lms.ssc`) if needed.
