# Security Audit Report — Facebook URL Import & Encrypted Offline Vault

---

## 1. Threat Model & Key Security Controls

| Threat / Risk | Control Implemented |
|---|---|
| Student learns original Facebook URL or Frenzine Downly internal URL | `source_url` is stored exclusively in `public.video_import_jobs` (`REVOKE ALL FROM anon, authenticated`, RLS enabled). Student APIs (`/lessons/:id`, `/download`, `/manifest`, `/playback/authorize`) only query `lessons` and sanitized `lesson_video_assets` metadata and never include `source_url`, `worker_job_id`, `storage_key`, or internal worker URLs. |
| Unauthorized public access to Frenzine Downly worker API | All `/api/internal/*` routes require `X-Worker-Token` / `Authorization: Bearer` verified in constant time (`hmac.compare_digest`) against `FRENZINE_WORKER_SECRET`. Default Flask bind host updated to `127.0.0.1` (`FRENZINE_HOST`). |
| Student / lower-privileged admin triggers video URL imports | Admin routes require `requireAdmin` (signed JWT + active `admin_sessions`) AND `requirePermission('videos:manage')` + `assertSubjectScope(admin, subjectId)`. Student JWTs and non-video roles (`teacher`, etc.) receive HTTP `401`/`403`. |
| SSRF / internal network probing via crafted URLs | Dual-layer validation in Node.js (`validateAndNormalizeImportUrl`) and Python (`validate_public_url_and_domain`): enforces HTTP/HTTPS, blocks URL credentials, blocks direct IPs, blocks `localhost`/`.local`/`.internal`, enforces `FRENZINE_ALLOWED_DOMAINS` (`facebook.com`, `fb.watch`, `fb.com`), and resolves DNS before connecting to block RFC1918 (`10/8`, `172.16/12`, `192.168/16`), loopback (`127/8`, `::1`), and link-local/metadata (`169.254/16`, `fe80::/10`) IPs. |
| Authentication / DRM / paywall bypass on Facebook | Explicit `"cookiefile": None` in worker extraction. Protected/private/login-gated URLs fail cleanly (`AUTH_REQUIRED`) without credential smuggling. Organization ownership notice displayed in Admin UI. |
| Non-MP4 spoofed, truncated, missing-stream, or oversized uploads | Pre-download metadata duration (`FRENZINE_MAX_DURATION_SECONDS`) & `max_filesize` checks; streaming 64 KB write caps (`FRENZINE_MAX_IMPORT_MB`); MP4 `ftyp` header check; strict `ffprobe` validation requiring `mp4`/`mov` container + video stream + audio stream + duration > 0; end-to-end SHA-256 verification between worker and backend. |
| Path traversal or accidental mixing with admin resources | Worker writes inside `WORKER_DIR/<job_id>/`; backend validates inside `OFFLINE_VIDEO_TEMP_DIR` and commits to `OFFLINE_VIDEO_STORAGE_DIR/<lessonId>/<uuid>_<quality>.mp4` (never using untrusted source filenames). `OfflineStorageService` enforces `OFFLINE_VIDEO_STORAGE_DIR` !== `RESOURCES_UPLOAD_DIR`. |
| Plaintext MP4 leakage on student Android device | Reuses existing `Class10OfflineDownloadPlugin` + `AuthenticatedChunkedCipher` + `OfflineVideoVault`: streams encrypted 64 KB AES-256-GCM chunks directly into `context.noBackupFilesDir/offline_lessons/<sha256(studentId).take(20)>/<lessonId>.enc` with Keystore-wrapped DEK, `.nomedia`, `allowBackup="false"`, exclusion from `FileProvider`, `FLAG_SECURE`, A15 capture guard, offline leases, and clock-rollback detection. |

---

## 2. Residual Operational Recommendations for Production Rollout

1. **Private Networking Only:** In Render staging/production, host Frenzine Downly as a **Render Private Service** (no public internet URL) and keep `FRENZINE_WORKER_SECRET` >= 32 random bytes stored only in Render environment variables.
2. **DNS Rebinding Window:** HTTP downloaders follow redirects; configuring outbound egress firewall / NAT rules on the worker service ensures even an HTTP 302 redirect to internal metadata IPs cannot succeed at the socket layer.
3. **Device Execution:** While existing Android Unit Tests & Physical Device Verification (Phase 7.3) covered `AuthenticatedChunkedCipher`, `OfflineVideoVault`, `EncryptedOfflineDataSource`, `FLAG_SECURE`, and VLC/MX Player rejection, physical APK installation & playback testing for a newly imported Facebook lesson still awaits a staging Android build test when ready.
