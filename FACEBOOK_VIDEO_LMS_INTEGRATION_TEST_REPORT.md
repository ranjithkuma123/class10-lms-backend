# FACEBOOK VIDEO — CLASS 10 LMS & FRENZINE DOWNLY INTEGRATION TEST REPORT

**Test Date:** November 28, 2026 (11:41 IST)  
**Test Target URL:** `https://fb.watch/LaaiZTzoVs/`  
**Environment Observed:** Windows host, Python `3.15.2`, `yt_dlp` `2026.10.26`, Flask `3.1.3`, `ffmpeg` **NOT installed** on host `PATH`, `adb devices -l` **no Android device connected**.  
**Execution Scope:** Read-only inspection + non-destructive Frenzine Downly `/api/info` & `/api/download` test run. Zero production code, schema, or Git changes made.

---

## 1. Summary Result Matrix

| Test | Result | Evidence / Technical Reason |
| :--- | :---: | :--- |
| **Facebook URL recognition** | **PASS** | `yt-dlp` `2026.10.26` recognized `https://fb.watch/LaaiZTzoVs/` and followed redirect to `https://www.facebook.com/lovely.harish.507/videos/1714521096709048/?share_url=https%3A%2F%2Ffb.watch%2FLaaiZTzoVs%2F` |
| **Metadata extraction** | **PASS** | Frenzine Downly `POST /api/info` returned `HTTP 200` (`"success": true`, `duration: 7.182s`, `uploader: "Harish Chinna"`, `4` height-tagged MP4 video-only formats; raw `yt-dlp` reported `7` total formats including `m4a` audio + `sd`/`hd` progressive streams) |
| **Public accessibility** | **PASS** | Resolved publicly without Facebook cookies, login credentials, or access-control bypass |
| **Authorized MP4 download** | **FAIL** | Frenzine Downly `POST /api/download` (`{"url": "...", "quality": "best", "type": "video"}`) returned **`HTTP 400`** because `app.py` selects `bestvideo+bestaudio/best` with `merge_output_format: "mp4"`, and `yt-dlp` aborted with `ERROR: You have requested merging of multiple formats but ffmpeg is not installed. Aborting due to --abort-on-error` |
| **MP4 validation** | **NOT TESTED** | Blocked because Frenzine Downly `/api/download` returned `HTTP 400` JSON error instead of an MP4 file |
| **LMS private storage import** | **NOT TESTED** | Blocked by download failure; additionally, code inspection confirms LMS has **zero** Facebook/yt-dlp URL ingestion (Admin import accepts only pre-downloaded binary `video/mp4` streams via `POST /api/v1/admin/lessons/:lessonId/offline-assets/upload`) |
| **Lesson asset registration** | **NOT TESTED** | Blocked by failed download step |
| **Student authorization** | **NOT TESTED** | Blocked for this Facebook asset (LMS student subscription/device gating remains covered by existing automated tests) |
| **Android encrypted download** | **NOT TESTED** | Blocked by failed download + `adb devices -l` returned empty (`0` Android devices attached) |
| **Offline Media3 playback** | **NOT TESTED** | Blocked (requires downloaded asset + connected Android device) |
| **VLC/MX Player rejection** | **NOT TESTED** | Blocked (requires encrypted download on physical Android device) |

---

## 2. Exact Files Inspected

### A. Frenzine Downly
- [frenzine downly/frenzine downly/app.py](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/app.py) (`1`–`400`)
- [frenzine downly/frenzine downly/requirements.txt](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/requirements.txt) (`Flask>=3.1.0`, `yt-dlp>=2026.8.0`)

### B. Class 10 LMS Backend & Frontend
- [backend/src/routes/offlineDownloads.routes.js](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/offlineDownloads.routes.js)
- [backend/src/services/offlineStorageService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/offlineStorageService.js)
- [backend/src/services/playbackService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/playbackService.js)
- [backend/src/services/ffmpegProcessor.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/ffmpegProcessor.js)
- [backend/src/app.js](file:///d:/Downloads/Android%20apk%20file/backend/src/app.js)
- [frontend/src/services/offlineDownloadService.js](file:///d:/Downloads/Android%20apk%20file/frontend/src/services/offlineDownloadService.js)
- [frontend/src/components/offline/VideoDownloadButton.jsx](file:///d:/Downloads/Android%20apk%20file/frontend/src/components/offline/VideoDownloadButton.jsx)
- [frontend/src/pages/MyDownloadsScreen.jsx](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/MyDownloadsScreen.jsx)
- [frontend/src/components/offline/InAppVideoPlayer.jsx](file:///d:/Downloads/Android%20apk%20file/frontend/src/components/offline/InAppVideoPlayer.jsx)
- [frontend/src/pages/LessonPlayerPage.jsx](file:///d:/Downloads/Android%20apk%20file/frontend/src/pages/LessonPlayerPage.jsx)

---

## 3. Existing Downloader & Integration Architecture Findings

### 3.1 Frenzine Downly Behavior ([app.py](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/app.py))
- **`POST /api/info` (lines 89–188):** Calls `yt_dlp.YoutubeDL({'quiet': True, 'no_warnings': True, 'skip_download': True, 'noplaylist': True}).extract_info(url, download=False)` without cookies. Filters formats with `height` truthy, returning up to 20 sorted formats.
- **`POST /api/download` (lines 195–352):** For `type="video"` and `quality="best"` (or integer max height), sets `format_selector = "bestvideo+bestaudio/best"` with `"merge_output_format": "mp4"`. Because Facebook exposes separate DASH video (`vp09`, `acodec="none"`) and audio (`m4a`) tracks as highest quality, `yt-dlp` attempts to invoke `ffmpeg` to mux them into `.mp4`. Without `ffmpeg` on `PATH`, `yt-dlp` aborts instead of falling back to progressive `hd`/`sd`.

### 3.2 Extracted Video Metadata (`https://fb.watch/LaaiZTzoVs/`)
- **Video ID:** `1714521096709048`
- **Resolved Redirect URL:** `https://www.facebook.com/lovely.harish.507/videos/1714521096709048/?share_url=https%3A%2F%2Ffb.watch%2FLaaiZTzoVs%2F`
- **Uploader:** `Harish Chinna`
- **Duration:** `7.182` seconds
- **Raw `yt-dlp` Formats (`7` total):**
  - `1443422487963219a` (`m4a`, audio-only `mp4a.40.5`)
  - `sd` (`mp4`, height/codecs `null` — filtered out by `/api/info`)
  - `hd` (`mp4`, height/codecs `null` — filtered out by `/api/info`)
  - `1443422667963201v` (`mp4`, `360x640`, `vp09`, video-only `acodec="none"`)
  - `1443422671296534v` (`mp4`, `540x960`, `vp09`, video-only `acodec="none"`)
  - `1443422664629868v` (`mp4`, `720x1280`, `vp09`, video-only `acodec="none"`)
  - `1443422661296535v` (`mp4`, `1080x1920`, `vp09`, video-only `acodec="none"`)
- **SHA-256 of Downloaded Video MP4:** **N/A** (no MP4 downloaded because `/api/download` failed with `HTTP 400`).

### 3.3 Exact Error Messages / Logs Observed
- `yt-dlp` CLI check warning:
  ```text
  WARNING: ffmpeg not found. The downloaded format may not be the best available.
  ```
- Frenzine Downly `POST /api/download` stderr + response (`HTTP 400`):
  ```text
  ERROR: You have requested merging of multiple formats but ffmpeg is not installed. Aborting due to --abort-on-error
  {"error": "Download failed. The video may be unavailable, private, restricted, or unsupported.", "success": false}
  ```

### 3.4 Existing Class 10 LMS Architecture Gap
- **No Facebook / `yt-dlp` Ingestion in LMS:** [ffmpegProcessor.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/ffmpegProcessor.js#L67-L70) intentionally prohibits `yt-dlp` and third-party stream extraction.
- **No Student URL Downloader:** [offlineDownloads.routes.js](file:///d:/Downloads/Android%20apk%20file/backend/src/routes/offlineDownloads.routes.js#L98-L122) accepts only UUID `lessonId`s backed by `lesson_video_assets` in `persistent_disk` / `pikpak_local`; passing a Facebook URL is structurally unsupported.
- **Supported Manual Ingestion Path:** Only Admin binary MP4 upload (`POST /api/v1/admin/lessons/:lessonId/offline-assets/upload` -> `OfflineStorageService` -> `/var/data/class10lms/offline_videos` or local `backend/storage/offline_videos`) can register an offline-downloadable asset.

---

## 4. Code Changes Made & Required Modifications (If Integration Is Desired)

- **Code Changes Made in This Test:** **None** (0 application files modified).
- **What Would Need Approval If You Want Facebook Support:**
  1. **Install `ffmpeg` or adjust Frenzine Downly format selector (`app.py:251-277`):** Either install `ffmpeg` on the host/container so `bestvideo+bestaudio` merges into MP4 cleanly, or fall back to progressive single-file formats (`best[ext=mp4]/hd/sd`) when `ffmpeg` is unavailable.
  2. **LMS Policy Decision:** Currently, Class 10 LMS enforces **Admin-only binary MP4 upload** (`lesson_video_assets` on private persistent disk) rather than ingesting external Facebook/social URLs directly. Keep using Admin MP4 upload for already-saved authorized MP4 files, or approve a dedicated Admin-only MP4 import bridge before writing any integration code.

---

## 5. Final Conclusion

**D. Metadata extraction works, but the actual MP4 download or LMS integration failed.**

Specifically:
- **Passed:** `yt-dlp` (`2026.10.26`) and Frenzine Downly `POST /api/info` (`HTTP 200`) successfully recognized `https://fb.watch/LaaiZTzoVs/`, resolved its public Facebook URL (`1714521096709048`), and extracted metadata (`7.182s`, `4` `/api/info` MP4 formats, `7` total `yt-dlp` formats).
- **Failed:** Frenzine Downly `POST /api/download` failed (`HTTP 400`) because `ffmpeg` is missing to merge Facebook's split video/audio streams, and the Class 10 LMS does not integrate with Frenzine Downly or accept Facebook URLs directly.
- **Untested:** MP4 validation, LMS private storage import/registration, student download authorization, and physical Android encrypted download / Media3 / VLC-MX rejection checks remain **NOT TESTED** (`adb devices -l` also showed 0 connected devices).
