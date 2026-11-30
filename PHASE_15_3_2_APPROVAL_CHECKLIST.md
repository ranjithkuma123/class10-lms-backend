# PHASE 15.3.2 — USER APPROVAL CHECKLIST

**Nothing below has been executed.** Check/approve the items you want me to execute in the recovery phase:

| ID | Proposed Action | Target | Est. Space Impact | Admin Required? | Risk |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **A1** | Clear `npm-cache`, `Local\Temp`, `pip` cache, and Chrome `Cache`/`Code Cache` (close Chrome first) | `C:\Users\USER1\...` | **+2.21 GB free on `C:`** | No | Low |
| **A2** | Clear `C:\Windows\Temp` stale files | `C:\Windows\Temp` | **+0.02 GB free on `C:`** | Yes | Low |
| **A3** | Stop Gradle daemons (`.\gradlew.bat --stop`) & delete **unused** wrapper dists in `.gradle\wrapper\dists` (**KEEP `gradle-8.11.1-bin`**) | `C:\Users\USER1\.gradle\wrapper\dists` | **+1.44 GB free on `C:`** | No | Low |
| **A4** | Relocate `C:\Users\USER1\.gradle` (`caches` + `daemon` + `8.11.1-bin`) to `D:\GradleHome` via `robocopy` + verify + set `GRADLE_USER_HOME=D:\GradleHome`, then remove `C:` copy | `C:\Users\USER1\.gradle` -> `D:\GradleHome` | **+4.61 GB free on `C:`** (`-4.61 GB` on `D:`) | No | Medium-Low |
| **A5** | Set `npm config set cache D:\npm-cache` so future npm installs stay off `C:` | `D:\npm-cache` | Prevents future `C:` bloat | No | Low |
| **A6** | Remove superseded Docker Desktop installer & `D:\Docker\Program` binaries (keep `D:\Docker\wsl` & `ubuntu-noble...tar.gz`) | `D:\Docker\Program` & `Docker Desktop Installer.exe` | **+~1.8 GB free on `D:`** | No | Low |
| **A7** | Run `wsl --shutdown`, restart `WslService`, and test `wsl -d Ubuntu-Docker -- echo WSL_OK` | WSL 2 / `WslService` | Auto-creates `D:\Docker\wsl\swap.vhdx` (~1 GB sparse) | Yes (`Restart-Service WslService`) | Low |
| **A8** | Run Phase A6 read-only Docker verification (`docker version`, `info`, `compose`, `buildx`, `system df`, `ps -a`, `images`) | `Ubuntu-Docker` | None | No | None |

### Recommended Approval Bundle
- **Minimum safe recovery:** Approve **A1 + A3 + A7 + A8** (`~3.65 GB` free on `C:`, zero changes to `.gradle\caches` or `D:`).
- **Recommended full recovery (5–10 GB `C:` headroom):** Approve **A1 + A3 + A4 + A5 + A6 + A7 + A8** (`~8.2+ GB` free on `C:`, `~14.5 GB` free on `D:`).
