# DOCKER DESKTOP — C: DRIVE SPACE REQUIREMENTS & CLEANUP ANALYSIS

**Observed Disk State (Read-Only Scan at Investigation Time):**
- **`C:` Drive:** `102.24 GB` total | `101.96 GB` used | **`0.27 GB` (`281 MiB`) free** *(Critically low — Windows stability risk)*
- **`D:` Drive:** `135.49 GB` total | `110.06 GB` used | **`25.44 GB` (`26,047 MiB`) free** *(Note: `3.28 GB` already occupied by unpacked `D:\Docker\Program` + `596.3 MB` in `D:\Docker\Downloads`)*

---

## 1. Minimum `C:` Space Breakdown (Even With `D:\Docker` Flags)

| Requirement Category | Space Needed on `C:` | Notes & Classification |
| :--- | :---: | :--- |
| **Default Docker Desktop on `C:` (without flags)** | **`~3.3–3.9 GB`** (`3,272–3,385 MiB` + `596 MiB` temp) | **OFFICIALLY SUPPORTED** default footprint when `--installation-dir` and `$env:TEMP` are not redirected. |
| **Docker Desktop on `D:` (`--installation-dir` + `--wsl-default-data-root` + `$env:TEMP=D:\Docker\tmp`)** | **`~0.1–0.4 GB` actual Docker writes + `>= 2.0–3.0 GB` OS safety margin** | Installer metadata (`C:\ProgramData\DockerDesktop`), `%LOCALAPPDATA%\Docker` (`19.7 MB` currently), `%APPDATA%\Docker`, `.docker`, Start Menu, Windows service/UAC overhead, and NTFS pagefile headroom. **Recommended minimum free `C:` space before retrying: `>= 3.0 GB`.** (**SUPPORTED WITH LIMITATIONS**) |
| **WSL 2 Native Docker Engine Inside Minimal Distro Imported to `D:\Docker\wsl`** | **`~0.01–0.05 GB`** (`~0 MB` distro storage on `C:`) | Distro `ext4.vhdx`, packages, images, and `/var/lib/docker` reside **100% on `D:`** (`>= 2–3 GB` `C:` free still advisable for overall Windows health). (**OFFICIALLY SUPPORTED**) |

---

## 2. Read-Only `C:` Disk Footprint & Non-Destructive Cleanup Candidates

**Zero files were deleted.** Measurements below were collected read-only via `os.scandir`:

### A. Verified Largest `C:\Users\USER1` Directories
| Path | Observed Size | Description & Safety Classification |
| :--- | :---: | :--- |
| `C:\Users\USER1\AppData` | `41,170.0 MB` (`~40.2 GB`) | User profile app data (`Temp`, caches, Chrome, VS Code, IDEs) |
| `C:\Users\USER1\.gradle` | **`6,172.0 MB` (`~6.03 GB`)** | Gradle dependency/wrapper cache *(Note: Class 10 LMS Android builds on `D:` also maintain `.gradle-home` / `.gradle-project-cache` under `D:\Downloads\Android apk file\`)* |
| `C:\Users\USER1\.gemini` | `5,677.1 MB` (`~5.54 GB`) | Antigravity IDE/conversation data & artifacts — **DO NOT DELETE** (`NOT RECOMMENDED`) |
| `C:\Users\USER1\.m2` | `734.4 MB` | Maven artifact cache |
| `C:\Users\USER1\.antigravity-ide` | `685.6 MB` | IDE runtime files — **DO NOT DELETE** |
| `C:\Users\USER1\.codex` / `.jdks` / `.copilot` | `518.6` / `289.7` / `152.2 MB` | CLI/JDK toolchains — **DO NOT DELETE** |

### B. Safe Temporary / Rebuildable Cache Cleanup Candidates (If User Approves Cleaning Later)
| Candidate Path | Observed Size | Safety & Impact | Classification |
| :--- | :---: | :--- | :---: |
| `C:\Users\USER1\AppData\Local\Temp` | **`686.4 MB`** | User temporary files (`%TEMP%`); standard Windows Disk Cleanup target (close active installers first) | **OFFICIALLY SUPPORTED** *(Windows Disk Cleanup / manual cleanup of stale temp files)* |
| `C:\Users\USER1\AppData\Local\npm-cache` | **`929.6 MB`** | Rebuildable npm package cache (`npm cache clean --force`); does **not** remove `node_modules` in workspace | **OFFICIALLY SUPPORTED** |
| `C:\Users\USER1\AppData\Local\Google\Chrome\User Data\Default\Cache` | **`231.2 MB`** | Rebuildable browser cache; clear via Chrome settings (`Clear browsing data -> Cached images`) | **OFFICIALLY SUPPORTED** |
| `C:\Users\USER1\AppData\Local\pip` | **`85.7 MB`** | Rebuildable pip download cache (`pip cache purge`); does **not** uninstall packages | **OFFICIALLY SUPPORTED** |
| `C:\Windows\Temp` | **`21.6 MB`** | System temp folder (requires Admin / Disk Cleanup) | **OFFICIALLY SUPPORTED** |
| **Subtotal Without Touching `.gradle` or `.m2`** | **`~1.95 GB`** | Raises `C:` free space from `0.27 GB` to **`~2.22 GB`** safely | — |
| `C:\Users\USER1\.gradle\caches` *(Optional if Android cache moved to `D:`)* | **`6,172.0 MB` (`~6.03 GB` whole `.gradle`)** | Re-downloaded automatically if ever needed, OR inspect via `GRADLE_USER_HOME` pointing to `D:` before clearing | **SUPPORTED WITH LIMITATIONS** *(verify no active project depends offline on `C:\Users\USER1\.gradle` first)* |
| Windows Disk Cleanup (`cleanmgr.exe` / Windows Update Cleanup) | *Not scanned elevated* | Can reclaim old Windows Update / Recycle Bin leftovers safely without touching user/LMS files | **OFFICIALLY SUPPORTED** |
