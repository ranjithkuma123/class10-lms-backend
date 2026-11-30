# PHASE 15.3 — OPTION 1 CAPACITY & COST CHECKLIST REPORT

**Important Billing Caveat:** Pricing figures below reflect **published Render & Supabase reference rates verified during Phase 15.3** (`web`, `pserv`, `starter` `$7/mo`, Persistent Disk `$0.25/GB/mo`, Hobby workspace `$0/mo` vs Pro `$25/mo`, egress overage `$0.15/GB`). This is a planning checklist ONLY — **NOT a locked vendor quotation or invoice**. Zero resources have been provisioned.

---

## 1. Component-by-Component Monthly Reference Cost Checklist (Option 1)

| # | Infrastructure Component | Render / Supabase Spec | Reference Plan Rate | Included Quota / Notes |
| :-: | :--- | :--- | :---: | :--- |
| **1** | **Render Workspace** | Account Workspace | `$0/mo` *(Hobby)*<br>`$25/mo` *(Pro)* | Verify whether your Render account uses Hobby (`$0`) or Pro (`$25/mo` flat workspace fee). |
| **2** | **LMS Backend API** (`class10-lms-staging-api`) | `type: web`, `runtime: docker`, `region: singapore`, `plan: starter` | **`$7.00/mo`** *(prorated/sec)* | 512 MB RAM, 0.5 CPU, persistent disk support (`numInstances: 1`). |
| **3** | **Backend Persistent Disk** (`class10lms-staging-disk`) | `10 GB` SSD @ `/var/data/class10lms` (`$0.25/GB/mo`) | **`$2.50/mo`** | Daily encrypted snapshots included; can scale up later, cannot shrink; exclusive to Backend service. |
| **4** | **Frenzine Private Worker** (`class10-lms-frenzine-staging`) | `type: pserv`, `runtime: docker`, `region: singapore`, `plan: starter` | **`$7.00/mo`** *(prorated/sec)* | No free tier exists for Private Services (`pserv`); 512 MB RAM, 0.5 CPU; zero public URL. |
| **5** | **Admin Portal Static Site** (`class10-lms-admin-staging`) | `type: web`, `runtime: static`, `dist` | **`$0.00/mo`** *(base)* | Static sites have $0 instance charge; outbound bandwidth beyond account free allowance is `$0.15/GB`. |
| **6** | **Supabase Staging (`ycaouelfbmxxooaoytxt`)** | `class10-lms-staging` (`ap-northeast-2`) | **`$0.00/mo`** *(Free)* | Existing staging project (500 MB DB / 5 GB egress Free tier limits). |
| **7** | **Custom DNS (`staging-api.class10lms.in`)** | Registrar `CNAME` + Render Let's Encrypt TLS | **`$0.00/mo`** | Uses existing `class10lms.in` domain. |
| **--** | **Estimated Compute + Disk Baseline (Hobby Workspace)** | **Items 2 + 3 + 4** | **`~$16.50/mo`** | **Exceeds earlier `$9.50/mo` planning figure by `$7.00/mo`** due to dedicated Private Service; add `$25/mo` if account is on Pro workspace. |

---

## 2. Separate Storage Capacity Projections (Backend Persistent Disk vs Worker Temp)

### Key Separation Rule
- **Backend Persistent Disk (`/var/data/class10lms` — `10.0 GB` SSD):** Stores **permanent** MP4s (`offline_videos/`), admin PDFs (`resources/`), and short-lived inbound staging files (`tmp_jobs/`). Enforces **`OFFLINE_DISK_MIN_FREE_BYTES=536870912` (`512 MB`)** hard upload guard (`HTTP 507 INSUFFICIENT_DISK_SPACE`) + operational **`80%` (`8.0 GB`) alert ceiling** (`2.0 GB` headroom).
- **Frenzine Worker Temporary Filesystem (`/tmp/frenzine/worker_tmp` — ephemeral container disk):** Holds **only active / unconfirmed-retry jobs** (`<= 1` active job in staging via `FRENZINE_MAX_CONCURRENT_JOBS=1` + `FRENZINE_MAX_IMPORT_MB=256`). Bounded by **`FRENZINE_MAX_TEMP_MB=1024` (`1.0 GB` quota)**, wiped immediately after Backend `200`/`201` confirmation (`DELETE` / push confirmation), and swept every `5` minutes (`ttl = 1800s`).

### Assumed Average Video Sizes (Staging QA Benchmarks)
- **Assumption A (Short Staging QA / Demo Clips, ~2–5 min 720p–1080p MP4):** **`40 MB`** average per video.
- **Assumption B (Standard ~10 min Class 10 Lesson MP4 @ ~1 Mbps 720p):** **`75 MB`** average per video.
- Backend `resources/` allowance: `0.30 GB` (10 videos) / `0.50 GB` (50 videos) / `0.75 GB` (100 videos).
- Backend `tmp_jobs/` transient inbound peak: **`0.30 GB`** (`1` active stream `<= 256 MB`).

### Table A — Backend Permanent Disk (`10 GB` SSD, Alert Ceiling `8.0 GB`)
| Staging Video Count | Profile A (`40 MB` avg) Stored + PDFs + Inbound Peak | Profile B (`75 MB` avg) Stored + PDFs + Inbound Peak | Fits `10 GB` (< `80%` Ceiling)? |
| :---: | :---: | :---: | :---: |
| **10 videos** | `0.40 + 0.30 + 0.30 =` **`1.00 GB` (`10.0%`)** | `0.75 + 0.30 + 0.30 =` **`1.35 GB` (`13.5%`)** | **YES (Both Profiles)** |
| **50 videos** | `2.00 + 0.50 + 0.30 =` **`2.80 GB` (`28.0%`)** | `3.75 + 0.50 + 0.30 =` **`4.55 GB` (`45.5%`)** | **YES (Both Profiles)** |
| **100 videos** | `4.00 + 0.75 + 0.30 =` **`5.05 GB` (`50.5%`)** | `7.50 + 0.75 + 0.30 =` **`8.55 GB` (`85.5%`)** | **Profile A: YES**<br>**Profile B: EXCEEDS 80% CEILING** |

### Table B — Frenzine Temporary Processing Storage (`/tmp/frenzine/worker_tmp`, Quota `1.0 GB` / `FRENZINE_MAX_TEMP_MB=1024`)
Because Worker deletes each job directory immediately upon Backend `200`/`201` confirmation, **steady-state Worker storage after 10, 50, or 100 completed sequential imports stays at `0 MB`** regardless of total lesson count! Temporary footprint is strictly bounded by **peak in-flight / unconfirmed-retry queue depth**:

| Catalog Processed (Sequential Staging Imports) | Active In-Flight (`MAX_CONCURRENT=1`, `40–256 MB` clip + mux scratch `~2.2x`) | Worst-Case Preserved Failed-Upload Window (`<= 3` preserved retries before TTL `1800s` sweep) | Steady-State After Confirmation | Fits `1024 MB` Worker Temp Quota? |
| :---: | :---: | :---: | :---: | :---: |
| **10 videos** | `~90–560 MB` | `~120–225 MB` | **`0 MB`** | **YES (`PASS`)** |
| **50 videos** | `~90–560 MB` | `~120–225 MB` | **`0 MB`** | **YES (`PASS`)** |
| **100 videos** | `~90–560 MB` | `~120–225 MB` | **`0 MB`** | **YES (`PASS`)** |

> [!WARNING]
> **Full Production Catalog Reminder:** Staging `10 GB` disk fits QA samples (`<= 100` short `40 MB` clips or `<= 80` standard `75 MB` lessons). Full production `5 TB` catalogs require dedicated `>= 6.0 TB` (`6,000 GB`) persistent storage and higher compute/worker concurrency tiers.
