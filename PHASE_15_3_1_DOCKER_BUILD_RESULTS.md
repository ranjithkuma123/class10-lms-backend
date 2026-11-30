# PHASE 15.3.1 — DOCKER DOWNLOAD, D: PLACEMENT & PRE-INSTALL STATUS

**Host Git State:** Branch `staging`, Commit `825681c76ecea20d1a142a564ec1a08db789f4af` (unchanged).  
**Environment Boundary:** Zero Render/Supabase/DNS/Git/production changes; zero WSL Ubuntu distros installed; zero large files placed on `C:`.

---

## 1. Executed Preparation Steps & Observed Telemetry

| Step / Check | Status | Observed Result |
| :--- | :---: | :--- |
| **1. Create `D:\Docker\*` directories** | **PASS** | Created `D:\Docker\Downloads`, `D:\Docker\Program`, `D:\Docker\wsl`, and `D:\Docker\tmp`. |
| **2. Pre-Download Disk Check** | **PASS (`D:`) / WARN (`C:`)** | Before download: `C:` **`0.63 GB` free** (`101.61 GB` used), `D:` **`29.22 GB` free** (`106.27 GB` used). |
| **3. Download Installer to `D:\Docker\Downloads`** | **PASS** | `curl.exe -fL` saved `D:\Docker\Downloads\Docker Desktop Installer.exe` (**`596.3 MB`**). After download: `C:` `0.60 GB` free, `D:` **`28.64 GB` free**. |
| **4. Prepare `D:`-Only Elevated Script** | **PASS** | Created `D:\Docker\tmp\install_docker_on_d.ps1` setting `$env:TEMP`/`$env:TMP` to `D:\Docker\tmp` and passing `--accept-license --backend=wsl-2 --installation-dir=D:\Docker\Program --wsl-default-data-root=D:\Docker\wsl` + adding `ranjithkumar\user1` to `docker-users`. |
| **5. Elevated UAC Installation (`-Verb RunAs`)** | **BLOCKED (Admin UAC Needed)** | `Start-Process powershell.exe -Verb RunAs` returned `InvalidOperationException: The request is not supported` — interactive Windows UAC prompts cannot display from this unelevated tool runner (`Administrator: False`). |
| **6. `docker version` / `docker info` / `docker compose version`** | **`NOT TESTED`** | Stopped before verification/container tests until Administrator installation completes. |

---

## 2. Exact Command for You to Run With Administrator UAC Approval

1. *(Recommended first)* Free **2–3 GB** on `C:` (currently `0.60 GB` free) so `%AppData%\Docker` metadata & Windows installer checks have margin.
2. Open **PowerShell as Administrator** (`Win + X` -> **Terminal (Admin)** / click **Yes** on Windows UAC) and run the pre-prepared script:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File "D:\Docker\tmp\install_docker_on_d.ps1"
   ```
3. If prompted for logoff/reboot, complete it, launch **`D:\Docker\Program\Docker Desktop.exe`**, wait for **Engine running**, then ask me to resume and verify `docker version`, `docker info`, `docker compose version`, image builds, and containerized `10/100/500 MB` tests.
