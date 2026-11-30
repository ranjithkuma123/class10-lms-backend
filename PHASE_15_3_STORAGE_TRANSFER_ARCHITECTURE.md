# PHASE 15.3 — OPTION 1 STORAGE & STREAMING TRANSFER ARCHITECTURE

**Architecture Selection Confirmed:** **Option 1 — Separate LMS Backend (`class10-lms-staging-api`, Render Docker Web Service) + Separate Frenzine Private Worker (`class10-lms-frenzine-staging`, Render Docker Private Service)** in **Singapore (`singapore`)**.  
**Persistent Storage Ownership Rule:** Render Persistent Disk (`10 GB` SSD at `/var/data/class10lms`) attaches **exclusively** to `class10-lms-staging-api`. `class10-lms-frenzine-staging` **cannot** mount `/var/data/class10lms` and never reads or writes permanent lesson assets.

---

## 1. End-to-End 12-Step Option 1 Data Flow (Implemented & Validated Locally)

| Step | Component | Action & Implementation Source |
| :-: | :--- | :--- |
| **1** | **Admin Portal (`VideoImportPage.jsx`)** | Admin submits authorized Facebook URL (`facebook.com`, `fb.watch`, `fb.com`) + `lessonId` -> `POST /api/v1/admin/video-imports` (`requireAdmin` + `videos:manage` + `assertSubjectScope`). |
| **2** | **LMS Backend (`videoImportService.js`)** | Validates URL + SSRF public DNS -> checks duplicate active/ready jobs -> inserts `public.video_import_jobs` row (`ycaouelfbmxxooaoytxt`) with server-generated `id` (`uuid`). |
| **3** | **Backend -> Frenzine (Render Private VPC)** | Backend sends authenticated `POST /api/internal/jobs` (`X-Worker-Token`) via `fromService` (`FRENZINE_WORKER_HOSTPORT` normalized to `http://...`), passing `backend_job_id`, `lesson_id`, and `callback_upload_url` (`BACKEND_INTERNAL_URL/api/v1/internal/video-imports/<jobId>/upload`). |
| **4** | **Frenzine (`worker_service.py`)** | Validates URL & DNS SSRF guard again, enforces `FRENZINE_MAX_TEMP_MB` & free disk quota (`_check_temp_storage_quota`), downloads via `yt-dlp`, muxes via `ffmpeg`, and runs `ffprobe` + SHA-256 (`validate_mp4_container_with_ffprobe`). |
| **5** | **Frenzine Temporary Storage (`FRENZINE_DATA_DIR`)** | Stores validated MP4 temporarily **only** inside `/tmp/frenzine/worker_tmp/<worker_job_id>/` inside its own isolated container filesystem. |
| **6** | **Frenzine -> Backend Push Stream (`stream_file_to_backend`)** | Streams MP4 in **64 KB (`65,536`-byte) chunks** via `http.client` `POST` with TCP backpressure (`conn.send(chunk)`) to `POST /api/v1/internal/video-imports/:jobId/upload` (zero full-file RAM buffering). Sends `X-Internal-Secret`, `X-Lesson-Id`, `X-Worker-Job-Id`, `X-Content-SHA256`, `Content-Type: video/mp4`, and `Content-Length`. |
| **7** | **Backend Internal Upload Validation (`receiveInternalUpload`)** | Enforces constant-time internal auth, rejects caller path overrides, checks MIME + `X-Lesson-Id` + `X-Content-SHA256` + `Content-Length` + `OFFLINE_VIDEO_STORAGE_DIR` disk capacity (`assertAvailableDiskSpace`), and streams `req` via `64 KB` Node `Transform` + `fs.createWriteStream` into `OFFLINE_VIDEO_TEMP_DIR/upload_<uuid>.mp4.part` while verifying streaming byte count & SHA-256. |
| **8** | **Backend Strict Container Verification (`ffmpegProcessor.js`)** | Runs `validateImportedMp4Strict`: `ftyp` magic box, `ffprobe` MP4 format + video stream + audio stream + duration > 0, confirms SHA-256 match, and re-checks backend disk capacity. |
| **9** | **Atomic Storage Commit (`offlineStorageService.js`)** | `commitPreparedFile()` writes strictly under `OFFLINE_VIDEO_STORAGE_DIR` (`VIDEO_STORAGE_ROOT/offline_videos/<lessonId>/<uuid>_<quality>.mp4`) via atomic `fs.promises.rename` (with same-volume `.part_<uuid>` staging + atomic rename fallback on `EXDEV`). |
| **10** | **Asset Registration (`offlineDownloadStoreExtension.js`)** | Registers row in `lesson_video_assets` (`storage_provider: persistent_disk`) and marks `video_import_jobs` row `ready` (`100%`, `completed_at`, `video_asset_id`). |
| **11** | **Confirmed Response (`201` / Idempotent `200`)** | Backend returns sanitized `{"success": true, "data": { "idempotent": false, "assetId": ..., "job": ... }}` without secrets, Facebook `source_url`, or filesystem paths. |
| **12** | **Confirmed-Only Worker Cleanup** | **Only after HTTP `200`/`201` `success: true`**, `worker_service.py` executes `shutil.rmtree(job_dir)` and removes temporary files. On transient backend unavailability (`BACKEND_UNAVAILABLE`), worker sets `status: upload_failed` and **preserves** the temporary MP4 for `retry_upload` without re-downloading from Facebook. |

---

## 2. Permanent vs Temporary Filesystem Boundary Check

| Component | Env Variable | Mount / Path | Owns Permanent MP4s? | Verified Enforcements |
| :--- | :--- | :--- | :---: | :--- |
| **LMS Backend** | `VIDEO_STORAGE_ROOT`, `OFFLINE_VIDEO_STORAGE_DIR`, `OFFLINE_VIDEO_TEMP_DIR`, `RESOURCES_UPLOAD_DIR` | `/var/data/class10lms` (Render `10 GB` Disk) | **YES** | `resolvePersistentDiskPath()` blocks `..`, absolute paths, and symlink escapes; `OfflineStorageService` blocks overlap with `RESOURCES_UPLOAD_DIR`; `path_override` headers return `400 PATH_OVERRIDE_FORBIDDEN`. |
| **Frenzine Private Service** | `FRENZINE_DATA_DIR`, `FRENZINE_WORKER_TEMP_DIR` | `/tmp/frenzine` (Container ephemeral scratch) | **NO** | Zero persistent disk dependency in [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml); bounded by `FRENZINE_MAX_TEMP_MB=1024`, deleted post-`200`/`201`, and swept every 5 min (`ttl=1800s`) by `prune_stale()`. |
