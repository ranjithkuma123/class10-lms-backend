# PHASE 15.3 — INTERNAL UPLOAD ENDPOINT SECURITY REPORT

**Target Endpoint:** `POST /api/v1/internal/video-imports/:jobId/upload` ([offlineDownloads.routes.js](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/offlineDownloads.routes.js), [videoImportService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/videoImportService.js), mounted in [app.js](file:///d:/Downloads/Android%20apk%20file/backend/src/app.js))

---

## 1. Security & Integrity Control Matrix

| # | Required Protection (Section 5) | Implementation Details | Classification |
| :-: | :--- | :--- | :---: |
| 1 | **Internal network access enforcement & no student/public exposure** | Mounted strictly under `/api/v1/internal`; Frenzine worker is a Render Private Service (`type: pserv`, zero `.onrender.com` URL). Backend rejects any request without exact shared worker secret — **both student JWT and admin JWT without internal secret receive `HTTP 401 INTERNAL_UNAUTHORIZED`** before touching disk. | **PASS** |
| 2 | **Strong service-to-service authentication** | `verifyInternalWorkerToken()` compares `X-Internal-Secret` / `X-Worker-Token` / `Bearer` token against `FRENZINE_WORKER_SECRET` / `FRENZINE_INTERNAL_SECRET` using constant-time `crypto.timingSafeEqual` (byte-length check first); fails closed (`503 WORKER_SECRET_NOT_CONFIGURED`) if unset. | **PASS** |
| 3 | **Job ID & Lesson ID validation** | Route validates `:jobId` UUID via Zod `uuidParam`; service verifies job exists (`404 IMPORT_JOB_NOT_FOUND`), `X-Lesson-Id` header is a valid UUID matching `job.lesson_id` (`403 LESSON_MISMATCH`), `X-Worker-Job-Id` matches `job.worker_job_id` if already bound (`409 WORKER_JOB_MISMATCH`), and `lesson` exists in store. | **PASS** |
| 4 | **Server-generated destination paths only** | Backend derives opaque storage key `<lessonId>/<uuid>_<quality>.mp4` inside `OFFLINE_VIDEO_STORAGE_DIR` (`resolvePersistentDiskPath`). Caller headers `X-Destination-Path`, `X-Storage-Path`, `X-File-Path`, `X-Target-Path`, `X-Output-Path` are rejected with `400 PATH_OVERRIDE_FORBIDDEN`. | **PASS** |
| 5 | **Strict max file size & Content-Type** | Accepts `video/mp4` or `application/octet-stream` only (`415 UNSUPPORTED_MEDIA_TYPE` otherwise). Validates positive `Content-Length <= maxBytes` (`FRENZINE_MAX_IMPORT_MB`) upfront (`413 PAYLOAD_TOO_LARGE`) AND aborts mid-stream inside `Transform` guard if chunk total exceeds `maxBytes`. | **PASS** |
| 6 | **MP4 container validation via `ffprobe`** | After stream completion, `ffmpegProcessor.validateImportedMp4Strict()` verifies `ftyp` magic bytes + `ffprobe` MP4 container, video stream, audio stream, and positive duration (`422` on invalid/spoofed/audio-less/corrupted MP4). | **PASS** |
| 7 | **Dual SHA-256 checksum verification** | `X-Content-SHA256` (64 hex chars) is mandatory (`400 INVALID_CHECKSUM_HEADER`). Verified once incrementally across the inbound TCP stream and independently recomputed from the written file (`422 CHECKSUM_MISMATCH` cleans temp file immediately). | **PASS** |
| 8 | **Atomic file registration & idempotency** | Uses `commitPreparedFile()` atomic POSIX rename (`.part_<uuid>` -> final path even on `EXDEV`). Duplicate pushes for an already-completed job with matching SHA-256 return **`200 OK` (`idempotent: true, alreadyRegistered: true`)** with zero duplicate files or DB rows. Per-job lock (`activeInternalUploads`) blocks concurrent races (`409 UPLOAD_IN_PROGRESS`). | **PASS** |
| 9 | **Interrupted upload recovery & temp cleanup** | Client socket drop / EOF before `declaredLength` throws `400 INCOMPLETE_UPLOAD`; `finally` deletes `tempDir` (`upload_<uuid>.mp4.part`), leaving zero partial assets in `offline_videos/` or `lesson_video_assets`. | **PASS** |
| 10 | **Disk capacity gate & non-leakage** | `assertAvailableDiskSpace()` validates `OFFLINE_VIDEO_STORAGE_DIR` free bytes against `requiredBytes + OFFLINE_DISK_MIN_FREE_BYTES` before write and before final commit (`507 INSUFFICIENT_DISK_SPACE`), preserving existing files. Secret-free audit entry written (`video_import.internal_upload`). Responses never expose worker secret, Facebook URL, internal hostname, or filesystem paths. | **PASS** |

---

## 2. Production & Student Surface Confidentiality Check

Verified in [phase15_3_internal_transfer_recovery.test.js](file:///d:/Downloads/Android%20apk%20file/backend/tests/phase15_3_internal_transfer_recovery.test.js):
- Serialized student `POST /lessons/:id/download` + `GET /downloads/:id/manifest` + worker `POST /internal/video-imports/:jobId/upload` response JSON contained **zero** occurrences of `workerSecret`, `facebook.com`, Facebook video ID, internal hostname `class10-lms-staging-api`, `storage_key`, or `tempRoot` disk path.
