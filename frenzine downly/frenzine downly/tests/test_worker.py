import hashlib
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

WORKER_DIR_PATH = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(WORKER_DIR_PATH))

import app as downly_app
from worker_service import (
    WorkerValidationError,
    validate_mp4_container_with_ffprobe,
    validate_public_url_and_domain,
)


class FrenzineWorkerTests(unittest.TestCase):
    def setUp(self):
        self.client = downly_app.app.test_client()
        self._orig_secret = os.environ.get("FRENZINE_WORKER_SECRET")
        self._orig_disable_ui = os.environ.get("FRENZINE_DISABLE_PUBLIC_UI")
        os.environ["FRENZINE_WORKER_SECRET"] = "unit-test-worker-secret-32chars!!"
        os.environ["FRENZINE_DISABLE_PUBLIC_UI"] = "false"

    def tearDown(self):
        if self._orig_secret is None:
            os.environ.pop("FRENZINE_WORKER_SECRET", None)
        else:
            os.environ["FRENZINE_WORKER_SECRET"] = self._orig_secret

        if self._orig_disable_ui is None:
            os.environ.pop("FRENZINE_DISABLE_PUBLIC_UI", None)
        else:
            os.environ["FRENZINE_DISABLE_PUBLIC_UI"] = self._orig_disable_ui

    def _auth_headers(self, token="unit-test-worker-secret-32chars!!"):
        return {"X-Worker-Token": token}

    def test_01_worker_internal_authentication(self):
        # Missing header -> 401
        r_missing = self.client.get("/api/internal/health")
        self.assertEqual(r_missing.status_code, 401)

        # Wrong token -> 401
        r_wrong = self.client.get("/api/internal/health", headers=self._auth_headers("wrong-token"))
        self.assertEqual(r_wrong.status_code, 401)

        # Missing configured server secret -> fail closed 503
        os.environ["FRENZINE_WORKER_SECRET"] = ""
        r_unconfigured = self.client.get("/api/internal/health", headers=self._auth_headers())
        self.assertEqual(r_unconfigured.status_code, 503)

        # Valid X-Worker-Token & Bearer token -> 200
        os.environ["FRENZINE_WORKER_SECRET"] = "unit-test-worker-secret-32chars!!"
        r_ok = self.client.get("/api/internal/health", headers=self._auth_headers())
        self.assertEqual(r_ok.status_code, 200)
        self.assertTrue(r_ok.get_json()["success"])

        r_bearer = self.client.get(
            "/api/internal/health",
            headers={"Authorization": "Bearer unit-test-worker-secret-32chars!!"},
        )
        self.assertEqual(r_bearer.status_code, 200)

    def test_02_public_ui_disabled_preserves_internal_routes(self):
        os.environ["FRENZINE_DISABLE_PUBLIC_UI"] = "true"

        self.assertEqual(self.client.get("/").status_code, 404)
        self.assertEqual(self.client.post("/api/info", json={"url": "https://fb.watch/LaaiZTzoVs/"}).status_code, 404)
        self.assertEqual(self.client.post("/api/download", json={"url": "https://fb.watch/LaaiZTzoVs/"}).status_code, 404)
        self.assertEqual(self.client.get("/api/progress/somejob123").status_code, 404)
        self.assertEqual(self.client.get("/nonexistent-page").status_code, 404)

        # Healthz & authenticated internal worker routes remain available
        self.assertEqual(self.client.get("/healthz").status_code, 200)
        r_health = self.client.get("/api/internal/health", headers=self._auth_headers())
        self.assertEqual(r_health.status_code, 200)
        self.assertTrue(r_health.get_json()["success"])

    def test_03_ssrf_and_domain_allowlist(self):
        public_dns = lambda host, *_a, **_kw: [(2, 1, 6, "", ("157.240.1.35", 0))]
        self.assertEqual(
            validate_public_url_and_domain("HTTPS://FB.WATCH/LaaiZTzoVs/", dns_resolver=public_dns),
            "https://fb.watch/LaaiZTzoVs/",
        )
        self.assertTrue(
            validate_public_url_and_domain("https://www.facebook.com/reel/123", dns_resolver=public_dns).startswith("https://")
        )

        blocked_urls = [
            "ftp://facebook.com/video",
            "file:///etc/passwd",
            "https://user:pass@facebook.com/watch",
            "http://localhost:5000/api/internal/health",
            "http://127.0.0.1/secret",
            "http://169.254.169.254/latest/meta-data",
            "https://evil.example.com/video.mp4",
        ]
        for bad in blocked_urls:
            with self.assertRaises(WorkerValidationError):
                validate_public_url_and_domain(bad, dns_resolver=public_dns)

        private_dns = lambda host, *_a, **_kw: [(2, 1, 6, "", ("10.0.0.5", 0))]
        with self.assertRaises(WorkerValidationError) as ctx:
            validate_public_url_and_domain("https://www.facebook.com/watch/?v=1", dns_resolver=private_dns)
        self.assertEqual(ctx.exception.code, "SSRF_BLOCKED")

    def test_04_ffmpeg_and_ffprobe_detection(self):
        ff = downly_app.resolve_ffmpeg_binaries()
        self.assertTrue(ff["ffmpeg_path"] and Path(ff["ffmpeg_path"]).is_file(), f"Missing ffmpeg: {ff}")
        self.assertTrue(ff["ffprobe_path"] and Path(ff["ffprobe_path"]).is_file(), f"Missing ffprobe: {ff}")

    def test_05_mp4_validation_rejects_invalid_and_accepts_muxed(self):
        ff = downly_app.resolve_ffmpeg_binaries()
        ffprobe_path = ff["ffprobe_path"]
        ffmpeg_path = ff["ffmpeg_path"]

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)

            # 1. Spoofed text file >= 64 bytes -> INVALID_MP4
            spoofed = tmp_dir / "spoof.mp4"
            spoofed.write_bytes(b"<html>fake mp4 payload</html>" * 4)
            with self.assertRaises(WorkerValidationError) as c1:
                validate_mp4_container_with_ffprobe(spoofed, ffprobe_path)
            self.assertEqual(c1.exception.code, "INVALID_MP4")

            # 2. Truncated ftyp payload -> CORRUPTED_MP4
            corrupt = tmp_dir / "corrupt.mp4"
            corrupt.write_bytes(b"\x00\x00\x00\x1cftypisom" + b"\x00" * 100)
            with self.assertRaises(WorkerValidationError) as c2:
                validate_mp4_container_with_ffprobe(corrupt, ffprobe_path)
            self.assertEqual(c2.exception.code, "CORRUPTED_MP4")

            # 3. Real video-only MP4 (missing audio) -> MISSING_AUDIO_STREAM
            video_only = tmp_dir / "video_only.mp4"
            subprocess.run(
                [ffmpeg_path, "-y", "-f", "lavfi", "-i", "color=c=red:s=320x240:d=1", "-c:v", "libx264", str(video_only)],
                capture_output=True,
                check=True,
            )
            with self.assertRaises(WorkerValidationError) as c3:
                validate_mp4_container_with_ffprobe(video_only, ffprobe_path)
            self.assertEqual(c3.exception.code, "MISSING_AUDIO_STREAM")

            # 4. Real muxed video + audio MP4 -> PASS with sha256
            muxed = tmp_dir / "valid_muxed.mp4"
            subprocess.run(
                [
                    ffmpeg_path, "-y",
                    "-f", "lavfi", "-i", "color=c=blue:s=320x240:d=1",
                    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo:d=1",
                    "-c:v", "libx264", "-c:a", "aac", "-shortest", str(muxed),
                ],
                capture_output=True,
                check=True,
            )
            meta = validate_mp4_container_with_ffprobe(muxed, ffprobe_path)
            self.assertEqual(meta["mime_type"], "video/mp4")
            self.assertEqual(meta["resolution"], "320x240")
            self.assertEqual(len(meta["sha256"]), 64)

    def test_06_worker_cancellation_and_stale_cleanup(self):
        # Create stale orphaned directory in worker_tmp and verify prune_stale() deletes it
        stale_dir = downly_app.WORKER_DIR / "orphan_stale_test_dir"
        stale_dir.mkdir(parents=True, exist_ok=True)
        (stale_dir / "temp.part").write_bytes(b"1234")
        old_time = time.time() - 3600
        os.utime(stale_dir, (old_time, old_time))

        downly_app.worker_manager.prune_stale()
        self.assertFalse(stale_dir.exists())

        # Cancellation via /api/internal/jobs/<id>/cancel
        with patch.object(downly_app.worker_manager.executor, "submit"):
            r_create = self.client.post(
                "/api/internal/jobs",
                json={"source_url": "https://fb.watch/LaaiZTzoVs/", "job_id": "canceltest123"},
                headers=self._auth_headers(),
            )
            self.assertEqual(r_create.status_code, 202)
            r_cancel = self.client.post("/api/internal/jobs/canceltest123/cancel", headers=self._auth_headers())
            self.assertEqual(r_cancel.status_code, 200)
            self.assertEqual(r_cancel.get_json()["job"]["status"], "cancelled")
            self.client.delete("/api/internal/jobs/canceltest123", headers=self._auth_headers())

    def test_07_frenzine_data_dir_and_port_fallback(self):
        with tempfile.TemporaryDirectory() as tmp_data_dir:
            env = os.environ.copy()
            env["FRENZINE_DATA_DIR"] = tmp_data_dir
            env.pop("FRENZINE_WORKER_TEMP_DIR", None)
            env.pop("FRENZINE_PORT", None)
            env["PORT"] = "5199"
            out = subprocess.check_output(
                [
                    sys.executable,
                    "-c",
                    (
                        "import os, json, app; "
                        "port = int(os.environ.get('FRENZINE_PORT') or os.environ.get('PORT') or '5000'); "
                        "print(json.dumps({'download_dir': str(app.DOWNLOAD_DIR), 'worker_dir': str(app.WORKER_DIR), 'port': port}))"
                    ),
                ],
                cwd=str(WORKER_DIR_PATH),
                env=env,
                text=True,
            )
            parsed = json.loads(out.strip())
            self.assertEqual(Path(parsed["download_dir"]), Path(tmp_data_dir) / "downloads_files")
            self.assertEqual(Path(parsed["worker_dir"]), Path(tmp_data_dir) / "worker_tmp")
            self.assertEqual(parsed["port"], 5199)

    def test_08_option1_push_upload_backend_unavailable_preserves_temp_and_retry_succeeds(self):
        ff = downly_app.resolve_ffmpeg_binaries()
        ffmpeg_path = ff["ffmpeg_path"]

        with tempfile.TemporaryDirectory() as tmp_work:
            mgr = downly_app.AdminImportWorkerManager(
                work_root=Path(tmp_work),
                resolve_ffmpeg_fn=downly_app.resolve_ffmpeg_binaries,
                build_format_selector_fn=downly_app.build_video_format_selector,
                logger_cls=downly_app.YtdlpCaptureLogger,
                select_final_file_fn=downly_app._select_final_media_file,
            )

            job_id = "pushretry001"
            job_dir = Path(tmp_work) / job_id
            job_dir.mkdir(parents=True, exist_ok=True)
            mp4_file = job_dir / "lesson_clip.mp4"
            subprocess.run(
                [
                    ffmpeg_path, "-y",
                    "-f", "lavfi", "-i", "color=c=blue:s=320x240:d=1",
                    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo:d=1",
                    "-c:v", "libx264", "-c:a", "aac", "-shortest", str(mp4_file),
                ],
                capture_output=True,
                check=True,
            )
            expected_sha = hashlib.sha256(mp4_file.read_bytes()).hexdigest()
            expected_size = mp4_file.stat().st_size

            # Pick an unused localhost port so backend appears offline (Scenario A)
            probe_srv = ThreadingHTTPServer(("127.0.0.1", 0), BaseHTTPRequestHandler)
            dead_port = probe_srv.server_port
            probe_srv.server_close()

            upload_url = f"http://127.0.0.1:{dead_port}/api/v1/internal/video-imports/11111111-1111-4111-8111-111111111111/upload"
            with mgr.lock:
                mgr.jobs[job_id] = {
                    "job_id": job_id,
                    "backend_job_id": "11111111-1111-4111-8111-111111111111",
                    "lesson_id": "22222222-2222-4222-8222-222222222222",
                    "callback_upload_url": upload_url,
                    "replace_existing": False,
                    "uploaded_to_backend": False,
                    "upload_attempts": 0,
                    "status": "validating",
                    "progress_percent": 90.0,
                    "processing_stage": "Validating MP4",
                    "file_path": str(mp4_file),
                    "file_size_bytes": expected_size,
                    "quality_label": "240p",
                    "sha256": expected_sha,
                    "created_at": time.time(),
                    "updated_at": time.time(),
                }

            # Attempt push while backend unreachable -> must NOT mark ready and MUST keep temp file
            with self.assertRaises(WorkerValidationError) as offline_ctx:
                mgr.stream_file_to_backend(
                    file_path=mp4_file,
                    upload_url=upload_url,
                    lesson_id="22222222-2222-4222-8222-222222222222",
                    worker_job_id=job_id,
                    sha256_hex=expected_sha,
                    quality_label="240p",
                    max_attempts=2,
                    retry_delay_seconds=0.05,
                )
            self.assertEqual(offline_ctx.exception.code, "BACKEND_UNAVAILABLE")
            self.assertTrue(mp4_file.is_file(), "Temporary MP4 must be preserved when backend is unavailable")

            # Now simulate backend coming online and receiving streamed chunks via retry_upload()
            received_payloads = []

            class MockBackendUploadHandler(BaseHTTPRequestHandler):
                def log_message(self, format, *args):
                    pass

                def do_POST(self):
                    length = int(self.headers.get("Content-Length", "0"))
                    body = self.rfile.read(length)
                    received_payloads.append({
                        "secret": self.headers.get("X-Internal-Secret"),
                        "lesson_id": self.headers.get("X-Lesson-Id"),
                        "sha256": self.headers.get("X-Content-SHA256"),
                        "body_len": len(body),
                        "body_sha256": hashlib.sha256(body).hexdigest(),
                    })
                    resp = json.dumps({"success": True, "data": {"idempotent": False}}).encode("utf-8")
                    self.send_response(201)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(resp)))
                    self.end_headers()
                    self.wfile.write(resp)

            srv = ThreadingHTTPServer(("127.0.0.1", 0), MockBackendUploadHandler)
            srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
            srv_thread.start()
            try:
                live_upload_url = f"http://127.0.0.1:{srv.server_port}/api/v1/internal/video-imports/11111111-1111-4111-8111-111111111111/upload"
                mgr._update(job_id, callback_upload_url=live_upload_url, status="upload_failed")
                result_job = mgr.retry_upload(job_id)

                self.assertEqual(result_job["status"], "ready")
                self.assertTrue(result_job["uploaded_to_backend"])
                self.assertEqual(len(received_payloads), 1)
                self.assertEqual(received_payloads[0]["secret"], "unit-test-worker-secret-32chars!!")
                self.assertEqual(received_payloads[0]["body_len"], expected_size)
                self.assertEqual(received_payloads[0]["body_sha256"], expected_sha)
                # Confirmed 201 -> worker deletes temp directory strictly AFTER confirmation
                self.assertFalse(job_dir.exists(), "Temp job dir must be deleted after confirmed 201 upload")
            finally:
                srv.shutdown()
                srv.server_close()

    def test_09_option1_permanent_backend_reject_cleans_temp_and_quota_enforced(self):
        with tempfile.TemporaryDirectory() as tmp_work:
            mgr = downly_app.AdminImportWorkerManager(
                work_root=Path(tmp_work),
                resolve_ffmpeg_fn=downly_app.resolve_ffmpeg_binaries,
                build_format_selector_fn=downly_app.build_video_format_selector,
                logger_cls=downly_app.YtdlpCaptureLogger,
                select_final_file_fn=downly_app._select_final_media_file,
            )

            job_id = "reject422"
            job_dir = Path(tmp_work) / job_id
            job_dir.mkdir(parents=True, exist_ok=True)
            fake_file = job_dir / "clip.mp4"
            fake_file.write_bytes(b"\x00\x00\x00\x18ftypisom" + b"0" * 512)

            class Reject422Handler(BaseHTTPRequestHandler):
                def log_message(self, format, *args):
                    pass

                def do_POST(self):
                    length = int(self.headers.get("Content-Length", "0"))
                    if length > 0:
                        self.rfile.read(length)
                    resp = json.dumps({
                        "success": False,
                        "error": {"code": "CHECKSUM_MISMATCH", "message": "Checksum failed."},
                    }).encode("utf-8")
                    self.send_response(422)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(resp)))
                    self.end_headers()
                    self.wfile.write(resp)

            srv = ThreadingHTTPServer(("127.0.0.1", 0), Reject422Handler)
            srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
            srv_thread.start()
            try:
                mgr._update(job_id)
                with mgr.lock:
                    mgr.jobs[job_id] = {
                        "job_id": job_id,
                        "lesson_id": "22222222-2222-4222-8222-222222222222",
                        "callback_upload_url": f"http://127.0.0.1:{srv.server_port}/api/v1/internal/video-imports/1/upload",
                        "status": "upload_failed",
                        "file_path": str(fake_file),
                        "sha256": "a" * 64,
                        "updated_at": time.time(),
                    }
                with self.assertRaises(WorkerValidationError) as rej_ctx:
                    mgr.retry_upload(job_id)
                self.assertEqual(rej_ctx.exception.code, "CHECKSUM_MISMATCH")
                self.assertFalse(job_dir.exists(), "Rejected upload temp folder must be deleted cleanly")

                # Verify temporary storage quota check blocks oversized reservation
                with patch.dict(os.environ, {"FRENZINE_MAX_TEMP_MB": "64"}):
                    with self.assertRaises(WorkerValidationError) as q_ctx:
                        mgr._check_temp_storage_quota(required_bytes=128 * 1024 * 1024)
                    self.assertEqual(q_ctx.exception.code, "WORKER_TEMP_QUOTA_EXCEEDED")
            finally:
                srv.shutdown()
                srv.server_close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
