-- Rollback for Migration 014: Student Login Challenge, SIM SNA, Face Login Assertions & Audit Logs
DROP POLICY IF EXISTS "identity_recovery_select_own" ON public.student_identity_recovery_requests;

DROP TABLE IF EXISTS public.student_identity_audit_logs CASCADE;
DROP TABLE IF EXISTS public.student_identity_recovery_requests CASCADE;
DROP TABLE IF EXISTS public.student_identity_verifications CASCADE;
DROP TABLE IF EXISTS public.student_sim_verification_attempts CASCADE;
DROP TABLE IF EXISTS public.student_login_challenges CASCADE;

DROP INDEX IF EXISTS public.idx_profiles_student_code_lower;

ALTER TABLE public.profiles
    DROP COLUMN IF EXISTS login_locked_until,
    DROP COLUMN IF EXISTS failed_login_attempts,
    DROP COLUMN IF EXISTS last_sim_carrier,
    DROP COLUMN IF EXISTS sim_verification_provider,
    DROP COLUMN IF EXISTS sim_verified_at,
    DROP COLUMN IF EXISTS sim_verified;
