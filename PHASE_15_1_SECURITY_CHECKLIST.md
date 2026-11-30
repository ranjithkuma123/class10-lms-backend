# PHASE 15.1 — STAGING SECURITY VERIFICATION CHECKLIST

| Security Control | Status | Verification Summary |
| :--- | :---: | :--- |
| **Admin-Only URL Import Access** | **PASS** | `requireAdmin` + `requirePermission('videos:manage')` + `assertSubjectScope()`; student/teacher tests reject with `401`/`403`. |
| **Zero Source Facebook URL Exposure to Students** | **PASS** | `public.video_import_jobs` has RLS + `REVOKE ALL FROM anon, authenticated`. Student catalog, download init, manifest, and playback endpoints return zero URLs (`fb.watch`, `facebook.com`, `LaaiZTzoVs` absent in live E2E assertion). |
| **Zero Worker URL / Secret Exposure** | **PASS** | Worker secrets & `FRENZINE_WORKER_URL` / `FRENZINE_BASE_URL` reside solely in backend env; Admin & Student Vite bundles verified free of secrets. |
| **No Public Access to Original MP4s** | **PASS** | Stored under `OFFLINE_VIDEO_STORAGE_DIR/<lessonId>/<uuid>_<quality>.mp4`, streamed only with signed short-lived HMAC `downloadToken`, verified active device + active paid subscription, and no static Express mount. |
| **Frenzine Public Routes Disabled in Staging** | **PASS** | `FRENZINE_DISABLE_PUBLIC_UI=true` returns JSON `404` on `/`, `/api/info`, `/api/download`, `/api/progress/<id>`. |
| **Constant-Time Worker Authentication** | **PASS** | `hmac.compare_digest` checks `FRENZINE_WORKER_SECRET` / `FRENZINE_INTERNAL_SECRET`; fail-closed `503` if unset. |
| **Dual-Layer SSRF & Domain Allowlist** | **PASS** | Blocks non-HTTP(S), URL credentials, localhost/`.local`/`.internal`, direct IPs, RFC1918, `127/8`, `::1`, `169.254/16` DNS resolution, and non-approved domains in Node & Python. |
| **Strict MP4 & Integrity Gate** | **PASS** | Validates `ftyp` header, `ffprobe` MP4 container + video & audio streams + duration > 0, and end-to-end 64 KB streaming SHA-256. |
| **Student Vault & Android Security Preserved** | **PASS** | Android Kotlin (`32/32` JVM tests) preserves AES-256-GCM 64 KB chunks, Keystore DEK wrap, `EncryptedSharedPreferences`, `noBackupFilesDir`, `.nomedia`, `allowBackup=false`, `FLAG_SECURE`, offline leases, and logout wipes. |
| **Production Environment Isolation** | **PASS** | Zero references to production Supabase `hxllgasepsxrpsonljct` or Render `srv-dc41v1vf3r2c73a29agg` in staging configuration. |
