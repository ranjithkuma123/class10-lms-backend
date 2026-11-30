# PHASE 15.3.2 — C: DRIVE STORAGE FORENSIC REPORT

**Mode:** Read-Only Forensic Audit (`ZERO` files deleted or moved)  
**Target Volume:** `C:` (`102.24 GB` total, `102.12 GB` used, **`0.123 GB` / `125.6 MB` free**)

---

## 1. Targeted Directory Size Inventory (Observed)

| Path on `C:` | Observed Size (MB) | Observed Size (GB) | Category & Safe Action Assessment |
| :--- | ---: | ---: | :--- |
| `C:\Users\USER1\.gradle` (total) | **6,235.92** | **6.090** | **RESTRICTED — See Section 2** |
| ├─ `C:\Users\USER1\.gradle\caches` | 4,344.93 | 4.243 | **DO NOT BLINDLY DELETE** (Android dependency/transform cache) |
| ├─ `C:\Users\USER1\.gradle\wrapper\dists` | 1,621.08 | 1.583 | **SELECTIVE ONLY** (keep `gradle-8.11.1-bin`, 144.46 MB; unused dists = **1,476.62 MB**) |
| └─ `C:\Users\USER1\.gradle\daemon` | 193.37 | 0.189 | Daemon logs/registry (minor; clean only when no Gradle daemon running) |
| `C:\Users\USER1\.gemini` | **5,954.07** | **5.815** | AI agent brain/artifacts/logs (contains current/past session data — **DO NOT DELETE** without user audit) |
| `C:\Users\USER1\AppData\Local\Google\Chrome\User Data` | **3,879.72** | **3.789** | Browser profile data (user data — **DO NOT DELETE** profile) |
| ├─ `Default\Cache` | 240.30 | 0.235 | Safe to clear via Chrome or when Chrome is closed (**240.30 MB**) |
| └─ `Default\Code Cache` | 188.47 | 0.184 | Safe to clear when Chrome is closed (**188.47 MB**) |
| `C:\Users\USER1\AppData\Local\npm-cache` | **929.56** | **0.908** | **SAFE TO CLEAR / RELOCATE** (`npm cache clean --force` or move `npm_config_cache` to `D:`) |
| `C:\Users\USER1\AppData\Local\Temp` | **795.33** | **0.777** | **SAFE TO CLEAR** (in-use files skipped; stale temp files only) |
| `C:\Users\USER1\.m2` | **734.43** | **0.717** | Maven local repository (re-downloadable if unused, or relocate to `D:` if needed) |
| `C:\Users\USER1\.antigravity-ide` | **685.65** | **0.670** | IDE data (**KEEP**) |
| `C:\Users\USER1\.codex` | **518.56** | **0.506** | Tool state/data (**DO NOT DELETE** without user review) |
| `C:\Users\USER1\.jdks` | **289.72** | **0.283** | Java JDK required by Android/Gradle (**KEEP**) |
| `C:\Users\USER1\.copilot` | **152.23** | **0.149** | Tool state (**KEEP**) |
| `C:\Users\USER1\.cache` | **112.05** | **0.109** | Generic tool cache (inspect before clearing) |
| `C:\Users\USER1\AppData\Local\pip` | **85.75** | **0.084** | **SAFE TO CLEAR** (`pip cache purge`) |
| `C:\Windows\Temp` | **23.22** | **0.023** | **SAFE TO CLEAR** (requires Admin; minor gain) |
| `C:\Users\USER1\AppData\Local\Docker` | **19.73** | **0.019** | Leftover Docker Desktop client data (minor) |
| `C:\Windows\SoftwareDistribution\Download` | **0.94** | **0.001** | Negligible (`< 1 MB`) |
| `C:\ProgramData\DockerDesktop` | **0.04** | **0.000** | Negligible |
| `C:\Users\USER1\AppData\Roaming\Docker` | **0.00** | **0.000** | Empty |

**Other Observed System Allocation on `C:`:**
- `C:\pagefile.sys`: `7,649 MB` (`~7.47 GB`) allocated (`2,079 MB` currently in use, `2,599 MB` peak).

### `AppData\Local` Top 10 Directories (Observed)
| Rank | Path | Observed Size (MB) | Notes |
| :---: | :--- | ---: | :--- |
| 1 | `C:\Users\USER1\AppData\Local\Android` | **10,809.96** | Android SDK / platforms / build-tools (**DO NOT DELETE**; required for Capacitor/Android builds) |
| 2 | `C:\Users\USER1\AppData\Local\Programs` | **4,893.82** | Installed user applications (**KEEP**) |
| 3 | `C:\Users\USER1\AppData\Local\Google` | **4,055.79** | Chrome user data & Google caches (`Cache` + `Code Cache` = `428.77 MB` reclaimable) |
| 4 | `C:\Users\USER1\AppData\Local\Microsoft` | **2,211.51** | Windows/Edge/system app data (**KEEP**) |
| 5 | `C:\Users\USER1\AppData\Local\npm-cache` | **929.56** | **SAFE TO CLEAR / RELOCATE** |
| 6 | `C:\Users\USER1\AppData\Local\Packages` | **904.29** | UWP / Store app packages (**KEEP**) |
| 7 | `C:\Users\USER1\AppData\Local\Claude-3p` | **879.19** | Desktop app/tool data (**DO NOT DELETE** without user review) |
| 8 | `C:\Users\USER1\AppData\Local\dotslash` | **872.65** | Tool cache/binaries (**DO NOT DELETE** without user review) |
| 9 | `C:\Users\USER1\AppData\Local\Temp` | **795.27** | **SAFE TO CLEAR** (stale temp files) |
| 10 | `C:\Users\USER1\AppData\Local\Claude-Data` | **422.51** | Desktop app/tool data (**DO NOT DELETE** without user review) |

---

## 2. Special Gradle & Android Build Restriction Analysis

1. **Active Project Gradle Version (Observed):**
   - File: [gradle-wrapper.properties](file:///D:/Downloads/Android%20apk%20file/frontend/android/gradle/wrapper/gradle-wrapper.properties)
   - `distributionUrl`: `https\://services.gradle.org/distributions/gradle-8.11.1-bin.zip`
2. **Gradle Wrapper Distributions on `C:\Users\USER1\.gradle\wrapper\dists` (Total `1,621.08 MB`):**
   - `gradle-8.11.1-bin`: **`144.46 MB`** — **ACTIVELY REQUIRED BY PROJECT (MUST KEEP)**
   - Unused wrapper distributions on `C:`:
     - `gradle-8.11.1-all`: `455.31 MB` (full source/docs variant; wrapper uses `-bin`)
     - `gradle-8.14.3-all`: `439.41 MB`
     - `gradle-8.14.3-bin`: `145.06 MB`
     - `gradle-8.0.2-bin`: `131.24 MB`
     - `gradle-9.2.0-bin`: `143.30 MB`
     - `gradle-9.7.1-bin`: `162.31 MB`
     - Empty/stub dirs (`gradle-5.6.4-all`, `gradle-8.6-all`, `gradle-8.8-all`): `0.00 MB`
   - **Total reclaimable from unused Gradle wrapper distributions alone:** **`1,476.62 MB` (`~1.44 GB`)**.
3. **Existing `D:` Gradle Caches Observed:**
   - `D:\Downloads\Android apk file\.gradle-home`: `864.61 MB`
   - `D:\Downloads\Android apk file\.gradle-home-build`: `1,070.99 MB`
   - `D:\Downloads\Android apk file\.gradle-project-cache`: `12.07 MB`
   - `D:\Downloads\Android apk file\.gradle-poc-cache`: `1.10 MB`
4. **Active Java/Gradle Processes Observed:**
   - Four `java` processes running (`PID 10556` `31.3 MB`, `PID 8608` `25.1 MB`, `PID 13576` `7.0 MB`, `PID 11580` `6.8 MB`). Any Gradle cleanup or `GRADLE_USER_HOME` relocation must stop Gradle daemons first (`./gradlew --stop`) so no locks or corrupted cache states occur.
5. **Why `C:\Users\USER1\.gradle\caches` (`4,344.93 MB`) Must NOT Be Blindly Deleted:**
   - Deleting `caches` forces Gradle to re-download hundreds of Android/Kotlin/Capacitor JARs/AARs and re-run DEX/transform steps on the next build, risking build breakage or offline failure and consuming bandwidth/time.
   - Instead, **relocate** `C:\Users\USER1\.gradle\caches` (or the active `GRADLE_USER_HOME`) to `D:` (`D:\GradleHome` or existing `D:` cache layout) and configure `GRADLE_USER_HOME` on `D:`, OR keep `caches` intact on `D:` via move/junction after stopping daemons.

---

## 3. Safe Reclamation Summary (Ranked by Safety & Impact)

### Tier 1 — Zero-Risk Cache Cleanup (No Project Impact, ~2.18 GB)
- `C:\Users\USER1\AppData\Local\npm-cache`: **`929.56 MB`** (safe: `npm cache clean --force` + move npm cache to `D:\npm-cache`)
- `C:\Users\USER1\AppData\Local\Temp`: **`795.33 MB`** (safe: delete stale temp files not locked by running apps)
- Chrome `Default\Cache` + `Default\Code Cache`: **`428.77 MB`** (safe when Chrome is closed)
- `C:\Users\USER1\AppData\Local\pip`: **`85.75 MB`** (safe: `pip cache purge`)
- `C:\Windows\Temp`: **`23.22 MB`** (safe with Admin; minor)
- **Tier 1 Subtotal:** **`~2,262.63 MB` (`~2.21 GB`)**

### Tier 2 — Selective Unused Gradle Wrapper Cleanup (~1.44 GB)
- Remove unused distributions in `C:\Users\USER1\.gradle\wrapper\dists` while **strictly preserving `gradle-8.11.1-bin` (`144.46 MB`)**:
  - **Tier 2 Subtotal:** **`1,476.62 MB` (`~1.44 GB`)**

### Tier 3 — Relocate Heavy Dev Caches to `D:` (~4.34–5.08 GB, Requires Approval)
- Stop Gradle daemons, copy & verify `C:\Users\USER1\.gradle\caches` (`4,344.93 MB`) to `D:\GradleHome\caches` (or set `GRADLE_USER_HOME=D:\GradleHome`), then remove `C:` copy after verification.
- Optionally relocate `C:\Users\USER1\.m2` (`734.43 MB`) to `D:\.m2` if Maven is used.
- **Tier 3 Subtotal:** **`~4,345 MB` to `5,079 MB` (`~4.24–4.96 GB`)**

### Combined Safe Target
- Executing Tier 1 + Tier 2 yields **`~3.65 GB`** free on `C:` immediately.
- Adding Tier 3 (`GRADLE_USER_HOME` relocation) yields **`~7.9–8.6 GB`** free on `C:`, comfortably clearing the **5–10 GB** target for stable Windows 11 + WSL 2 + Docker operations (while keeping `D:` above `9–12 GB` free — note `D:` currently has `17.347 GB` free, so `D:` space must also be managed carefully; see `PHASE_15_3_2_D_DRIVE_STORAGE_ARCHITECTURE.md`).
