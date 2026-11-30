# PHASE 15.2 — STAGING STORAGE & CAPACITY PLAN

**Storage Policy:** Private Persistent Disk ONLY (`OFFLINE_VIDEO_STORAGE_PROVIDER=persistent_disk`, `VIDEO_STORAGE_PROVIDER=none`). Third-party cloud object storage (S3, R2, Supabase Storage, Firebase Storage) is strictly prohibited and blocked in [env.js](file:///d:/Downloads/Android%20apk%20file/backend/src/config/env.js) and [offlineStorageService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/offlineStorageService.js).  
**Allocated Staging Volume:** `10 GB` SSD (`10,240 MiB` nominal) mounted at `/var/data/class10lms` on `class10-lms-staging-api`.

---

## 1. Directory Isolation & Lifecycle Rules

### A. Backend Persistent Disk (`/var/data/class10lms`)
| Environment Variable | Container Path | Purpose & Retention |
| :--- | :--- | :--- |
| `VIDEO_STORAGE_ROOT` | `/var/data/class10lms` | Base root for staging persistent data |
| `OFFLINE_VIDEO_STORAGE_DIR` | `/var/data/class10lms/offline_videos` | Permanent verified MP4 master files (`<lessonId>/<uuid>_<quality>.mp4`). Never directly exposed via Express static middleware; served strictly via authorized HMAC `downloadToken` Byte-Range streams. |
| `OFFLINE_VIDEO_TEMP_DIR` | `/var/data/class10lms/tmp_jobs` | Ephemeral Node download/ffprobe staging (`job_<uuid>`). Immediately cleaned on job completion/failure; orphan sweep (`tempMaxAgeMs = 30 min`) prevents drift. |
| `RESOURCES_UPLOAD_DIR` | `/var/data/class10lms/resources` | Admin-uploaded study PDFs & notes. Enforced by `OfflineStorageService` to never overlap `OFFLINE_VIDEO_STORAGE_DIR` (`STORAGE_ISOLATION_VIOLATION`). |

### B. Frenzine Worker Ephemeral Scratch (`class10-lms-frenzine-staging`)
| Environment Variable | Container Path | Purpose & Retention |
| :--- | :--- | :--- |
| `FRENZINE_DATA_DIR` | `/tmp/frenzine` | Worker ephemeral data directory on isolated Private Service container |
| `FRENZINE_WORKER_TEMP_DIR` | `/tmp/frenzine/worker_tmp` | Temporary `yt-dlp` partial streams & `ffmpeg` mux outputs (`FRENZINE_MAX_IMPORT_MB=256`). Deleted immediately via `DELETE /api/internal/jobs/<id>` after LMS Backend streams the verified MP4; `worker_manager.prune_stale()` purges orphans `> 1800s` every `5` minutes. |

> [!NOTE]
> Even during Option 2 (single co-located container sharing `/var/data/class10lms`), placing `FRENZINE_WORKER_TEMP_DIR=/var/data/class10lms/worker_tmp` remains safe only with `FRENZINE_MAX_CONCURRENT_JOBS=1` and `FRENZINE_MAX_IMPORT_MB=256`.

---

## 2. Quantitative Capacity Projections (10 / 50 / 100 Staging QA Videos)

**Mandatory Safety Ceiling (`80%` Rule):** Keep steady-state + peak scratch usage below **`8.0 GB` (`80%` of `10 GB`)**, preserving **`2.0 GB` (`20%` headroom)** for ext4 journal/metadata overhead, concurrent student PDF uploads (`resources/`), and single-job temp muxing peak (`~0.60 GB` for `256 MB` source download + verified stream copy).

Fixed overhead allowances assumed below:
- **PDFs & Lesson Resources (`resources/`):** `0.30 GB` (10 videos) -> `0.50 GB` (50 videos) -> `0.75 GB` (100 videos).
- **Transient Temp Scratch (`tmp_jobs/`):** `0.60 GB` peak during active import (`1` concurrent job x `<= 256 MB` cap).

### Scenario A — Typical Short Staging QA / Topic Clips (~`40 MB` avg, 2–5 min 720p/1080p MP4)
| QA Video Count | Stored MP4 Size | `resources/` | `tmp_jobs/` Peak | Total Peak Used | Free Headroom (`10 GB`) | Fits `10 GB` (< `80%`)? |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **10 videos** | `0.40 GB` | `0.30 GB` | `0.60 GB` | **`1.30 GB` (`13.0%`)** | `8.70 GB` (`87.0%`) | **PASS (YES)** |
| **50 videos** | `2.00 GB` | `0.50 GB` | `0.60 GB` | **`3.10 GB` (`31.0%`)** | `6.90 GB` (`69.0%`) | **PASS (YES)** |
| **100 videos** | `4.00 GB` | `0.75 GB` | `0.60 GB` | **`5.35 GB` (`53.5%`)** | `4.65 GB` (`46.5%`) | **PASS (YES)** |

### Scenario B — Full 10-Minute SSC Lesson Videos (~`75 MB` avg @ ~1 Mbps 720p MP4)
| QA Video Count | Stored MP4 Size | `resources/` | `tmp_jobs/` Peak | Total Peak Used | Free Headroom (`10 GB`) | Fits `10 GB` (< `80%`)? |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **10 videos** | `0.75 GB` | `0.30 GB` | `0.60 GB` | **`1.65 GB` (`16.5%`)** | `8.35 GB` (`83.5%`) | **PASS (YES)** |
| **50 videos** | `3.75 GB` | `0.50 GB` | `0.60 GB` | **`4.85 GB` (`48.5%`)** | `5.15 GB` (`51.5%`) | **PASS (YES)** |
| **100 videos** | `7.50 GB` | `0.75 GB` | `0.60 GB` | **`8.85 GB` (`88.5%`)** | `1.15 GB` (`11.5%`) | **FAIL (EXCEEDS 80% CEILING)** |

### Scenario C — Long 30-Minute SSC Lectures (~`225 MB` avg @ ~1 Mbps 720p MP4)
| QA Video Count | Stored MP4 Size | `resources/` | `tmp_jobs/` Peak | Total Peak Used | Free Headroom (`10 GB`) | Fits `10 GB` (< `80%`)? |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **10 videos** | `2.25 GB` | `0.30 GB` | `0.60 GB` | **`3.15 GB` (`31.5%`)** | `6.85 GB` (`68.5%`) | **PASS (YES)** |
| **50 videos** | `11.25 GB` | `0.50 GB` | `0.60 GB` | **`12.35 GB` (`123.5%`)** | `-2.35 GB` | **FAIL (OUT OF DISK)** |
| **100 videos** | `22.50 GB` | `0.75 GB` | `0.60 GB` | **`23.85 GB` (`238.5%`)** | `-13.85 GB` | **FAIL (OUT OF DISK)** |

---

## 3. Capacity Guardrails & Production Growth Rule

1. **Staging Dataset Cap:** Under the `10 GB` staging SSD budget (`$2.50/mo`), limit staging to **either** up to **100 short QA clips (`<= 40 MB`)**, **<= 80 ten-minute videos (`<= 75 MB`)**, or **<= 25 thirty-minute lectures (`<= 225 MB`)**.
2. **Production Full-Catalog Reminder (5 TB Dataset):** Production `5 TB` of lesson videos (`~5,000 GB`) **must NEVER be targeted at the `10 GB` staging disk**; full production requires at least **`6.0 TB` (`6,000 GB`)** usable persistent storage (`5.0 TB` assets + `20%` headroom = `1.0 TB` reserve).
3. **Operational Monitoring:** [offlineStorageService.js](file:///d:/Downloads/Android%20apk%20file/backend/src/services/offlineStorageService.js#L92-L120) exposes `diskTotalBytes`, `diskAvailableBytes`, and `diskFreePercent` via `fs.statfsSync` on admin asset queries without exposing host filesystem paths. Treat `< 20%` free (`diskFreePercent < 20`) as a hard staging alert to stop importing new test videos or increase Render disk size.
