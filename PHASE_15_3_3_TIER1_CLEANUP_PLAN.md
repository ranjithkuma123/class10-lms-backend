# PHASE 15.3.3 — TIER 1 C: DRIVE CACHE RECOVERY (DRY-RUN CLEANUP PLAN)

**Status:** **PREPARATION ONLY — NOT EXECUTED (AWAITING EXPLICIT USER APPROVAL)**  
**Inspection Timestamp:** `2026-11-29 16:12:49 +05:30` (revalidated fresh; zero files modified or deleted)

---

## 1. Before-and-After Storage Measurements

| Metric | Phase 15.3.2 Baseline | **Phase 15.3.3 Revalidated (Before)** | After Tier 1 Cleanup |
| :--- | ---: | ---: | :--- |
| **`C:` Total Capacity** | `102.24 GB` | **`102.238 GB`** (`109,777,514,496 B`) | `PENDING EXECUTION` |
| **`C:` Used Space** | `102.12 GB` | **`102.101 GB`** (`109,629,767,680 B`) | `PENDING EXECUTION` |
| **`C:` Free Space** | `0.123 GB` (`125.60 MB`) | **`0.138 GB` (`140.90 MB` / `147,746,816 B`)** | Est. **`~1.98 GB`** (Option A) to **`~3.60 GB`** (Option B) |
| **`D:` Free Space** | `17.347 GB` (`17,763.7 MB`) | **`17.347 GB` (`17,763.62 MB` / `18,626,506,752 B`)** | Unchanged (Tier 1 touches `C:` only) |

---

## 2. Revalidation vs `PHASE_15_3_2_C_DRIVE_STORAGE_FORENSIC_REPORT.md`

### Active Processes Observed (`2026-11-29 16:12:49 +05:30`)
- **`chrome.exe`:** **22 processes RUNNING** (root PID `10576`, GPU/network/storage utilities, renderers). `LOCK` files exist in 15 Chrome profile folders, with active writes in `Default`, `Profile 6`, `Profile 8`, and `Profile 15`.
- **`msedge.exe` / `msedgewebview2.exe`:** Running (7 Edge + 6 WebView2 processes).
- **`wslservice.exe`:** Running (PID `4676`, `13.4 MB`), `vmmem` not running (`Ubuntu-Docker` Stopped).
- **`java.exe`:** 3 processes (`PID 10556`, `13576`, `11580`), all confirmed to be Antigravity IDE's `redhat.java` language server — **NOT** Android Studio or Gradle daemons.
- **Android Studio / Gradle / npm / Node / Python / Docker:** **NOT running** (`0` processes).

### Delta Comparison vs Phase 15.3.2
| Candidate | 15.3.2 Observed | **15.3.3 Revalidated** | Delta & Critical New Findings |
| :--- | ---: | ---: | :--- |
| `%LOCALAPPDATA%\npm-cache` | `929.56 MB` | **`929.56 MB`** (`24,123` files) | `0.00 MB`. **New Finding:** `C:\Users\USER1\.npmrc` already sets `cache=D:\.npm-cache` (`2,270.99 MB`, updated `2026-11-29 12:38`). `%LOCALAPPDATA%\npm-cache` is orphaned since `2026-11-15`. |
| `%LOCALAPPDATA%\Temp` | `795.33 MB` | **`800.18 MB`** (`12,062` files) | `+4.85 MB` (live OS/IDE temp logs). `361.61 MB` sits in 62 top-level items touched `<= 24h`. |
| `%LOCALAPPDATA%\pip\Cache` | `85.75 MB` (`pip`) | **`85.75 MB`** (`152` files) | `0.00 MB`. Confirmed `pip\Cache` (on disk `pip\cache`) accounts for 100% of `%LOCALAPPDATA%\pip`. |
| Chrome `Cache` + `Code Cache` (`Default` only) | `428.77 MB` | **`428.99 MB`** (`5,042` files) | `+0.22 MB` (`Default\Cache`: `240.52 MB`; `Default\Code Cache`: `188.47 MB`). |
| Chrome `Cache` + `Code Cache` (**All 15 Profiles**) | *Not enumerated* | **`2,091.08 MB`** (`22,393` files) | **Major New Finding (+1,662.08 MB):** Chrome has 14 additional profile folders (`Profile 1, 4, 6, 7, 8, 11–18`, `Guest Profile`, `System Profile`) whose `Cache` + `Code Cache` hold **`1,662.08 MB`**. |

---

## 3. Tier 1 Candidate Inspection Details

### Candidate A — Legacy npm Cache (`C:\Users\USER1\AppData\Local\npm-cache`)
- **Exact Path:** `C:\Users\USER1\AppData\Local\npm-cache`
- **Current Size / Counts:** `974,711,898 B` (**`929.56 MB`** / `0.9078 GB`), `24,123` files across `7,637` directories:
  - `_cacache`: `619.86 MB` (`3,529` files, mtime `2026-11-10`)
  - `_npx`: `309.69 MB` (`20,582` files, mtime `2026-11-14`)
  - `_logs`: `0.01 MB` (`11` files, mtime `2026-11-15`)
  - `_update-notifier-last-checked`: `< 0.01 MB` (`1` file, mtime `2026-11-13`)
- **Last Modified Dates:** Oldest `2026-11-07 19:27:05`, Newest `2026-11-15 20:18:18` (**100% of files > 7 days old**).
- **Actively Used / Locked:** **No.** `0` `npm`/`node` processes running; active npm cache is already redirected to `D:\.npm-cache` in `C:\Users\USER1\.npmrc`.
- **Important Technical Caveat:** Running plain `npm cache clean --force` would clean the active `D:\.npm-cache` instead of `C:` and reclaim `0 MB`! Application-supported cleanup of the `C:` path must explicitly pass `--cache "$env:LOCALAPPDATA\npm-cache"` (which clears `_cacache`), paired with scoped removal of the orphaned `_npx`, `_logs`, and `_update-notifier-last-checked` inside `%LOCALAPPDATA%\npm-cache`.
- **Estimated Recoverable Space:** **`929.56 MB` (`~0.91 GB`)**.
- **Risks / Limitations:** Minimal; `_npx` cached npx tool downloads will re-download into `D:\.npm-cache` only if later needed by `npx`.

### Candidate B — Windows User Temporary Files (`C:\Users\USER1\AppData\Local\Temp`)
- **Exact Path:** `C:\Users\USER1\AppData\Local\Temp`
- **Current Size / Counts:** `839,051,551 B` (**`800.18 MB`** / `0.7814 GB`), `12,062` files across `160` directories.
- **Last Modified Dates:** Oldest `2026-11-21 07:12:45`, Newest `2026-11-29 16:14:59`:
  - Modified `<= 1h`: `13` files (`2.81 MB`)
  - Modified `<= 24h`: `753` files (`122.01 MB`) — concentrated in `62` top-level entries totaling **`361.61 MB`**
  - Modified `1–7 days`: `11,306` files (`678.03 MB`)
  - Modified `> 7 days`: `3` files (`0.14 MB`)
- **Notable Largest Entries:**
  - `antigravity-stable-user-x64` (`190.41 MB`, 2 files: `AntigravitySetup-stable-8dc5315afe097a21a6cb38dda76edc0835dfabfa.exe` from `2026-11-24`, `.flag` from `2026-11-29 09:03:11`) — **SKIP** by default (`<= 24h` updater flag).
  - `node-compile-cache` (`48.25 MB`, `8,431` files, newest `2026-11-29 12:33:09`) — **SKIP** (`<= 24h`).
  - `Setup Log 2026-11-*.txt`: `26` Inno Setup logs totaling `421.80 MB` (`2026-11-24` to `2026-11-29`); `Setup Log 2026-11-29 #001.txt` verified `Installation process succeeded` / `Log closed`. The 5 logs from `<= 24h` (`~102.00 MB`) will be **SKIPPED** by the 24h safety rule, while the 21 older logs (`~319.80 MB`) are eligible.
  - `aimos-e2e-fjD4gR` (`26.38 MB`, `973` files, mtime `2026-11-24 02:21:08`) — stale E2E temp dir, eligible.
- **Lock Check:** `0` hard sharing-violation locks detected across non-`node-compile-cache` entries at check time; however, any locked file encountered during cleanup is skipped cleanly.
- **Proposed Cleanup Method:** Top-level age-filtered cleanup removing ONLY `Temp` entries whose newest content `LastWriteTime` is strictly **older than 24 hours**, with `-ErrorAction SilentlyContinue` for locked files (never touching `antigravity-stable-user-x64`, `node-compile-cache`, or `<= 24h` logs).
- **Estimated Recoverable Space:** **`438.57 MB` (`~0.43 GB`)** conservative (`361.61 MB` skipped for active/recent protection). *(Optional future review: `AntigravitySetup-...exe` `190.41 MB` + closed `2026-11-28/29` Inno `Setup Log` files `~102 MB` if approved explicitly while IDE is idle.)*
- **Risks / Limitations:** Low risk when excluding `<= 24h` entries; deleted temp logs and old installer logs are permanently gone.

### Candidate C — pip HTTP Cache (`C:\Users\USER1\AppData\Local\pip\Cache`)
- **Exact Path:** `C:\Users\USER1\AppData\Local\pip\Cache` (stored as `C:\Users\USER1\AppData\Local\pip\cache` on case-insensitive NTFS)
- **Current Size / Counts:** `89,913,332 B` (**`85.75 MB`** / `0.0837 GB`), `152` files across `335` directories (`http-v2`: `84.39 MB`, `http`: `1.36 MB`, `selfcheck`: `< 0.01 MB`).
- **Last Modified Dates:** Oldest `2026-11-10 08:45:48`, Newest `2026-11-28 13:52:28` (`0` files `<= 24h`; `76` files `1–7d`; `76` files `> 7d`).
- **Actively Used / Locked:** **No** (`0` Python processes running; `0` locked files verified across all 152 files).
- **Proposed Cleanup Method:** Application-supported **`python -m pip cache purge`** (and verify whether legacy `http`/`selfcheck` remain afterward; if `pip cache purge` leaves `http`/`http-v2` depending on pip behavior, clear remaining cache subdirs cleanly).
- **Estimated Recoverable Space:** **`85.75 MB` (`~0.084 GB`)**.
- **Risks / Limitations:** Minimal; pip simply re-downloads HTTP metadata/wheels on future `pip install`.

### Candidate D — Chrome `Cache` and `Code Cache` Directories
- **Exact Paths & Breakdown (15 Profile Folders Discovered):**

| Profile Directory | `Cache` (MB) | `Code Cache` (MB) | Combined (MB) | Profile `LOCK` / Activity |
| :--- | ---: | ---: | ---: | :--- |
| `Default` | `240.52` | `188.47` | **`428.99`** | `LOCK` exists, active `2026-11-29 16:12` |
| `Profile 8` | `75.39` | `239.80` | **`315.19`** | `LOCK` exists, active `2026-11-29 15:46` |
| `Profile 1` | `235.66` | `115.10` | **`350.76`** | `LOCK` exists, stale `2026-01-22` |
| `Profile 11` | `83.92` | `35.67` | **`119.59`** | `LOCK` exists, stale `2026-11-27` |
| `Profile 4` | `45.15` | `70.72` | **`115.87`** | `LOCK` exists, stale `2026-11-27` |
| `Profile 15` | `28.44` | `81.33` | **`109.77`** | `LOCK` exists, active `2026-11-29 16:01` |
| `Profile 16` | `107.06` | `0.38` | **`107.44`** | `LOCK` exists, stale `2026-11-27` |
| `Profile 6` | `35.19` | `71.13` | **`106.32`** | `LOCK` exists, active `2026-11-29 16:00` |
| `Profile 18` | `69.74` | `33.05` | **`102.79`** | `LOCK` exists, stale `2026-11-20` |
| `Profile 17` | `30.76` | `64.74` | **`95.50`** | `LOCK` exists, active `2026-11-29 08:48` |
| `Profile 14` | `21.31` | `70.67` | **`91.98`** | `LOCK` exists, stale `2026-11-27` |
| `Profile 7` | `17.69` | `72.15` | **`89.84`** | `LOCK` exists, stale `2026-11-27` |
| `Profile 12` | `15.60` | `16.09` | **`31.69`** | `LOCK` exists, stale `2026-07-10` |
| `Profile 13` | `24.02` | `0.80` | **`24.82`** | `LOCK` exists, stale `2026-07-10` |
| `Guest Profile` | `0.53` | `0.00` | **`0.53`** | `LOCK` exists, stale `2025-01-23` |
| `System Profile` | `0.00` | `0.00` | **`0.00`** | No `LOCK`, stale `2024-12-29` |
| **ALL PROFILES TOTAL** | **`1,030.99`** | **`1,060.08`** | **`2,091.08`** | **`22,393` files** (oldest `2024-12-29`, newest `2026-11-29 16:17`) |

*(Note: `GPUCache` / `DawnGraphiteCache` / `DawnWebGPUCache` = `134.56 MB` extra across profiles, excluded from Tier 1 `Cache` & `Code Cache` scope.)*

- **Actively Used / Locked:** **YES — 22 `chrome.exe` processes are currently running.** Deleting Chrome caches while Chrome is open risks cache index corruption or failing on locked handles.
- **Proposed Cleanup Method:**
  1. **Preferred User UI Method (per profile):** Close unneeded tabs or use `chrome://settings/clearBrowserData` -> check **ONLY `Cached images and files`** (uncheck Cookies, History, Passwords).
  2. **Automated Scoped Method (ONLY after user closes Chrome & `Get-Process chrome` = 0):** Clear contents **strictly inside** `Cache` and `Code Cache` subfolders (either `Default` only [`T1-D1`: **`428.99 MB`**] OR all discovered profile `Cache` & `Code Cache` folders [`T1-D2`: **`2,091.08 MB`**]), leaving all profile root files (`Cookies`, `History`, `Bookmarks`, `Login Data`, `Preferences`, `Sessions`, `Web Data`, `IndexedDB`, `Local Storage`) completely untouched.
- **Estimated Recoverable Space:** **`428.99 MB`** (`Default` only) or **`2,091.08 MB`** (`2.04 GB`, all Chrome profiles' `Cache` + `Code Cache`).
- **Risks / Limitations:** Temporary slower page load / JS recompilation on first revisit; requires closing Chrome first if automated across profiles.

---

## 4. Strict Exclusions Verified

None of the following will be touched in Phase 15.3.3:
- Chrome `Cookies`, `History`, `Login Data`, `Passwords`, `Bookmarks`, `Sessions`, `Preferences`, `Local Storage`, `IndexedDB`, or entire `User Data` folder.
- `C:\Users\USER1\AppData\Local\Android` (`10,809.96 MB`) and all Android project files.
- All Gradle caches and wrapper distributions (`C:\Users\USER1\.gradle`, `6,235.92 MB`, including `gradle-8.11.1-bin`, plus `D:\Downloads\Android apk file\.gradle*`).
- Maven repository (`C:\Users\USER1\.m2`, `734.43 MB`).
- Gemini data (`C:\Users\USER1\.gemini`, `5,954.07 MB`).
- Docker / WSL VHDX files (`D:\Docker\wsl\ubuntu\ext4.vhdx`, `.wslconfig`, `WslService`).
- Project source files, databases, `.env` files, or secrets.

---

## 5. Proposed Cleanup Commands (NOT EXECUTED)

> [!CAUTION]
> None of the commands below have been run. Execution requires explicit approval per checklist item in Section 7.

### T1-A: Legacy `C:` npm Cache (`~929.56 MB`)
```powershell
# Verify no node/npm process is running
if (Get-Process -Name node,npm -ErrorAction SilentlyContinue) { throw "Stop node/npm first" }
# Application-supported clean targeting ONLY legacy C: cache (NOT D:\.npm-cache from .npmrc)
npm cache clean --force --cache "$env:LOCALAPPDATA\npm-cache"
# Remove remaining orphaned _npx / _logs / notifier metadata inside %LOCALAPPDATA%\npm-cache
foreach ($sub in '_cacache','_npx','_logs','_update-notifier-last-checked') {
    $target = Join-Path "$env:LOCALAPPDATA\npm-cache" $sub
    if (Test-Path $target) { Remove-Item $target -Recurse -Force }
}
```

### T1-B: Conservative Age-Filtered `%LOCALAPPDATA%\Temp` (`~438.57 MB`)
```powershell
$cutoff = (Get-Date).AddHours(-24)
Get-ChildItem "$env:LOCALAPPDATA\Temp" -Force | ForEach-Object {
    if ($_.Name -eq 'antigravity-stable-user-x64') { return }
    $latest = $_.LastWriteTime
    if ($_.PSIsContainer) {
        $maxChild = (Get-ChildItem $_.FullName -Recurse -Force -ErrorAction SilentlyContinue |
            Measure-Object -Property LastWriteTime -Maximum).Maximum
        if ($maxChild -and $maxChild -gt $latest) { $latest = $maxChild }
    }
    if ($latest -lt $cutoff) {
        Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue
    }
}
```

### T1-C: `pip\Cache` (`~85.75 MB`)
```powershell
if (Get-Process -Name python,pip -ErrorAction SilentlyContinue) {
    Write-Warning "Python process running; verify it is not using pip before purging."
}
python -m pip cache purge
```

### T1-D1 / T1-D2: Chrome `Cache` & `Code Cache` (REQUIRES CLOSING CHROME FIRST)
```powershell
if (Get-Process -Name chrome -ErrorAction SilentlyContinue) {
    throw "Close all Chrome windows before clearing Cache and Code Cache."
}
# Option T1-D1 (Default profile only: ~428.99 MB):
# $profiles = @('Default')
# Option T1-D2 (All Chrome profiles Cache + Code Cache: ~2,091.08 MB):
$profiles = Get-ChildItem "$env:LOCALAPPDATA\Google\Chrome\User Data" -Directory |
    Where-Object { $_.Name -match '^(Default|Profile \d+|Guest Profile|System Profile)$' } |
    Select-Object -ExpandProperty Name

foreach ($prof in $profiles) {
    foreach ($cacheDir in 'Cache','Code Cache') {
        $p = Join-Path "$env:LOCALAPPDATA\Google\Chrome\User Data\$prof" $cacheDir
        if (Test-Path $p) {
            Get-ChildItem $p -Force -ErrorAction SilentlyContinue |
                Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}
```

---

## 6. Estimated Recoverable Space Summary & Rollback Limitations

| Bundle | Included Items | Est. Space Recovered | Estimated New `C:` Free Space |
| :--- | :--- | ---: | ---: |
| **Minimum (No Chrome close)** | `T1-A` (`npm-cache`) + `T1-B` (`Temp >24h`) + `T1-C` (`pip\Cache`) | **`~1,453.88 MB` (`~1.42 GB`)** | **`~1.56 GB`** |
| **Option A (`Default` Chrome)** | `T1-A` + `T1-B` + `T1-C` + `T1-D1` (`Default` Cache & Code Cache) | **`~1,882.87 MB` (`~1.84 GB`)** | **`~1.98 GB`** |
| **Option B (All Chrome Profiles)** | `T1-A` + `T1-B` + `T1-C` + `T1-D2` (All 15 Profiles' Cache & Code Cache) | **`~3,544.96 MB` (`~3.46 GB`)** | **`~3.60 GB`** |

**Rollback Limitations:**
- Deleted cache entries, old installer `Setup Log` files, and `npx` temp downloads cannot be restored via Recycle Bin (`Remove-Item` / `pip cache purge` / `npm cache clean` are permanent).
- `npm` packages on `D:\.npm-cache` remain untouched (`2,270.99 MB`), so local npm installs are unaffected.
- Python wheels and Chrome web assets/compiled JS bytecode automatically regenerate cleanly when revisited/reinstalled, with minor initial cold-cache latency.

---

## 7. Approval Checklist

Please reply confirming which items you approve for execution:

- [ ] **T1-A:** Clean orphaned `C:\Users\USER1\AppData\Local\npm-cache` (`929.56 MB`, preserves `D:\.npm-cache`).
- [ ] **T1-B:** Clean stale `%LOCALAPPDATA%\Temp` entries strictly `> 24h` old (`~438.57 MB`, skips `antigravity-stable-user-x64` & recent/locked files).
- [ ] **T1-C:** Purge `%LOCALAPPDATA%\pip\Cache` via `python -m pip cache purge` (`85.75 MB`).
- [ ] **T1-D1:** Clear **Chrome `Default` ONLY** `Cache` & `Code Cache` (`428.99 MB`) — *requires closing Chrome first*.
- [ ] **T1-D2:** Clear **ALL 15 Chrome profiles'** `Cache` & `Code Cache` (`2,091.08 MB`, cookies/passwords/history preserved) — *requires closing Chrome first*.
