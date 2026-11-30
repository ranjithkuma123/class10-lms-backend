# Scalability Architecture & Load-Test Plan
## Class 10 LMS Video Ingestion & Student Offline Delivery

---

## 1. Separation of Ingestion vs. Student Delivery

- **Ingestion Plane (Admin-Only, Low Concurrency):**
  - Each approved URL is fetched, muxed, validated (`ffprobe`), and SHA-256 hashed **once** by Frenzine Downly (`FRENZINE_MAX_CONCURRENT_JOBS = 2` default) and committed to private persistent disk.
  - Even if 20,000 students download a lesson, Facebook / Frenzine Downly is contacted **once** by the admin ingestion job — never by students.
  - Both Frenzine Downly (`/api/internal/jobs/:id/file`) and Node.js (`streamJobFileToPath`, `computeFileSha256AndSize`) use 64 KB streaming I/O, keeping RAM usage flat (`~10–30 MB` per active stream) rather than buffering whole MP4s in memory.

- **Delivery Plane (Student Downloads & Streaming):**
  - Express serves authorized downloads from `OFFLINE_VIDEO_STORAGE_DIR` using `fs.createReadStream(..., { highWaterMark: 64 * 1024 })` with `HTTP 206` byte-range support, `compression` bypassed, and general rate-limiter bypassed on `/downloads/:id/stream`.
  - Short-lived HMAC-signed download tokens (`OFFLINE_DOWNLOAD_TOKEN_TTL_SECONDS = 1800`) scope access to `(downloadId, userId, deviceId, lessonId, assetId)` so leaked tokens expire quickly and cannot be reused across users/lessons.

---

## 2. Bandwidth & Egress Calculations by Video Size

Assuming full single-pass downloads (with typical resume overhead ~2–5% neglected below):

Total egress:
$$\text{Egress} = N_{\text{students}} \times S_{\text{video}}$$

Sustained average network throughput if all $N$ downloads complete within a 10-minute (600 s) window:
$$\text{Throughput (Mbps)} = \frac{N \times S_{\text{MB}} \times 8}{600}$$

| Concurrent Downloads ($N$) | 50 MB Video (Total / 10-min Avg) | 100 MB Video (Total / 10-min Avg) | 250 MB Video (Total / 10-min Avg) | 500 MB Video (Total / 10-min Avg) |
|---:|---:|---:|---:|---:|
| **100** | 5.0 GB / 66.7 Mbps | 10.0 GB / 133.3 Mbps | 25.0 GB / 333.3 Mbps | 50.0 GB / 666.7 Mbps |
| **500** | 25.0 GB / 333.3 Mbps | 50.0 GB / 666.7 Mbps | 125.0 GB / 1.67 Gbps | 250.0 GB / 3.33 Gbps |
| **1,000** | 50.0 GB / 666.7 Mbps | 100.0 GB / 1.33 Gbps | 250.0 GB / 3.33 Gbps | 500.0 GB / 6.67 Gbps |
| **5,000** | 250.0 GB / 3.33 Gbps | 500.0 GB / 6.67 Gbps | 1.25 TB / 16.67 Gbps | 2.50 TB / 33.33 Gbps |
| **20,000** | 1.00 TB / 13.33 Gbps | 2.00 TB / 26.67 Gbps | 5.00 TB / 66.67 Gbps | 10.00 TB / 133.33 Gbps |

---

## 3. Infrastructure Tier Analysis & Bottlenecks

Note: Performance targets above `100`–`500` concurrent multi-hundred-MB downloads require horizontal / edge capacity beyond a single Render Starter instance (`0.5 vCPU / 512 MB RAM` and single attached disk IOPS/NIC):

1. **100 Concurrent Downloads (50–100 MB):** Achievable on a modest single dedicated/upgraded Node.js origin with fast NVMe/SSD and HTTP Range streaming (~`67–133 Mbps` sustained over 10 min; check Render monthly outbound bandwidth quota — Starter includes `100 GB`/month).
2. **500 Concurrent Downloads (100–500 MB):** Single-node NIC (`~1 Gbps`) and disk random-read IOPS saturate at 250–500 MB sizes. Requires Nginx `X-Accel-Redirect` (kernel `sendfile()`) or an authenticated Edge/CDN pull-cache with short-lived signed tokens (`PRIVATE_STREAM_TOKEN_KEY` / Nginx secure_link / Cloudflare Worker HMAC verification caching encrypted or private chunks at the edge without touching public buckets).
3. **1,000 – 20,000 Concurrent Downloads:**
   - Must **not** terminate bulk MP4 bytes directly through Node.js processes at 1+ Gbps scale (`1.33 Gbps` to `133.33 Gbps`).
   - Use multi-region reverse-proxy / self-managed Edge POP caching of private-origin range requests after Node.js authorizes subscription + device and issues short-lived edge-verifiable HMAC range tokens (e.g., 15–30 min TTL bound to asset & chunk prefix).
   - Keep **Nginx / Envoy kernel `sendfile` + AIO** in front of private persistent storage volumes, and separate PostgreSQL connection pooling (Supavisor / PgBouncer) so Range bursts do not exhaust DB connections (current `streamAuthorizedDownload` performs token HMAC check + metadata lookup once per HTTP request; caching immutable asset metadata `{storage_key, sha256, mime_type, is_downloadable}` in Redis/short-TTL LRU eliminates DB pressure during multi-chunk Range resumes).

---

## 4. Load-Test Plan (Staging Verification Protocol — Do Not Claim Targets Without Executing)

1. **Tools:** `k6` or `Artillery` with binary `Range: bytes=0-65535`, `65536-131071`, and full multi-MB resume profiles.
2. **Test Matrix:** Ramp stages `100` -> `500` -> `1,000` -> `5,000` -> `20,000` virtual students across `50 MB`, `100 MB`, `250 MB`, and `500 MB` test MP4s (simultaneous with `1–2` concurrent admin Frenzine ingestion jobs to confirm ingestion never stalls student downloads).
3. **Pass Thresholds:**
   - Student authorization (`POST /download`, `GET /manifest`) p95 < `300 ms`, error rate < `0.1%`.
   - `GET /downloads/:id/stream` TTFB p95 < `400 ms`, HTTP `206` Range success >= `99.9%`, Node.js RSS stays < `300 MB` under load (proving zero buffering).
   - Zero leakage of `source_url` or `storage_key` under load/error conditions.
