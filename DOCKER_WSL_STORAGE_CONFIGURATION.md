# DOCKER & WSL 2 STORAGE CONFIGURATION ON D: DRIVE

**Target `D:` Directory Structure:**
- `D:\Docker\Downloads` — Downloaded installer (`596.3 MB` present)
- `D:\Docker\Program` — Docker Desktop binaries (`--installation-dir=D:\Docker\Program`)
- `D:\Docker\wsl` — WSL 2 virtual disks (`ext4.vhdx` / `docker_data.vhdx`) holding images, containers & volumes
- `D:\Docker\tmp` — Ephemeral extraction & build/temp files (`$env:TEMP` / `$env:TMP`)

---

## 1. Environment Variable Redirection (`TEMP` / `TMP`)

| Strategy | Behavior Observed & Documented | Classification |
| :--- | :--- | :---: |
| **Session-Scoped `$env:TEMP` & `$env:TMP` -> `D:\Docker\tmp` (Inside Installer / CLI Shell)** | **Verified directly in today's installer log (`2026-11-28 10:02:33Z`):** Docker Desktop extracted `7zr.exe`, `DockerDesktop.d4w`, and `DockerDesktopVM.d4w` into `D:\Docker\tmp\DockerDesktopInstallers\...` and checked `D:` free space (`26,046 MiB` free) cleanly instead of `C:`. Zero persistent side effects. | **OFFICIALLY SUPPORTED** |
| **User-Level Permanent `TEMP`/`TMP` -> `D:\Docker\tmp`** | Works cleanly for interactive user apps as long as `D:` is an always-attached local NTFS volume; avoids `C:` temp growth for user installers/builds. Requires user approval before changing Windows environment settings. | **SUPPORTED WITH LIMITATIONS** |
| **System-Level (`HKLM`) Permanent `TEMP`/`TMP` -> `D:\Docker\tmp`** | Windows core services, boot tasks, and Windows Update installers expect `%SystemRoot%\Temp` on `C:`. Moving system-wide `TEMP` can break OS updates/services if `D:` initializes late or lacks `SYSTEM` ACLs. | **NOT RECOMMENDED** |

**Exact Session Redirection Commands (Temporary to Current Shell):**
```powershell
$env:TEMP = "D:\Docker\tmp"
$env:TMP  = "D:\Docker\tmp"
```

---

## 2. Docker Storage Configuration Map

### A. Docker Desktop With WSL 2 Backend (`https://docs.docker.com/desktop/install/windows/`)
1. **Application Binaries (`D:\Docker\Program`):** Pass `--installation-dir=D:\Docker\Program` (**OFFICIALLY SUPPORTED**). Note: changing this flag moves the app binaries only, **not** WSL container data!
2. **WSL 2 Virtual Disk — Images, Containers & Named Volumes (`D:\Docker\wsl`):** Pass `--backend=wsl-2 --wsl-default-data-root=D:\Docker\wsl` during install (**OFFICIALLY SUPPORTED**).
   - Post-install verification / adjustment: Docker Desktop -> **Settings -> Resources -> Advanced -> Disk image location** (`D:\Docker\wsl`).
   - Or relocate existing distros after setup using Microsoft WSL CLI (**OFFICIALLY SUPPORTED** — `https://learn.microsoft.com/en-us/windows/wsl/basic-commands`):
     ```powershell
     wsl --shutdown
     wsl --export docker-desktop D:\Docker\wsl\docker-desktop.tar
     wsl --export docker-desktop-data D:\Docker\wsl\docker-desktop-data.tar
     wsl --unregister docker-desktop
     wsl --unregister docker-desktop-data
     wsl --import docker-desktop D:\Docker\wsl\distro D:\Docker\wsl\docker-desktop.tar --version 2
     wsl --import docker-desktop-data D:\Docker\wsl\data D:\Docker\wsl\docker-desktop-data.tar --version 2
     ```
3. **Important Distinction — Windows Containers vs Linux Containers:**
   - `--windows-containers-default-data-root` applies only to Windows containers (`dockerd` Windows engine), **not** Linux containers under WSL 2. For Class 10 LMS (`node:22-bookworm-slim` & `python:3.13-slim`), only WSL 2 Linux containers (`--wsl-default-data-root=D:\Docker\wsl`) are used.

### B. Native Docker Engine CE Inside WSL 2 Distro Imported to `D:`
- When a Linux distribution (`Ubuntu`) is imported directly into `D:\Docker\wsl\ubuntu` via `wsl --import Ubuntu D:\Docker\wsl\ubuntu <rootfs.tar.gz> --version 2` (`https://learn.microsoft.com/en-us/windows/wsl/basic-commands`):
  - The entire Linux rootfs, `/var/lib/docker` (images, overlay2 layers, volumes, buildx cache), and `/tmp` reside inside **`D:\Docker\wsl\ubuntu\ext4.vhdx` on `D:`** (**OFFICIALLY SUPPORTED**).
  - Requires `systemd=true` in `/etc/wsl.conf` (`https://learn.microsoft.com/en-us/windows/wsl/systemd`) and Docker's official Ubuntu APT repository (`https://docs.docker.com/engine/install/ubuntu/`).
  - Optionally bind an explicit data-root or external VHDX, and reclaim sparse VHDX blocks when needed (`Optimize-VHD` or `diskpart compact vdisk`).
