import hashlib
import hmac
import http.client
import ipaddress
import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlparse

import yt_dlp


DEFAULT_ALLOWED_DOMAINS = (
    "facebook.com",
    "fb.watch",
    "fb.com",
)


class WorkerValidationError(Exception):
    def __init__(self, message, code="INVALID_IMPORT_REQUEST", status_code=400):
        super().__init__(message)
        self.code = code
        self.status_code = status_code


class _ImportCancelled(Exception):
    pass


def normalize_source_url(raw_url):
    text = str(raw_url or "").strip()
    parsed = urlparse(text)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        raise WorkerValidationError("A valid HTTP or HTTPS video URL is required.", "INVALID_URL", 400)
    if parsed.username or parsed.password:
        raise WorkerValidationError("Credentials in video URLs are not permitted.", "INVALID_URL", 400)
    host = (parsed.hostname or "").lower().rstrip(".")
    if not host:
        raise WorkerValidationError("Video URL is missing a valid hostname.", "INVALID_URL", 400)
    # Canonical form for duplicate detection (strip fragment, lowercase scheme+host)
    normalized = f"{parsed.scheme.lower()}://{host}"
    if parsed.port:
        normalized += f":{parsed.port}"
    normalized += parsed.path or "/"
    if parsed.query:
        normalized += f"?{parsed.query}"
    return normalized, parsed, host


def validate_public_url_and_domain(raw_url, allowed_domains=None, dns_resolver=None):
    normalized, parsed, host = normalize_source_url(raw_url)

    blocked_hosts = {"localhost", "127.0.0.1", "::1", "0.0.0.0", "metadata.google.internal"}
    if host in blocked_hosts or host.endswith((".localhost", ".local", ".internal", ".lan")):
        raise WorkerValidationError("Access to local or internal network hosts is forbidden.", "SSRF_BLOCKED", 400)

    # Reject raw IP literals immediately if non-public (or any direct IP when domain allowlist applies)
    try:
        ip_obj = ipaddress.ip_address(host)
        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            raise WorkerValidationError("Private or loopback IP addresses are forbidden.", "SSRF_BLOCKED", 400)
        raise WorkerValidationError("Direct IP URLs are not allowed; use a permitted domain.", "DOMAIN_NOT_ALLOWED", 400)
    except ValueError:
        pass

    domains = tuple(
        d.strip().lower().lstrip(".")
        for d in (allowed_domains if allowed_domains is not None else DEFAULT_ALLOWED_DOMAINS)
        if d and d.strip()
    )
    if domains:
        domain_ok = any(host == d or host.endswith(f".{d}") for d in domains)
        if not domain_ok:
            raise WorkerValidationError(
                f"Domain '{host}' is not in the authorized import domain allowlist.",
                "DOMAIN_NOT_ALLOWED",
                400,
            )

    # DNS SSRF resolution guard: ensure hostname never resolves to private/internal/link-local IPs
    resolver = dns_resolver or socket.getaddrinfo
    try:
        records = resolver(host, None, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise WorkerValidationError(f"Could not resolve hostname '{host}': {exc}", "DNS_RESOLUTION_FAILED", 400)

    resolved_ips = []
    for rec in records:
        sockaddr = rec[4]
        if not sockaddr:
            continue
        ip_str = sockaddr[0].split("%")[0]
        try:
            addr = ipaddress.ip_address(ip_str)
        except ValueError:
            continue
        resolved_ips.append(ip_str)
        if (
            addr.is_private
            or addr.is_loopback
            or addr.is_link_local
            or addr.is_multicast
            or addr.is_reserved
            or addr.is_unspecified
        ):
            raise WorkerValidationError(
                "Hostname resolved to a non-public IP address and was blocked by SSRF protection.",
                "SSRF_BLOCKED",
                400,
            )

    if not resolved_ips:
        raise WorkerValidationError(f"Hostname '{host}' did not resolve to any IP address.", "DNS_RESOLUTION_FAILED", 400)

    return normalized


def validate_mp4_container_with_ffprobe(file_path, ffprobe_path):
    """Validate MP4 header signature, container, video stream, audio stream, duration, and compute SHA-256."""
    path_obj = Path(file_path)
    if not path_obj.is_file():
        raise WorkerValidationError("Downloaded file does not exist.", "INVALID_MP4", 422)

    size_bytes = path_obj.stat().st_size
    if size_bytes < 64:
        raise WorkerValidationError("Downloaded MP4 file is empty or truncated.", "CORRUPTED_MP4", 422)

    with path_obj.open("rb") as fh:
        header = fh.read(16)
    if len(header) < 12 or header[4:8] != b"ftyp":
        raise WorkerValidationError("File is missing a valid ISO MP4 'ftyp' container header.", "INVALID_MP4", 422)

    if not ffprobe_path or not Path(ffprobe_path).is_file():
        raise WorkerValidationError("FFprobe is required to validate downloaded media streams.", "FFPROBE_UNAVAILABLE", 500)

    try:
        proc = subprocess.run(
            [
                ffprobe_path,
                "-v",
                "error",
                "-show_format",
                "-show_streams",
                "-of",
                "json",
                str(path_obj),
            ],
            capture_output=True,
            text=True,
            timeout=30,
            check=True,
        )
        import json
        probe = json.loads(proc.stdout or "{}")
    except subprocess.TimeoutExpired:
        raise WorkerValidationError("FFprobe validation timed out.", "VALIDATION_TIMEOUT", 504)
    except Exception as exc:
        raise WorkerValidationError(f"FFprobe rejected MP4 container: {exc}", "CORRUPTED_MP4", 422)

    fmt_name = str((probe.get("format") or {}).get("format_name") or "").lower()
    if "mp4" not in fmt_name and "mov" not in fmt_name:
        raise WorkerValidationError(f"Unexpected container format '{fmt_name}'. Expected MP4.", "INVALID_MP4", 422)

    streams = probe.get("streams") or []
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    if not video_stream:
        raise WorkerValidationError("MP4 validation failed: missing video stream.", "MISSING_VIDEO_STREAM", 422)
    if not audio_stream:
        raise WorkerValidationError("MP4 validation failed: missing audio stream.", "MISSING_AUDIO_STREAM", 422)

    duration = float((probe.get("format") or {}).get("duration") or video_stream.get("duration") or 0)
    if duration <= 0:
        raise WorkerValidationError("MP4 validation failed: invalid or zero duration.", "INVALID_DURATION", 422)

    width = int(video_stream.get("width") or 0)
    height = int(video_stream.get("height") or 0)
    if width <= 0 or height <= 0:
        raise WorkerValidationError("MP4 validation failed: invalid video dimensions.", "INVALID_VIDEO_STREAM", 422)

    digest = hashlib.sha256()
    with path_obj.open("rb") as fh:
        while True:
            chunk = fh.read(64 * 1024)
            if not chunk:
                break
            digest.update(chunk)

    return {
        "mime_type": "video/mp4",
        "file_size_bytes": size_bytes,
        "duration_seconds": round(duration, 3),
        "width": width,
        "height": height,
        "resolution": f"{width}x{height}",
        "quality_label": f"{height}p",
        "vcodec": video_stream.get("codec_name") or "",
        "acodec": audio_stream.get("codec_name") or "",
        "sha256": digest.hexdigest(),
    }


def classify_worker_error(raw_error, logger_errors=None, ffmpeg_available=True):
    if isinstance(raw_error, WorkerValidationError):
        return raw_error.code, str(raw_error)

    combined = " ".join(filter(None, [str(raw_error or "")] + (logger_errors or []))).lower()

    if "ffmpeg" in combined or "ffprobe" in combined or (not ffmpeg_available and "merging" in combined):
        return "FFMPEG_FAILED", "FFmpeg failed or was unavailable while processing this video."
    if any(tok in combined for tok in ("login", "sign in", "cookies", "private", "authentication", "not logged in")):
        return "AUTH_REQUIRED", "Video is private, restricted, or requires login credentials (authentication bypass is prohibited)."
    if "unsupported url" in combined:
        return "UNSUPPORTED_URL", "Source URL is unsupported by the extractor."
    if any(tok in combined for tok in ("exceeds max", "file is larger than max-filesize")):
        return "FILE_TOO_LARGE", "Source video exceeds the maximum permitted import size."
    if any(tok in combined for tok in ("timed out", "timeout")):
        return "WORKER_TIMEOUT", "Download timed out while fetching video from remote source."
    if any(tok in combined for tok in ("unavailable", "not available", "has been removed", "http error 404", "does not exist")):
        return "VIDEO_UNAVAILABLE", "Video is unavailable or has been removed."

    cleaned = re.sub(r"^ERROR:\s*", "", str(raw_error or "").strip(), flags=re.IGNORECASE)
    return "DOWNLOAD_FAILED", (cleaned[:240] or "Video extraction or download failed.")


class AdminImportWorkerManager:
    """
    Authenticated admin-only asynchronous video ingestion worker manager.
    Downloads each approved source URL into an isolated temporary folder, validates
    MP4 video+audio streams with ffprobe, and streams the validated MP4 once to the LMS backend.

    IMPORTANT DEPLOYMENT CONSTRAINT:
    Active job metadata, progress state, and cancellation events reside in process memory
    (`self.jobs`, `self.cancel_events`). Deploy with a SINGLE worker process (e.g.
    `gunicorn --workers 1 --threads 4`). Jobs in RAM do NOT survive a worker process restart.
    """

    def __init__(
        self,
        work_root,
        resolve_ffmpeg_fn,
        build_format_selector_fn,
        logger_cls,
        select_final_file_fn,
        flask_logger=None,
    ):
        self.work_root = Path(work_root)
        self.work_root.mkdir(parents=True, exist_ok=True)
        self.resolve_ffmpeg_fn = resolve_ffmpeg_fn
        self.build_format_selector_fn = build_format_selector_fn
        self.logger_cls = logger_cls
        self.select_final_file_fn = select_final_file_fn
        self.flask_logger = flask_logger

        self.lock = threading.Lock()
        self.jobs = {}
        self.cancel_events = {}
        self.max_concurrent = max(1, int(os.environ.get("FRENZINE_MAX_CONCURRENT_JOBS", "2")))
        self.executor = ThreadPoolExecutor(max_workers=self.max_concurrent, thread_name_prefix="frenzine-import")
        self.ttl_seconds = 1800

    def verify_worker_token(self, req_headers):
        configured = str(
            os.environ.get("FRENZINE_WORKER_SECRET")
            or os.environ.get("FRENZINE_INTERNAL_SECRET")
            or ""
        ).strip()
        if not configured:
            return False, "Worker authentication secret is not configured on Frenzine Downly."
        provided = str(req_headers.get("X-Worker-Token", "")).strip()
        if not provided:
            auth = str(req_headers.get("Authorization", "")).strip()
            if auth.lower().startswith("bearer "):
                provided = auth[7:].strip()
        if not provided or not hmac.compare_digest(provided, configured):
            return False, "Unauthorized worker request."
        return True, ""

    def _allowed_domains(self):
        raw = str(os.environ.get("FRENZINE_ALLOWED_DOMAINS", "")).strip()
        if not raw:
            return DEFAULT_ALLOWED_DOMAINS
        return tuple(x.strip().lower() for x in raw.split(",") if x.strip())

    def _update(self, job_id, **patch):
        with self.lock:
            job = self.jobs.get(job_id)
            if not job:
                return None
            job.update(patch)
            job["updated_at"] = time.time()
            return dict(job)

    def _is_cancelled(self, job_id):
        with self.lock:
            ev = self.cancel_events.get(job_id)
        return bool(ev and ev.is_set())

    def submit_job(self, payload):
        url = str(payload.get("source_url") or payload.get("url") or "").strip()
        normalized_url = validate_public_url_and_domain(url, allowed_domains=self._allowed_domains())

        quality = str(payload.get("quality") or "720").strip()
        if quality.lower().endswith("p") and quality[:-1].isdigit():
            quality = quality[:-1]
        if quality != "best" and not quality.isdigit():
            quality = "best"

        max_mb = int(payload.get("max_file_size_mb") or os.environ.get("FRENZINE_MAX_IMPORT_MB", "512"))
        max_bytes = max(1, min(max_mb, 2048)) * 1024 * 1024
        max_duration = int(payload.get("max_duration_seconds") or os.environ.get("FRENZINE_MAX_DURATION_SECONDS", "7200"))
        timeout_seconds = int(payload.get("timeout_seconds") or os.environ.get("FRENZINE_JOB_TIMEOUT_SECONDS", "600"))

        raw_job_id = re.sub(r"[^a-zA-Z0-9_-]", "", str(payload.get("job_id") or ""))[:64]
        job_id = raw_job_id or uuid.uuid4().hex
        job_dir = self.work_root / job_id
        job_dir.mkdir(parents=True, exist_ok=True)

        cancel_event = threading.Event()
        with self.lock:
            active_count = sum(
                1 for j in self.jobs.values()
                if j.get("status") in ("queued", "extracting", "downloading", "validating")
            )
            max_queued = self.max_concurrent * 4
            if active_count >= max_queued:
                shutil.rmtree(job_dir, ignore_errors=True)
                raise WorkerValidationError(
                    "Worker ingestion queue is busy. Please retry shortly.",
                    "WORKER_QUEUE_FULL",
                    429,
                )

            job_record = {
                "job_id": job_id,
                "backend_job_id": str(payload.get("backend_job_id") or "").strip(),
                "lesson_id": str(payload.get("lesson_id") or ""),
                "source_type": str(payload.get("source_type") or "facebook"),
                "normalized_url": normalized_url,
                "quality": quality,
                "callback_upload_url": self._resolve_upload_url(payload),
                "replace_existing": bool(payload.get("replace_existing", False)),
                "uploaded_to_backend": False,
                "upload_attempts": 0,
                "status": "queued",
                "progress_percent": 0.0,
                "processing_stage": "Queued for worker extraction",
                "file_path": None,
                "file_size_bytes": None,
                "duration_seconds": None,
                "resolution": None,
                "width": None,
                "height": None,
                "quality_label": None,
                "vcodec": None,
                "acodec": None,
                "sha256": None,
                "error_code": None,
                "error_message": None,
                "created_at": time.time(),
                "updated_at": time.time(),
            }
            self.jobs[job_id] = job_record
            self.cancel_events[job_id] = cancel_event

        self.executor.submit(
            self._run_job,
            job_id,
            url,
            quality,
            job_dir,
            max_bytes,
            max_duration,
            timeout_seconds,
        )
        return self.get_job(job_id)

    def _resolve_upload_url(self, payload):
        raw_cb = str(payload.get("callback_upload_url") or "").strip()
        if raw_cb:
            return raw_cb if raw_cb.startswith(("http://", "https://")) else f"http://{raw_cb}"
        backend_base = str(os.environ.get("BACKEND_INTERNAL_URL") or "").strip().rstrip("/")
        backend_job_id = str(payload.get("backend_job_id") or "").strip()
        if backend_base and backend_job_id:
            if not backend_base.startswith(("http://", "https://")):
                backend_base = f"http://{backend_base}"
            return f"{backend_base}/api/v1/internal/video-imports/{backend_job_id}/upload"
        return ""

    def _check_temp_storage_quota(self, required_bytes=0):
        max_temp_mb = int(os.environ.get("FRENZINE_MAX_TEMP_MB", "1024"))
        max_temp_bytes = max(64, max_temp_mb) * 1024 * 1024
        try:
            used_bytes = sum(
                p.stat().st_size for p in self.work_root.rglob("*") if p.is_file()
            )
            if used_bytes + max(0, int(required_bytes)) > max_temp_bytes:
                raise WorkerValidationError(
                    "Worker temporary processing quota reached. Clean stale jobs or retry shortly.",
                    "WORKER_TEMP_QUOTA_EXCEEDED",
                    507,
                )
            usage = shutil.disk_usage(self.work_root)
            if usage.free < max(32 * 1024 * 1024, int(required_bytes)):
                raise WorkerValidationError(
                    "Worker temporary filesystem does not have enough free space.",
                    "WORKER_DISK_FULL",
                    507,
                )
        except WorkerValidationError:
            raise
        except Exception:
            pass

    def _worker_secret(self):
        return str(
            os.environ.get("FRENZINE_WORKER_SECRET")
            or os.environ.get("FRENZINE_INTERNAL_SECRET")
            or ""
        ).strip()

    def stream_file_to_backend(
        self,
        *,
        file_path,
        upload_url,
        lesson_id,
        worker_job_id,
        sha256_hex,
        quality_label="720p",
        replace_existing=False,
        timeout_seconds=180,
        max_attempts=3,
        retry_delay_seconds=0.4,
    ):
        """
        Stream a validated MP4 file in 64 KB chunks over HTTP/HTTPS to the LMS backend's
        authenticated internal upload endpoint using backpressure (never buffers file in RAM).
        Retries transient connectivity/5xx failures; preserves local temp file unless confirmed 200/201.
        """
        path_obj = Path(file_path)
        if not path_obj.is_file():
            raise WorkerValidationError("Temporary MP4 file missing for backend upload.", "FILE_NOT_READY", 404)

        parsed = urlparse(upload_url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise WorkerValidationError("Invalid backend internal upload URL.", "INVALID_UPLOAD_URL", 400)

        secret = self._worker_secret()
        if not secret:
            raise WorkerValidationError("Worker secret missing for backend upload.", "WORKER_MISCONFIGURED", 503)

        file_size = path_obj.stat().st_size
        target_path = parsed.path or "/"
        if parsed.query:
            target_path += f"?{parsed.query}"

        last_err = None
        for attempt in range(1, max(1, int(max_attempts)) + 1):
            self._update(worker_job_id, upload_attempts=attempt)
            conn = None
            try:
                if parsed.scheme == "https":
                    conn = http.client.HTTPSConnection(
                        parsed.hostname,
                        parsed.port or 443,
                        timeout=timeout_seconds,
                        context=ssl.create_default_context(),
                    )
                else:
                    conn = http.client.HTTPConnection(
                        parsed.hostname,
                        parsed.port or 80,
                        timeout=timeout_seconds,
                    )

                headers = {
                    "Content-Type": "video/mp4",
                    "Content-Length": str(file_size),
                    "X-Internal-Secret": secret,
                    "X-Worker-Token": secret,
                    "X-Lesson-Id": str(lesson_id),
                    "X-Worker-Job-Id": str(worker_job_id),
                    "X-Quality-Label": str(quality_label or "720p"),
                    "X-Content-SHA256": str(sha256_hex),
                    "X-Replace-Existing": "true" if replace_existing else "false",
                    "Connection": "close",
                }
                conn.putrequest("POST", target_path)
                for hk, hv in headers.items():
                    conn.putheader(hk, hv)
                conn.endheaders()

                with path_obj.open("rb") as fh:
                    while True:
                        chunk = fh.read(64 * 1024)
                        if not chunk:
                            break
                        conn.send(chunk)

                resp = conn.getresponse()
                raw_body = resp.read().decode("utf-8", errors="replace")
                try:
                    body_json = json.loads(raw_body) if raw_body else {}
                except Exception:
                    body_json = {}

                if resp.status in (200, 201) and body_json.get("success") is True:
                    return body_json

                err_obj = body_json.get("error") or {}
                err_code = err_obj.get("code") or f"BACKEND_HTTP_{resp.status}"
                err_msg = err_obj.get("message") or f"Backend internal upload rejected request (HTTP {resp.status})."

                # Transient gateway/restart statuses may succeed on retry
                if resp.status in (429, 502, 503, 504) and attempt < max_attempts:
                    last_err = WorkerValidationError(err_msg, err_code, resp.status)
                    time.sleep(retry_delay_seconds * attempt)
                    continue

                if resp.status in (502, 503, 504):
                    raise WorkerValidationError(err_msg, "BACKEND_UNAVAILABLE", resp.status)

                raise WorkerValidationError(err_msg, err_code, resp.status)

            except WorkerValidationError:
                raise
            except (ConnectionError, TimeoutError, OSError, http.client.HTTPException) as net_exc:
                last_err = WorkerValidationError(
                    f"LMS backend unavailable during internal MP4 stream upload: {net_exc}",
                    "BACKEND_UNAVAILABLE",
                    503,
                )
                if attempt < max_attempts:
                    time.sleep(retry_delay_seconds * attempt)
                    continue
                raise last_err
            finally:
                if conn is not None:
                    try:
                        conn.close()
                    except Exception:
                        pass

        if last_err:
            raise last_err
        raise WorkerValidationError("Backend upload failed.", "BACKEND_UNAVAILABLE", 503)

    def _run_job(self, job_id, url, quality, job_dir, max_bytes, max_duration, timeout_seconds):
        started_at = time.time()
        ff_info = self.resolve_ffmpeg_fn()
        ffmpeg_location = ff_info.get("ffmpeg_location")
        ffmpeg_available = bool(ff_info.get("ffmpeg_path"))
        ffprobe_path = ff_info.get("ffprobe_path")
        yt_logger = self.logger_cls(job_id=job_id)

        def check_abort():
            if self._is_cancelled(job_id):
                raise _ImportCancelled("Import job cancelled by administrator.")
            if time.time() - started_at > timeout_seconds:
                raise WorkerValidationError("Import job exceeded maximum execution timeout.", "WORKER_TIMEOUT", 504)

        def progress_hook(d):
            check_abort()
            st = d.get("status")
            if st == "downloading":
                dl_bytes = int(d.get("downloaded_bytes") or 0)
                if dl_bytes > max_bytes:
                    raise WorkerValidationError("Downloaded stream exceeds maximum permitted file size.", "FILE_TOO_LARGE", 413)
                total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
                pct = round((dl_bytes / total) * 70.0 + 10.0, 1) if total else 20.0
                self._update(
                    job_id,
                    status="downloading",
                    progress_percent=min(80.0, max(10.0, pct)),
                    processing_stage="Downloading video",
                )
            elif st == "finished":
                self._update(
                    job_id,
                    status="downloading",
                    progress_percent=82.0,
                    processing_stage="Combining audio and video",
                )

        def postprocessor_hook(d):
            check_abort()
            if d.get("status") == "started":
                self._update(
                    job_id,
                    status="downloading",
                    progress_percent=85.0,
                    processing_stage="Combining audio and video",
                )

        try:
            check_abort()
            self._check_temp_storage_quota(0)
            if not ffmpeg_available or not ffprobe_path:
                raise WorkerValidationError(
                    "FFmpeg and FFprobe must be available for worker video processing.",
                    "FFMPEG_UNAVAILABLE",
                    500,
                )

            self._update(
                job_id,
                status="extracting",
                progress_percent=5.0,
                processing_stage="Extracting video metadata",
            )

            info_opts = {
                "quiet": True,
                "no_warnings": True,
                "skip_download": True,
                "noplaylist": True,
                "ffmpeg_location": ffmpeg_location,
                "socket_timeout": 20,
                "cookiefile": None,
                "logger": yt_logger,
            }
            with yt_dlp.YoutubeDL(info_opts) as ydl:
                meta = ydl.extract_info(url, download=False)
                if not meta:
                    raise WorkerValidationError("Unable to extract video metadata.", "METADATA_FAILED", 400)

            duration = float(meta.get("duration") or 0)
            if duration > max_duration:
                raise WorkerValidationError(
                    f"Video duration ({int(duration)}s) exceeds maximum limit of {max_duration}s.",
                    "DURATION_TOO_LONG",
                    400,
                )

            check_abort()
            self._update(
                job_id,
                status="downloading",
                progress_percent=10.0,
                processing_stage="Downloading video",
            )

            format_selector = self.build_format_selector_fn(quality=quality, ffmpeg_available=True)
            dl_opts = {
                "format": format_selector,
                "outtmpl": str(job_dir / "%(title).120s.%(ext)s"),
                "merge_output_format": "mp4",
                "noplaylist": True,
                "quiet": True,
                "no_warnings": True,
                "windowsfilenames": os.name == "nt",
                "ffmpeg_location": ffmpeg_location,
                "max_filesize": max_bytes,
                "socket_timeout": 20,
                "retries": 2,
                "cookiefile": None,
                "logger": yt_logger,
                "progress_hooks": [progress_hook],
                "postprocessor_hooks": [postprocessor_hook],
            }

            with yt_dlp.YoutubeDL(dl_opts) as ydl:
                info = ydl.extract_info(url, download=True)

            check_abort()
            final_file = self.select_final_file_fn(job_dir, info)
            if not final_file:
                raise WorkerValidationError("Worker finished download but no MP4 file was produced.", "DOWNLOAD_FAILED", 500)

            self._update(
                job_id,
                status="validating",
                progress_percent=90.0,
                processing_stage="Validating MP4",
            )

            validated = validate_mp4_container_with_ffprobe(final_file, ffprobe_path)
            if validated["file_size_bytes"] > max_bytes:
                raise WorkerValidationError("Final MP4 exceeds maximum permitted file size.", "FILE_TOO_LARGE", 413)

            check_abort()
            job_snapshot = self.get_job(job_id) or {}
            upload_url = job_snapshot.get("callback_upload_url") or ""

            if upload_url:
                self._update(
                    job_id,
                    status="uploading",
                    progress_percent=94.0,
                    processing_stage="Streaming MP4 to LMS backend storage",
                    file_path=str(final_file),
                    file_size_bytes=validated["file_size_bytes"],
                    duration_seconds=validated["duration_seconds"],
                    resolution=validated["resolution"],
                    width=validated["width"],
                    height=validated["height"],
                    quality_label=validated["quality_label"],
                    vcodec=validated["vcodec"],
                    acodec=validated["acodec"],
                    sha256=validated["sha256"],
                )
                try:
                    self.stream_file_to_backend(
                        file_path=final_file,
                        upload_url=upload_url,
                        lesson_id=job_snapshot.get("lesson_id") or "",
                        worker_job_id=job_id,
                        sha256_hex=validated["sha256"],
                        quality_label=validated["quality_label"],
                        replace_existing=bool(job_snapshot.get("replace_existing")),
                        timeout_seconds=min(timeout_seconds, 180),
                    )
                except WorkerValidationError as up_err:
                    # Preserve temporary MP4 ONLY when backend is transiently unavailable (for safe retry-upload)
                    if up_err.code in ("BACKEND_UNAVAILABLE",):
                        self._update(
                            job_id,
                            status="upload_failed",
                            progress_percent=94.0,
                            processing_stage="Upload failed (temp file preserved for retry)",
                            error_code=up_err.code,
                            error_message=str(up_err),
                            uploaded_to_backend=False,
                            file_path=str(final_file),
                        )
                        return
                    raise

                # Confirmed HTTP 200/201 from backend -> safe to remove temporary file now
                shutil.rmtree(job_dir, ignore_errors=True)
                self._update(
                    job_id,
                    status="ready",
                    progress_percent=100.0,
                    processing_stage="Confirmed by LMS backend and temp cleaned",
                    uploaded_to_backend=True,
                    file_path=None,
                    error_code=None,
                    error_message=None,
                )
            else:
                self._update(
                    job_id,
                    status="ready",
                    progress_percent=95.0,
                    processing_stage="Validated MP4 ready for storage",
                    file_path=str(final_file),
                    file_size_bytes=validated["file_size_bytes"],
                    duration_seconds=validated["duration_seconds"],
                    resolution=validated["resolution"],
                    width=validated["width"],
                    height=validated["height"],
                    quality_label=validated["quality_label"],
                    vcodec=validated["vcodec"],
                    acodec=validated["acodec"],
                    sha256=validated["sha256"],
                )

        except _ImportCancelled:
            shutil.rmtree(job_dir, ignore_errors=True)
            self._update(
                job_id,
                status="cancelled",
                processing_stage="Cancelled",
                error_code="JOB_CANCELLED",
                error_message="Video import was cancelled.",
                file_path=None,
            )
        except Exception as exc:
            shutil.rmtree(job_dir, ignore_errors=True)
            code, msg = classify_worker_error(exc, logger_errors=yt_logger.errors, ffmpeg_available=ffmpeg_available)
            self._update(
                job_id,
                status="failed",
                processing_stage="Failed",
                error_code=code,
                error_message=msg,
                file_path=None,
            )

    def get_job(self, job_id):
        clean_id = re.sub(r"[^a-zA-Z0-9_-]", "", str(job_id or ""))[:64]
        with self.lock:
            job = self.jobs.get(clean_id)
            if not job:
                return None
            # Public status view (never expose server filesystem path)
            return {k: v for k, v in job.items() if k != "file_path"}

    def get_ready_file(self, job_id):
        clean_id = re.sub(r"[^a-zA-Z0-9_-]", "", str(job_id or ""))[:64]
        with self.lock:
            job = self.jobs.get(clean_id)
            if not job or job.get("status") != "ready" or not job.get("file_path"):
                return None
            p = Path(job["file_path"])
            if not p.is_file():
                return None
            return p, job.get("sha256") or ""

    def cancel_job(self, job_id):
        clean_id = re.sub(r"[^a-zA-Z0-9_-]", "", str(job_id or ""))[:64]
        with self.lock:
            job = self.jobs.get(clean_id)
            if not job:
                return None
            ev = self.cancel_events.get(clean_id)
            if ev:
                ev.set()
            if job.get("status") in ("queued", "extracting"):
                job["status"] = "cancelled"
                job["processing_stage"] = "Cancelled"
                job["error_code"] = "JOB_CANCELLED"
                job["error_message"] = "Video import was cancelled."
                job["updated_at"] = time.time()
            return {k: v for k, v in job.items() if k != "file_path"}

    def delete_job(self, job_id):
        clean_id = re.sub(r"[^a-zA-Z0-9_-]", "", str(job_id or ""))[:64]
        job_dir = self.work_root / clean_id
        shutil.rmtree(job_dir, ignore_errors=True)
        with self.lock:
            self.jobs.pop(clean_id, None)
            self.cancel_events.pop(clean_id, None)
        return True

    def retry_upload(self, job_id):
        clean_id = re.sub(r"[^a-zA-Z0-9_-]", "", str(job_id or ""))[:64]
        with self.lock:
            job = dict(self.jobs.get(clean_id) or {})
        if not job:
            return None
        file_path = job.get("file_path")
        upload_url = job.get("callback_upload_url") or ""
        if not file_path or not Path(file_path).is_file():
            raise WorkerValidationError("Preserved temporary MP4 no longer exists; full re-download required.", "FILE_NOT_READY", 404)
        if not upload_url:
            raise WorkerValidationError("No backend upload URL configured for this job.", "INVALID_UPLOAD_URL", 400)

        self._update(clean_id, status="uploading", processing_stage="Retrying stream upload to LMS backend", error_code=None, error_message=None)
        try:
            self.stream_file_to_backend(
                file_path=file_path,
                upload_url=upload_url,
                lesson_id=job.get("lesson_id") or "",
                worker_job_id=clean_id,
                sha256_hex=job.get("sha256") or "",
                quality_label=job.get("quality_label") or "720p",
                replace_existing=bool(job.get("replace_existing")),
            )
        except WorkerValidationError as up_err:
            if up_err.code == "BACKEND_UNAVAILABLE":
                return self._update(
                    clean_id,
                    status="upload_failed",
                    processing_stage="Upload retry failed (temp file still preserved)",
                    error_code=up_err.code,
                    error_message=str(up_err),
                    uploaded_to_backend=False,
                )
            shutil.rmtree(self.work_root / clean_id, ignore_errors=True)
            self._update(
                clean_id,
                status="failed",
                processing_stage="Failed",
                error_code=up_err.code,
                error_message=str(up_err),
                file_path=None,
            )
            raise

        shutil.rmtree(self.work_root / clean_id, ignore_errors=True)
        return self._update(
            clean_id,
            status="ready",
            progress_percent=100.0,
            processing_stage="Confirmed by LMS backend and temp cleaned",
            uploaded_to_backend=True,
            file_path=None,
            error_code=None,
            error_message=None,
        )

    def prune_stale(self, now_ts=None):
        """Remove expired in-memory jobs and orphaned worker_tmp directories older than TTL."""
        now_val = now_ts if now_ts is not None else time.time()
        cutoff = now_val - self.ttl_seconds
        with self.lock:
            stale = [jid for jid, job in self.jobs.items() if job.get("updated_at", 0) < cutoff]
        for jid in stale:
            self.delete_job(jid)

        if self.work_root.is_dir():
            for entry in self.work_root.iterdir():
                try:
                    if entry.stat().st_mtime < cutoff:
                        if entry.is_dir():
                            shutil.rmtree(entry, ignore_errors=True)
                        elif entry.is_file():
                            entry.unlink(missing_ok=True)
                except Exception:
                    pass
