# DOCKER ON WINDOWS — INSTALLATION ALTERNATIVES COMPARISON

**Goal:** Run and validate Phase 15.3.1 Linux Docker containers (`lms-backend` + `frenzine-worker` on a private bridge network with `10 MB` / `100 MB` / `500 MB` streaming uploads) while preserving minimal `C:` footprint (`0.27 GB` currently free; target `>= 3 GB` if Docker Desktop used) and storing all images/volumes on `D:` (`25.44 GB` free).

---

## Option Comparison Matrix

| Criterion | **Option 1: Docker Desktop + WSL 2 on `D:`** | **Option 2: Docker Engine CE Directly in WSL 2 Linux Distro Imported on `D:`** | **Option 3: External Linux / CI Docker Host (e.g., GitHub Actions / Render Build Only)** |
| :--- | :--- | :--- | :--- |
| **Classification** | **OFFICIALLY SUPPORTED** *(with `C:` profile caveats)* | **OFFICIALLY SUPPORTED** *(Docker Linux Engine + Microsoft WSL 2 `systemd`)* | **OFFICIALLY SUPPORTED** *(for CI/cloud builds)* |
| **Setup Complexity** | Medium — requires freeing `~2–3 GB` on `C:`, cleaning/completing aborted `D:\Docker\Program` install, UAC Admin install | Clean & lightweight once minimal Ubuntu rootfs is approved and imported via `wsl --import ... D:\Docker\wsl\ubuntu` | Low locally (`0` Windows installs), requires remote repo push (currently restricted until approved) or another Linux PC |
| **`C:` Drive Footprint** | `~0.1–0.4 GB` (`AppData\Docker`, `ProgramData`, `.docker`) **plus `>= 2–3 GB` OS margin required** | **Near-Zero (`~0–10 MB`)** — whole distro & `/var/lib/docker` VHDX reside cleanly inside `D:\Docker\wsl\ubuntu` | **`0 MB` on `C:`** |
| **`D:` Drive Footprint** | `~3.8 GB` (`Downloads` + `Program`) + `~3–6 GB` (`D:\Docker\wsl` images & test volumes) | **No `3.28 GB` Electron UI/ISO needed** — `~1.5–3.5 GB` total for Linux rootfs + Docker CE + both built images + `500 MB` test volumes | **`0 MB` on `D:`** |
| **Supports `docker build`, `docker compose`, `docker network`, `docker stats`?** | **YES** (from Windows PowerShell & WSL) | **YES** (from `wsl` shell, or Windows PowerShell via `wsl -e docker ...` / TCP/SSH context) | Remote/CI only — cannot inspect local workstation loopback directly |
| **Linux Distro Required?** | Uses Docker Desktop's built-in WSL distro (no Ubuntu install needed) | **Requires explicit approval to download & import a minimal WSL distro (`Ubuntu`) onto `D:`** | Not needed locally |
| **Licensing / Resource Overhead** | Docker Desktop Electron GUI + backend VM (~1.5–2.5 GB RAM idle) | Lightweight headless `dockerd` inside WSL 2 (~300–600 MB RAM idle; ideal on 8–16 GB laptop) | None locally |
| **Failure Recovery From Current State** | Must remove orphaned `D:\Docker\Program` from failed `4.100.1` run, free `>= 2–3 GB` on `C:`, run elevated UAC cleanly | Leaves `C:` untouched cleanly after removing aborted `D:\Docker\Program` (`+3.28 GB` recovered on `D:`!) | Skips local container verification until Phase 15.4 CI / Render |

---

## Engineering Assessment

- **If keeping Windows Docker Desktop (Option 1):** You **must** free at least **`2–3 GB` on `C:`** (currently `281 MiB` free) and re-run cleanly from an elevated Administrator PowerShell prompt (`--installation-dir=D:\Docker\Program --wsl-default-data-root=D:\Docker\wsl`).
- **If minimizing `C:` usage strictly (Option 2 — Safest for Constrained `C:`):** Removing the aborted `3.28 GB` unpacked folder from `D:\Docker\Program`, freeing `~1.95 GB` of safe `C:` caches (`Temp`, `npm-cache`, `Chrome Cache`, `pip`) purely for Windows OS health, and importing a clean WSL 2 Ubuntu distro directly onto **`D:\Docker\wsl\ubuntu`** (`wsl --import ... --version 2`) with `systemd=true` + official `docker-ce` (`https://docs.docker.com/engine/install/ubuntu/`) puts **100% of Docker binaries, images, containers, build cache, and test volumes onto `D:`**, saves `~3 GB` of Electron/ISO overhead, and uses `~0 MB` on `C:`. However, **this requires your explicit approval** because Requirement 10 forbids installing Ubuntu/WSL distros without approval.
