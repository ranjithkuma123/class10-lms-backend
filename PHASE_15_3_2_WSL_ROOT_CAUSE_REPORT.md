# PHASE 15.3.2 — WSL 2 ROOT CAUSE REPORT

**Mode:** Read-Only Investigation (`INVESTIGATE -> DOCUMENT -> RECOMMEND -> STOP`)  
**Host OS:** Windows 11 Pro 64-bit (`10.0.22621.4317`, Build 22621)  
**WSL Stack:** WSL `3.0.5.0`, Kernel `6.18.58.1-1`, WSLg `1.0.79`, Default Version `2`  
**Target Distro:** `Ubuntu-Docker` (`D:\Docker\wsl\ubuntu\ext4.vhdx`)

---

## 1. Observed WSL Failure & Symptoms

When probing `Ubuntu-Docker` via `wsl -d Ubuntu-Docker -- echo WSL_OK`:

- **Observed Error:** `Catastrophic failure / Error code: Wsl/Service/E_UNEXPECTED` (preceded earlier by `Wsl/Service/CreateInstance/E_UNEXPECTED`).
- **Distribution State (`wsl --list --verbose`):** `* Ubuntu-Docker   Stopped   2`
- **Virtual Machine Platform / WSL Services:**
  - `vmcompute` (`Host Compute Service`): `Running` (`StartType: Manual`)
  - `WslService` (`WSL Service`): `Running` (`StartType: Automatic`)
  - Active process observed: `wslservice` (PID `4676`, Working Set `14.9 MB`)

---

## 2. Diagnostic Evidence (Phases A1–A5)

### A1. Disk & Volume Health
| Drive | FileSystem | Health | Operational | Total (GB) | Used (GB) | Free (GB) | Free (MB) |
| :--- | :--- | :--- | :--- | ---: | ---: | ---: | ---: |
| `C:` (System) | NTFS | Healthy | OK | 102.24 | 102.12 | **0.123** | **125.6** |
| `D:` (Data) | NTFS | Healthy | OK | 135.49 | 118.15 | **17.347** | **17,763.7** |

- `C:\pagefile.sys` observed via `Win32_PageFileUsage`: `AllocatedBaseSize: 7649 MB`, `CurrentUsage: 2079 MB`, `PeakUsage: 2599 MB`.

### A3. Lxss Registry & WSL Configuration
- Registry key `HKCU:\Software\Microsoft\Windows\CurrentVersion\Lxss\*`:
  - `DistributionName`: `Ubuntu-Docker`
  - `BasePath`: `D:\Docker\wsl\ubuntu`
  - `Version`: `2`
  - `DefaultUid`: `0` (standard for `wsl --import`; `/etc/wsl.conf` inside `ext4.vhdx` overrides default user when distro boots)
  - `Flags`: `15`
  - `State`: `1`
- Host `C:\Users\USER1\.wslconfig` (exact contents):
  ```ini
  [wsl2]
  memory=1536MB
  processors=2
  swap=1GB
  swapFile=D:\\Docker\\wsl\\swap.vhdx
  ```
- `D:\Docker\wsl\swap.vhdx` exists on disk: **`False`**.
- Host `/etc/wsl.conf` lookup on Windows: `False` (expected, because `/etc/wsl.conf` resides inside `ext4.vhdx`).

### A4. Windows Event Logs (Last 48 Hours)
- `Get-WinEvent -ListLog '*WSL*','*Lxss*','*Hyper-V-Compute*','*HCS*'`: `"No dedicated WSL/Lxss/Hyper-V-Compute logs with records found."`
- `System` / `Application` warnings/errors in last 48h:
  - `29-Nov-26 1:08:43 AM` — `System` / `Tcpip` ID `4266` (Warning: UDP ephemeral port allocation failed)
  - `28-Nov-26 6:13:12 PM` — `System` / `Tcpip` ID `4231` (Warning: TCP ephemeral port allocation failed)
  - `28-Nov-26 12:45:29 PM` — `System` / `Microsoft-Windows-Hyper-V-Hypervisor` ID `167` (Warning: side-channel mitigations disabled due to HyperThreading; normal informational warning)

### A5. VHDX File Integrity & Lock Check
- Path: `D:\Docker\wsl\ubuntu\ext4.vhdx`
- Size: `5,978,980,352` bytes (`5.568 GiB` / `5,702 MiB` / `~5.98 GB` decimal)
- `CreationTime`: `28-Nov-26 4:49:01 PM`
- `LastWriteTime`: `28-Nov-26 9:03:15 PM`
- Lock check: `Accessible(No exclusive lock)`

---

## 3. Root Cause Classification

| Candidate Cause | Classification | Evidence & Rationale |
| :--- | :--- | :--- |
| **`C:` system drive exhaustion (`125.6 MB` free)** | **CONFIRMED / LIKELY PRIMARY CONTRIBUTOR** | `C:` has only `0.123 GB` (`125.6 MB`) free out of `102.24 GB`. Even with `ext4.vhdx` and `swapFile` on `D:`, `WslService` and `vmcompute` (`CreateInstance`) allocate per-instance runtime state, HCS/WSL logs, named-pipe/HVSocket metadata, and Windows temp/pagefile overhead on `%SystemDrive%` (`C:`). Severe `< 150 MB` free space on `C:` directly destabilizes `CreateInstance` and Windows virtual machine startup. |
| **Missing `D:\Docker\wsl\swap.vhdx` (`Exists=False`)** | **POSSIBLE / SECONDARY** | `.wslconfig` specifies `swap=1GB` and `swapFile=D:\\Docker\\wsl\\swap.vhdx`, which does not currently exist. Normally WSL creates `swap.vhdx` on demand when the Utility VM starts (`D:` has `17.347 GB` free), so a missing `swap.vhdx` alone is usually a symptom of `CreateInstance` failing before swap initialization rather than the sole cause; however, WSL2 swap allocation failure or stale `.wslconfig` state remains a secondary possibility. |
| **VHDX corruption or exclusive file lock on `ext4.vhdx`** | **RULED OUT (as exclusive lock)** | `D:\Docker\wsl\ubuntu\ext4.vhdx` (`5.568 GiB`) opened cleanly with `Accessible(No exclusive lock)` on a `Healthy` / `OK` NTFS volume (`D:`) with `17.347 GB` free. Internal ext4 filesystem health cannot be probed until WSL boots (or via offline mount), so internal corruption is unverified rather than suspected. |
| **`WslService` or `vmcompute` service stopped/disabled** | **RULED OUT** | Both `vmcompute` (`Running`, Manual) and `WslService` (`Running`, Automatic, PID `4676`) were verified running. |
| **Missing `Ubuntu-Docker` WSL registration** | **RULED OUT** | `HKCU:\Software\Microsoft\Windows\CurrentVersion\Lxss\*` confirms `Ubuntu-Docker` is registered at `BasePath = D:\Docker\wsl\ubuntu`, `Version = 2`, `State = 1`, `Flags = 15`. |
| **Insufficient `D:` drive space** | **RULED OUT** | `D:` has `17.347 GB` (`17,763.7 MB`) free. |
| **Detailed HCS / WSL internal trace** | **INSUFFICIENT EVIDENCE** | Dedicated `*WSL*`, `*Lxss*`, `*Hyper-V-Compute*`, and `*HCS*` event channels had no records; exact internal HRESULT sub-step requires freeing `C:` space first and re-probing `wsl -d Ubuntu-Docker` (or `wsl --shutdown` + start). |

---

## 4. Conclusion

The primary immediate blocker preventing `Ubuntu-Docker` startup (`Wsl/Service/E_UNEXPECTED`) and blocking all Phase A6 Docker validation is **critical `C:` system drive exhaustion (`125.6 MB` free)**. Recovering **at least 5–10 GB** (minimum 2–3 GB) on `C:` via approved, non-destructive cleanup or relocation—without breaking the active Android Gradle build environment—is the mandatory first step before attempting a controlled WSL restart.
