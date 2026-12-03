-- ============================================================================
-- Migration 014: Student Login Challenge, SIM SNA Verification,
--                Face Login Assertions, Identity Recovery & Audit Logs
-- Strictly additive, idempotent & reversible.
-- Enforces server-side pre-auth challenge state before Express JWT issuance.
-- Rollback: supabase/migrations/rollbacks/014_login_sim_and_face_identity.rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Extend public.profiles for SIM verification metadata & login lockout
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS sim_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS sim_verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS sim_verification_provider TEXT,
    ADD COLUMN IF NOT EXISTS last_sim_carrier TEXT,
    ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS login_locked_until TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_profiles_student_code_lower
    ON public.profiles(lower(student_code));

-- ---------------------------------------------------------------------------
-- 2. Pre-Authentication Login Challenges (Server-Side State Machine)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_login_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    challenge_token_hash TEXT NOT NULL UNIQUE CHECK (char_length(challenge_token_hash) = 64),
    nonce TEXT NOT NULL UNIQUE,
    device_id_hash TEXT NOT NULL,
    device_key_fingerprint TEXT,
    sim_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (sim_status IN ('pending', 'verified', 'otp_fallback_verified', 'failed', 'unavailable', 'skipped')),
    sim_assertion_id UUID,
    sim_verified_at TIMESTAMPTZ,
    face_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (face_status IN ('pending', 'verified', 'not_enrolled', 'recovery_pending', 'failed', 'skipped')),
    face_assertion_id UUID,
    face_verified_at TIMESTAMPTZ,
    device_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (device_status IN ('pending', 'verified', 'failed', 'blocked_limit', 'blocked_revoked')),
    device_verified_at TIMESTAMPTZ,
    subscription_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (subscription_status IN ('pending', 'active', 'expired', 'unpaid')),
    overall_status TEXT NOT NULL DEFAULT 'in_progress'
        CHECK (overall_status IN ('in_progress', 'ready_to_complete', 'completed', 'expired', 'failed', 'locked')),
    request_ip TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_login_challenges_user_created
    ON public.student_login_challenges(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_login_challenges_expires
    ON public.student_login_challenges(expires_at)
    WHERE consumed_at IS NULL;

DROP TRIGGER IF EXISTS trg_student_login_challenges_updated_at ON public.student_login_challenges;
CREATE TRIGGER trg_student_login_challenges_updated_at
    BEFORE UPDATE ON public.student_login_challenges
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. SIM-to-Registered-Mobile Verification Attempts (Server-Only Ledger)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_sim_verification_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    login_challenge_id UUID REFERENCES public.student_login_challenges(id) ON DELETE CASCADE,
    provider_name TEXT NOT NULL,
    provider_reference TEXT,
    registered_phone_e164 TEXT NOT NULL CHECK (registered_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
    verified_phone_e164 TEXT,
    carrier_name TEXT,
    network_type TEXT NOT NULL DEFAULT 'unknown',
    sim_slot_count INTEGER,
    is_roaming BOOLEAN,
    device_key_fingerprint TEXT,
    status TEXT NOT NULL DEFAULT 'initiated'
        CHECK (status IN ('initiated', 'pending', 'verified', 'mismatch', 'failed', 'unavailable', 'expired', 'replayed')),
    failure_reason TEXT NOT NULL DEFAULT '',
    callback_nonce TEXT,
    assertion_jti TEXT,
    verified_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    request_ip TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sim_attempts_user_created
    ON public.student_sim_verification_attempts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sim_attempts_challenge
    ON public.student_sim_verification_attempts(login_challenge_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sim_attempts_provider_ref
    ON public.student_sim_verification_attempts(provider_name, provider_reference)
    WHERE provider_reference IS NOT NULL;

DROP TRIGGER IF EXISTS trg_sim_attempts_updated_at ON public.student_sim_verification_attempts;
CREATE TRIGGER trg_sim_attempts_updated_at
    BEFORE UPDATE ON public.student_sim_verification_attempts
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Short-Lived Bound Identity Verification Assertions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_identity_verifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    login_challenge_id UUID NOT NULL REFERENCES public.student_login_challenges(id) ON DELETE CASCADE,
    verification_type TEXT NOT NULL
        CHECK (verification_type IN ('sim_sna', 'otp_fallback', 'face_liveness', 'device_ecdsa')),
    assertion_nonce TEXT NOT NULL UNIQUE,
    device_key_fingerprint TEXT,
    provider_reference TEXT,
    status TEXT NOT NULL DEFAULT 'issued'
        CHECK (status IN ('issued', 'consumed', 'revoked', 'expired')),
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_identity_verifications_challenge
    ON public.student_identity_verifications(login_challenge_id, verification_type);

-- ---------------------------------------------------------------------------
-- 5. Identity Recovery Requests (Camera/Appearance/SIM/Device Recovery)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_identity_recovery_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    recovery_type TEXT NOT NULL
        CHECK (recovery_type IN (
            'face_camera_unavailable',
            'face_appearance_changed',
            'face_permission_denied',
            'face_liveness_failed',
            'device_damaged',
            'sim_carrier_unsupported'
        )),
    reason TEXT NOT NULL CHECK (char_length(trim(reason)) >= 5),
    otp_verified BOOLEAN NOT NULL DEFAULT FALSE,
    device_key_fingerprint TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
    reviewed_by UUID REFERENCES public.admin_users(id) ON DELETE SET NULL,
    review_notes TEXT NOT NULL DEFAULT '',
    reviewed_at TIMESTAMPTZ,
    request_ip TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_identity_recovery_user_created
    ON public.student_identity_recovery_requests(user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_identity_recovery_updated_at ON public.student_identity_recovery_requests;
CREATE TRIGGER trg_identity_recovery_updated_at
    BEFORE UPDATE ON public.student_identity_recovery_requests
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Student Identity Audit Logs (Non-Sensitive Telemetry Only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_identity_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    login_challenge_id UUID REFERENCES public.student_login_challenges(id) ON DELETE SET NULL,
    device_key_fingerprint TEXT,
    event_type TEXT NOT NULL,
    stage TEXT NOT NULL
        CHECK (stage IN ('credentials', 'sim', 'face', 'device', 'subscription', 'session', 'recovery')),
    outcome TEXT NOT NULL
        CHECK (outcome IN ('success', 'failure', 'blocked', 'fallback', 'info')),
    reason_code TEXT,
    ip_address TEXT,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_identity_audit_user_created
    ON public.student_identity_audit_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_identity_audit_challenge
    ON public.student_identity_audit_logs(login_challenge_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 7. Strict RLS & Least-Privilege Privileges
-- ---------------------------------------------------------------------------
ALTER TABLE public.student_login_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_sim_verification_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_identity_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_identity_recovery_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_identity_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.student_login_challenges FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.student_sim_verification_attempts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.student_identity_verifications FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.student_identity_recovery_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.student_identity_audit_logs FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT SELECT ON public.student_identity_recovery_requests TO authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON public.student_login_challenges TO service_role;
        GRANT ALL ON public.student_sim_verification_attempts TO service_role;
        GRANT ALL ON public.student_identity_verifications TO service_role;
        GRANT ALL ON public.student_identity_recovery_requests TO service_role;
        GRANT ALL ON public.student_identity_audit_logs TO service_role;
    END IF;
END $$;

DROP POLICY IF EXISTS "identity_recovery_select_own" ON public.student_identity_recovery_requests;
CREATE POLICY "identity_recovery_select_own" ON public.student_identity_recovery_requests
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id);
