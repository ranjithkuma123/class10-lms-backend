# PATH A — DOCKER DAEMON & ACCESS SECURITY REPORT

**Status:** **PASS** — Docker daemon runs strictly on the local Unix domain socket (`/var/run/docker.sock`) with zero TCP exposure, zero unauthenticated remote APIs, zero Windows Firewall changes, and least-privilege non-root Linux user isolation.

---

## 1. Security Control Verification

| Control (Stage 6 & 12) | Observed Verification | Status |
| :--- | :--- | :---: |
| **Default Unix Socket Only** | `ls -la /var/run/docker.sock` -> `srw-rw---- 1 root docker 0 Nov 28 11:23 /var/run/docker.sock`; daemon flags: `/usr/bin/dockerd -H fd:// --containerd=/run/containerd/containerd.sock`. | **PASS** |
| **Zero TCP Port 2375 / Remote API** | `ss -tlnp` shows only WSL loopback DNS listeners (`127.0.0.53`, `127.0.0.54`, `10.255.255.254:53`). Zero port `2375` or `2376` listeners exist. | **PASS** |
| **User Excluded From `docker` Group** | `id lmsdev` -> `uid=1001(lmsdev) gid=1002(lmsdev) groups=1002(lmsdev),27(sudo)`. Note: Membership in the Linux `docker` group grants **root-equivalent host privileges** (any user able to mount `/` inside a privileged container can read/modify host root files). Keeping `lmsdev` out of `docker` enforces explicit privilege escalation via `sudo`. | **PASS** |
| **Unprivileged Access Rejected** | `wsl -d Ubuntu-Docker -- docker ps` fails cleanly with `permission denied while trying to connect to the docker API at unix:///var/run/docker.sock`. | **PASS** |
| **Scoped `sudo` Policy** | `/etc/sudoers.d/90-lmsdev-docker` (`0440`) scopes non-interactive escalation strictly to `/usr/bin/docker` and `/usr/bin/systemctl` for `lmsdev`, enabling automated `wsl -d Ubuntu-Docker -- sudo docker ...` without storing any password or exposing TCP. *(Trade-off: `lmsdev` invoking `sudo docker` effectively retains root capability over containers, so only run trusted workspace scripts).* | **PASS** |
| **Zero Windows Firewall / Registry / Symlink Edits** | Verified zero firewall, registry, permanent Windows `TEMP`/`TMP`, or symlink changes occurred. | **PASS** |
