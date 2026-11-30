# PHASE 15.2 — STAGING ENVIRONMENT VARIABLE MATRIX

**Rule:** This matrix contains **format patterns and non-secret staging defaults ONLY**. Zero live/staging credentials, passwords, JWTs, API keys, or service-role tokens are stored in this repository. All `sync: false` secrets must be generated cleanly and entered directly in the Render Dashboard.

---

## 1. Backend Service (`class10-lms-staging-api`)

| Variable | Value / Safe Placeholder Format | Secret? | Source / Purpose |
| :--- | :--- | :---: | :--- |
| `NODE_ENV` | `production` | No | Disables verbose stack traces; activates production startup guards |
| `PORT` | `10000` | No | Render HTTP bind port (`server.js`) |
| `TRUST_PROXY` | `1` | No | Accurate client `req.ip` & HTTPS behind Render proxy |
| `PUBLIC_API_BASE_URL` | `https://staging-api.class10lms.in` | No | Staging API canonical host |
| `ALLOWED_ORIGINS` *(or `CORS_ALLOWED_ORIGINS`)* | `https://localhost,https://app.class10lms.in,https://<staging-admin-origin>` | No | Strict CORS origin allowlist; `env.js` accepts both names |
| `SUPABASE_URL` | `https://ycaouelfbmxxooaoytxt.supabase.co` | No | Confirmed staging project `class10-lms-staging` (`ap-northeast-2`) |
| `SUPABASE_ANON_KEY` | `<staging-supabase-anon-key>` (`sync: false`) | **Yes** | Staging Supabase `anon` key ONLY (never `hxllgasepsxrpsonljct`) |
| `SUPABASE_SERVICE_ROLE_KEY` | `<staging-supabase-service-role-key>` (`sync: false`) | **Yes** | Server-only Supabase elevated client; **NEVER** in Frontend/Admin/Docker layers |
| `JWT_ACCESS_SECRET` | `<openssl rand -hex 32>` (64 hex chars, `sync: false`) | **Yes** | Fresh staging signing key |
| `JWT_REFRESH_SECRET` | `<openssl rand -hex 32>` (64 hex chars, `sync: false`) | **Yes** | Fresh staging refresh key |
| `DEVICE_HASH_SECRET` | `<openssl rand -hex 32>` (64 hex chars, `sync: false`) | **Yes** | HMAC-SHA256 device binding key |
| `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL_DAYS` | `15m` / `7` | No | Session lifetimes |
| `SUBSCRIPTION_PLAN_CODE` | `CLASS10_ANNUAL_799` | No | Active staging subscription plan code (overrides `env.js` legacy `499` default) |
| `MAX_DEVICES_PER_STUDENT` | `1` | No | Single-device enforcement policy |
| `CONCURRENT_SESSION_WINDOW_MINUTES` | `10` | No | Concurrent login protection |
| `RAZORPAY_MODE` | `test` | No | **Mandatory `test` mode** in staging |
| `RAZORPAY_KEY_ID` | `rzp_test_<id>` (`sync: false`) | **Yes** | Razorpay Sandbox Key ID ONLY (`rzp_live_*` strictly forbidden) |
| `RAZORPAY_KEY_SECRET` | `<razorpay-test-secret>` (`sync: false`) | **Yes** | Razorpay Sandbox secret |
| `RAZORPAY_WEBHOOK_SECRET` | `<razorpay-test-webhook-secret>` (`sync: false`) | **Yes** | Webhook HMAC verification |
| `VIDEO_STORAGE_PROVIDER` | `none` | No | Legacy third-party provider disabled |
| `OFFLINE_VIDEO_STORAGE_PROVIDER` | `persistent_disk` | No | Private disk storage only (`s3`/`r2`/`supabase_storage`/`firebase_storage` rejected) |
| `VIDEO_STORAGE_ROOT` | `/var/data/class10lms` | No | Base mount directory |
| `OFFLINE_VIDEO_STORAGE_DIR` | `/var/data/class10lms/offline_videos` | No | Private MP4 storage directory |
| `OFFLINE_VIDEO_TEMP_DIR` | `/var/data/class10lms/tmp_jobs` | No | Node ffprobe/transfer temp directory |
| `RESOURCES_UPLOAD_DIR` | `/var/data/class10lms/resources` | No | Strictly isolated PDF upload directory |
| `OFFLINE_DOWNLOAD_TOKEN_TTL_SECONDS` / `OFFLINE_LEASE_DAYS` / `OFFLINE_MAX_UPLOAD_MB` / `OFFLINE_RETENTION_POLICY` | `1800` / `7` / `1024` / `wipe_on_logout` | No | Offline vault and stream token rules |
| `FFMPEG_PATH` / `FFPROBE_PATH` | `/usr/bin/ffmpeg` / `/usr/bin/ffprobe` | No | System paths verified in `backend/Dockerfile` |
| `FRENZINE_BASE_URL` *(and `FRENZINE_WORKER_URL`)* | Option 1: `http://class10-lms-frenzine-staging:5000`<br>Option 2: `http://127.0.0.1:5000` | No | Internal Private Network / Loopback URL ONLY |
| `FRENZINE_INTERNAL_SECRET` *(or `FRENZINE_WORKER_SECRET`)* | `<openssl rand -hex 32>` (`sync: false`) | **Yes** | Shared HMAC/token between Backend & Frenzine Worker |
| `FRENZINE_ALLOWED_DOMAINS` | `facebook.com,fb.watch,fb.com` | No | Authorized import domain allowlist |
| `FRENZINE_MAX_IMPORT_MB` / `FRENZINE_MAX_DURATION_SECONDS` / `FRENZINE_JOB_TIMEOUT_SECONDS` / `FRENZINE_MAX_CONCURRENT_JOBS` | `256` / `7200` / `600` / `1` | No | Staging `512 MB` RAM protection caps |
| `GOOGLE_PLAY_PACKAGE_NAME` / `INTEGRITY_DISTRIBUTION_MODE` / `INTEGRITY_ENFORCEMENT_MODE` | `in.class10lms.ssc` / `sideload` / `monitor` | No | Allows QA sideloaded APK testing |

---

## 2. Frenzine Downly Worker (`class10-lms-frenzine-staging`)

| Variable | Value / Safe Placeholder Format | Secret? | Notes |
| :--- | :--- | :---: | :--- |
| `FRENZINE_DISABLE_PUBLIC_UI` | `true` | No | Disables `/`, `/api/info`, `/api/download`, `/api/progress/*` (`404`) |
| `FRENZINE_HOST` | `0.0.0.0` (Option 1 `pserv`) / `127.0.0.1` (Option 2 sidecar) | No | Safe ONLY inside Render `pserv` VPC or loopback |
| `FRENZINE_PORT` / `PORT` | `5000` | No | Both supported by `app.py` and `Dockerfile` |
| `FRENZINE_DATA_DIR` | `/tmp/frenzine` (Option 1) / `/var/data/class10lms` (Option 2) | No | Supported directly in `app.py` |
| `FRENZINE_WORKER_TEMP_DIR` | `/tmp/frenzine/worker_tmp` (Option 1) / `/var/data/class10lms/worker_tmp` (Option 2) | No | Auto-cleaned by `DELETE` & `prune_stale()` |
| `FRENZINE_INTERNAL_SECRET` | Same 64-char hex secret as Backend (`sync: false`) | **Yes** | Verified via `hmac.compare_digest` (`503` if missing, `401` on mismatch) |
| `FRENZINE_ALLOWED_DOMAINS` | `facebook.com,fb.watch,fb.com` | No | SSRF & domain validation gate |
| `FRENZINE_MAX_IMPORT_MB` / `FRENZINE_MAX_DURATION_SECONDS` / `FRENZINE_JOB_TIMEOUT_SECONDS` / `FRENZINE_MAX_CONCURRENT_JOBS` | `256` / `7200` / `600` / `1` | No | Bounds disk & `512 MB` RAM utilization |
| `FFMPEG_PATH` / `FFPROBE_PATH` | `/usr/bin/ffmpeg` / `/usr/bin/ffprobe` | No | Installed in `frenzine downly/frenzine downly/Dockerfile` |

---

## 3. Admin Portal & Android QA APK (Public Build Variables ONLY)

| Target | Variable | Configured Value | Security Rule |
| :--- | :--- | :--- | :--- |
| **Admin Portal (`admin-portal`)** | `VITE_API_BASE_URL` | `https://staging-api.class10lms.in/api/v1/admin` | **Zero secrets**, zero Supabase keys, zero worker URLs |
| **Student Android QA APK (`frontend`)** | `VITE_API_BASE_URL` | `https://staging-api.class10lms.in/api/v1` | **Zero secrets**, zero admin routes, zero production hosts |
| **Staging Templates Checked** | [backend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example), [frenzine downly/.env.example](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/.env.example), [admin-portal/.env.example](file:///d:/Downloads/Android%20apk%20file/admin-portal/.env.example), [frontend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/frontend/.env.staging.example) | Placeholders verified clean | All `.env*` secret files excluded by `.gitignore` and `.dockerignore` |
