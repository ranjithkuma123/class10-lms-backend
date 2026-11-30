# DOCKER DESKTOP — D: DRIVE INSTALLATION & FAILURE INVESTIGATION

**Investigation Date:** 2026-11-28  
**Host System:** `Microsoft Windows 11 Pro` (`10.0.22621`, `64-bit`, Intel `i5-6300U`, `HypervisorPresent: True`, `WSL 3.0.5.0` / Kernel `6.18.58.1-1` Default Version `2`, `0` WSL distributions)  
**Scope:** Strictly read-only forensic investigation (zero files modified/deleted, zero installations, zero registry/env/symlink changes).

---

## 1. Forensic Findings From Installer Logs & Local Filesystem

Inspection of [Docker Desktop Installer.exe.log](file:///C:/Users/USER1/AppData/Local/Docker/log/host/Docker%20Desktop%20Installer.exe.log), [install-log.txt](file:///C:/Users/USER1/AppData/Local/Docker/install-log.txt), [install-log.6.txt](file:///C:/Users/USER1/AppData/Local/Docker/install-log.6.txt), and [install-cli-log.txt](file:///C:/Users/USER1/AppData/Local/Docker/install-cli-log.txt) explains **both** installer failures:

1. **Why `not enough disk space to install: need 3272 MiB, only 2701 MiB available` Occurred:**
   - Recorded in [Docker Desktop Installer.exe.log](file:///C:/Users/USER1/AppData/Local/Docker/log/host/Docker%20Desktop%20Installer.exe.log) during the earlier run (`2026-11-15` lines 219–233, and similarly `need 3385 MiB` on `2026-08-05`): when `$env:TEMP` / `$env:TMP` and/or `--installation-dir` default to `C:`, the bootstrapper performs two sequential checks:
     1) **Extraction check (`596 MiB`):** Extracts `7zr.exe`, `DockerDesktop.d4w`, and `DockerDesktopVM.d4w` into `%TEMP%\DockerDesktopInstallers\<id>`.
     2) **Package install check (`~3,272–3,385 MiB`):** Checks free space on the target installation drive (`C:` when `--installation-dir` is omitted or defaults to `C:\Program Files\Docker\Docker`). With `2,701 MiB` (`2.64 GB`) free on `C:`, it aborted with `InstallerExitCode=1`.
2. **What Happened Today (`2026-11-28` at `15:30–15:34 IST`) With `$env:TEMP = D:\Docker\tmp` & `--installation-dir=D:\Docker\Program`:**
   - Redirecting `$env:TEMP` and `$env:TMP` to `D:\Docker\tmp` **worked for extraction** (`log` lines 257–266):
     - Extracted `DockerDesktop.d4w` + `DockerDesktopVM.d4w` to `D:\Docker\tmp\DockerDesktopInstallers\1795860153405862500`.
     - `disk space check for d4w extraction: need 596 MiB, 26046 MiB free` -> **PASSED**.
     - `disk space check for install skipped: 25471 MiB free (above 5120 MiB threshold)` -> **PASSED**.
     - Unpacked **`3,279.1 MB`** of application binaries directly into `D:\Docker\Program` (`D:` free space dropped from `28.64 GB` to `25.44 GB`).
   - **Why `InstallerExitCode=1` Still Occurred:**
     - [install-log.txt](file:///C:/Users/USER1/AppData/Local/Docker/install-log.txt) (Docker Desktop `4.100.1`, line 15) stops at:  
       `[ProcessEnvironmentDetector][I] Not run as admin, relaunching with UAC prompt`
     - Simultaneously, `C:` drive free space fell to **`0.27 GB` (`281 MiB` free)**, and **no Docker entry exists in Windows `Uninstall` registry** — meaning the inner elevated stage failed/aborted after launching with UAC while `3,279.1 MB` of unpacked files remained inside `D:\Docker\Program` and `D:\Docker\wsl` remained at `0 MB`.

---

## 2. Official Behavior: `D:` Redirection vs `C:` Requirements

| Component / Stage | Can It Live on `D:`? | Official Mechanism | Classification |
| :--- | :---: | :--- | :---: |
| **Installer Executable (`Docker Desktop Installer.exe`)** | **Yes** (`596.3 MB`) | Download directly to `D:\Docker\Downloads` | **OFFICIALLY SUPPORTED** |
| **Installer Extraction Scratch (`.d4w` bundles, ~600–1,200 MB)** | **Yes** | Set process `$env:TEMP = "D:\Docker\tmp"` & `$env:TMP = "D:\Docker\tmp"` before running installer | **OFFICIALLY SUPPORTED** |
| **Application Binaries (`Docker Desktop.exe`, ISOs, ~3.28 GB)** | **Yes** | `--installation-dir=D:\Docker\Program` | **OFFICIALLY SUPPORTED** |
| **WSL 2 Virtual Disk (`docker_data.vhdx`: images, containers, volumes)** | **Yes** | `--backend=wsl-2 --wsl-default-data-root=D:\Docker\wsl` (or `wsl --import` / Settings -> Resources -> Disk image location) | **OFFICIALLY SUPPORTED** |
| **User Profile Settings, Logs & Runtime State (`C:\Users\<user>\AppData\Local\Docker`, `Roaming\Docker`, `.docker`)** | **No (Stays on `C:`)** | Hardcoded to Windows user profile (`%LOCALAPPDATA%`, `%APPDATA%`, `%USERPROFILE%`) — cannot be relocated cleanly via `--installation-dir` (`~20–300 MB` + growing logs) | **SUPPORTED WITH LIMITATIONS** |
| **System Service Metadata, Registry & Shortcuts (`C:\ProgramData\DockerDesktop`)** | **No (Stays on `C:`)** | Created by elevated Windows installer on `%SystemDrive%` | **SUPPORTED WITH LIMITATIONS** |
| **Permanent System-Wide `%TEMP%` Redirect (`HKLM`) to `D:`** | *Possible* | System services (Windows Update, drivers) expect `%SystemRoot%\Temp` on `C:` | **NOT RECOMMENDED** |

**Official References:**
- Docker Desktop Windows Install Docs: `https://docs.docker.com/desktop/install/windows/`
- Microsoft WSL Commands (`wsl --export` / `wsl --import`): `https://learn.microsoft.com/en-us/windows/wsl/basic-commands`
