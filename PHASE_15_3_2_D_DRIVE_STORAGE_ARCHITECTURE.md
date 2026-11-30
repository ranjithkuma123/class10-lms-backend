# PHASE 15.3.2 — D: DRIVE STORAGE ARCHITECTURE

**Mode:** Read-Only Architectural Audit & Target Layout  
**Observed `D:` Volume Status:** `135.49 GB` total | `118.15 GB` used | **`17.347 GB` (`17,763.7 MB`) free** | NTFS `Healthy` / `OK`

---

## 1. Current Observed `D:` Docker & Workspace Layout

```text
D:\
├── Docker\
│   ├── Downloads\
│   │   ├── Docker Desktop Installer.exe                     (596.30 MB)  [Unused Path-B installer]
│   │   ├── ubuntu-noble-wsl-amd64-24.04lts.rootfs.tar.gz    (340.21 MB)  [Base WSL rootfs archive]
│   │   └── ubuntu-24.04-SHA256SUMS                          (0.00 MB)
│   ├── Program\                                             (~1.2+ GB)   [Leftover Docker Desktop files, e.g. docker-desktop.iso 615.15 MB, frontend\Docker Desktop.exe 235.25 MB, com.docker.backend.exe 149.87 MB]
│   ├── tmp\
│   │   └── DockerDesktopInstallers\                         (0.00 MB)
│   └── wsl\
│       ├── ubuntu\
│       │   └── ext4.vhdx                                    (5,702.00 MB / 5.568 GiB) [Active Ubuntu-Docker VHDX]
│       └── swap.vhdx                                        (MISSING - configured in .wslconfig)
└── Downloads\
    └── Android apk file\
        ├── backend\                                         (LMS Node.js 22 backend + Dockerfile)
        ├── frenzine downly\frenzine downly\                 (Frenzine Python 3.13 worker + Dockerfile)
        ├── frontend\android\                                (Capacitor Android app, Gradle 8.11.1-bin)
        ├── .gradle-home\                                    (864.61 MB)
        ├── .gradle-home-build\                              (1,070.99 MB)
        ├── .gradle-project-cache\                           (12.07 MB)
        └── .gradle-poc-cache\                               (1.10 MB)
```

---

## 2. Target Storage Architecture (Zero Primary C: Usage)

| Component | Target Location | Mechanism |
| :--- | :--- | :--- |
| **Ubuntu-Docker VHDX** | `D:\Docker\wsl\ubuntu\ext4.vhdx` | `HKCU\...\Lxss` `BasePath = D:\Docker\wsl\ubuntu` (already configured) |
| **WSL2 Swap VHDX** | `D:\Docker\wsl\swap.vhdx` | `C:\Users\USER1\.wslconfig` `swapFile=D:\\Docker\\wsl\\swap.vhdx` (already configured; auto-created on VM boot) |
| **Docker Images, Containers, Volumes, Build Cache** | `/var/lib/docker` inside `ext4.vhdx` -> physically on `D:\Docker\wsl\ubuntu\ext4.vhdx` | Native Docker Engine CE inside `Ubuntu-Docker` (`data-root` on `ext4.vhdx`) |
| **Docker Build Temp / Staging** | Inside `ext4.vhdx` (`D:`) | Docker Engine daemon runs inside WSL2 Linux |
| **Android Gradle Home (if Tier 3 approved)** | `D:\GradleHome` | `GRADLE_USER_HOME=D:\GradleHome` |
| **npm Cache (if Tier 1/relocation approved)** | `D:\npm-cache` | `npm config set cache D:\npm-cache` |

---

## 3. `D:` Capacity Budget for Phase 15.3.1 Docker Testing

- **Current `D:` Free Space:** `17.347 GB`
- **If Tier 3 (`GRADLE_USER_HOME` `4.24 GB`) moves to `D:`:** `~13.10 GB` remaining on `D:`
- **Expected `ext4.vhdx` growth during Phase 15.3.1:**
  - `swap.vhdx`: up to `1.00 GB`
  - LMS Backend image (`node:22.14.0-bookworm-slim` + `ffmpeg` + prod `node_modules`) + Frenzine image (`python:3.13-slim` + `ffmpeg` + `requirements.txt`) + build cache + 10/100/500 MB MP4 test fixtures: **`~2.5–4.0 GB`**
- **Optional `D:` Space Recovery (Requires Approval):**
  - Unused `D:\Docker\Program` (~1.2+ GB) and `D:\Docker\Downloads\Docker Desktop Installer.exe` (`596.30 MB`) from the superseded Docker Desktop attempt can be removed (after confirming Docker Desktop is permanently replaced by Path A `Ubuntu-Docker` + Docker CE) to recover **`~1.8 GB`** on `D:`.
