# PHASE 15.1 — NEXT ACTIONS FOR PHASE 15.2 (AWAITING USER APPROVAL)

All local preparation on `staging` is complete and verified. **Stop here — do NOT execute Phase 15.2 until explicitly approved.**

---

## Remaining Blockers & Operator Sequence for Phase 15.2

1. **Approve Git Commit & Push to `origin/staging` (`main` Untouched):**
   - Review all modified/untracked files including `.gitignore` fix (`!frenzine downly/frenzine downly/requirements.txt`), backend, Frenzine worker, Dockerfile, Admin Portal, tests, and Phase 15.1 docs.
2. **Apply Migrations `001`–`011` on `class10-lms-staging` (`ycaouelfbmxxooaoytxt` ONLY):**
   - Confirm migrations `001`–`010` status on `ycaouelfbmxxooaoytxt`, then execute `supabase/migrations/011_video_import_jobs.sql` cleanly.
   - Insert initial staging `super_admin` record into `public.admin_users` using `hashPassword()` from `backend/src/services/adminRbac.js`.
3. **Verify Docker Container Build on Docker-Enabled Host / Render:**
   - Run the Docker build & verification commands from [PHASE_15_1_DOCKER_VALIDATION_REPORT.md](file:///d:/Downloads/Android%20apk%20file/PHASE_15_1_DOCKER_VALIDATION_REPORT.md).
4. **Provision / Configure Render Staging Service (`class10-lms-staging-api`) & `10 GB` SSD:**
   - Mount `/var/data/class10lms`, inject env vars from [backend/.env.staging.example](file:///d:/Downloads/Android%20apk%20file/backend/.env.staging.example) (confirming `SUBSCRIPTION_PLAN_CODE=CLASS10_ANNUAL_799`, `RAZORPAY_MODE=test`, and matching internal worker secret), and configure `staging-api.class10lms.in` CNAME + Render TLS.
5. **Deploy Staging Admin Portal & Build Staging Android QA APK:**
   - Deploy `admin-portal/dist` with `VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1/admin` and add its exact `https://` origin to `ALLOWED_ORIGINS`.
   - Build local Android QA APK (`VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1`) and execute the full 19-point Staging Test Plan (`PHASE_14_STAGING_TEST_PLAN.md`), including physical device Media3 playback, Airplane Mode, app restart, VLC/MX Player rejection, and `df -h /var/data/class10lms` monitoring.
