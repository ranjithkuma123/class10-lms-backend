# PHASE 15.3.1 — CONTAINER FAILURE & RECOVERY TEST REPORT

**Containerized Execution Status:** **`NOT TESTED` (BLOCKED AT PREFLIGHT)** — `Ubuntu-Docker` failed `Wsl/Service/CreateInstance/E_UNEXPECTED` with `C:` at `0.113 GB` (`115.9 MB`) free; no containers built or launched.

---

## 1. Section 8 Failure Recovery Matrix (1–7)

| # | Failure Recovery Scenario | Containerized Result | Prior Host-Native Baseline *(Distinct From Container)* |
| :-: | :--- | :---: | :--- |
| **1** | Backend temporarily unavailable (`BACKEND_UNAVAILABLE`, worker temp preserved) | **`NOT TESTED`** *(Blocked)* | **PASS** (`test_worker.py` `test_08`) |
| **2** | Worker upload retry (`POST /api/internal/jobs/:id/retry-upload`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`test_worker.py` `test_08`) |
| **3** | Interrupted upload (partial stream cleaned, zero broken asset) | **`NOT TESTED`** *(Blocked)* | **PASS** (`phase15_3_internal_transfer_recovery.test.js`) |
| **4** | Worker restart during active job (`WORKER_RESTARTED_OR_LOST`, `prune_stale`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`phase13` + `test_worker.py` `test_06`) |
| **5** | Backend restart (`reconcileStaleActiveJobs` `INTERRUPTED_BY_RESTART`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`phase15_3_internal_transfer_recovery.test.js`) |
| **6** | Duplicate retry after successful upload (`HTTP 200 idempotent: true`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`phase15_3_internal_transfer_recovery.test.js`) |
| **7** | Temporary storage quota exceeded (`WORKER_TEMP_QUOTA_EXCEEDED`, `507`) | **`NOT TESTED`** *(Blocked)* | **PASS** (`test_worker.py` `test_09` + `Scenario E`) |
