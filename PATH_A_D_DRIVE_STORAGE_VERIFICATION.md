# PATH A — D: DRIVE STORAGE & VHDX VERIFICATION REPORT

**Status:** **PASS** — Ubuntu Linux rootfs, Docker Engine binaries, `/var/lib/docker`, pulled `hello-world` image layer, and virtual disk reside strictly inside `D:\Docker\wsl\ubuntu\ext4.vhdx`. Zero WSL distros or Docker images reside on `C:`.

---

## 1. Storage Architecture Verification

| Verification Target | Expected | Observed Output | Status |
| :--- | :--- | :--- | :---: |
| **VHDX File Path** | Under `D:\Docker\wsl\ubuntu` | `D:\Docker\wsl\ubuntu\ext4.vhdx` | **PASS** |
| **VHDX Size After `hello-world` Pull** | Dynamic WSL2 VHDX on `D:` | **`2,220 MB` (`~2.17 GB`)** (initial import before Docker install: `1,228 MB`) | **PASS** |
| **Docker `DockerRootDir`** | Inside Ubuntu ext4 rootfs (`/var/lib/docker`), NOT `/mnt/d/...` | `RootDir=/var/lib/docker`, `Driver=overlayfs` | **PASS** |
| **Mount Backing `/var/lib/docker`** | Virtual disk `/dev/sdd` (`ext4.vhdx`) | `df -h / /var/lib/docker` -> `/dev/sdd 1007G 2.0G 954G 1% /var/lib/docker` | **PASS** |
| **WSL Download Cache** | `D:\Docker\Downloads` | `ubuntu-noble-wsl-amd64-24.04lts.rootfs.tar.gz` + `ubuntu-24.04-SHA256SUMS` stored on `D:` | **PASS** |
| **Docker Desktop Presence** | Not installed | `DockerDesktopInstalled=False` (`Uninstall` registry clear) | **PASS** |

---

## 2. `C:` and `D:` Free Space Before vs After Path A

| Drive | Total Size | Remaining Before Path A (Stage 1) | Remaining After Path A (Stage 7–8) | Delta & Explanation |
| :---: | :---: | :---: | :---: | :--- |
| **`C:`** | `102.24 GB` | `0.29 GB` | **`0.20 GB`** | `-0.09 GB` background Windows/tool log activity ONLY (`0` WSL distros or Docker images written to `C:`; note `0.20 GB` remains tight for Windows itself, left untouched per restriction 12). |
| **`D:`** | `135.49 GB` | `25.43 GB` | **`22.94 GB`** | **`-2.49 GB`** (Ubuntu rootfs tarball in `D:\Docker\Downloads` + `D:\Docker\wsl\ubuntu\ext4.vhdx` `2.17 GB` with Ubuntu 24.04 + Docker CE packages + `hello-world`). |
