-- ============================================================================
-- Rollback for Migration 012: Student Identity Verification & Anti-Sharing
-- Safely removes 012 tables, RPCs, indexes, and added security columns without
-- modifying core profiles, subscriptions, offline downloads, or curriculum data.
-- ============================================================================

-- 1. Drop Functions
DROP FUNCTION IF EXISTS public.rpc_decide_device_replacement(UUID, TEXT, UUID, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.rpc_activate_single_session_atomic(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.rpc_register_verified_device_atomic(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.has_entitled_learning_access(UUID);
DROP FUNCTION IF EXISTS public.has_active_registered_device(UUID);
DROP FUNCTION IF EXISTS public.has_verified_identity(UUID);

-- 2. Drop New Audit/Identity/Biometric Tables
DROP TABLE IF EXISTS public.student_network_logs;
DROP TABLE IF EXISTS public.face_verification_attempts;
DROP TABLE IF EXISTS public.student_face_templates;
DROP TRIGGER IF EXISTS trg_device_replacement_requests_updated_at ON public.device_replacement_requests;
DROP TABLE IF EXISTS public.device_replacement_requests;
DROP TABLE IF EXISTS public.device_challenges;
DROP TABLE IF EXISTS public.mobile_verification_otps;

-- 3. Drop Unique Partial Indexes & Constraints on Core Tables
DROP INDEX IF EXISTS public.idx_user_sessions_supabase_sid;
DROP INDEX IF EXISTS public.uq_user_sessions_single_active_per_user;
ALTER TABLE public.user_sessions
    DROP CONSTRAINT IF EXISTS chk_user_sessions_network_type,
    DROP COLUMN IF EXISTS supabase_session_id,
    DROP COLUMN IF EXISTS network_type,
    DROP COLUMN IF EXISTS country_code,
    DROP COLUMN IF EXISTS ip_change_count,
    DROP COLUMN IF EXISTS last_ip_changed_at,
    DROP COLUMN IF EXISTS device_challenge_verified_at,
    DROP COLUMN IF EXISTS revoked_at;

DROP INDEX IF EXISTS public.uq_user_devices_active_key_fingerprint;
DROP INDEX IF EXISTS public.uq_user_devices_single_active_per_user;
ALTER TABLE public.user_devices
    DROP CONSTRAINT IF EXISTS chk_user_devices_attestation_level,
    DROP COLUMN IF EXISTS public_key_spki,
    DROP COLUMN IF EXISTS public_key_fingerprint,
    DROP COLUMN IF EXISTS key_algorithm,
    DROP COLUMN IF EXISTS keystore_backed,
    DROP COLUMN IF EXISTS hardware_attestation_level,
    DROP COLUMN IF EXISTS binding_generation,
    DROP COLUMN IF EXISTS revoked_by,
    DROP COLUMN IF EXISTS revocation_reason,
    DROP COLUMN IF EXISTS replaced_by_device_id;

DROP INDEX IF EXISTS public.uq_profiles_phone_e164_verified;
ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS chk_profiles_phone_e164,
    DROP CONSTRAINT IF EXISTS chk_profiles_phone_verif_method,
    DROP CONSTRAINT IF EXISTS chk_profiles_last_network_type,
    DROP COLUMN IF EXISTS phone_e164,
    DROP COLUMN IF EXISTS phone_verified,
    DROP COLUMN IF EXISTS phone_verified_at,
    DROP COLUMN IF EXISTS phone_verification_method,
    DROP COLUMN IF EXISTS face_enrolled,
    DROP COLUMN IF EXISTS face_enrolled_at,
    DROP COLUMN IF EXISTS face_consent_granted,
    DROP COLUMN IF EXISTS face_consent_at,
    DROP COLUMN IF EXISTS face_consent_version,
    DROP COLUMN IF EXISTS face_last_verified_at,
    DROP COLUMN IF EXISTS last_login_ip,
    DROP COLUMN IF EXISTS last_network_type;
