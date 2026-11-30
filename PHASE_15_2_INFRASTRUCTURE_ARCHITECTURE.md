# PHASE 15.2 — STAGING INFRASTRUCTURE ARCHITECTURE

**Project:** Class 10 LMS — AP & Telangana SSC  
**Status:** Infrastructure Preparation & Validation Only (**No Resources Provisioned / No Deployment Executed**)  
**Target Git Branch:** `staging` (base commit `825681c76ecea20d1a142a564ec1a08db789f4af`)  
**Target Supabase Project:** `class10-lms-staging` (`ycaouelfbmxxooaoytxt`, region `ap-northeast-2`)  
**Untouched Production Baseline:** `main` (`ee720cfd0a3cf2a4ced9114ca0cb337aea7d4579`), Supabase `hxllgasepsxrpsonljct`, Render `srv-dc41v1vf3r2c73a29agg`

---

## 1. Key Platform Finding Driving Staging Topology

Verified against official Render infrastructure documentation during Phase 15.2:
1. **Render Persistent Disks Cannot Be Shared Across Multiple Services:** A Render Persistent Disk (`10 GB` SSD) attaches exclusively to a single service instance (`numInstances: 1`). A separate Render Private Service (`type: pserv`) cannot mount `/var/data/class10lms` simultaneously with the LMS Backend web service.
2. **Backend FFprobe Enforcement Inside LMS Backend Container:** `backend/src/services/videoImportService.js` + [ffmpegProcessor.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/ffmpegProcessor.js) execute `ffprobe` (`validateImportedMp4Strict`) inside the Node.js container after streaming the downloaded MP4 from Frenzine Downly. Therefore, the **LMS Backend must run via [backend/Dockerfile](file:///d:/Downloads/Android%20apk%20file/backend/Dockerfile)** (`node:22.14.0-bookworm-slim` + `ffmpeg`/`ffprobe`), not a bare Node buildpack without FFmpeg.

---

## 2. Architecture Options Evaluated

| Dimension | **Option 1 (Recommended Production-Mirror): Separate Render Private Service + Docker Backend** | **Option 2 (Budget Alternate): Co-Located Single Render Docker Web Service** |
| :--- | :--- | :--- |
| **Services** | 1. `class10-lms-staging-api` (`type: web`, `runtime: docker`)<br>2. `class10-lms-frenzine-staging` (`type: pserv`, `runtime: docker`)<br>3. `class10-lms-admin-staging` (`type: web`, `runtime: static`) | 1. Single `type: web` Docker container running Node.js + Supervisor/Gunicorn `127.0.0.1:5000`<br>2. `class10-lms-admin-staging` (`type: web`, `runtime: static`) |
| **Network Isolation** | Worker has **zero public URL**. Reachable only over Render Private Network at `http://class10-lms-frenzine-staging:5000` with `X-Worker-Token`. | Worker binds strictly `127.0.0.1:5000` loopback inside container. |
| **CPU / RAM Contention** | **Isolated:** `512 MB` RAM / `0.5 CPU` on Worker isolates `yt-dlp` + `ffmpeg` muxing spikes from Student API / Range streaming (`512 MB` Starter). | **Shared:** Node API and `yt-dlp` + `ffmpeg` contend for one `512 MB` Starter RAM pool (`FRENZINE_MAX_CONCURRENT_JOBS=1` mandatory). |
| **Disk Boundary** | Backend mounts `10 GB` SSD (`/var/data/class10lms`). Worker uses ephemeral `/tmp/frenzine/worker_tmp`, streams MP4 over internal VPC HTTP (`GET /api/internal/jobs/<id>/file`), then backend deletes worker temp via `DELETE /api/internal/jobs/<id>`. | Both processes share `/var/data/class10lms`. |
| **Monthly Estimate** | `~$7.00` (API Starter) + `~$2.50` (`10 GB` Disk) + `~$7.00` (Private Service Starter) + `$0` (Static Admin & Supabase Free) = **`~$16.50/month`** | `~$7.00` (Combined Starter) + `~$2.50` (`10 GB` Disk) + `$0` (Static Admin & Supabase Free) = **`~$9.50/month`** |

> [!IMPORTANT]
> Option 1 (`~$16.50/month`) exceeds the previously discussed `$9.50/month` planning estimate by `$7.00/month` due to the isolated Render Private Service. Operator approval is explicitly gated in [PHASE_15_2_APPROVAL_CHECKLIST.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_2_APPROVAL_CHECKLIST.md) between Option 1 (`$16.50/mo`) and Option 2 (`$9.50/mo`). The declarative blueprint [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml) models Option 1.

---

## 3. Target Staging Component Topology (Option 1)

```text
+--------------------------------------------+     +-------------------------------------------+
|   Android Student QA APK (Capacitor)       |     |   Admin Portal Staging (Render Static)    |
|   appId: in.class10lms.ssc                 |     |   class10-lms-admin-staging               |
|   VITE_API_BASE_URL=                       |     |   VITE_API_BASE_URL=                      |
|     https://staging-api.class10lms.in/api/v1     |     https://staging-api.class10lms.in/api/v1/admin
|   Offline Vault:                           |     +---------------------+---------------------+
|     noBackupFilesDir/offline_lessons/*.enc |                           |
+---------------------+----------------------+                           | HTTPS + CORS Allowlist
                      | HTTPS (TLS 1.2+, cleartext=false)                | + Admin JWT + videos:manage
                      +------------------------+-------------------------+
                                               |
                                               v
                               +-------------------------------+
                               |  staging-api.class10lms.in    |
                               |  DNS CNAME -> Render Web Host |
                               +---------------+---------------+
                                               |
                                               v
+---------------------------------------------------------------------------------------------------+
| Render Web Service (Docker Starter): class10-lms-staging-api (Singapore | 0.0.0.0:10000)          |
| - Branch: staging | autoDeployTrigger: off | Health: GET /health                                  |
| - Includes Node 22.14.0 + FFmpeg/FFprobe (/usr/bin/ffprobe strict validation)                     |
+-----------+----------------------------------+-----------------------------------+----------------+
            |                                  |                                   |
  HTTPS (service_role + anon)       Render Private Network HTTP             Local POSIX Disk I/O
  (TLS 1.2+, ~60-90ms RTT)          (http://class10-lms-frenzine-           (/var/data/class10lms)
            |                        staging:5000 + X-Worker-Token)                |
            v                                  v                                   v
+-------------------------------+  +------------------------------+  +------------------------------+
| Supabase Staging Project      |  | Render Private Service       |  | Render 10 GB Persistent SSD  |
| class10-lms-staging           |  | class10-lms-frenzine-staging |  | /var/data/class10lms         |
| Ref: ycaouelfbmxxooaoytxt     |  | (Docker Starter, Singapore)  |  |  +-- /offline_videos/        |
| Region: ap-northeast-2        |  | ZERO public .onrender.com URL|  |  +-- /tmp_jobs/              |
| Migrations 001..011 + RLS     |  | Gunicorn 1w x 4t + yt-dlp    |  |  +-- /resources/             |
+-------------------------------+  | Scratch: /tmp/frenzine/      |  +------------------------------+
                                   +------------------------------+
                                               |
                                               | Egress HTTPS (SSRF-guarded allowlist ONLY)
                                               v
                                    Public Facebook Video URLs
                                    (facebook.com, fb.watch, fb.com)
```

---

## 4. Service-to-Service Data Flows

1. **Admin Facebook Video Import Flow:**
   - Admin submits `lessonId` + authorized Facebook URL (`https://fb.watch/...`) -> `POST /api/v1/admin/video-imports` (`requireAdmin` + `requirePermission('videos:manage')` + `assertSubjectScope`).
   - Backend (`videoImportService.js`) validates domain allowlist (`facebook.com,fb.watch,fb.com`) + public DNS resolution -> inserts `public.video_import_jobs` row (`ycaouelfbmxxooaoytxt`) -> submits job to Private Service (`http://class10-lms-frenzine-staging:5000/api/internal/jobs`) with `X-Worker-Token`.
   - Worker downloads/muxes into `/tmp/frenzine/worker_tmp/<job_id>/`, validates via local `ffprobe`, computes SHA-256, and marks job `ready`.
   - Backend streams MP4 via `GET /api/internal/jobs/<id>/file` directly to `/var/data/class10lms/tmp_jobs/job_<uuid>/`, runs independent `ffprobe` + SHA-256 verification, moves atomically into `/var/data/class10lms/offline_videos/<lessonId>/<uuid>_<quality>.mp4`, inserts `public.lesson_video_assets`, updates job `ready`, and calls `DELETE /api/internal/jobs/<id>` on the worker.
2. **Student Encrypted Offline Download Flow:**
   - Paid Android student calls `POST /api/v1/lessons/:lessonId/download` -> `GET /api/v1/downloads/:downloadId/manifest` -> `GET/HEAD /api/v1/downloads/:downloadId/stream` (`Range` header supported).
   - Backend streams bytes in `64 KB` chunks directly from `/var/data/class10lms/offline_videos/...`. Zero Facebook URLs, worker URLs, or raw filesystem paths are ever returned to student clients.
   - Android APK encrypts chunks with AES-256-GCM inside `context.noBackupFilesDir/offline_lessons/` and plays offline via `EncryptedOfflineDataSource` + AndroidX Media3 with `FLAG_SECURE`.
