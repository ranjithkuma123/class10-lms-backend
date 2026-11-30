# PHASE 15.3.1 — CONTAINER STREAMING & INTEGRITY TEST REPORT

**Containerized Result:** **`NOT TESTED` (BLOCKED AT PREFLIGHT)** — `Ubuntu-Docker` failed `Wsl/Service/CreateInstance/E_UNEXPECTED` with `C:` at `0.113 GB` (`115.9 MB`) free; no Docker containers were built or started.  
**Separation Notice:** Container-to-container Docker figures remain `NOT TESTED`. Host-native measurements collected in the earlier Phase 15.3.1 loopback run are listed strictly for reference baseline clarity.

---

## 1. Progressive MP4 Transfer Matrix (Section 7)

| Test Size | Container Upload Duration | SHA-256 Before = After (Container) | Peak Python Mem (Container) | Backend / Worker Container Mem | Temp / Final Storage & Backpressure (Container) | Status | Earlier Host-Native Reference *(Non-Container)* |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **10 MB** (`10,485,760` B) | *Not Run* | *Not Run* | *Not Run* | *Not Run* | *Not Run* | **`NOT TESTED`** | `405.9 ms`, SHA-256 matched, Py `267.1 KB`, Node RSS `75.5 -> 96.4 MB` |
| **100 MB** (`104,857,600` B) | *Not Run* | *Not Run* | *Not Run* | *Not Run* | *Not Run* | **`NOT TESTED`** | `2,366.5 ms`, SHA-256 matched, Py `267.1 KB`, Node RSS `80.3 -> 98.4 MB` |
| **500 MB** (`524,288,000` B) | *Not Run* | *Not Run* | *Not Run* | *Not Run* | *Not Run* | **`NOT TESTED`** | `10,451.0 ms`, SHA-256 matched, Py `267.1 KB`, Node RSS `85.2 -> 98.9 MB` |

*(No synthetic MP4 test files were generated in this run.)*
