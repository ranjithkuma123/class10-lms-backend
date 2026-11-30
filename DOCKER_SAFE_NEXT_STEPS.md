# DOCKER SAFE NEXT STEPS & RECOMMENDATION (AWAITING APPROVAL)

**Current State Verified:**
- `C:` free space: **`0.27 GB` (`281 MiB`)** — critical OS condition; zero installations should proceed until `C:` has safe OS headroom (`>= 2 GB`, or `>= 3 GB` for Docker Desktop).
- `D:` free space: **`25.44 GB`** (plus **`3,279.1 MB`** currently occupied in `D:\Docker\Program` from the failed `4.100.1` install + **`596.3 MB`** in `D:\Docker\Downloads\Docker Desktop Installer.exe`).
- Zero files modified, deleted, or installed during this investigation.

---

## Safest Recommended Path (Ranked)

### Path A (Safest Overall for `C:` + Lowest Overhead): Native Docker Engine CE in WSL 2 Imported Directly to `D:\Docker\wsl` — **OFFICIALLY SUPPORTED** *(Requires Approval for Ubuntu WSL Distro)*
1. **Free Safe `C:` Temp/Caches (`~1.95 GB`, optional `~6.03 GB` if migrating `.gradle`):** Keeps Windows 11 healthy (`>= 2 GB` free).
2. **Reclaim `3.28 GB` on `D:` (Optional if skipping Docker Desktop):** Remove unpacked failed files in `D:\Docker\Program` (leaves `D:` at `~28.7 GB` free).
3. **Import Minimal Ubuntu Rootfs Strictly onto `D:` (`~0 MB` on `C:`):**
   - Download official Ubuntu WSL rootfs tarball to `D:\Docker\Downloads` and import strictly to `D:\Docker\wsl\ubuntu` (`wsl --import Ubuntu-Docker D:\Docker\wsl\ubuntu <rootfs.tar.gz> --version 2`) (**OFFICIALLY SUPPORTED** — zero default `C:` Store app installation!).
   - Enable `systemd=true` in `/etc/wsl.conf` (`https://learn.microsoft.com/en-us/windows/wsl/systemd`), restart distro (`wsl --terminate Ubuntu-Docker`), and install official `docker-ce`, `docker-ce-cli`, `containerd.io`, `docker-buildx-plugin`, `docker-compose-plugin` (`https://docs.docker.com/engine/install/ubuntu/`).
   - **Result:** Images, containers, build cache, and `500 MB` test volumes stay 100% on `D:\Docker\wsl\ubuntu\ext4.vhdx` with near-zero `C:` footprint and lower RAM usage (`~300–600 MB` vs `~1.5–2.5 GB` for Docker Desktop GUI).

### Path B (Docker Desktop GUI on `D:`): Complete Elevated Docker Desktop Install — **OFFICIALLY SUPPORTED** *(SUPPORTED WITH LIMITATIONS on `C:`)*
1. **Free `>= 3.0 GB` on `C:` First:** Clean `AppData\Local\Temp` (`686 MB`), `npm-cache` (`930 MB`), `Chrome Cache` (`231 MB`), `pip` (`86 MB`), plus inspect/migrate `C:\Users\USER1\.gradle` (`6.17 GB`) to `D:` if approved.
2. **Run Installer Truly Elevated (Admin Terminal, NOT unelevated prompt that relaunches UAC):**
   ```powershell
   # In an elevated (Run as Administrator) PowerShell window:
   $env:TEMP = "D:\Docker\tmp"
   $env:TMP  = "D:\Docker\tmp"
   Start-Process -Wait -FilePath "D:\Docker\Downloads\Docker Desktop Installer.exe" -ArgumentList @(
       "install",
       "--accept-license",
       "--backend=wsl-2",
       "--installation-dir=D:\Docker\Program",
       "--wsl-default-data-root=D:\Docker\wsl"
   ) -NoNewWindow
   net localgroup docker-users "ranjithkumar\user1" /add
   ```
   *(Note: Running directly inside an already-elevated Administrator console prevents the `[ProcessEnvironmentDetector] Not run as admin, relaunching with UAC prompt` failure seen in `install-log.txt` line 15.)*

### Path C (Zero Local Container Overhead): Proceed to Phase 15.4 Render Staging Build — **OFFICIALLY SUPPORTED**
- Already validated `9/9` Python worker tests, `49/49` Backend Vitest tests, and `10 MB` / `100 MB` / `500 MB` loopback streaming transfers locally. Let Render's remote Docker builder compile both `Dockerfile`s cleanly in cloud during Phase 15.4.

---

## Stop & Decision Gate

Please review these 5 reports and explicitly specify which path you approve before I make any system/disk changes:
1. **Approve C: cleanup** (specify whether safe caches `~1.95 GB` only, or also `C:\Users\USER1\.gradle` `~6.17 GB`).
2. **Choose Path A** (approve minimal Ubuntu WSL 2 import onto `D:\Docker\wsl\ubuntu` + Docker Engine CE), **Path B** (fix `C:` space `>= 3 GB` + run elevated Docker Desktop onto `D:\Docker\Program` & `D:\Docker\wsl`), or **Path C** (skip local Docker installation and prepare Phase 15.4 Render approval).
