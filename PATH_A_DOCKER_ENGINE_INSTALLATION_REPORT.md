# PATH A — OFFICIAL DOCKER ENGINE CE INSTALLATION REPORT

**Status:** **PASS** — Official Docker Engine CE, CLI, containerd, Buildx, and Compose v2 plugin installed cleanly from Docker's official Ubuntu APT repository inside `Ubuntu-Docker`. Zero convenience scripts used; zero Docker Desktop installed (`DockerDesktopInstalled=False`).

---

## 1. Repository & Package Versions Installed (Stage 5)

**Official Repository Followed:** `https://docs.docker.com/engine/install/ubuntu/`  
- GPG Key: `https://download.docker.com/linux/ubuntu/gpg` -> `/etc/apt/keyrings/docker.asc`
- APT Source (`/etc/apt/sources.list.d/docker.list`): `deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu noble stable`

| Package | Exact Installed Version (`dpkg -l`) | Status |
| :--- | :--- | :---: |
| `docker-ce` | `5:29.10.1-1~ubuntu.24.04~noble` | **PASS** |
| `docker-ce-cli` | `5:29.10.1-1~ubuntu.24.04~noble` | **PASS** |
| `containerd.io` | `2.4.2-4~ubuntu.24.04~noble` | **PASS** |
| `docker-buildx-plugin` | `0.39.1-1~ubuntu.24.04~noble` | **PASS** |
| `docker-compose-plugin` | `5.8.1-1~ubuntu.24.04~noble` | **PASS** |

---

## 2. Service, Runtime & Smoke Verification (Stages 6–8)

| Check | Exact Command | Observed Output | Status |
| :--- | :--- | :--- | :---: |
| **Systemd Enable & Start** | `systemctl enable docker && systemctl start docker && systemctl status docker --no-pager` | `active (running)` (`Main PID: 1145 dockerd`), `Memory: 31.7M (peak: 32.4M)` | **PASS** |
| **Docker Client & Engine** | `sudo docker version` | Client `29.10.1` (`API 1.57`, `linux/amd64`); Server `29.10.1` (`containerd v2.4.2`, `runc 1.5.3`) | **PASS** |
| **Daemon Runtime Info** | `sudo docker info` | `ServerVersion=29.10.1 RootDir=/var/lib/docker Driver=overlayfs CgroupDriver=systemd InitBinary=docker-init` | **PASS** |
| **Docker Compose & Buildx** | `sudo docker compose version`; `sudo docker buildx version` | `Docker Compose version v5.8.1`; `github.com/docker/buildx v0.39.1` | **PASS** |
| **Hello-World Test Container** | `sudo docker run --rm hello-world` | Pulled `hello-world:latest` (`sha256:1e4c05b89...`) & printed `Hello from Docker!` | **PASS** |
| **Windows PowerShell Access** | `wsl -d Ubuntu-Docker -- sudo docker version`, `docker compose version`, `sudo docker ps` | `Client=29.10.1 Server=29.10.1`, `Docker Compose version v5.8.1`, container table returned cleanly | **PASS** |

---

## 3. Exact Commands to Operate Docker Safely

- **From Windows PowerShell / Antigravity Terminal (Recommended):**
  ```powershell
  # Run Docker Engine commands via WSL default user + sudo
  wsl -d Ubuntu-Docker -- sudo docker version
  wsl -d Ubuntu-Docker -- docker compose version
  wsl -d Ubuntu-Docker -- sudo docker ps

  # Start / check / stop Docker service via systemd
  wsl -d Ubuntu-Docker -- sudo systemctl start docker
  wsl -d Ubuntu-Docker -- sudo systemctl status docker --no-pager
  wsl -d Ubuntu-Docker -- sudo systemctl stop docker

  # Completely shut down WSL 2 VM when done
  wsl --shutdown
  ```
- **Inside Ubuntu Interactive Terminal:**
  ```powershell
  wsl -d Ubuntu-Docker
  sudo docker ps
  ```
