# PHASE 14 — SECURITY & NETWORK AUDIT / GAP REPORT

---

## 1. Verified Implemented Controls (`PASS` in Local Verification)

1. **Zero Student Exposure of Upstream Video Infrastructure:**
   - `public.video_import_jobs` (`source_url`) has RLS enabled and `REVOKE ALL FROM anon, authenticated`.
   - Student endpoints (`/lessons/:id`, `/download`, `/manifest`, `/playback/authorize`) never touch `video_import_jobs`, Frenzine URLs, `worker_job_id`, or `storage_key`. Verified explicitly in `phase13_video_url_import.test.js`.
2. **Backend-to-Worker Shared-Secret Auth:**
   - Constant-time `hmac.compare_digest` check against `FRENZINE_WORKER_SECRET` with fail-closed `503` when unset and `401` on invalid token.
3. **Admin RBAC & Subject Scope:**
   - Admin routes require valid signed Admin Bearer JWT (`admin_sessions` active check), `requirePermission('videos:manage')`, and `assertSubjectScope(admin, subjectId)`.
4. **Dual-Layer Allowlist & DNS/IP SSRF Protection:**
   - Both Node.js and Python reject non-HTTP(S) schemes, URL credentials, `.localhost`/`.local`/`.internal`, direct IP literals, unapproved domains, and DNS responses resolving to private/loopback/link-local/unspecified IPs.
5. **Strict MP4 & Stream Validation:**
   - Enforces file byte caps (`maxBytes`), ISO `ftyp` header, `ffprobe` MP4/MOV container + active video & audio streams + duration > 0, and end-to-end 64 KB streaming SHA-256 verification.
6. **Private Disk Isolation & Path Traversal Defense:**
   - `resolvePersistentDiskPath` blocks `..` / out-of-root paths; `OfflineStorageService` throws `500 STORAGE_ISOLATION_VIOLATION` if `OFFLINE_VIDEO_STORAGE_DIR` and `RESOURCES_UPLOAD_DIR` overlap; opaque UUID keys prevent filename injection.
7. **CORS, TLS & Android Vault:**
   - `security.js` enforces `ALLOWED_ORIGINS` allowlist and disables `compression` on binary streams; `network_security_config.xml` + `frontend/src/config/env.js` enforce HTTPS; Android `OfflineVideoVault` + `AuthenticatedChunkedCipher` + `FLAG_SECURE` verified by 32/32 Kotlin JVM tests.

---

## 2. Identified Security, Reliability & Operational Gaps

| Gap ID | Severity | Area | Finding & Remediation Recommendation |
| :--- | :---: | :--- | :--- |
| **GAP-01** | **HIGH** | Worker Public UI Routes | **Finding:** `frenzine downly/app.py` still exposes unauthenticated `/`, `/api/info`, `/api/download`, and `/api/progress/*` alongside `/api/internal/*`. If accidentally bound publicly on Render, anyone could extract URLs or consume worker CPU/bandwidth.<br>**Fix / Mitigation:** Deploy worker ONLY on `127.0.0.1` loopback sidecar OR Render Private Service (zero public URL), AND add `FRENZINE_DISABLE_PUBLIC_UI=true` flag disabling public routes in staging/production. |
| **GAP-02** | **HIGH** | Hosted Production Runtime & Cleanup Thread | **Finding:** `app.py` uses Flask's built-in development `app.run()`, lacks `gunicorn` in `requirements.txt`, starts cleanup only under `if __name__ == "__main__":`, and `cleanup_old_files()` does **not** call `worker_manager.prune_stale()`.<br>**Fix / Mitigation:** Run via `gunicorn --workers 1 --threads 4` (with `Dockerfile` including `ffmpeg`/`ffprobe`), call `worker_manager.prune_stale()` from a Gunicorn-safe background timer, and mount `FRENZINE_WORKER_TEMP_DIR` to persistent storage. |
| **GAP-03** | **MEDIUM** | Redirect SSRF Defense-in-Depth | **Finding:** Initial DNS IP validation blocks private IPs on the submitted URL, but `yt-dlp`/HTTP client follows HTTP 3xx redirects without a custom socket hook re-checking every hop.<br>**Fix / Mitigation:** Apply container/cloud egress firewall rules blocking RFC1918 & `169.254.0.0/16` metadata IP access from the worker container/service. |
| **GAP-04** | **MEDIUM** | Restart Recovery for Active Import Jobs | **Finding:** Both Node.js `VideoImportService.queue` and Python `AdminImportWorkerManager.jobs` reside in RAM. A Render restart mid-download leaves `video_import_jobs` stuck in `extracting`/`downloading` in PostgreSQL.<br>**Fix / Mitigation:** Add a startup reconciliation routine in `VideoImportService` marking stale active jobs as `failed` (`INTERRUPTED_BY_RESTART`) so admins can click Retry cleanly. |
| **GAP-05** | **MEDIUM** | Admin Polling vs Rate Limiter (`rateLimiters.js`) | **Finding:** `VideoImportPage.jsx` polls `/api/v1/admin/video-imports/:jobId` every `800 ms` (`75 req/min`), while `generalLimiter` allows `120 req/min`. Two simultaneous admin browser tabs polling active imports will exceed `120 req/min` and receive `429`.<br>**Fix / Mitigation:** Exempt `GET /api/v1/admin/video-imports/:jobId` or increase poll interval to `1500 ms–2000 ms` (plus add a dedicated low-rate limiter on `POST /api/v1/admin/video-imports`). |
| **GAP-06** | **LOW** | Sub-project Env & Node Version Placement | **Finding:** `.node-version` (`22.14.0`) sits at repo root (ignored if Render Root Directory is set to `backend/`) and `admin-portal/.env.example` does not exist.<br>**Fix / Mitigation:** Ensure Node `22.x` in Dockerfile / Render build env or copy `.node-version` into `backend/`, and maintain staging build vars explicitly. |
| **GAP-07** | **MEDIUM** | Log Sanitization Audit | **Finding:** Node `console.log`/`error` and `yt-dlp` logger capture errors in stdout/stderr; no structured log redactor strips query strings if an exception includes a tokenized URL.<br>**Fix / Mitigation:** Avoid logging full `source_url` query strings or `Authorization`/`X-Worker-Token` headers anywhere; verify Render staging logs after first live test import. |
