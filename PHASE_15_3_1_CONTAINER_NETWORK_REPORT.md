# PHASE 15.3.1 — CONTAINER NETWORK & FUNCTIONAL TESTS REPORT

**Status:** **BLOCKED / `NOT TESTED`** (Preflight stopped before building images or creating `class10-lms-test-network` due to `C:` free space exhaustion `115.9 MB` and `Wsl/Service/CreateInstance/E_UNEXPECTED`).

---

## 1. Planned Local Network Topology (Not Yet Created)

- **Isolated Network:** `class10-lms-test-network` (zero Windows host exposure on internal worker endpoints; zero TCP `2375`).
- **Architecture Insight From Section 3 Inspection:** Unmodified [server.js](file:///d:/Downloads/Android%20apk%20file/backend/src/server.js) + [supabase.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/supabase.js) + [offlineDownloadStoreExtension.js](file:///d:/Downloads/Android%20apk%20file/backend/src/repositories/offlineDownloadStoreExtension.js) accept `SUPABASE_URL=http://mock-supabase:54321`. When tests resume, running a lightweight disposable `mock-supabase` PostgREST stub on `class10-lms-test-network` enables testing `G`–`N` and restart recovery against the exact unmodified `backend/Dockerfile` (`CMD ["node", "src/server.js"]`) with **zero real Supabase credentials** and **zero LMS code modifications**.

---

## 2. Section 6 Functional Test Classification Matrix (`A`–`N`)

| ID | Test Case | Containerized Result | Prior Host-Native Baseline *(Distinct From Container)* |
| :-: | :--- | :---: | :--- |
| **A** | Both containers start successfully | **`NOT TESTED`** *(Blocked)* | N/A |
| **B** | Backend health endpoint (`GET /health`) | **`NOT TESTED`** *(Blocked)* | **PASS** (Phase 15.3 host tests) |
| **C** | Frenzine health endpoint (`GET /healthz`, `/api/internal/health`) | **`NOT TESTED`** *(Blocked)* | **PASS** (Phase 15.3 Python `test_01`/`test_02`) |
| **D** | Worker authenticates successfully | **`NOT TESTED`** *(Blocked)* | **PASS** (Phase 15.3 host tests) |
| **E** | Unauthenticated internal upload rejected (`401`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`phase15_3_internal_transfer_recovery.test.js`) |
| **F** | Student/admin JWT without worker secret rejected (`401`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`phase15_3_internal_transfer_recovery.test.js`) |
| **G** | Valid worker upload succeeds (`201`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`phase15_3_internal_transfer_recovery.test.js`) |
| **H** | Invalid content-type rejected (`415`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`phase15_3_internal_transfer_recovery.test.js`) |
| **I** | Invalid SHA-256 rejected (`422 CHECKSUM_MISMATCH`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`phase15_3_internal_transfer_recovery.test.js`) |
| **J** | Incomplete transfer rejected (`400 INCOMPLETE_UPLOAD`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`phase15_3_internal_transfer_recovery.test.js`) |
| **K** | Oversized transfer rejected (`413 PAYLOAD_TOO_LARGE`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`videoImportService.js` stream guard) |
| **L** | Insufficient storage rejected (`507 INSUFFICIENT_DISK_SPACE`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`phase15_3_internal_transfer_recovery.test.js`) |
| **M** | Duplicate upload is idempotent (`200 idempotent: true`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`phase15_3_internal_transfer_recovery.test.js`) |
| **N** | Backend confirms storage before worker deletes temp file | **`NOT TESTED`** *(Blocked)* | **PASS** (`test_worker.py` `test_08` & host benchmark) |
