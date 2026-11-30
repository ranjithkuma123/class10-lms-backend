# PHASE 9.2 — HOSTED STAGING INFRASTRUCTURE PROVISIONING REPORT

**Project:** Class 10 LMS — AP SSC / Telangana SSC  
**Current Branch & Commit:** `staging` (`825681c76ecea20d1a142a564ec1a08db789f4af`), `origin/staging` synchronized  
**Production Baseline (Untouched):** `main` / `origin/main` (`ee720cfd0a3cf2a4ced9114ca0cb337aea7d4579`), Render `srv-dc41v1vf3r2c73a29agg`, Supabase `hxllgasepsxrpsonljct`, `api.class10lms.in`  
**Phase Status:** **STOPPED AT PROVISIONING GATES FOR EXPLICIT USER APPROVAL** (Zero resources created; zero paid spend incurred)

---

## 1. Resources Inspected (Step 1 Audit)

| Area | Inspected Target | Result / Findings |
| :--- | :--- | :--- |
| **Git State** | Local & remote refs | `staging` and `origin/staging` match `825681c76ecea20d1a142a564ec1a08db789f4af`; `main` and `origin/main` match `ee720cfd0a3cf2a4ced9114ca0cb337aea7d4579`. Untracked report `docs/PHASE_9_1_DOCUMENTATION_COMMIT_REPORT.md` only. |
| **Phase 9.0 Docs** | All 9 `docs/PHASE_9_0_*.md` files | Complete staging specs verified against source files. |
| **Backend Build & Start** | [backend/package.json](file:///d:/Downloads/Android%20apk%20file/backend/package.json), [backend/package-lock.json](file:///d:/Downloads/Android%20apk%20file/backend/package-lock.json) | `backend/package-lock.json` present (`npm ci --omit=dev` supported); `npm start` runs `node src/server.js`; `engines.node >= 20.0.0` (note: `.node-version` `22.14.0` sits at repo root rather than inside `backend/`). |
| **Health & Routes** | [app.js](file:///d:/Downloads/Android%20apk%20file/backend/src/app.js), [health.routes.js](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/health.routes.js) | `GET /health` and `GET /api/v1/health` return `200` `{"success":true,"status":"ok"}`. |
| **Storage Policy & Paths** | [env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js), [offlineStorageService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/offlineStorageService.js), [adminStoreExtension.js](file:///d:/Downloads/Android%20apk%20file/backend/src/repositories/adminStoreExtension.js) | Persistent paths `OFFLINE_VIDEO_STORAGE_DIR=/var/data/class10lms/offline_videos`, `OFFLINE_VIDEO_TEMP_DIR=/var/data/class10lms/tmp_jobs`, `RESOURCES_UPLOAD_DIR=/var/data/class10lms/resources`. Cloud storage rejected (`CLOUD_STORAGE_DISABLED`). |
| **Provider Access / CLIs** | `list_plugin_accounts`, local PATH, local env names | **No Render, Supabase, DNS, or Razorpay CLI/plugin/token is connected** (`render`, `supabase`, `gh` CLIs absent; zero `RENDER_*`/`SUPABASE_*`/`RAZORPAY_*` env vars). Dashboard creation by the user is required (never paste tokens/keys into chat). |

---

## 2. Verified Current Pricing & Usage Terms (Step 2)

| Provider / Component | Tier | Verified Pricing | Key Limits & Usage Charges |
| :--- | :--- | :---: | :--- |
| **Render Workspace** | Hobby | **\$0.00 / mo** | Includes **5 GB/month** outbound bandwidth and **500 build minutes/month** (`\$0.15/GB` bandwidth overage; `\$5.00/1,000` extra build minutes; `\$0.25/domain/mo` beyond included domain allowance). |
| **Render Compute** | Starter Web Service | **\$7.00 / mo** | Always-on (`0.5` CPU / `512 MB` RAM), prorated by the second while running. |
| **Render Persistent Disk** | 10 GB SSD | **\$2.50 / mo** | Billed at **\$0.25/GB/month**. Attaching a Persistent Disk locks the web service to a single instance (no horizontal scaling). |
| **Supabase Database** | Free | **\$0.00 / mo** | **500 MB** PostgreSQL database, **5 GB** egress, **50,000** MAUs, **max 2 active projects per organization**, auto-pauses after **7 days** of zero DB requests. |
| **Baseline Monthly Total** | | **\$9.50 / mo** | Matches approved `~$9.50/mo` budget (*subject to `\$0.15/GB` Render Hobby bandwidth overages if staging video streaming exceeds `5 GB/mo`*). |

---

## 3. Resources Created vs Pending Approval

### Resources Created So Far
- **None** (0 Supabase projects, 0 Render services, 0 Render disks, 0 DNS records created).

### Gate A — Supabase Staging Project (Requires Explicit Approval)
- **Project Name:** `class10-lms-staging`
- **Region:** `ap-southeast-1` (Singapore)
- **Plan & Estimated Cost:** `Free` (**\$0.00/mo**)
- **Database Configuration:** New PostgreSQL instance + GoTrue Auth; zero connection to production `hxllgasepsxrpsonljct`; migrations `001`–`010` **not executed yet**.
- **Manual Dashboard Action Upon Approval:** Create `class10-lms-staging` in Supabase Dashboard (ensure active Free project count `<= 2`), confirm `https://<staging-ref>.supabase.co` is healthy, and store `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` directly in Render env settings later (never paste keys into chat).

### Gate B — Render Staging Backend Service (Requires Explicit Approval)
- **Service Name:** `class10-lms-staging-api`
- **Repository & Branch:** `https://github.com/MYUSALIFE61/class10-lms-backend.git` -> **`staging`** (never `main`)
- **Root Directory:** `backend`
- **Region & Runtime:** `Singapore` (`singapore`) | `Node.js`
- **Plan & Monthly Cost:** `Starter` (**\$7.00/mo**)
- **Build Command:** `npm ci --omit=dev`
- **Start Command:** `npm start`
- **Health Check Path:** `/health`

### Gate C — Render Persistent Disk (Requires Explicit Approval)
- **Disk Size:** `10 GB` SSD
- **Mount Path:** `/var/data/class10lms` (`offline_videos/`, `tmp_jobs/`, `resources/`)
- **Monthly Cost:** **\$2.50/mo** (`\$0.25/GB/mo`)
- **Associated Service:** `class10-lms-staging-api` ONLY (confirmed **NOT** attached to production `srv-dc41v1vf3r2c73a29agg`).

### Gate D — Environment, Custom Domain & Deployment Boundary (Held Until Gates A–C Complete)
- **Staging URLs:** Not assigned yet (`staging-api.class10lms.in` CNAME waits for Render-assigned `.onrender.com` hostname; never guessed).
- **Environment Config Status:** Prepared (`NODE_ENV=production`, `SUBSCRIPTION_PLAN_CODE=CLASS10_ANNUAL_799`, `RAZORPAY_MODE=test`, persistent disk paths, staging-only JWT/refresh/device/lease secrets) — awaiting resource creation to inject via Render Dashboard.
- **DNS Status:** Unconfigured (`staging-api.class10lms.in` does not resolve; CNAME requires separate approval after Render assigns target hostname).
- **Database Status:** `class10-lms-staging` not created; migrations `001`–`010` not executed.
- **Security & Deployment Status:** Zero cloud object storage; zero production edits; zero deployments performed.

---

## 4. Outstanding Blockers & Next Recommended Action

1. **No Connected Render / Supabase Automation Credentials:** User dashboard creation (without sharing secrets in chat) is required once each gate is approved.
2. **Render Hobby Bandwidth Watch:** Keep staging MP4 download QA under `5 GB/month` to avoid `\$0.15/GB` bandwidth overage charges.
3. **Next Recommended Action:** Review Gate A (Supabase `class10-lms-staging`), Gate B (Render `class10-lms-staging-api`), and Gate C (`10 GB` Persistent Disk at `/var/data/class10lms`) and confirm explicit approval to proceed with provisioning.
