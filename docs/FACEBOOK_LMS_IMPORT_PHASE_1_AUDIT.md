# Phase 1 — Read-Only Architecture & Integration Audit
## Class 10 LMS + Frenzine Downly + Encrypted Offline Download Vault

Date: 2026-11-28  
Scope: Strictly read-only inspection of `D:\Downloads\Android apk file\` (Class 10 LMS backend, Supabase migrations, admin portal, React frontend, Android Kotlin native layer) and `D:\Downloads\Android apk file\frenzine downly\frenzine downly\` (Frenzine Downly Flask + `yt-dlp` service). No source files were modified during Phase 1.

---

## 1. Existing Supabase Lesson & Curriculum Schema

Defined in `supabase/migrations/001_initial_schema.sql` and extended in `006_admin_portal_cms.sql`, `009_phase2_registration_and_plans.sql`, and `010_phase4_learning_experience.sql`:

- **`public.subjects`**: `id (UUID PK)`, `board ('AP'|'TS'|'BOTH')`, `slug (UNIQUE)`, `title`, `description`, `icon_key`, `accent_color`, `display_order`, `is_active`, `board_codes (JSONB)`, `academic_year_id`, `language_category`, `status`, `created_at`, `updated_at`.
- **`public.chapters`**: `id (UUID PK)`, `subject_id (FK -> subjects)`, `chapter_number`, `title`, `summary`, `display_order`, `is_active`, `board_codes (JSONB)`, `thumbnail_url`, `status`, `created_at`, `updated_at`, `UNIQUE (subject_id, chapter_number)`.
- **`public.lessons`**: `id (UUID PK)`, `subject_id (FK -> subjects)`, `chapter_id (FK -> chapters)`, `topic_id (FK -> topics)`, `title`, `description`, `thumbnail_url`, `duration_seconds`, `display_order`, `is_premium`, `is_active`, `lesson_type`, `board_codes (JSONB)`, `video_language`, `status`, `scheduled_publish_at`, `published_at`, `created_at`, `updated_at`.
- **`public.lesson_video_sources`**: `lesson_id (PK FK -> lessons)`, `provider`, `youtube_video_id`, `drm_asset_id`, `drm_manifest_url`, `embed_verified`, plus CMS fields from Migration 006 (`display_title`, `original_file_name`, `language_code`, `file_size_bytes`, `duration_seconds`, `quality`, `thumbnail_url`, `status`), and extended in `004`/`005` for private streams & `pikpak_local`.

Note: `lessons` intentionally stores **no** raw YouTube video ID or filesystem path.

---

## 2. Existing `lesson_video_assets` & `student_video_downloads` Schema (`008_offline_video_downloads.sql`)

- **`public.lesson_video_assets`** (Backend-only vault table):
  - `id (UUID PK)`, `lesson_id (FK -> lessons ON DELETE CASCADE)`
  - `storage_provider` (`CHECK (storage_provider IN ('persistent_disk', 'cloudflare_r2', 'supabase_storage', 'pikpak_local'))`, default `'persistent_disk'`)
  - `storage_key (TEXT NOT NULL)` — relative storage key on private persistent disk; never exposed to students
  - `original_file_name`, `quality_label (default '720p')`, `mime_type (default 'video/mp4')`
  - `file_size_bytes (BIGINT CHECK > 0)`, `duration_seconds (INTEGER CHECK >= 0)`
  - `sha256_checksum (TEXT CHECK ~ '^[a-f0-9]{64}$')`
  - `is_downloadable`, `is_default`, `transcoding_status ('pending'|'processing'|'ready'|'failed')`
  - `uploaded_by (UUID)`, `created_at`, `updated_at`
  - Partial unique index: `uq_lesson_video_assets_default_quality` on `(lesson_id, quality_label) WHERE is_downloadable = TRUE AND transcoding_status = 'ready'`
- **`public.student_video_downloads`**:
  - Tracks per-student, per-lesson, per-device (`user_devices`) download status (`queued`, `downloading`, `completed`, `failed`, `cancelled`, `file_missing`, `deleted`), `file_size`, `bytes_downloaded`, `file_checksum`, `downloaded_at`, `last_played_position`.
  - Repository implementation in `backend/src/repositories/offlineDownloadStoreExtension.js` supports both **Supabase PostgreSQL** (`store.db`) and **InMemoryDataStore** (used in Vitest suites).

---

## 3. Existing Admin Upload & CMS Implementation

- **Routes (`backend/src/routes/offlineDownloads.routes.js`, `createAdminOfflineAssetRoutes`):** Mounted at `/api/v1/admin`:
  - `GET /api/v1/admin/lessons/:lessonId/offline-assets` (`videos:manage` or `content:read`)
  - `POST /api/v1/admin/lessons/:lessonId/offline-assets/upload` (`videos:manage`): Raw binary stream (`Content-Type: video/mp4`) read directly from `req` into a temp job directory without buffering in `express.json()`.
  - `POST /api/v1/admin/lessons/:lessonId/offline-assets` (`videos:manage`): Registers pre-stored `persistent_disk` / `pikpak_local` asset.
  - `DELETE /api/v1/admin/offline-assets/:assetId` (`videos:manage`)
- **Service (`backend/src/services/offlineDownloadService.js`):**
  - `uploadAuthorizedMp4Asset()` streams HTTP body to `jobDir/raw_*.mp4` enforcing `OFFLINE_MAX_UPLOAD_MB` (`413 PAYLOAD_TOO_LARGE`), calls `ffmpegProcessor.prepareOfflineMp4()`, commits file via `storageService.commitPreparedFile()`, calls `store.upsertLessonVideoAsset()`, records an `admin_audit_logs` entry (`offline_asset.upload`), and removes `jobDir` in `finally`.
- **Admin UI (`admin-portal/src/pages/VideoLibraryPage.jsx` + `admin-portal/src/services/adminApi.js`):**
  - Currently supports uploading local MP4 files from disk (`uploadLessonOfflineMp4` via `XMLHttpRequest` with upload progress bar) per video entry in `VideoLibraryPage`, plus mapping/renaming and PikPak sync. There is **no** URL-based video import UI (`Import Video from URL`) or backend job queue yet.

---

## 4. Existing Private Disk Storage Configuration

- **`backend/src/config/env.js` & `backend/src/services/offlineStorageService.js`:**
  - `OFFLINE_VIDEO_STORAGE_PROVIDER`: defaults to `'persistent_disk'` (only `'persistent_disk'` and `'pikpak_local'` allowed; constructor throws `CLOUD_STORAGE_DISABLED` for any other provider).
  - `OFFLINE_VIDEO_STORAGE_DIR`: defaults to `backend/storage/offline_videos` locally; configured to mounted persistent disk path (e.g., `/var/data/class10lms/offline_videos/`) on Render.
  - `OFFLINE_VIDEO_TEMP_DIR`: defaults to `backend/tmp/offline_jobs` (e.g., `/var/data/class10lms/tmp_jobs/` on Render).
  - `RESOURCES_UPLOAD_DIR` (`backend/src/repositories/adminStoreExtension.js`): kept strictly separate from `OFFLINE_VIDEO_STORAGE_DIR` (defaults to `backend/uploads/resources`).
  - **Path traversal prevention (`resolvePersistentDiskPath`):** Rejects `..`, absolute paths, and normalized destinations outside `this.persistentDir + path.sep`.
  - **Cross-device atomic move (`commitPreparedFile`):** Uses `fs.promises.rename()`, falling back to `copyFile` + `unlink` on `EXDEV`.
  - **Policy enforcement:** Third-party object storage (`cloudflare_r2`, `supabase_storage`, `aws_s3`, `firebase_storage`) is explicitly rejected (`HTTP 410 CLOUD_STORAGE_DISABLED`).

---

## 5. Existing Video Upload Validation

- **`backend/src/services/ffmpegProcessor.js`:**
  - `sanitizeMediaFileName()`: strips path/control chars, normalizes whitespace, clamps length to 120 chars, guarantees `.mp4` suffix.
  - `validateMp4FileHeader(filePath)`: opens file descriptor and reads first 16 bytes checking `bytes[4..7] === 'ftyp'` without loading the file into RAM.
  - `probeVideo(filePath)`: runs `ffprobe -v error -print_format json -show_format -show_streams` (20s timeout) to extract `durationSeconds`, `width`, `height`, `qualityLabel`.
  - `prepareOfflineMp4()`: validates `ftyp` header (`400 INVALID_MP4_FILE`), probes video, runs `ffmpeg -movflags +faststart` (with `-c copy` or libx264/aac transcode), and computes streaming 64 KB SHA-256 + byte size (`computeFileSha256AndSize`).
  - **Audit gap for URL import:** Current `prepareOfflineMp4()` only checks `ftyp` header and falls back to pass-through if `ffmpeg`/`ffprobe` isn't found; URL-imported files should strictly verify both **video stream** and **audio stream** via `ffprobe` (rejecting video-only or audio-only broken files and non-MP4/corrupted payloads) and check MIME/signature before moving into persistent storage.

---

## 6. Existing Student Download Authorization & Delivery

- **`backend/src/middleware/authMiddleware.js`:** Enforces Bearer JWT (`JWT_ACCESS_SECRET`), active session row (`user_sessions`, `is_revoked`, `token_jti`, expiry), active bound `user_devices` row, and active `profiles` row.
- **`backend/src/services/offlineDownloadService.js` (`_assertLessonEligibility`, `initiateDownload`, `getDownloadManifest`, `streamAuthorizedDownload`, `syncDownloadStatus`):**
  - Verifies active device (`deviceService.verifyDeviceActive`), published/active lesson mapped to student's board (`AP`/`TS`/`BOTH`), and active paid subscription (`subscriptionService.assertActiveSubscription`) when `lesson.is_premium` is true.
  - Duplicate prevention: reuses existing active `student_video_downloads` record (`queued`/`downloading`/`completed`) unless `forceRedownload = true`.
  - Mints HMAC-SHA256 signed download token (`signDownloadToken`, TTL default `1800`s) bound to `(did, uid, dev, lid, aid, exp)`.
  - `_streamPersistentDiskFile()` streams directly from disk via `fs.createReadStream(..., { highWaterMark: 64 * 1024 })` with `HTTP 200`, `HTTP 206` partial content (`Accept-Ranges: bytes`), `HTTP 416` unsatisfiable range, `Cache-Control: no-store`, `X-Content-SHA256`, and `compression` explicitly bypassed for `/downloads/*/stream`.
  - `syncDownloadStatus()` refuses `completed` status unless client-submitted `verifiedChecksum` and `fileSize` match `lesson_video_assets` (`422 CHECKSUM_MISMATCH` / `FILE_SIZE_MISMATCH`).
  - `playbackService.authorizePlayback()` (`backend/src/services/playbackService.js`) also automatically bridges online playback to ready `lesson_video_assets` via `private_asset_stream` + `/api/v1/playback/stream/:token` whenever `lesson_video_sources` is absent — without leaking `storage_key` or filesystem paths!

---

## 7. Existing Offline Lease Implementation

- **Backend (`OfflineDownloadService.signOfflineLease` / `verifyOfflineLease` / `POST /api/v1/downloads/lease/refresh`):**
  - Mints HMAC-SHA256 token (`typ: 'offline_lease'`, `uid`, `dev`, `lid`, `subExp`, `iat`, `exp`) with default `OFFLINE_LEASE_DAYS = 7` clamped so `exp` never exceeds `subscriptionExpiresAt`.
- **Android (`OfflineVideoVault.kt`):**
  - Persists lease JSON + monotonic `clockWatermarkKey` inside `EncryptedSharedPreferences`.
  - `checkOfflineLeaseValid()` detects system clock rollback (`> 10 minutes` backwards -> blocks offline playback) and lease expiry (`nowEpochMs > effectiveExp` -> blocks offline playback until online renewal).

---

## 8. Existing Android Encryption & Storage Architecture

- **Directory:** `context.noBackupFilesDir/offline_lessons/<sha256(studentId).take(20)>/<sanitizedLessonId>.enc` (+ `.enc.part` during download + `.nomedia` sentinel).
- **Cipher (`AuthenticatedChunkedCipher.kt` + `OfflineCryptoEngine.kt`):**
  - Per-video 256-bit DEK (`SecureRandom`) wrapped using Android Keystore `AES/GCM/NoPadding` master key (`class10_lms_offline_video_master_v1`), stored inside `EncryptedSharedPreferences` (`AES256_SIV` keys, `AES256_GCM` values).
  - Active V2 cipher format (`v2_gcm`): **64 KB plaintext chunks** (`65,536` bytes) + **16-byte GCM authentication tag** (`65,552` bytes physical chunk), unique 12-byte IV (`8-byte salt || 4-byte chunkIndex`), bound with AAD `"c10v2|<lessonId>|<studentId>|<chunkIndex>"`.
  - Zero plaintext MP4 written to disk at any stage (`Class10OfflineDownloadPlugin.kt` streams HTTP response 64 KB at a time through `AuthenticatedChunkedCipher`, verifies decrypted plaintext SHA-256 + byte length before atomic rename to `.enc`).
  - Backup disabled (`android:allowBackup="false"`, `noBackupFilesDir`), `.nomedia` created, excluded from `FileProvider`.

---

## 9. Existing Android Media3 Playback & Protection

- **`EncryptedOfflineDataSource.kt`:** Accepts only internal URI scheme `lms-offline://<lessonId>`, reads physical `.enc` file via `RandomAccessFile` with O(1) chunk-indexed `AuthenticatedChunkedCipher.readPlaintextRange()` decryption (verifying per-chunk GCM tags).
- **`LmsMedia3PlayerActivity.kt`:** Unconditional `WindowManager.LayoutParams.FLAG_SECURE`, Android 15+ screen recording callback & `DisplayManager` secondary display guard (`ScreenCaptureProtectionManager`), moving student watermark, adaptive controls, resume & completion tracking.
- **`MainActivity.kt`:** Enforces `FLAG_SECURE`, registers `Class10SecurityPlugin`, `Class10MediaPlayerPlugin`, `Class10OfflineDownloadPlugin`.
- **React UI (`VideoDownloadButton.jsx`, `LessonDetailsScreen.jsx`, `MyDownloadsScreen.jsx`, `offlineDownloadService.js`):** Existing state machine (`NOT_DOWNLOADED` -> `"Download Video"`, `DOWNLOADING` -> % + Pause/Cancel, `PAUSED` -> Resume/Cancel, `DOWNLOADED` -> `"Watch Now"` after verified local file & SHA-256).

---

## 10. Existing Frenzine Downly API & Downloader Behavior

Located at `D:\Downloads\Android apk file\frenzine downly\frenzine downly\`:
- **`app.py`:** Flask server (port `5000`) with `yt-dlp` and FFmpeg discovery (`resolve_ffmpeg_binaries()` -> located `D:\Downloads\ffmpeg-9.0.2-essentials_build\ffmpeg-9.0.2-essentials_build\bin\ffmpeg.exe` & `ffprobe.exe`), `build_video_format_selector()`, thread-safe `DOWNLOAD_JOBS`, `YtdlpCaptureLogger`, `format_download_error()`, and 30-minute `cleanup_old_files()`.
- **Existing public UI endpoints (must remain intact):**
  - `POST /api/info`
  - `POST /api/download`
  - `GET /api/progress/<job_id>`
- **Current gaps for LMS Admin Integration:**
  1. No shared-secret / worker authentication header/token for admin-only job execution (must never expose unauthenticated worker routes or open SSRF).
  2. No URL / domain allowlist or private IP/localhost SSRF blocker (`127.0.0.1`, `169.254.*`, `10.*`, `172.16-31.*`, `192.168.*`, `::1`, non-HTTP(S) schemes).
  3. No concurrency cap, max file-size (`max_filesize`), max duration limit, explicit timeout, or active job cancellation flag.
  4. `POST /api/download` streams file back in an HTTP response synchronously rather than writing to an explicit worker job workflow with status/progress/cancellation/metadata APIs (`ffprobe` dimensions/codecs/duration/SHA-256) tailored for backend-to-backend ingestion.

---

## 11. Security, RLS, Limits, Cleanup & Test Baseline Summary

- **Admin Auth & RBAC (`adminAuthMiddleware.js`, `adminRbac.js`):** Bearer token verified via `AdminAuthService` (`admin_sessions`, `admin_users`), role permission checked via `requirePermission(...)` (`videos:manage` is granted to `super_admin`, `admin`, `content_manager`, `subject_manager`).
- **Supabase RLS (`002_rls_policies.sql`, `006_admin_portal_cms.sql`, `008_offline_video_downloads.sql`):**
  - Vault & admin tables (`lesson_video_sources`, `lesson_video_assets`, `admin_users`, `admin_sessions`, `admin_audit_logs`, etc.) have RLS enabled with `REVOKE ALL ... FROM anon, authenticated`. Express backend uses `SUPABASE_SERVICE_ROLE_KEY`.
- **Upload Limits, Timeouts & Cleanup:**
  - Express JSON limit is `20mb`; raw binary upload limit defaults to `OFFLINE_MAX_UPLOAD_MB = 1024`.
  - General API limiter (`120 req/min`), playback limiter (`30 req/min`), auth limiter (`20 / 15m`), with binary byte-range streams exempted.
  - `FfmpegProcessor.sweepStaleTempJobs()` cleans temp dirs older than 30 minutes; `cleanup_old_files()` in Frenzine Downly also sweeps every 10 minutes (>30m old).
- **Existing Test Suite Observation:**
  - `frontend`: `vitest` (`9` test files, `33` tests passed).
  - `admin-portal`: `vite build` succeeds cleanly.
  - `backend`: `vitest` (`14` test files — Note: `tests/phase6_storage_and_playback_bridge.test.js` creates 105 MB MP4 fixtures in `os.tmpdir()`, which fails with HTTP 500 `ENOSPC` when system `C:` drive has < ~315 MB free unless `TEMP`/`TMP` points to a drive with sufficient space such as `D:`).

---

## 12. Integration Architecture Decision for Subsequent Phases

- Keep `lessons` and `lesson_video_assets` as the single source of truth; add `public.video_import_jobs` (Migration `011` + rollback) with strict RLS (`REVOKE ALL FROM anon, authenticated`).
- Add an authenticated **internal worker API** in Frenzine Downly (`/api/internal/jobs`, `/api/internal/jobs/<job_id>`, `/api/internal/jobs/<job_id>/cancel`, `/api/internal/jobs/<job_id>/file`) protected by Bearer/HMAC worker secret (`FRENZINE_WORKER_SECRET`), domain allowlist + SSRF IP blocker, concurrency semaphore (`FRENZINE_MAX_CONCURRENT_JOBS`), max size/duration limits, cancellation hooks, and automatic cleanup — while preserving `/api/info`, `/api/download`, and `/api/progress/<job_id>` untouched.
- Add LMS Backend `VideoImportService` + persistent background queue + admin routes (`/api/v1/admin/video-imports...`) that fetches the saved `source_url` from Supabase (`video_import_jobs`), dispatches to Frenzine Downly, streams MP4 cleanly into temp disk (never buffered in Node.js memory), validates MP4 container + video/audio streams + duration + SHA-256 via `ffprobeProcessor`, moves atomically to `OFFLINE_VIDEO_STORAGE_DIR`, and idempotently registers in `lesson_video_assets`.
- Reuse 100% of existing student download APIs (`/api/v1/lessons/:id/download`, `/downloads/:id/manifest`, `/downloads/:id/stream`) and Android `AuthenticatedChunkedCipher` + `OfflineVideoVault` + `LmsMedia3PlayerActivity`.
