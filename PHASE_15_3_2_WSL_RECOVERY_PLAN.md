# PHASE 15.3.2 — WSL 2 RECOVERY & C: SPACE OPTIMIZATION PLAN

**Status:** **PLAN ONLY — NOT EXECUTED**  
All modifying steps below require explicit user approval via [PHASE_15_3_2_APPROVAL_CHECKLIST.md](file:///D:/Downloads/Android%20apk%20file/PHASE_15_3_2_APPROVAL_CHECKLIST.md).

---

## Step 1 — Pre-Recovery Baseline Snapshot (Read-Only)
- **Command:**
  ```powershell
  Get-Volume C,D | Select-Object DriveLetter,@{N='FreeGB';E={[math]::Round($_.SizeRemaining/1GB,3)}}
  wsl --list --verbose
  ```
- **Purpose:** Confirm exact free space on `C:` and `D:` and confirm `Ubuntu-Docker` state before any change.
- **Modifying:** No (Read-Only) | **Admin Required:** No | **Risk:** None
- **Expected Result:** `C:` ~0.123 GB free, `D:` ~17.347 GB free, `Ubuntu-Docker Stopped 2`.
- **Rollback:** N/A (read-only).

---

## Step 2 — Tier 1 Safe Cache Cleanup on `C:` (~2.21 GB Reclaimed)
- **Commands (run after closing Chrome for browser cache):**
  ```powershell
  npm cache clean --force
  pip cache purge
  Get-ChildItem "$env:LOCALAPPDATA\Temp" -Force | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item "$env:LOCALAPPDATA\Google\Chrome\User Data\Default\Cache\*" -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item "$env:LOCALAPPDATA\Google\Chrome\User Data\Default\Code Cache\*" -Recurse -Force -ErrorAction SilentlyContinue
  ```
- **Purpose:** Reclaim `~929.56 MB` (`npm-cache`), `~85.75 MB` (`pip`), up to `~795.33 MB` (`Local\Temp`), and `~428.77 MB` (Chrome caches) without touching user profiles, `.gradle`, or project files.
- **Modifying:** Yes | **Admin Required:** No (for user-profile paths; `C:\Windows\Temp` `23.22 MB` is optional with Admin) | **Risk:** Low (locked in-use temp files are safely skipped)
- **Expected Result:** `C:` free space increases from `0.12 GB` to `~2.1–2.3 GB`.
- **Rollback:** Caches auto-regenerate on demand if needed; configure `npm config set cache D:\npm-cache` so npm does not refill `C:`.

---

## Step 3 — Tier 2 Selective Unused Gradle Wrapper Cleanup (~1.44 GB Reclaimed)
- **Pre-check (Read-Only):** Confirm `frontend\android\gradle\wrapper\gradle-wrapper.properties` still specifies `gradle-8.11.1-bin.zip`, and stop Gradle daemons:
  ```powershell
  Set-Location "D:\Downloads\Android apk file\frontend\android"
  .\gradlew.bat --stop
  ```
- **Commands (Remove ONLY unused wrapper distributions; KEEP `gradle-8.11.1-bin`):**
  ```powershell
  $dists = "$env:USERPROFILE\.gradle\wrapper\dists"
  Get-ChildItem $dists -Directory | Where-Object { $_.Name -ne 'gradle-8.11.1-bin' } | Remove-Item -Recurse -Force
  ```
- **Purpose:** Reclaim `1,476.62 MB` (`~1.44 GB`) while preserving `gradle-8.11.1-bin` (`144.46 MB`).
- **Modifying:** Yes | **Admin Required:** No | **Risk:** Low (only unused Gradle versions removed)
- **Expected Result:** `C:` free space increases to `~3.5–3.7 GB`.
- **Rollback:** Gradle wrapper automatically re-downloads any other version if a different project needs it.

---

## Step 4 — Tier 3 Optional `GRADLE_USER_HOME` Relocation to `D:` (~4.24 GB Reclaimed from `C:`)
- **Prerequisite Check:** Ensure `D:` has sufficient headroom (currently `17.35 GB` free; moving `4.24 GB` leaves `~13.1 GB` free on `D:` — see `PHASE_15_3_2_D_DRIVE_STORAGE_ARCHITECTURE.md` for reclaiming `~1.7 GB` of unused Docker Desktop installer leftovers on `D:` first if desired).
- **Commands (Copy-Verify-Switch-Delete pattern — never delete `C:` copy before verifying `D:` copy):**
  ```powershell
  robocopy "$env:USERPROFILE\.gradle" "D:\GradleHome" /E /COPY:DAT /R:1 /W:1
  [Environment]::SetEnvironmentVariable("GRADLE_USER_HOME", "D:\GradleHome", "User")
  ```
- **Verification before deleting `C:\Users\USER1\.gradle`:** Run a read-only/offline Gradle check (`.\gradlew.bat --version` / `--offline` task) confirming `GRADLE_USER_HOME` resolves to `D:\GradleHome`. Only after confirmation, remove `C:\Users\USER1\.gradle`.
- **Modifying:** Yes | **Admin Required:** No | **Risk:** Medium-Low (safe because `robocopy` keeps source until verified)
- **Expected Result:** `C:` free space increases to `~7.7–7.9 GB`.
- **Rollback:** Remove `GRADLE_USER_HOME` user env var or copy `D:\GradleHome` back to `C:\Users\USER1\.gradle`.

---

## Step 5 — Controlled WSL Shutdown & Restart
- **Commands:**
  ```powershell
  wsl --shutdown
  Restart-Service WslService
  wsl -d Ubuntu-Docker -- echo WSL_OK
  ```
- **Purpose:** Clear any wedged `WslService` / `vmcompute` instance state after `C:` space is recovered, then test clean boot of `Ubuntu-Docker`.
- **Modifying:** Yes (service restart + VM boot) | **Admin Required:** Yes (`Restart-Service WslService`; `wsl --shutdown` and `wsl -d` do not require Admin) | **Risk:** Low
- **Expected Result:** `WSL_OK` printed; `wsl --list --verbose` shows `Ubuntu-Docker Running 2`; `D:\Docker\wsl\swap.vhdx` created on demand (`~1 GB` sparse).
- **Rollback:** `wsl --shutdown` stops the VM cleanly.

---

## Step 6 — Post-Recovery Docker Daemon & Container Readiness Check
- **Commands (inside `Ubuntu-Docker` once `WSL_OK` succeeds):**
  ```bash
  sudo systemctl status docker --no-pager
  docker version
  docker info
  docker compose version
  docker buildx version
  docker system df
  ```
- **Modifying:** No (Read-Only inspection inside `Ubuntu-Docker`) | **Admin Required:** No | **Risk:** None
- **Expected Result:** Docker Engine CE active (`Docker Root Dir: /var/lib/docker` inside `D:\Docker\wsl\ubuntu\ext4.vhdx`), ready for Phase 15.3.1 image builds and streaming tests.
