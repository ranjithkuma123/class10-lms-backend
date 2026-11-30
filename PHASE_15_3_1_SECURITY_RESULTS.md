# PHASE 15.3.1 — CONTAINER & INTERNAL TRANSFER SECURITY RESULTS

**Target Endpoint:** `POST /api/v1/internal/video-imports/:jobId/upload` & Worker `/api/internal/*`  
**Scope:** Application-level security checks passed in fresh Phase 15.3.1 test execution; container runtime (`USER node` / `USER frenzine`, Docker bridge isolation) remains static-checked / **`NOT TESTED`** dynamically until Docker Desktop is installed.

---

## 1. Security Verification Matrix

| Security Check | Classification | Observed Evidence |
| :--- | :---: | :--- |
| **Invalid / missing worker secret rejected (`401` / `503`)** | **PASS (Host)** | `phase15_3_internal_transfer_recovery.test.js` (`Scenario H`) & `test_01_worker_internal_authentication`: missing header, wrong token -> **`HTTP 401`** before any disk write; unconfigured secret -> fail closed **`HTTP 503`**. |
| **Student & Admin JWTs rejected on internal upload endpoint** | **PASS (Host)** | Both paid Student JWT and Super Admin JWT without exact shared secret receive **`HTTP 401 INTERNAL_UNAUTHORIZED`** (`0` disk writes). |
| **Path override headers rejected (`PATH_OVERRIDE_FORBIDDEN`)** | **PASS (Host)** | `X-Destination-Path` rejected with **`HTTP 400 PATH_OVERRIDE_FORBIDDEN`**; destination path computed strictly server-side under `OFFLINE_VIDEO_STORAGE_DIR/<lessonId>/<uuid>_<quality>.mp4`. |
| **MIME & Lesson ID binding validated** | **PASS (Host)** | `text/plain` -> **`HTTP 415 UNSUPPORTED_MEDIA_TYPE`**; mismatched `X-Lesson-Id` -> **`HTTP 403 LESSON_MISMATCH`**. |
| **Public Frenzine UI disabled in staging (`FRENZINE_DISABLE_PUBLIC_UI=true`)** | **PASS (Host)** | `test_02`: `/`, `/api/info`, `/api/download`, `/api/progress/*` return JSON `404` while `/healthz` (`200`) and authenticated `/api/internal/*` remain enabled. |
| **Zero secret, URL, hostname, or disk path leaks to students** | **PASS (Host)** | Student `download` & `manifest` JSON assertions pass with zero `workerSecret`, `facebook.com`, internal hostnames (`class10-lms-staging-api`), or filesystem paths. |
| **Non-root container UID & live CVE image scan (`trivy` / `docker scout`)** | **`NOT TESTED`** | `USER node` and `USER frenzine` (`UID 10001`) confirmed in Dockerfiles; live `docker exec ... id` & image CVE scan await Docker installation. |
