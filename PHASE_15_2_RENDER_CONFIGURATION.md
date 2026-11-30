# PHASE 15.2 — RENDER STAGING CONFIGURATION SPECIFICATION

**Platform:** Render (Singapore Region `singapore` — nearest hosting region to target India students & `ap-northeast-2` Seoul Supabase)  
**Blueprint Reference Created:** [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml)  
**Production Safety Guard:** `autoDeployTrigger: off` across all staging services; zero auto-deploy; zero references to production Render service `srv-dc41v1vf3r2c73a29agg` or production Supabase `hxllgasepsxrpsonljct`.

---

## 1. Service Definitions

### Service 1: `class10-lms-staging-api` (Public Backend API)
| Field | Value | Notes |
| :--- | :--- | :--- |
| **Type / Runtime** | `web` (`runtime: docker`) | Built from [backend/Dockerfile](file:///d:/Downloads/Android%20apk%20file/backend/Dockerfile), context `backend` |
| **Git Branch** | `staging` | Never `main` |
| **Auto-Deploy** | `autoDeployTrigger: off` | Manual / controlled Phase 15.3 deploys only |
| **Region & Plan** | `singapore` / `starter` (`~$7.00/mo`) | 512 MB RAM, 0.5 CPU, Persistent Disk enabled |
| **Health Check Path** | `/health` | Returns `{"success":true,"status":"ok","service":"class10-lms-backend"}` ([app.js](file:///d:/Downloads/Android%20apk%20file/backend/src/app.js#L69-L76)) |
| **Bind Address / Port** | `0.0.0.0:10000` | `server.js` listens on `config.PORT` (`PORT=10000`) |
| **Persistent Disk** | `class10lms-staging-disk` (`10 GB`, `~$2.50/mo`) | Mounted exclusively at `/var/data/class10lms` |
| **Custom Domain** | `staging-api.class10lms.in` | Attach in Render Custom Domains + registrar `CNAME` after creation |

### Service 2: `class10-lms-frenzine-staging` (Private Video Worker)
| Field | Value | Notes |
| :--- | :--- | :--- |
| **Type / Runtime** | `pserv` (Render Private Service, `runtime: docker`) | Built from [frenzine downly/frenzine downly/Dockerfile](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/Dockerfile) |
| **Public Exposure** | **NONE** | Private Services receive no `.onrender.com` public hostname; accessible only inside Render Private Network |
| **Internal URL** | `http://class10-lms-frenzine-staging:5000` | Configured in Backend `FRENZINE_BASE_URL` / `FRENZINE_WORKER_URL` *(Note: Render `fromService.hostport` omits `http://`, so full URL is used)* |
| **Region & Plan** | `singapore` / `starter` (`~$7.00/mo`) | Co-located in Singapore VPC for low-latency internal transfer |
| **Auto-Deploy** | `autoDeployTrigger: off` | Synced manually in Phase 15.3 |
| **Gunicorn Command** | `--workers 1 --threads 4 --timeout 660 --graceful-timeout 30` | Single process (`--workers 1`) mandatory for in-RAM job & cancellation state |
| **Public UI Flag** | `FRENZINE_DISABLE_PUBLIC_UI=true` | All `/`, `/api/info`, `/api/download`, `/api/progress/*` routes return JSON `404` |

### Service 3: `class10-lms-admin-staging` (Staging Admin Portal)
| Field | Value | Notes |
| :--- | :--- | :--- |
| **Type / Runtime** | `web` (`runtime: static`, `$0/mo`) | `rootDir: admin-portal`, `buildCommand: npm ci && npm run build`, `staticPublishPath: dist` |
| **Git Branch** | `staging` | `autoDeployTrigger: off` |
| **SPA Routing** | Rewrite `/* -> /index.html` | Supports React Router paths safely |
| **API Target** | `VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1/admin` | Zero secrets embedded in Vite static bundle |

---

## 2. Phase 15.2 Configuration Compatibility Fixes Applied Locally

1. **[backend/Dockerfile](file:///d:/Downloads/Android%20apk%20file/backend/Dockerfile) + [backend/.dockerignore](file:///d:/Downloads/Android%20apk%20file/backend/.dockerignore):** Added Node `22.14.0-bookworm-slim` runtime with Debian `ffmpeg`/`ffprobe`, `npm ci --omit=dev`, non-root `USER node`, `/health` `HEALTHCHECK`, and clean exclusions for `tests/`, `storage/`, `uploads/`, `.env*`.
2. **[backend/src/config/env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js):** Added backward-compatible `CORS_ALLOWED_ORIGINS` alias support alongside `ALLOWED_ORIGINS` so either variable name populates `allowedOrigins` cleanly.
3. **[frenzine downly/frenzine downly/app.py](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/app.py) & [Dockerfile](file:///d:/Downloads/Android%20apk%20file/frenzine%20downly/frenzine%20downly/Dockerfile):** Added support for `FRENZINE_DATA_DIR` (deriving `downloads_files` & default `worker_tmp`) and `PORT` fallback (`FRENZINE_PORT` -> `PORT` -> `5000`), removing hardcoded `ENV FRENZINE_PORT=5000` so Render-injected `PORT` works reliably.

---

## 3. Manual vs Blueprint Provisioning Notes (Phase 15.3)

- `render.staging.yaml` can be imported as a Blueprint or mirrored step-by-step in Render Dashboard during Phase 15.3. All secrets (`sync: false`) must be pasted manually inside Render Environment Groups / Service Settings after service creation — **never committed to Git**.
- After creating `class10-lms-admin-staging`, copy its exact `https://*.onrender.com` origin into `class10-lms-staging-api` `ALLOWED_ORIGINS` (alongside `https://app.class10lms.in,https://localhost`).
- After creating `class10-lms-staging-api`, add `staging-api.class10lms.in` under Custom Domains, read Render's exact target hostname, create DNS `CNAME` (`staging-api` -> `<render-target>`), wait for TLS certificate issuance, and update DNS/TLS verification checklist (`docs/PHASE_9_0_DOMAIN_DNS_CHECKLIST.md`).
- **Disk Backups:** Enable Render Persistent Disk automated snapshots on `class10lms-staging-disk` after deployment.
- **Scale Limits:** Do **not** scale either service above `1` instance (`numInstances: 1`) while Render Persistent Disk and Frenzine in-memory job tracking are used.
