# PHASE 15.3.1 — CONTAINER RESOURCE & SECURITY REPORT

**Containerized Execution Status:** **`NOT TESTED` (BLOCKED AT PREFLIGHT)** — `Ubuntu-Docker` failed to boot (`Wsl/Service/CreateInstance/E_UNEXPECTED`) with `C:` at `115.9 MB` free.

---

## 1. Section 9 Command & Audit Status

| Check / Command | Observed Output | Status |
| :--- | :--- | :---: |
| `sudo docker stats --no-stream` | Blocked inside `Ubuntu-Docker` (`Wsl/Service/CreateInstance/E_UNEXPECTED`) | **`NOT TESTED`** |
| `sudo docker system df` | Blocked inside `Ubuntu-Docker` (`Wsl/Service/CreateInstance/E_UNEXPECTED`) | **`NOT TESTED`** |
| `sudo docker ps -a` | Blocked inside `Ubuntu-Docker` (`Wsl/Service/CreateInstance/E_UNEXPECTED`) | **`NOT TESTED`** |
| `sudo docker network ls` | Blocked inside `Ubuntu-Docker` (`Wsl/Service/CreateInstance/E_UNEXPECTED`) | **`NOT TESTED`** |
| **Static Non-Root Users (`node` / `frenzine`)** | Confirmed in [backend/Dockerfile](file:///d:/Downloads/Android%20apk%20file/backend/Dockerfile) (`USER node`) and [frenzine Dockerfile](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/Dockerfile) (`USER frenzine`, `UID 10001`). Runtime `id` verification blocked until containers run. | **PASS (Static)** / **`NOT TESTED` (Runtime)** |
| **Daemon TCP 2375 / Socket Security** | Verified in Path A (`2026-11-28 16:54`): `/var/run/docker.sock` only, zero TCP 2375 listeners, zero firewall/registry edits; unchanged here. | **PASS (Path A Baseline)** |
| **Secret Exposure & Host Mount Audit** | Zero `.env` secret files exist in workspace (`backend/.env*` and `frenzine/.env*` are `.example` templates only); zero production/staging secrets touched. | **PASS (Static)** |
