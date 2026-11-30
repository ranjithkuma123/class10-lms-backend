# PHASE 15.3 — RENDER REGION AVAILABILITY, PRIVATE NETWORKING & DB LATENCY PLAN

**Verification Basis:** Inspected official Render infrastructure documentation (`render.com/docs`) during Phase 15.3.  
**Remote Execution Status:** **ZERO remote resources provisioned or measured (`NOT TESTED` against live Singapore -> Seoul network yet).**

---

## 1. Render Region & Private Networking Verification

| Question | Verified Fact (Render Official Docs) | Impact on Staging |
| :--- | :--- | :--- |
| **Is Singapore the only Asia-Pacific Render region?** | **YES (`PASS`).** Render currently supports 5 regions globally: Oregon (`oregon`), Ohio (`ohio`), Virginia (`virginia`), Frankfurt (`frankfurt`), and **Singapore (`singapore`)**. Render regions cannot be changed after service creation. | Both Option 1 compute services must explicitly declare `region: singapore` from initial creation. |
| **Can both Backend and Frenzine run in Singapore?** | **YES (`PASS`).** Both `class10-lms-staging-api` (`type: web`, `runtime: docker`) and `class10-lms-frenzine-staging` (`type: pserv`, `runtime: docker`) specify `region: singapore` inside [render.staging.yaml](file:///d:/Downloads/Android%20apk%20file/render.staging.yaml). | Minimizes inter-service MP4 streaming latency and avoids egress across continents. |
| **Can they communicate over Render Private Network?** | **YES (`PASS`).** All Web Services and Private Services in the **same region (`singapore`)** and **same Render workspace** share an isolated private network. Private Services have zero `.onrender.com` public hostname. | Configured unidirectional Blueprint wiring: Backend uses `fromService` (`hostport`) -> `FRENZINE_WORKER_HOSTPORT`; Frenzine uses internal DNS `http://class10-lms-staging-api:10000` (avoiding Render Blueprint's circular-dependency DAG rejection!). |
| **Can Supabase Seoul (`ap-northeast-2`) be accessed securely from Singapore?** | **YES (`PASS`).** Supabase `class10-lms-staging` (`ycaouelfbmxxooaoytxt`) terminates TLS 1.2+ at `https://ycaouelfbmxxooaoytxt.supabase.co` using `SUPABASE_SERVICE_ROLE_KEY` server-side only. Existing Supabase region remains untouched. | Functional and encrypted over HTTPS; however, cross-region RTT (`Singapore <-> Seoul`) adds per-query latency that **must be measured after Phase 15.4 deployment**. |

---

## 2. Database Latency Measurement Plan (To Execute Post-Deployment — Status: `NOT TESTED`)

> [!IMPORTANT]
> Cross-region HTTPS latency between **Render Singapore (`singapore`)** and **Supabase Seoul (`ap-northeast-2`)** has **NOT** been measured yet. Do not treat staging API response times as acceptable until steps M1–M4 below record live percentiles.

Execute inside the deployed Render Singapore shell (`class10-lms-staging-api`) once approved for remote deployment:

1. **M1 — TLS/TCP & Health Endpoint Baseline (`10` samples):**
   ```bash
   for i in $(seq 1 10); do
     curl -o /dev/null -s -w "connect=%{time_connect}s tls=%{time_appconnect}s ttfb=%{time_starttransfer}s\n" \
       "https://ycaouelfbmxxooaoytxt.supabase.co/rest/v1/" -H "apikey: $SUPABASE_ANON_KEY"
   done
   ```
   - Record median (`p50`) and `p95` RTT (`time_starttransfer - time_appconnect`).
2. **M2 — Authenticated LMS Catalog & Offline Lease Queries (`20` sequential requests):**
   - Measure `GET /api/v1/student/dashboard`, `GET /api/v1/lessons/:lessonId`, and `POST /api/v1/downloads/lease/refresh` response durations from `staging-api.class10lms.in` logs.
   - Check how many round-trip PostgREST queries run per request (`supabase-js` HTTPS round trips multiply by cross-region RTT!).
3. **M3 — Target Staging SLO Guardrails:**
   - Single PostgREST RTT target: review if `> 120 ms` median causes compounded `400–800 ms` endpoint latency on multi-query routes.
   - Stream/Byte-Range downloads (`GET /api/v1/downloads/:id/stream`) read directly from local Render SSD `/var/data/class10lms/offline_videos/` after auth check, keeping byte streaming free of DB RTT per chunk.
4. **M4 — Mitigation Decision Gate:**
   - If multi-query catalog/dashboard endpoints exceed `> 800 ms p95` in live staging tests due to Singapore <-> Seoul round trips, batch/join queries in `supabaseStore.js` before wider beta rollout (without changing production or `ycaouelfbmxxooaoytxt` region).
