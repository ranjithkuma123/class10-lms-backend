# Performance & Scalability Report

**Audit Date:** 2026-11-30  
**Scope:** Backend Node.js memory/query profile, Supabase PostgREST limits, Express middleware/rate-limiting, Video streaming I/O, Frenzine Downly worker concurrency, and Android ExoPlayer decryption overhead.  
**Load Testing Status:** **NOT EXECUTED** (static architecture & query-complexity analysis; `phase6.performance_load.test.js` BLOCKED without `node_modules`).  
**Domain Score:** **38 / 100**  
**Domain Status:** **FAIL (Severe OOM, Full-Table Scan, 1,000-Row Cap & Single-Instance Bottlenecks)**

---

## 1. Critical Performance & Scalability Bottlenecks

### `BUG-014` [P1 — High] Full-Table Scans & Severe N+1 Query Amplification
| Endpoint / Method | File & Lines | Observed Query Pattern | Estimated Impact at 5,000 Students |
|---|---|---|---|
| **Admin Dashboard** (`getDashboard`) | `adminOperationsService.js:21-52` | Loads **14 complete database tables** (`profiles`, `subscriptions`, `payments`, `plans`, `subjects`, `chapters`, `lessons`, `video_sources`, `resources`, `questions`, `quizzes`, `exams`, `progress`, `mcq_attempts`) into Node.js memory on every page refresh. | **Guaranteed OOM crash** on 512 MB Render instance (or silent wrong KPIs at 1,000-row PostgREST cap `BUG-030`). |
| **Student Home** (`getHome`) | `studentDynamicService.js:20-50` | Executes **13+ DB queries** per home load, including full `chapters`, `lessons`, and `notifications` tables plus redundant `curriculumService.getDashboard()`. | High Supabase connection pool saturation during morning/exam-peak logins (e.g., 500 concurrent students = 6,500+ queries/burst). |
| **Student Lesson List** (`getLessonsForStudent`) | `studentDynamicService.js` / `curriculumService.js` | Executes **2×N queries** per lesson inside a loop (video source + offline asset/progress lookups). | Latency degrades linearly with chapter length; high tail latency (p99 > 2–4s). |

### `BUG-030` [P1 — High] Silent 1,000-Row PostgREST Ceiling
- **Location:** `backend/src/repositories/adminStoreExtension.js:751-799`
- **Impact:** Without pagination (`.range()`) or SQL aggregation RPCs, Supabase PostgREST caps `.select('*')` at 1,000 rows silently. Scaling past 1,000 students breaks admin tables, student search, notification targeting, and revenue totals without throwing an error.

### `BUG-017` [P2 — Medium] Memory Leaks, 20 MB Global JSON Limit & CGNAT Rate-Limiter Contention
- **Unbounded In-Memory Maps (`student.routes.js:30-31`):** `dedupCache` and `burstBuckets` insert keys on student requests without periodic TTL cleanup or LRU size caps—gradually leaking heap memory until Render OOM-restarts the backend.
- **Global 20 MB Body Parser (`app.js:80-87`):** Every route accepts up to 20 MB JSON payloads; just 15–20 concurrent large requests can exhaust a 512 MB Node.js heap.
- **IP-Based Pre-Auth `MemoryStore` Rate Limiter (`rateLimiters.js:20`):** On Indian telecom networks (Jio/Airtel/Vi CGNAT) and school Wi-Fi hotspots, hundreds of students share a single public IPv4 address. Pre-auth IP limiting causes false-positive `429 Too Many Requests` outages during school hours.

### `BUG-025` [P2 — Medium] Single-Process State Prevents Horizontal Scaling
- **Stateful In-Memory Maps:** `VideoImportService` active job queue & cancellation registry, `IntegrityService.nonceCache`, `rateLimiters` `MemoryStore`, and Frenzine Downly `AdminImportWorkerManager` (single-worker Gunicorn `--workers 1`).
- **Single-Attach Persistent Disk:** Render persistent disks mount to **one single instance** only—preventing zero-downtime rolling deploys with >1 replica and capping simultaneous video streaming throughput to a single Render Starter container's network/CPU/disk IOPS.

### `BUG-021` [P2 — Medium] Android Media3 Redundant AES-256-GCM Decryptions
- **Location:** `EncryptedOfflineDataSource.kt:136-162`
- **Impact:** Reading 8 KB–16 KB buffers from a 64 KB GCM chunk without caching the current decrypted chunk causes **4×–8× redundant AES-GCM decryptions** and disk reads during playback—noticeably increasing battery drain and frame-drop risk on budget Android 10–12 devices (MediaTek Helio / Snapdragon 4xx).

---

## 2. Capacity Estimates (Explicitly Marked as Engineering Estimates)

> *Note: The figures below are analytical capacity estimates based on code inspection and `render.staging.yaml` specs (512 MB Starter tier, 10 GB disk). No live load test was executed.*

| Resource Dimension | Current Staging Spec | Estimated Breaking Point (Current Code) | Production Recommendation |
|---|---|---|---|
| **Concurrent Active Students** | 1× Render Starter (512 MB RAM, 0.5 CPU) | ~50–150 concurrent active users (limited by `getHome` 13+ queries, video streaming I/O, and 512 MB RAM) | Render Standard (2 GB RAM, 1–2 CPU) + SQL RPC consolidation + CDN/range caching or dedicated streaming tier |
| **Total Registered Students** | Unbounded PostgREST `.select('*')` | **1,000 students** (silent truncation bug `BUG-030`) | Fix pagination + SQL aggregates (`COUNT`/`SUM`) to support 100k+ students |
| **Concurrent Video Downloads (720p)** | Single Express process streaming from local disk | ~20–40 simultaneous downloads before event-loop/disk/bandwidth saturation | Add download concurrency queue/throttling, `Range` streaming tuning, and upgrade instance bandwidth |
| **Video Disk Storage** | 10 GB Render Disk | ~35–60 lessons (at 150–250 MB/lesson) | Provision **100 GB–250 GB** disk + automated disk-usage alerts & orphan temp-file sweeper |
| **Worker Video Imports** | 1× Gunicorn worker (`--workers 1`), 512 MB RAM | 1 concurrent FFmpeg/yt-dlp job (720p–1080p transcode can OOM at 512 MB RAM) | Provision **1–2 GB RAM** for Frenzine Downly worker + strict FFmpeg `-threads 2` memory cap |

---

## 3. Priority Optimization Plan

1. Replace Admin Dashboard 14-table scan (`BUG-014`) with a single Supabase SQL RPC returning pre-aggregated KPI JSON.
2. Consolidate Student Home (`getHome`) into 2–3 indexed SQL/RPC calls and eliminate `2×N` lesson loops.
3. Add pagination across all `adminStoreExtension.js` list queries (`BUG-030`).
4. Bound `dedupCache`/`burstBuckets` with LRU/TTL and scope 20 MB body limit only to resource upload (`BUG-017`).
5. Add a single 64 KB decrypted-chunk cache in `EncryptedOfflineDataSource.kt` (`BUG-021`).
6. Switch rate limiters to user-ID keyed limits post-auth (with generous CGNAT-safe IP fallback for `/auth/login` & `/auth/signup`) and Redis backing once multi-instance scaling is needed.
