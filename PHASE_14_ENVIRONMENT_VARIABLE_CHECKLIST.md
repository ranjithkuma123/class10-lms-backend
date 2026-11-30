# PHASE 14 — STAGING ENVIRONMENT VARIABLE CHECKLIST

**Security Notice:** Never commit `.env` files, print secrets in logs/reports, or expose backend/worker secrets in React (`frontend/` or `admin-portal/`) or Android APKs. All staging secrets must be newly generated (`openssl rand -hex 32`) and strictly isolated from production `hxllgasepsxrpsonljct` / `srv-dc41v1vf3r2c73a29agg`.

---

## 1. LMS Node.js Backend (`backend/src/config/env.js`)

| Variable | Classification | Frontend Safe? | Staging Value / Source | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `NODE_ENV` | **Required** | N/A | `production` | Disables stack traces in [errorHandler.js](file:///d:/Downloads/Android%20apk%20file/backend/src/middleware/errorHandler.js) |
| `PORT` | **Optional** *(Render sets)* | N/A | `10000` (Render default) | Server listens on `0.0.0.0:$PORT` ([server.js](file:///d:/Downloads/Android%20apk%20file/backend/src/server.js)) |
| `HOST` | **Optional** | N/A | `0.0.0.0` | Defaults to `0.0.0.0` |
| `TRUST_PROXY` | **Required** | N/A | `1` | Needed on Render reverse proxy for HTTPS & rate-limit IP accuracy |
| `ALLOWED_ORIGINS` | **Required** | N/A | `https://localhost,https://app.class10lms.in,<staging-admin-portal-origin>` | Must include exact hosted Staging Admin Portal origin (`https://...`); reject unknown origins |
| `PUBLIC_API_BASE_URL` | **Required** *(Recommended)* | Public URL | `https://staging-api.class10lms.in` | Used to build signed `/downloads/:id/stream` & `/playback/stream/` URLs |
| `SUPABASE_URL` | **Required** | No (`anon` only public) | `https://<staging-ref>.supabase.co` | Must belong to `class10-lms-staging` — **NEVER** `hxllgasepsxrpsonljct` |
| `SUPABASE_ANON_KEY` | **Required** | Client auth only | `<staging-anon-key>` | From `class10-lms-staging` Project Settings -> API |
| `SUPABASE_SERVICE_ROLE_KEY` | **Required** | **NEVER** | `<staging-service-role-key>` | Elevated service role bypassing RLS; server-only |
| `JWT_ACCESS_SECRET` | **Required** | **NEVER** | `<64-char-random-hex>` | `>=32` chars; fresh staging secret |
| `JWT_REFRESH_SECRET` | **Required** | **NEVER** | `<64-char-random-hex>` | `>=32` chars; fresh staging secret |
| `DEVICE_HASH_SECRET` | **Required** | **NEVER** | `<64-char-random-hex>` | HMAC hardware device ID binding |
| `JWT_ACCESS_TTL` | **Optional** | N/A | `15m` | Default `15m` |
| `JWT_REFRESH_TTL_DAYS` | **Optional** | N/A | `7` | Range `1..30` |
| `SUBSCRIPTION_PLAN_CODE` | **Required** *(Code default stale!)* | N/A | `CLASS10_ANNUAL_799` | `env.js:23` defaults to inactive `CLASS10_ANNUAL_499`; must override |
| `MAX_DEVICES_PER_STUDENT` | **Optional** | N/A | `1` | Range `1..5` |
| `CONCURRENT_SESSION_WINDOW_MINUTES` | **Optional** | N/A | `10` | Range `1..120` |
| `RAZORPAY_MODE` | **Required** | N/A | `test` | Strict guard against live charges in staging |
| `RAZORPAY_KEY_ID` | **Required** | Checkout key only | `rzp_test_<staging>` | Must start with `rzp_test_` |
| `RAZORPAY_KEY_SECRET` | **Required** | **NEVER** | `<razorpay-test-secret>` | Server order creation & payment verification |
| `RAZORPAY_WEBHOOK_SECRET` | **Required** | **NEVER** | `<razorpay-webhook-secret>` | Webhook HMAC verification (`rawBody`) |
| `VIDEO_STORAGE_PROVIDER` | **Required** | N/A | `none` | Legacy own-player PikPak disabled in staging |
| `PIKPAK_CLI_PATH` | **Optional / Dev-only** | **NEVER** | `""` | Unused when `VIDEO_STORAGE_PROVIDER=none` |
| `STREAM_TOKEN_TTL_SECONDS` | **Optional** | N/A | `900` | Signed online playback handle TTL |
| `PRIVATE_STREAM_TOKEN_KEY` / `PRIVATE_STREAM_TOKEN_TTL_SECONDS` | **Optional** | **NEVER** | `""` / `1800` | Optional fallback stream signing |
| `OFFLINE_VIDEO_STORAGE_PROVIDER` | **Required** | N/A | `persistent_disk` | Cloud storage (`r2`, `s3`, `supabase_storage`, `firebase`) blocked |
| `OFFLINE_VIDEO_STORAGE_DIR` | **Required** | **NEVER** | `/var/data/class10lms/offline_videos` | Mounted Render Persistent Disk path; isolated from resources |
| `OFFLINE_VIDEO_TEMP_DIR` | **Required** | **NEVER** | `/var/data/class10lms/tmp_jobs` | Must point to persistent disk (same mount prevents `EXDEV` copies & ephemeral disk exhaustion) |
| `RESOURCES_UPLOAD_DIR` | **Required** | **NEVER** | `/var/data/class10lms/resources` | Must remain separate from `OFFLINE_VIDEO_STORAGE_DIR` |
| `OFFLINE_DOWNLOAD_TOKEN_TTL_SECONDS` | **Optional** | N/A | `1800` | Signed chunk stream URL TTL (`120..14400`) |
| `OFFLINE_LEASE_DAYS` | **Optional** | N/A | `7` | Offline entitlement lease cap (`1..30`), clamped to sub expiry |
| `OFFLINE_MAX_UPLOAD_MB` | **Optional** | N/A | `1024` | Max manual MP4 upload size (`10..4096`) |
| `OFFLINE_RETENTION_POLICY` | **Optional** | Public flag | `wipe_on_logout` | Logout cleanup policy on Android |
| `FFMPEG_PATH` / `FFPROBE_PATH` | **Required if not on `PATH`** | **NEVER** | `/usr/bin/ffmpeg` & `/usr/bin/ffprobe` *(or `""` if on PATH)* | **`ffprobe` is MANDATORY for URL import strict MP4 validation** |
| `FRENZINE_WORKER_URL` | **Required** *(for URL Import)* | **NEVER** | `http://127.0.0.1:5000` *(Sidecar)* or `http://<private-service>:5000` *(Private Service)* | Internal private network URL only; **NEVER** expose to frontend |
| `FRENZINE_WORKER_SECRET` | **Required** *(for URL Import)* | **NEVER** | `<64-char-random-hex>` | Must match `FRENZINE_WORKER_SECRET` on Frenzine worker |
| `FRENZINE_ALLOWED_DOMAINS` | **Required** | N/A | `facebook.com,fb.watch,fb.com` | Comma-separated allowlist |
| `FRENZINE_MAX_IMPORT_MB` | **Optional** | N/A | `512` *(recommend `<=256` on 10 GB staging disk)* | Enforced in worker and backend `maxBytes` (`10..2048`) |
| `FRENZINE_MAX_DURATION_SECONDS` | **Optional** | N/A | `7200` | Max video duration (`30..14400`) |
| `FRENZINE_JOB_TIMEOUT_SECONDS` | **Optional** | N/A | `600` | Worker + backend deadline (`30..1800`) |
| `FRENZINE_MAX_CONCURRENT_JOBS` | **Optional** | N/A | `1` *(recommended for 512 MB Starter)* / `2` | Bounds RAM & disk burst (`1..5`) |
| `GOOGLE_PLAY_PACKAGE_NAME` | **Optional** | Public | `in.class10lms.ssc` | Play Integrity package check |
| `GOOGLE_CLOUD_PROJECT_NUMBER` / `GOOGLE_SERVICE_ACCOUNT_JSON` / `INTEGRITY_*` | **Optional** | **NEVER** (`SA_JSON`) | `sideload` / `monitor` | Safe initial staging APK sideload settings |
| `GEMINI_API_KEY` | **Optional** | **NEVER** | Omit *(or staging test key)* | Only used if testing AI MCQ transcript generation |
| `ADMIN_SEED_EMAIL` / `ADMIN_SEED_PASSWORD` | **Development-only** | **NEVER** | **Omit in staging** | Only runs for `InMemoryDataStore`; Supabase staging uses `public.admin_users` SQL seed |

---

## 2. Frenzine Downly Worker (`frenzine downly/`)

| Variable | Classification | Frontend Safe? | Staging Value / Source | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `FRENZINE_WORKER_SECRET` | **Required** | **NEVER** | Same `<64-char-random-hex>` as backend | Worker returns `503 WORKER_MISCONFIGURED` if unset |
| `FRENZINE_HOST` | **Required** | N/A | `127.0.0.1` *(Sidecar)* / `0.0.0.0` *(Private VPC ONLY)* | **NEVER** bind `0.0.0.0` on a public web service |
| `FRENZINE_PORT` | **Required** | N/A | `5000` | Internal port only |
| `FRENZINE_WORKER_TEMP_DIR` | **Required** | **NEVER** | `/var/data/class10lms/worker_tmp` *(Sidecar)* or mounted temp dir | Avoid ephemeral container `/tmp` overflow |
| `FRENZINE_ALLOWED_DOMAINS` | **Required** | N/A | `facebook.com,fb.watch,fb.com` | Matches backend allowlist |
| `FRENZINE_MAX_IMPORT_MB` | **Optional** | N/A | `512` *(or `256` on 10 GB disk)* | Default `512` |
| `FRENZINE_MAX_DURATION_SECONDS` | **Optional** | N/A | `7200` | Default `7200` |
| `FRENZINE_JOB_TIMEOUT_SECONDS` | **Optional** | N/A | `600` | Default `600` |
| `FRENZINE_MAX_CONCURRENT_JOBS` | **Optional** | N/A | `1` or `2` | Bounded `ThreadPoolExecutor` pool |
| `FFMPEG_LOCATION` / `FFMPEG_PATH` / `FFPROBE_PATH` | **Optional** | **NEVER** | `/usr/bin` *(or `/usr/bin/ffmpeg`)* | Discovered automatically on Linux `PATH` if installed |

---

## 3. Admin Portal (`admin-portal/`, Static Build Time)

| Variable | Classification | Frontend Safe? | Staging Value | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `VITE_API_BASE_URL` | **Required** | Yes | `https://staging-api.class10lms.in/api/v1/admin` | Baked into static JS bundle at build time; **zero** secrets allowed |

---

## 4. Android App / React Frontend (`frontend/`, Build Time Only)

| Variable | Classification | Frontend Safe? | Staging Value | Notes |
| :--- | :--- | :---: | :--- | :--- |
| `VITE_API_BASE_URL` | **Required** | Yes | `https://staging-api.class10lms.in/api/v1` | Must use `https://` (`IS_STRICT_PROD` blocks HTTP/loopback); never alter default `api.class10lms.in` in source |
| `VITE_APP_NAME` / `VITE_APP_VERSION` / `VITE_SUPPORT_EMAIL` | **Optional** | Yes | `Class 10 SSC LMS (Staging)` / `1.0.0-staging` | Non-sensitive display metadata |
