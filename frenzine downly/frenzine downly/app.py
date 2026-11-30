import os
import re
import time
import uuid
import shutil
import logging
import threading
from pathlib import Path

from functools import wraps
from flask import Flask, render_template, request, jsonify, send_file, Response, stream_with_context
import yt_dlp

from worker_service import AdminImportWorkerManager, WorkerValidationError


app = Flask(__name__)
logging.basicConfig(level=logging.INFO)

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("FRENZINE_DATA_DIR")) if os.environ.get("FRENZINE_DATA_DIR") else BASE_DIR
DOWNLOAD_DIR = DATA_DIR / "downloads_files"
WORKER_DIR = Path(os.environ.get("FRENZINE_WORKER_TEMP_DIR") or (DATA_DIR / "worker_tmp"))

DOWNLOAD_DIR.mkdir(parents=True, exist_ok=True)
WORKER_DIR.mkdir(parents=True, exist_ok=True)

JOBS_LOCK = threading.Lock()
DOWNLOAD_JOBS = {}
JOB_TTL_SECONDS = 1800


# --------------------------------------------------
# Helpers
# --------------------------------------------------

def _candidate_ffmpeg_dirs():
    """Yield candidate directories that may contain ffmpeg and ffprobe."""
    seen = set()

    def add_path(raw_path):
        if not raw_path:
            return
        p = Path(raw_path)
        candidate = p.parent if p.is_file() else p
        key = str(candidate).lower()
        if key not in seen:
            seen.add(key)
            candidates.append(candidate)

    candidates = []

    for env_var in ("FFMPEG_LOCATION", "FFMPEG_PATH", "FFPROBE_PATH"):
        add_path(os.environ.get(env_var))

    for binary_name in ("ffmpeg", "ffprobe"):
        found = shutil.which(binary_name)
        if found:
            add_path(found)

    static_dirs = [
        BASE_DIR / "bin",
        BASE_DIR / "ffmpeg" / "bin",
        BASE_DIR.parent / "ffmpeg" / "bin",
        Path("C:/ffmpeg/bin"),
        Path("D:/ffmpeg/bin"),
        Path("D:/tools/ffmpeg/bin"),
        Path("C:/tools/ffmpeg/bin"),
        Path("C:/ProgramData/chocolatey/bin"),
        Path("C:/Program Files/ffmpeg/bin"),
        Path("C:/Program Files (x86)/ffmpeg/bin"),
    ]
    for static_dir in static_dirs:
        add_path(static_dir)

    downloads_dir = Path("D:/Downloads")
    if downloads_dir.is_dir():
        for match in downloads_dir.glob("ffmpeg*/**/bin"):
            add_path(match)

    winget_dir = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages"
    if winget_dir.is_dir():
        for match in winget_dir.glob("*FFmpeg*/**/bin"):
            add_path(match)

    return candidates


def resolve_ffmpeg_binaries():
    """
    Locate ffmpeg and ffprobe executables accessible to the Flask process.
    Returns a dict with ffmpeg_path, ffprobe_path, and ffmpeg_location (dir or file).
    """
    exe_ext = ".exe" if os.name == "nt" else ""
    ffmpeg_name = f"ffmpeg{exe_ext}"
    ffprobe_name = f"ffprobe{exe_ext}"

    for directory in _candidate_ffmpeg_dirs():
        if not directory.is_dir():
            continue
        ffmpeg_exe = directory / ffmpeg_name
        ffprobe_exe = directory / ffprobe_name
        if ffmpeg_exe.is_file() and ffprobe_exe.is_file():
            return {
                "ffmpeg_path": str(ffmpeg_exe),
                "ffprobe_path": str(ffprobe_exe),
                "ffmpeg_location": str(directory),
            }

    ffmpeg_only = shutil.which("ffmpeg")
    ffprobe_only = shutil.which("ffprobe")
    if ffmpeg_only:
        return {
            "ffmpeg_path": ffmpeg_only,
            "ffprobe_path": ffprobe_only,
            "ffmpeg_location": str(Path(ffmpeg_only).parent),
        }

    return {
        "ffmpeg_path": None,
        "ffprobe_path": None,
        "ffmpeg_location": None,
    }


def _update_job(job_id, **fields):
    if not job_id:
        return
    with JOBS_LOCK:
        job = DOWNLOAD_JOBS.setdefault(job_id, {
            "job_id": job_id,
            "status": "starting",
            "stage": "Preparing download...",
            "percent": 0.0,
            "downloaded_bytes": 0,
            "total_bytes": None,
            "speed": None,
            "eta": None,
            "error": None,
            "updated_at": time.time(),
        })
        job.update(fields)
        job["updated_at"] = time.time()


def _prune_old_jobs():
    cutoff = time.time() - JOB_TTL_SECONDS
    with JOBS_LOCK:
        stale_ids = [
            jid for jid, info in DOWNLOAD_JOBS.items()
            if info.get("updated_at", 0) < cutoff
        ]
        for jid in stale_ids:
            DOWNLOAD_JOBS.pop(jid, None)


class YtdlpCaptureLogger:
    """Captures yt-dlp warnings and errors without polluting response streams."""

    def __init__(self, job_id=None):
        self.job_id = job_id
        self.warnings = []
        self.errors = []

    def debug(self, msg):
        pass

    def warning(self, msg):
        text = str(msg).strip()
        if text:
            self.warnings.append(text)
            app.logger.warning("[job=%s] yt-dlp warning: %s", self.job_id or "-", text)

    def error(self, msg):
        text = str(msg).strip()
        if text:
            self.errors.append(text)
            app.logger.error("[job=%s] yt-dlp error: %s", self.job_id or "-", text)


def format_download_error(raw_error, logger_errors=None, ffmpeg_available=True):
    """Turn raw yt-dlp error text into a clear, actionable message."""
    combined = " ".join(filter(None, [str(raw_error or "")] + (logger_errors or [])))
    lowered = combined.lower()

    if "ffmpeg" in lowered or "ffprobe" in lowered or (not ffmpeg_available and "merging" in lowered):
        return (
            "FFmpeg is required to merge video and audio or convert audio, "
            "but FFmpeg could not be executed on the server."
        )

    if any(token in lowered for token in ("login", "sign in", "cookies", "private", "authentication", "not logged in")):
        return (
            "This video is private, restricted, or requires authentication and cannot be downloaded."
        )

    if "unsupported url" in lowered:
        return "This URL is not supported by the downloader."

    if any(token in lowered for token in ("unavailable", "not available", "has been removed", "http error 404", "does not exist")):
        return "The video is unavailable or has been removed."

    if any(token in lowered for token in ("timed out", "connection", "name or service not known", "failed to resolve", "ssl")):
        return "A network error occurred while reaching the video source. Please try again."

    cleaned = re.sub(r"^ERROR:\s*", "", str(raw_error or "").strip(), flags=re.IGNORECASE)
    if cleaned:
        return f"Download failed: {cleaned[:240]}"

    return "Download failed. The video may be unavailable, private, restricted, or unsupported."


def build_video_format_selector(quality, ffmpeg_available):
    """Build yt-dlp format selector, handling both DASH+FFmpeg merge and non-FFmpeg fallback."""
    height = None
    if quality != "best":
        try:
            height = int(quality)
        except ValueError:
            height = None

    if not ffmpeg_available:
        if height:
            return (
                f"best[height<={height}][ext=mp4][acodec!=none][vcodec!=none]/"
                f"best[height<={height}][acodec!=none][vcodec!=none]/"
                f"best[ext=mp4][acodec!=none][vcodec!=none]/"
                f"hd/sd/best"
            )
        return (
            "best[ext=mp4][acodec!=none][vcodec!=none]/"
            "best[acodec!=none][vcodec!=none]/hd/sd/best"
        )

    if height:
        return (
            f"bestvideo[height<={height}][ext=mp4]+bestaudio[ext=m4a]/"
            f"bestvideo[height<={height}]+bestaudio/"
            f"best[height<={height}][ext=mp4]/"
            f"best[height<={height}]/"
            f"best[ext=mp4]/best"
        )

    return (
        "bestvideo[ext=mp4]+bestaudio[ext=m4a]/"
        "bestvideo+bestaudio/"
        "best[ext=mp4]/hd/sd/best"
    )


def _select_final_media_file(job_dir, info):
    """Resolve the final merged/converted media file, ignoring partial/temp artifacts."""
    allowed_exts = {".mp4", ".mkv", ".webm", ".mp3", ".m4a"}
    ignored_suffixes = (".part", ".ytdl")

    requested = info.get("requested_downloads") if isinstance(info, dict) else None
    if isinstance(requested, list):
        for entry in requested:
            filepath = entry.get("filepath") or entry.get("_filename")
            if filepath:
                candidate = Path(filepath)
                if candidate.is_file() and candidate.stat().st_size > 0 and candidate.suffix.lower() in allowed_exts:
                    return candidate

    candidates = [
        f for f in job_dir.iterdir()
        if f.is_file()
        and f.stat().st_size > 0
        and not f.name.endswith(ignored_suffixes)
        and ".temp." not in f.name
        and f.suffix.lower() in allowed_exts
    ]

    if candidates:
        candidates.sort(key=lambda item: item.stat().st_mtime, reverse=True)
        return candidates[0]

    fallback = [
        f for f in job_dir.iterdir()
        if f.is_file() and f.stat().st_size > 0 and not f.name.endswith(ignored_suffixes)
    ]
    return fallback[0] if fallback else None


def cleanup_old_files():
    """
    Delete downloaded files older than 30 minutes and prune stale progress/worker jobs.
    """
    now = time.time()

    for item in DOWNLOAD_DIR.iterdir():
        try:
            if item.is_file():
                age = now - item.stat().st_mtime

                if age > JOB_TTL_SECONDS:
                    item.unlink()

            elif item.is_dir():
                age = now - item.stat().st_mtime

                if age > JOB_TTL_SECONDS:
                    shutil.rmtree(item, ignore_errors=True)

        except Exception:
            pass

    _prune_old_jobs()
    if "worker_manager" in globals() and worker_manager is not None:
        worker_manager.prune_stale(now_ts=now)


def is_public_ui_disabled():
    """
    Determine whether public UI/downloader routes (/, /api/info, /api/download, /api/progress)
    are disabled. Defaults to disabled (safest behavior) in hosted staging/production environments
    or when FRENZINE_DISABLE_PUBLIC_UI=true.
    """
    explicit = os.environ.get("FRENZINE_DISABLE_PUBLIC_UI")
    if explicit is not None and str(explicit).strip() != "":
        val = str(explicit).strip().lower()
        if val in ("1", "true", "yes", "on"):
            return True
        if val in ("0", "false", "no", "off"):
            return False

    env_name = str(
        os.environ.get("ENVIRONMENT")
        or os.environ.get("FLASK_ENV")
        or os.environ.get("NODE_ENV")
        or ""
    ).strip().lower()
    if os.environ.get("RENDER", "").strip().lower() in ("1", "true") or env_name in ("staging", "production"):
        return True
    return False


def require_public_ui_enabled(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if is_public_ui_disabled():
            return jsonify({
                "success": False,
                "error": "Public downloader interface is disabled on this worker service.",
            }), 404
        return fn(*args, **kwargs)
    return wrapper


def safe_title(title):
    """
    Keep filenames reasonably safe.
    """
    if not title:
        return "video"

    invalid = '<>:"/\\|?*'

    for char in invalid:
        title = title.replace(char, "")

    return title[:150].strip() or "video"


_CLEANUP_LOCK = threading.Lock()
_CLEANUP_STARTED = False


def start_cleanup_thread():
    global _CLEANUP_STARTED
    with _CLEANUP_LOCK:
        if _CLEANUP_STARTED:
            return
        _CLEANUP_STARTED = True

    def worker():
        while True:
            cleanup_old_files()
            time.sleep(600)

    thread = threading.Thread(target=worker, daemon=True)
    thread.start()


@app.route("/healthz", methods=["GET"])
def container_healthz():
    return jsonify({"success": True, "status": "ok"}), 200


# --------------------------------------------------
# Home
# --------------------------------------------------

@app.route("/")
@require_public_ui_enabled
def index():
    return render_template("index.html")


# --------------------------------------------------
# Analyze URL
# --------------------------------------------------

@app.route("/api/info", methods=["POST"])
@require_public_ui_enabled
def video_info():

    data = request.get_json(silent=True) or {}
    url = str(data.get("url", "")).strip()

    if not url:
        return jsonify({
            "success": False,
            "error": "Please enter a video URL."
        }), 400

    try:

        options = {
            "quiet": True,
            "no_warnings": True,
            "skip_download": True,
            "noplaylist": True,
        }

        with yt_dlp.YoutubeDL(options) as ydl:

            info = ydl.extract_info(url, download=False)

            if not info:
                raise Exception("Unable to retrieve video information.")

            formats = []

            for fmt in info.get("formats", []):

                video_codec = fmt.get("vcodec")
                audio_codec = fmt.get("acodec")

                if video_codec == "none":
                    continue

                height = fmt.get("height")

                if not height:
                    continue

                filesize = fmt.get("filesize") or fmt.get("filesize_approx")

                formats.append({
                    "format_id": fmt.get("format_id"),
                    "ext": fmt.get("ext") or "mp4",
                    "height": height,
                    "fps": fmt.get("fps"),
                    "filesize": filesize,
                    "has_audio": audio_codec != "none"
                })

            # Remove duplicate qualities
            unique = {}

            for item in formats:

                key = (
                    item["height"],
                    item["ext"],
                    item["has_audio"]
                )

                unique[key] = item

            formats = list(unique.values())

            formats.sort(
                key=lambda x: (
                    x["height"],
                    x["has_audio"]
                ),
                reverse=True
            )

            return jsonify({
                "success": True,
                "title": info.get("title", "Video"),
                "thumbnail": info.get("thumbnail"),
                "duration": info.get("duration"),
                "uploader": info.get("uploader"),
                "webpage_url": info.get("webpage_url"),
                "formats": formats[:20]
            })

    except yt_dlp.utils.DownloadError as e:

        return jsonify({
            "success": False,
            "error": "This URL could not be processed. The website may be unsupported, unavailable, private, or require access."
        }), 400

    except Exception as e:

        return jsonify({
            "success": False,
            "error": str(e)
        }), 500


# --------------------------------------------------
# Download
# --------------------------------------------------

@app.route("/api/progress/<job_id>", methods=["GET"])
@require_public_ui_enabled
def download_progress(job_id):

    safe_job_id = re.sub(r"[^a-zA-Z0-9_-]", "", str(job_id or ""))[:64]

    if not safe_job_id:
        return jsonify({
            "success": False,
            "error": "Invalid job ID."
        }), 400

    with JOBS_LOCK:
        job = DOWNLOAD_JOBS.get(safe_job_id)
        snapshot = dict(job) if job else None

    if not snapshot:
        return jsonify({
            "success": False,
            "error": "Download job not found."
        }), 404

    return jsonify({
        "success": True,
        **snapshot
    })


@app.route("/api/download", methods=["POST"])
@require_public_ui_enabled
def download_video():

    data = request.get_json(silent=True) or {}

    url = str(data.get("url", "")).strip()
    quality = str(data.get("quality", "best")).strip()
    media_type = str(data.get("type", "video")).strip().lower()
    requested_job_id = re.sub(r"[^a-zA-Z0-9_-]", "", str(data.get("job_id", "")))[:64]

    if not url:
        return jsonify({
            "success": False,
            "error": "Please enter a video URL."
        }), 400

    if not url.lower().startswith(("http://", "https://")):
        return jsonify({
            "success": False,
            "error": "Please enter a valid HTTP or HTTPS video URL."
        }), 400

    if media_type not in ("video", "audio"):
        return jsonify({
            "success": False,
            "error": "Invalid media type. Choose 'video' or 'audio'."
        }), 400

    job_id = requested_job_id if len(requested_job_id) >= 8 else uuid.uuid4().hex
    ffmpeg_info = resolve_ffmpeg_binaries()
    ffmpeg_location = ffmpeg_info["ffmpeg_location"]
    ffmpeg_available = bool(ffmpeg_info["ffmpeg_path"])

    if media_type == "audio" and not ffmpeg_available:
        message = (
            "FFmpeg is required to extract MP3 audio, "
            "but no ffmpeg executable was found on the server."
        )
        _update_job(job_id, status="error", stage="Failed", error=message)
        return jsonify({
            "success": False,
            "error": message
        }), 500

    _update_job(
        job_id,
        status="starting",
        stage="Inspecting video formats...",
        percent=0.0,
        error=None,
    )

    job_dir = DOWNLOAD_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    yt_logger = YtdlpCaptureLogger(job_id=job_id)

    def progress_hook(status_dict):
        status = status_dict.get("status")
        if status == "downloading":
            downloaded = status_dict.get("downloaded_bytes") or 0
            total = status_dict.get("total_bytes") or status_dict.get("total_bytes_estimate")
            percent = round((downloaded / total) * 100.0, 1) if total else None
            _update_job(
                job_id,
                status="downloading",
                stage=f"Downloading media... ({percent:.1f}%)" if percent is not None else "Downloading media...",
                percent=percent if percent is not None else 0.0,
                downloaded_bytes=downloaded,
                total_bytes=total,
                speed=status_dict.get("speed"),
                eta=status_dict.get("eta"),
            )
        elif status == "finished":
            _update_job(
                job_id,
                status="processing",
                stage="Finalizing media stream...",
                percent=100.0,
            )

    def postprocessor_hook(pp_dict):
        status = pp_dict.get("status")
        postprocessor = pp_dict.get("postprocessor") or "FFmpeg"
        if status == "started":
            stage_label = (
                "Converting audio to MP3..."
                if "ExtractAudio" in postprocessor
                else "Merging video and audio with FFmpeg..."
            )
            _update_job(
                job_id,
                status="merging",
                stage=stage_label,
                percent=100.0,
            )
        elif status == "finished":
            _update_job(
                job_id,
                status="processing",
                stage="Preparing file response...",
                percent=100.0,
            )

    try:

        output_template = str(
            job_dir / "%(title).150s.%(ext)s"
        )

        common_options = {
            "outtmpl": output_template,
            "noplaylist": True,
            "quiet": True,
            "no_warnings": True,
            "windowsfilenames": os.name == "nt",
            "logger": yt_logger,
            "progress_hooks": [progress_hook],
            "postprocessor_hooks": [postprocessor_hook],
        }

        if ffmpeg_location:
            common_options["ffmpeg_location"] = ffmpeg_location

        # ------------------------------------------
        # AUDIO / MP3
        # ------------------------------------------

        if media_type == "audio":

            options = {
                **common_options,
                "format": "bestaudio/best",
                "postprocessors": [
                    {
                        "key": "FFmpegExtractAudio",
                        "preferredcodec": "mp3",
                        "preferredquality": "192",
                    }
                ]
            }

        # ------------------------------------------
        # VIDEO
        # ------------------------------------------

        else:

            format_selector = build_video_format_selector(
                quality=quality,
                ffmpeg_available=ffmpeg_available,
            )

            options = {
                **common_options,
                "format": format_selector,
            }

            if ffmpeg_available:
                options["merge_output_format"] = "mp4"

        # ------------------------------------------
        # DOWNLOAD
        # ------------------------------------------

        app.logger.info(
            "[job=%s] Starting %s download (quality=%s, ffmpeg=%s)",
            job_id,
            media_type,
            quality,
            ffmpeg_location or "unavailable",
        )

        with yt_dlp.YoutubeDL(options) as ydl:

            info = ydl.extract_info(
                url,
                download=True
            )

            _title = safe_title(
                info.get("title", "video")
            )

        final_file = _select_final_media_file(job_dir, info)

        if not final_file:

            raise Exception(
                "Download completed but no valid output media file was created."
            )

        _update_job(
            job_id,
            status="completed",
            stage="Download ready.",
            percent=100.0,
        )

        response = send_file(
            final_file,
            as_attachment=True,
            download_name=final_file.name
        )
        response.headers["X-Download-Job-Id"] = job_id
        return response

    except yt_dlp.utils.DownloadError as e:

        shutil.rmtree(
            job_dir,
            ignore_errors=True
        )

        message = format_download_error(
            e,
            logger_errors=yt_logger.errors,
            ffmpeg_available=ffmpeg_available,
        )
        _update_job(job_id, status="error", stage="Failed", error=message)

        return jsonify({
            "success": False,
            "error": message
        }), 400

    except Exception as e:

        shutil.rmtree(
            job_dir,
            ignore_errors=True
        )

        message = str(e) or "Unexpected server error while downloading."
        _update_job(job_id, status="error", stage="Failed", error=message)

        return jsonify({
            "success": False,
            "error": message
        }), 500


# --------------------------------------------------
# Admin-Only Authenticated Worker Ingestion API
# --------------------------------------------------

worker_manager = AdminImportWorkerManager(
    work_root=WORKER_DIR,
    resolve_ffmpeg_fn=resolve_ffmpeg_binaries,
    build_format_selector_fn=build_video_format_selector,
    logger_cls=YtdlpCaptureLogger,
    select_final_file_fn=_select_final_media_file,
    flask_logger=app.logger,
)


def require_worker_auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        ok, message = worker_manager.verify_worker_token(request.headers)
        if not ok:
            status = 503 if "not configured" in message.lower() else 401
            return jsonify({
                "success": False,
                "error": {
                    "code": "WORKER_UNAUTHORIZED" if status == 401 else "WORKER_MISCONFIGURED",
                    "message": message,
                },
            }), status
        return fn(*args, **kwargs)
    return wrapper


@app.route("/api/internal/health", methods=["GET"])
@require_worker_auth
def internal_worker_health():
    ff = resolve_ffmpeg_binaries()
    return jsonify({
        "success": True,
        "ffmpeg_available": bool(ff.get("ffmpeg_path")),
        "ffprobe_available": bool(ff.get("ffprobe_path")),
        "max_concurrent_jobs": worker_manager.max_concurrent,
    })


@app.route("/api/internal/jobs", methods=["POST"])
@require_worker_auth
def internal_create_job():
    payload = request.get_json(silent=True) or {}
    try:
        job = worker_manager.submit_job(payload)
        return jsonify({"success": True, "job": job}), 202
    except WorkerValidationError as exc:
        return jsonify({
            "success": False,
            "error": {"code": exc.code, "message": str(exc)},
        }), exc.status_code
    except Exception as exc:
        return jsonify({
            "success": False,
            "error": {"code": "WORKER_SUBMIT_FAILED", "message": str(exc)},
        }), 500


@app.route("/api/internal/jobs/<job_id>", methods=["GET"])
@require_worker_auth
def internal_get_job(job_id):
    job = worker_manager.get_job(job_id)
    if not job:
        return jsonify({
            "success": False,
            "error": {"code": "JOB_NOT_FOUND", "message": "Worker import job not found."},
        }), 404
    return jsonify({"success": True, "job": job})


@app.route("/api/internal/jobs/<job_id>/cancel", methods=["POST"])
@require_worker_auth
def internal_cancel_job(job_id):
    job = worker_manager.cancel_job(job_id)
    if not job:
        return jsonify({
            "success": False,
            "error": {"code": "JOB_NOT_FOUND", "message": "Worker import job not found."},
        }), 404
    return jsonify({"success": True, "job": job})


@app.route("/api/internal/jobs/<job_id>/file", methods=["GET"])
@require_worker_auth
def internal_stream_job_file(job_id):
    ready = worker_manager.get_ready_file(job_id)
    if not ready:
        return jsonify({
            "success": False,
            "error": {"code": "FILE_NOT_READY", "message": "Validated MP4 file is not ready or no longer exists."},
        }), 404

    file_path, sha256_hex = ready
    file_size = file_path.stat().st_size

    def generate():
        with file_path.open("rb") as fh:
            while True:
                chunk = fh.read(64 * 1024)
                if not chunk:
                    break
                yield chunk

    headers = {
        "Content-Length": str(file_size),
        "Content-Disposition": f'attachment; filename="{job_id}.mp4"',
        "Cache-Control": "no-store",
        "X-Content-SHA256": sha256_hex,
    }
    return Response(stream_with_context(generate()), status=200, mimetype="video/mp4", headers=headers)


@app.route("/api/internal/jobs/<job_id>", methods=["DELETE"])
@require_worker_auth
def internal_delete_job(job_id):
    worker_manager.delete_job(job_id)
    return jsonify({"success": True, "deleted": True, "job_id": job_id})


@app.route("/api/internal/jobs/<job_id>/retry-upload", methods=["POST"])
@require_worker_auth
def internal_retry_job_upload(job_id):
    try:
        job = worker_manager.retry_upload(job_id)
        if not job:
            return jsonify({
                "success": False,
                "error": {"code": "JOB_NOT_FOUND", "message": "Worker import job not found."},
            }), 404
        return jsonify({"success": True, "job": job})
    except WorkerValidationError as exc:
        return jsonify({
            "success": False,
            "error": {"code": exc.code, "message": str(exc)},
        }), exc.status_code


# --------------------------------------------------
# Error handlers
# --------------------------------------------------

@app.errorhandler(413)
def too_large(error):
    return jsonify({
        "success": False,
        "error": "The requested file is too large."
    }), 413


@app.errorhandler(404)
def not_found(error):

    if request.path.startswith("/api/") or is_public_ui_disabled():
        return jsonify({
            "success": False,
            "error": "Endpoint not found." if is_public_ui_disabled() else "API endpoint not found."
        }), 404

    return render_template("index.html"), 404


@app.errorhandler(500)
def server_error(error):

    return jsonify({
        "success": False,
        "error": "Internal server error."
    }), 500


# Start background cleanup thread under both Gunicorn and direct execution
start_cleanup_thread()


# --------------------------------------------------
# Start server
# --------------------------------------------------

if __name__ == "__main__":

    app.run(
        host=os.environ.get("FRENZINE_HOST", "127.0.0.1"),
        port=int(os.environ.get("FRENZINE_PORT") or os.environ.get("PORT") or "5000"),
        debug=False
    )