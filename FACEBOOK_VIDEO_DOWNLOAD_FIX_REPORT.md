# Facebook Video Download Fix Report — Frenzine Downly

## 1. Objective & Scope

Resolve the Frenzine Downly (`D:\Downloads\Android apk file\frenzine downly\frenzine downly\`) download failure for public Facebook video URL `https://fb.watch/LaaiZTzoVs/`, while:
- Preserving the existing frontend API contract (`POST /api/info` and `POST /api/download`)
- Adding meaningful download progress tracking and actionable error reporting
- Validating the resulting MP4 container, streams, duration, and checksum
- Leaving Class 10 LMS source files, SQL schemas, production configs, and Git commit/push state untouched

---

## 2. Environment & FFmpeg Discovery Findings

- **Python interpreter:** `C:\Users\USER1\AppData\Local\Programs\Python\Python315\python.exe` (Python `3.15.2`)
- **Packages (`requirements.txt`):** `Flask>=3.1.0` (`3.1.3`), `yt-dlp>=2026.8.0` (`2026.10.26`)
- **PATH check before fix:** `shutil.which("ffmpeg")` and `shutil.which("ffprobe")` both returned `None`; `imageio_ffmpeg` was not installed (`ModuleNotFoundError`).
- **Installed FFmpeg binaries located on disk:**
  - `D:\Downloads\ffmpeg-9.0.2-essentials_build\ffmpeg-9.0.2-essentials_build\bin\ffmpeg.exe` (`105,423,872` bytes)
  - `D:\Downloads\ffmpeg-9.0.2-essentials_build\ffmpeg-9.0.2-essentials_build\bin\ffprobe.exe` (`105,221,120` bytes)
  - Verified version: `ffmpeg version 9.0.2-essentials_build-www.gyan.dev` and `ffprobe version 9.0.2-essentials_build-www.gyan.dev`
- Because `ffmpeg.exe` and `ffprobe.exe` were already present on disk, no new software installation was needed.

---

## 3. Root Cause Analysis

1. **FFmpeg not on Flask process `PATH`:** Facebook returns separate adaptive DASH video-only MP4 streams (`640p`–`1920p` `vp09`) and an `m4a` audio stream (`1443422487963219a`, `mp4a.40.5`), alongside `sd` / `hd` progressive formats. Because `app.py` did not configure `ffmpeg_location` and `ffmpeg` was not on `PATH`, `yt-dlp` failed with:
   `ERROR: You have requested merging of multiple formats but ffmpeg is not installed.`
2. **Rigid format selection & opaque error reporting:** `app.py` had `quiet: True` with no logger capture, returned one static generic message on every `yt_dlp.utils.DownloadError`, and had no progress hooks/endpoint or non-FFmpeg progressive fallback.

---

## 4. Code Changes Implemented

### A. [app.py](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/app.py)
- **`resolve_ffmpeg_binaries()` & `_candidate_ffmpeg_dirs()`:** Discovers `ffmpeg.exe` and `ffprobe.exe` from environment variables (`FFMPEG_LOCATION`, `FFMPEG_PATH`, `FFPROBE_PATH`), `PATH` (`shutil.which`), local app directories, and common Windows locations (including `D:\Downloads\ffmpeg*/**/bin`, `C:\ffmpeg\bin`, `D:\ffmpeg\bin`, `D:\tools\ffmpeg\bin`, WinGet Packages, Chocolatey). Passes `"ffmpeg_location"` into `yt_dlp.YoutubeDL` options.
- **`build_video_format_selector(quality, ffmpeg_available)`:**
  - When FFmpeg is available: prefers `bestvideo[ext=mp4]+bestaudio[ext=m4a]` (or height-constrained equivalents) with fallback to `bestvideo+bestaudio`, `best[ext=mp4]`, `hd`, `sd`, and `best`, plus `"merge_output_format": "mp4"`.
  - When FFmpeg is unavailable: falls back to muxed progressive formats (`best[ext=mp4][acodec!=none][vcodec!=none]/best[acodec!=none][vcodec!=none]/hd/sd/best`) instead of attempting a split-stream merge.
  - Fails fast on `type="audio"` if FFmpeg is absent, with a clear `HTTP 500` error explaining FFmpeg is required for MP3 extraction.
- **Progress tracking (`GET /api/progress/<job_id>`, `_update_job()`, `_prune_old_jobs()`):** Thread-safe in-memory `DOWNLOAD_JOBS` state updated via `yt-dlp` `progress_hooks` and `postprocessor_hooks` (`starting` -> `downloading` -> `merging` / `processing` -> `completed` / `error`), pruned alongside 30-minute temporary file cleanup. `/api/download` sets `X-Download-Job-Id` on successful file responses.
- **Actionable error classification (`YtdlpCaptureLogger` & `format_download_error()`):** Captures `yt-dlp` logger warnings/errors and translates failures (FFmpeg missing, private/login-gated, unsupported URL, unavailable/404, network error, or sanitized detail) into clear `{ "success": false, "error": "..." }` JSON payloads.
- **Safe Windows & output selection:** Enables `"windowsfilenames": True` on Windows and `_select_final_media_file()` ignores `.part`, `.ytdl`, and `.temp.` files while verifying non-zero output size.

### B. [index.html](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/templates/index.html)
- Preserved `/api/info` and `/api/download` request/response contracts cleanly.
- Updated `#loader` (`#loaderText`), `showLoader(show, message)`, and `downloadMedia()` to generate a client `job_id`, send it optionally in `/api/download`, and poll `GET /api/progress/<job_id>` every 500 ms so the UI displays live download and FFmpeg merging stages.

---

## 5. Verification Results (Executed After Final Edits)

Test target URL: `https://fb.watch/LaaiZTzoVs/` via `downly_app.app.test_client()`:

1. **FFmpeg Discovery:**
   - `ffmpeg_path`: `D:\Downloads\ffmpeg-9.0.2-essentials_build\ffmpeg-9.0.2-essentials_build\bin\ffmpeg.exe`
   - `ffprobe_path`: `D:\Downloads\ffmpeg-9.0.2-essentials_build\ffmpeg-9.0.2-essentials_build\bin\ffprobe.exe`
2. **`POST /api/info`:**
   - Status: `HTTP 200`, `success: true`
   - Duration: `7.182` seconds
   - Formats returned: `[1920, 1280, 960, 640]`
3. **`POST /api/download` (`quality="best"`, `type="video"`):**
   - Status: `HTTP 200`, `Content-Type: video/mp4`, `X-Download-Job-Id` present
   - Downloaded size: `2,382,750` bytes
   - MP4 header check: `b'\x00\x00\x00\x1cftypisom\x00\x00\x02\x00'` (`ftyp` verified)
   - SHA-256: `33cf906dde79c1c9d64a39d6dd3a83607729dcff2238d080798071ec8965995f`
4. **`GET /api/progress/<job_id>`:**
   - Status: `HTTP 200`, `status: "completed"`, `percent: 100.0`, `stage: "Download ready."`
5. **`ffprobe` Stream & Container Validation (`best` download):**
   - Container format: `mov,mp4,m4a,3gp,3g2,mj2`
   - Probed duration: `7.198186` seconds, size: `2,382,750` bytes
   - Stream 0 (`video`): `vp9`, `1080x1920`
   - Stream 1 (`audio`): `aac`, `44100` Hz, `2` channels
6. **Height-Constrained Download (`quality="640"`, `type="video"`):**
   - Status: `HTTP 200`, size: `435,277` bytes
   - `ffprobe` streams: `('video', 'vp9', 360, 640)` and `('audio', 'aac')`
7. **Negative Error Test (`https://www.facebook.com/watch/?v=000000000000000000`):**
   - Status: `HTTP 400`
   - JSON response: `{"success": false, "error": "The video is unavailable or has been removed."}`

---

## 6. Cleanup & Workspace State

- All temporary downloaded MP4 files and test job folders in `downloads_files/` and Python `__pycache__/` were deleted.
- Class 10 LMS source files, SQL migrations, production configurations, and Git branch `staging` (`825681c76ecea20d1a142a564ec1a08db789f4af`) remain unmodified, with no Git commits or pushes performed.
