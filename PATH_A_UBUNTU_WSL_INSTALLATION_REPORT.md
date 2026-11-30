# PATH A — UBUNTU 24.04 LTS WSL 2 INSTALLATION REPORT

**Status:** **PASS** — Dedicated `Ubuntu-Docker` distribution running Ubuntu 24.04 LTS on WSL 2 (`systemd=true`, user `lmsdev`), imported cleanly to `D:\Docker\wsl\ubuntu\ext4.vhdx` without Microsoft Store or `C:` distro storage.

---

## 1. Pre-Installation System State (Stage 1)

| Check | Command | Observed Output |
| :--- | :--- | :--- |
| **WSL Status & Version** | `wsl --status`; `wsl --version` | `Default Version: 2`, `WSL version: 3.0.5.0`, `Kernel version: 6.18.58.1-1`, `WSLg: 1.0.79` |
| **Existing Distros** | `wsl --list --verbose` | Zero installed distributions |
| **CPU & Hypervisor** | `[Environment]::GetEnvironmentVariable("PROCESSOR_ARCHITECTURE")`; `Win32_ComputerSystem` | `AMD64`; `HypervisorPresent: True` |
| **Target Folder Pre-Check** | `Test-Path 'D:\Docker\wsl\ubuntu'` | `False` (`D:\Docker\wsl` empty prior to import) |
| **Drive Space Before** | `Get-Volume -DriveLetter C,D` | `C:` `102.24 GB` total / **`0.29 GB` free** · `D:` `135.49 GB` total / **`25.43 GB` free** |

---

## 2. Official Ubuntu 24.04 Rootfs Download & Integrity Verification (Stage 2)

- **Official Source URL:** `https://cloud-images.ubuntu.com/wsl/releases/24.04/current/ubuntu-noble-wsl-amd64-24.04lts.rootfs.tar.gz`
- **Checksum Manifest:** `https://cloud-images.ubuntu.com/wsl/releases/24.04/current/SHA256SUMS` saved to `D:\Docker\Downloads\ubuntu-24.04-SHA256SUMS`
- **Downloaded File:** `D:\Docker\Downloads\ubuntu-noble-wsl-amd64-24.04lts.rootfs.tar.gz`
- **SHA-256 Match:**
  - Expected: `2a790896740b14d637dbdc583cce1ba081ac53b9e9cdb46dc09a2f73abbd9934`
  - Actual (`Get-FileHash -Algorithm SHA256`): `2a790896740b14d637dbdc583cce1ba081ac53b9e9cdb46dc09a2f73abbd9934` -> **VERIFIED**

---

## 3. WSL 2 Import & Linux Configuration (Stages 3–4)

| Step | Command / Config | Observed Result |
| :--- | :--- | :--- |
| **WSL Import** | `wsl --import Ubuntu-Docker D:\Docker\wsl\ubuntu D:\Docker\Downloads\ubuntu-noble-wsl-amd64-24.04lts.rootfs.tar.gz --version 2` | `The operation completed successfully.` |
| **OS Release** | `cat /etc/os-release` | `PRETTY_NAME="Ubuntu 24.04 LTS"`, `VERSION_ID="24.04"` |
| **Default Non-Root User** | `useradd -m -s /bin/bash -G sudo lmsdev` | `uid=1001(lmsdev) gid=1002(lmsdev) groups=1002(lmsdev),27(sudo)` |
| **WSL Config (`/etc/wsl.conf`)** | `[boot]` `systemd=true` + `[user]` `default=lmsdev` | Applied cleanly; after `wsl --terminate Ubuntu-Docker`, `whoami` -> `lmsdev`, `cat /proc/1/comm` -> `systemd` |
| **Systemd State** | `systemctl status --no-pager` | `State: running`, `Units: 375 loaded`, `Failed: 0 units` |
| **Final WSL List** | `wsl --list --verbose` | `* Ubuntu-Docker Running 2` |
