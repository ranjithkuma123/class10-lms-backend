# SUPABASE SECURITY MIGRATION REPORT (PHASE B)

**Migration:** `supabase/migrations/012_student_identity_and_anti_sharing.sql`  
**Rollback:** `supabase/migrations/rollbacks/012_student_identity_and_anti_sharing.rollback.sql`  
**Status:** **Implemented & Verified on Disposable Local PostgreSQL (`PGlite`)**  
**Production Freeze:** Zero changes applied to production (`hxllgasepsxrpsonljct`) or staging remotes.

---

## 1. Schema Extensions & New Tables

### Core Table Extensions (Additive & Non-Destructive)
- **`public.profiles`:**
  - `phone_e164` (`CHECK ~ '^\+[1-9][0-9]{7,14}$'`), `phone_verified`, `phone_verified_at`, `phone_verification_method` (`unverified | otp_sms | otp_sandbox | admin_verified`).
  - Partial unique index `uq_profiles_phone_e164_verified` enforcing one verified E.164 mobile number per student account while preserving legacy unverified accounts.
  - `face_enrolled`, `face_enrolled_at`, `face_consent_at`, `face_consent_version`, `face_last_verified_at`, `last_login_ip`, `last_network_type`.
- **`public.user_devices` (`MAX_DEVICES_PER_STUDENT = 1`):**
  - `public_key_spki`, `public_key_fingerprint`, `key_algorithm` (`ECDSA_P256_SHA256`), `keystore_backed`, `hardware_attestation_level` (`strongbox | tee | software_or_unknown | web_ephemeral`), `binding_generation`, `revoked_by`, `revocation_reason`, `replaced_by_device_id`.
  - **Partial unique index `uq_user_devices_single_active_per_user`** on `(user_id) WHERE is_active = TRUE` — enforces single active device at the database engine level and eliminates concurrent first-registration TOCTOU races.
  - Partial unique index `uq_user_devices_active_key_fingerprint` preventing duplicate active public-key reuse.
- **`public.user_sessions` (Single Active Session):**
  - `supabase_session_id`, `network_type` (`wifi | cellular | ethernet | unknown`), `country_code`, `ip_change_count`, `last_ip_changed_at`, `device_challenge_verified_at`, `revoked_at`.
  - **Partial unique index `uq_user_sessions_single_active_per_user`** on `(user_id) WHERE is_revoked = FALSE` — guarantees at most one active session per student at any moment.

### New Tables
1. `public.mobile_verification_otps` — hashed OTP ledger with per-OTP attempt limits and expiration (`REVOKE ALL` from `anon, authenticated`).
2. `public.device_challenges` — single-use cryptographic nonces for Android Keystore ECDSA challenge-response (`REVOKE ALL` from `anon, authenticated`).
3. `public.device_replacement_requests` — student requests & admin approval/rejection ledger with partial unique constraint `uq_device_replace_one_pending` (`SELECT` own only; writes via trusted RPCs/Edge Functions).
4. `public.student_face_templates` — encrypted on-device biometric embedding storage (`REVOKE ALL` from `anon, authenticated`; zero raw face images).
5. `public.face_verification_attempts` — metadata-only outcomes (`passed | mismatch | liveness_failed | poor_lighting | multiple_faces | camera_unavailable | permission_denied | spoof_suspected | unsupported_device`), similarity/liveness scores (`SELECT` own only).
6. `public.student_network_logs` — public IP, country, `network_type`, IP change tracking, and non-blocking anomaly flags (`SELECT` own only).

---

## 2. RLS & Transactional Security Functions (`SECURITY DEFINER`)

- **RLS Verification Helpers:**
  - `public.has_verified_identity(UUID)`
  - `public.has_active_registered_device(UUID)`
  - `public.has_entitled_learning_access(UUID)` (combines verified identity + active subscription + active registered device)
- **Transactional Atomic RPCs (`service_role` / Edge-Function-Only):**
  - `public.rpc_register_verified_device_atomic(...)` — locks student row `FOR UPDATE`, binds Keystore public key fingerprint, blocks second-device & copied-app attempts (`denied_device_bound`) while keeping Device 1 intact, blocks self-reactivation of revoked devices (`denied_revoked_device`) unless an admin-approved replacement exists.
  - `public.rpc_activate_single_session_atomic(...)` — locks student row `FOR UPDATE`, ensures active device ownership, rejects competing device session creation, rotates same-device re-authentication atomically, and logs `student_network_logs` without auto-blocking mobile hotspot/Wi-Fi switches.
  - `public.rpc_decide_device_replacement(...)` — atomically revokes old device & active sessions on approval, logs immutable `admin_audit_logs` and `security_events`.
- **Privilege Hardening:**
  - Explicit `REVOKE ALL` on `mobile_verification_otps`, `device_challenges`, `student_face_templates`.
  - Explicit `REVOKE INSERT, UPDATE, DELETE` on `profiles`, `user_devices`, `subscriptions`, `device_replacement_requests`, `face_verification_attempts`, `student_network_logs` from `anon` and `authenticated`, paired with explicit `GRANT SELECT` where student self-read RLS applies.

---

## 3. Executed Local PostgreSQL Test Results (`PGlite`)

Executed via Vitest against disposable local PostgreSQL (`@electric-sql/pglite` v0.6.0):

```text
npx vitest run tests/phase_b_supabase_security_migration.test.js tests/phase8_staging_remediation.test.js

 ✓ tests/phase8_staging_remediation.test.js (4 tests) 11317ms
 ✓ tests/phase_b_supabase_security_migration.test.js (3 tests) 20010ms

 Test Files  2 passed (2)
      Tests  7 passed (7)
```

Verified behaviors:
1. Clean sequential execution of `001` through `012` + idempotent re-run of `012`.
2. E.164 regex check rejection + duplicate verified phone rejection (`uq_profiles_phone_e164_verified`).
3. Full rollback (`012_student_identity_and_anti_sharing.rollback.sql`) preserving core `profiles`/`subscriptions` rows, followed by clean re-application of `012`.
4. Database-enforced `MAX_DEVICES_PER_STUDENT=1` & single active session (`uq_user_devices_single_active_per_user`, `uq_user_sessions_single_active_per_user`), copied-app rejection, revoked-device self-reactivation block, hotspot IP switch non-blocking telemetry, and admin replacement approval.
5. `SET LOCAL ROLE authenticated` RLS isolation confirming students cannot query `mobile_verification_otps`, `device_challenges`, `student_face_templates`, `user_sessions`, `security_events`, cannot mutate `profiles`/`user_devices`, and cannot read other students' rows.

---

## 4. Feature Classification (Phase B)

| Component | Status |
| :--- | :--- |
| Migration `012_student_identity_and_anti_sharing.sql` & Rollback | **Implemented & Tested (Local PGlite)** |
| PostgreSQL Transactional Device & Session RPCs | **Implemented & Tested (Local PGlite)** |
| Strict RLS & Column/Table Privilege Hardening | **Implemented & Tested (Local PGlite)** |
| Staging / Production Remote DB Application | **Not Executed (Requires User Approval)** |
