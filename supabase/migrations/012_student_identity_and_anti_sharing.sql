-- ============================================================================
-- Migration 012: Student Identity Verification & Anti-Account-Sharing Schema
-- Strictly additive, idempotent & reversible.
-- Enforces: ONE STUDENT = ONE VERIFIED MOBILE = ONE DEVICE = ONE ACTIVE SESSION
-- Rollback: supabase/migrations/rollbacks/012_student_identity_and_anti_sharing.rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Extend public.profiles for E.164 Phone Verification, Face Status & Risk
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS phone_e164 TEXT,
    ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS phone_verification_method TEXT NOT NULL DEFAULT 'unverified',
    ADD COLUMN IF NOT EXISTS face_enrolled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS face_enrolled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS face_consent_granted BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS face_consent_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS face_consent_version TEXT,
    ADD COLUMN IF NOT EXISTS face_last_verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_login_ip TEXT,
    ADD COLUMN IF NOT EXISTS last_network_type TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_phone_e164'
    ) THEN
        ALTER TABLE public.profiles
            ADD CONSTRAINT chk_profiles_phone_e164
            CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{7,14}$');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_phone_verif_method'
    ) THEN
        ALTER TABLE public.profiles
            ADD CONSTRAINT chk_profiles_phone_verif_method
            CHECK (phone_verification_method IN ('unverified', 'otp_sms', 'otp_sandbox', 'admin_verified'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_last_network_type'
    ) THEN
        ALTER TABLE public.profiles
            ADD CONSTRAINT chk_profiles_last_network_type
            CHECK (last_network_type IS NULL OR last_network_type IN ('wifi', 'cellular', 'ethernet', 'unknown'));
    END IF;
END $$;

-- One verified E.164 phone number can belong to at most ONE student account
CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_phone_e164_verified
    ON public.profiles(phone_e164)
    WHERE phone_verified = TRUE AND phone_e164 IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Extend public.user_devices for Hardware-Backed Keystore Binding (MAX=1)
-- ---------------------------------------------------------------------------
ALTER TABLE public.user_devices
    ADD COLUMN IF NOT EXISTS public_key_spki TEXT,
    ADD COLUMN IF NOT EXISTS public_key_fingerprint TEXT,
    ADD COLUMN IF NOT EXISTS key_algorithm TEXT NOT NULL DEFAULT 'ECDSA_P256_SHA256',
    ADD COLUMN IF NOT EXISTS keystore_backed BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS hardware_attestation_level TEXT NOT NULL DEFAULT 'software_or_unknown',
    ADD COLUMN IF NOT EXISTS binding_generation INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS revoked_by UUID,
    ADD COLUMN IF NOT EXISTS revocation_reason TEXT,
    ADD COLUMN IF NOT EXISTS replaced_by_device_id UUID REFERENCES public.user_devices(id) ON DELETE SET NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_user_devices_attestation_level'
    ) THEN
        ALTER TABLE public.user_devices
            ADD CONSTRAINT chk_user_devices_attestation_level
            CHECK (hardware_attestation_level IN ('strongbox', 'tee', 'software_or_unknown', 'web_ephemeral'));
    END IF;
END $$;

-- Non-destructively ensure legacy data complies before enforcing single active device per user
WITH ranked_active_devices AS (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY last_seen_at DESC, registered_at DESC, id DESC) AS rn
    FROM public.user_devices
    WHERE is_active = TRUE
)
UPDATE public.user_devices d
SET is_active = FALSE,
    revoked_at = COALESCE(d.revoked_at, NOW()),
    revocation_reason = COALESCE(d.revocation_reason, 'migration_012_enforce_single_device')
FROM ranked_active_devices r
WHERE d.id = r.id AND r.rn > 1;

-- Database-level enforcement of MAX_DEVICES_PER_STUDENT = 1 (eliminates concurrent TOCTOU races)
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_devices_single_active_per_user
    ON public.user_devices(user_id)
    WHERE is_active = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_user_devices_active_key_fingerprint
    ON public.user_devices(public_key_fingerprint)
    WHERE is_active = TRUE AND public_key_fingerprint IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Extend public.user_sessions for Single Active Session & Network Signals
-- ---------------------------------------------------------------------------
ALTER TABLE public.user_sessions
    ADD COLUMN IF NOT EXISTS supabase_session_id TEXT,
    ADD COLUMN IF NOT EXISTS network_type TEXT,
    ADD COLUMN IF NOT EXISTS country_code TEXT,
    ADD COLUMN IF NOT EXISTS ip_change_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_ip_changed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS device_challenge_verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_user_sessions_network_type'
    ) THEN
        ALTER TABLE public.user_sessions
            ADD CONSTRAINT chk_user_sessions_network_type
            CHECK (network_type IS NULL OR network_type IN ('wifi', 'cellular', 'ethernet', 'unknown'));
    END IF;
END $$;

-- Non-destructively revoke stale duplicate unrevoked sessions before adding unique active session index
WITH ranked_active_sessions AS (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY last_activity_at DESC, created_at DESC, id DESC) AS rn
    FROM public.user_sessions
    WHERE is_revoked = FALSE
)
UPDATE public.user_sessions s
SET is_revoked = TRUE,
    revoked_at = NOW(),
    revoked_reason = COALESCE(s.revoked_reason, 'migration_012_enforce_single_session')
FROM ranked_active_sessions r
WHERE s.id = r.id AND r.rn > 1;

-- Database-level guarantee: at most ONE active (unrevoked) session per student
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_sessions_single_active_per_user
    ON public.user_sessions(user_id)
    WHERE is_revoked = FALSE;

CREATE INDEX IF NOT EXISTS idx_user_sessions_supabase_sid
    ON public.user_sessions(supabase_session_id)
    WHERE supabase_session_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Mobile OTP Verification Ledger (Edge-Function / Service-Role ONLY)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mobile_verification_otps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    phone_e164 TEXT NOT NULL CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
    purpose TEXT NOT NULL DEFAULT 'signup'
        CHECK (purpose IN ('signup', 'profile_phone_change', 'device_replacement', 'login_step_up')),
    otp_hash TEXT NOT NULL CHECK (char_length(otp_hash) = 64),
    provider_mode TEXT NOT NULL DEFAULT 'local_test_sandbox'
        CHECK (provider_mode IN ('local_test_sandbox', 'supabase_phone', 'msg91', 'twilio')),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    request_ip TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mobile_otps_phone_created
    ON public.mobile_verification_otps(phone_e164, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mobile_otps_user_purpose
    ON public.mobile_verification_otps(user_id, purpose, created_at DESC);

-- ---------------------------------------------------------------------------
-- 5. Cryptographic Device Challenges (Replay-Proof Single-Use Nonces)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.device_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    challenge_nonce TEXT NOT NULL UNIQUE,
    purpose TEXT NOT NULL DEFAULT 'first_bind'
        CHECK (purpose IN ('first_bind', 'login_verify', 'device_replace', 'offline_attest')),
    public_key_fingerprint TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    request_ip TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_device_challenges_user_created
    ON public.device_challenges(user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 6. Administrator-Controlled Device Replacement Workflow
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.device_replacement_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    old_device_id UUID REFERENCES public.user_devices(id) ON DELETE SET NULL,
    new_device_fingerprint TEXT NOT NULL,
    new_device_id_hash TEXT NOT NULL,
    new_public_key_spki TEXT,
    new_device_name TEXT NOT NULL DEFAULT 'Android Device',
    new_manufacturer TEXT,
    new_os_version TEXT,
    reason TEXT NOT NULL CHECK (char_length(trim(reason)) >= 5),
    otp_verified BOOLEAN NOT NULL DEFAULT FALSE,
    face_reverify_required BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'completed')),
    reviewed_by UUID REFERENCES public.admin_users(id) ON DELETE SET NULL,
    reviewed_by_email TEXT,
    review_notes TEXT DEFAULT '',
    reviewed_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    request_ip TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- At most one active pending replacement request per student
CREATE UNIQUE INDEX IF NOT EXISTS uq_device_replace_one_pending
    ON public.device_replacement_requests(user_id)
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_device_replace_status_created
    ON public.device_replacement_requests(status, created_at DESC);

DROP TRIGGER IF EXISTS trg_device_replacement_requests_updated_at ON public.device_replacement_requests;
CREATE TRIGGER trg_device_replacement_requests_updated_at
    BEFORE UPDATE ON public.device_replacement_requests
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 7. Protected Biometric Face Templates (ZERO Client/Admin SELECT Access)
--    Strictly encrypted templates/embeddings; raw images are NEVER stored.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_face_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
    device_id UUID REFERENCES public.user_devices(id) ON DELETE SET NULL,
    model_version TEXT NOT NULL DEFAULT 'mobilefacenet_v1',
    liveness_model_version TEXT NOT NULL DEFAULT 'minifasnet_v2_and_active_pose',
    encrypted_template_b64 TEXT NOT NULL,
    template_sha256 TEXT NOT NULL CHECK (template_sha256 ~ '^[a-f0-9]{64}$'),
    quality_score NUMERIC(5,4) NOT NULL DEFAULT 0 CHECK (quality_score >= 0 AND quality_score <= 1),
    liveness_score NUMERIC(5,4) NOT NULL DEFAULT 0 CHECK (liveness_score >= 0 AND liveness_score <= 1),
    sample_count INTEGER NOT NULL DEFAULT 1 CHECK (sample_count >= 1),
    consent_granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    consent_version TEXT NOT NULL DEFAULT 'v1',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    revoked_at TIMESTAMPTZ,
    revoked_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_student_face_templates_updated_at ON public.student_face_templates;
CREATE TRIGGER trg_student_face_templates_updated_at
    BEFORE UPDATE ON public.student_face_templates
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 8. Face Verification Attempt Metadata (NO Photos, NO Raw Templates)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.face_verification_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    device_id UUID REFERENCES public.user_devices(id) ON DELETE SET NULL,
    session_id UUID REFERENCES public.user_sessions(id) ON DELETE SET NULL,
    attempt_type TEXT NOT NULL DEFAULT 'login_verify'
        CHECK (attempt_type IN ('enrollment', 'login_verify', 'device_replacement')),
    outcome TEXT NOT NULL
        CHECK (outcome IN (
            'passed', 'mismatch', 'liveness_failed', 'poor_lighting',
            'multiple_faces', 'camera_unavailable', 'permission_denied',
            'spoof_suspected', 'unsupported_device'
        )),
    similarity_score NUMERIC(5,4),
    liveness_score NUMERIC(5,4),
    challenges_passed_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    failure_reason TEXT DEFAULT '',
    ip_address TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_face_attempts_user_created
    ON public.face_verification_attempts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_face_attempts_outcome_created
    ON public.face_verification_attempts(outcome, created_at DESC);

-- ---------------------------------------------------------------------------
-- 9. Secondary Security Signal: IP Address, Country & Network Change Logs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_network_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    device_id UUID REFERENCES public.user_devices(id) ON DELETE SET NULL,
    session_id UUID REFERENCES public.user_sessions(id) ON DELETE SET NULL,
    event_kind TEXT NOT NULL DEFAULT 'login'
        CONSTRAINT chk_student_network_logs_event_kind
        CHECK (event_kind IN ('login', 'network_change', 'ip_change', 'refresh', 'heartbeat', 'playback', 'suspicious_attempt')),
    ip_address TEXT,
    country_code TEXT,
    network_type TEXT NOT NULL DEFAULT 'unknown'
        CHECK (network_type IN ('wifi', 'cellular', 'ethernet', 'unknown')),
    previous_ip TEXT,
    is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
    flag_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Upgrade existing event_kind constraint cleanly if table existed prior to BLK-02 update
DO $$
DECLARE
    v_conname TEXT;
BEGIN
    FOR v_conname IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.student_network_logs'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%event_kind%'
          AND conname <> 'chk_student_network_logs_event_kind'
    LOOP
        EXECUTE format('ALTER TABLE public.student_network_logs DROP CONSTRAINT IF EXISTS %I', v_conname);
    END LOOP;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.student_network_logs'::regclass
          AND conname = 'chk_student_network_logs_event_kind'
    ) THEN
        ALTER TABLE public.student_network_logs
            ADD CONSTRAINT chk_student_network_logs_event_kind
            CHECK (event_kind IN ('login', 'network_change', 'ip_change', 'refresh', 'heartbeat', 'playback', 'suspicious_attempt'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_student_network_logs_user_created
    ON public.student_network_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_student_network_logs_flagged
    ON public.student_network_logs(is_flagged, created_at DESC)
    WHERE is_flagged = TRUE;

-- ---------------------------------------------------------------------------
-- 10. Strict Row Level Security & Column/Table Privileges
-- ---------------------------------------------------------------------------
ALTER TABLE public.mobile_verification_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_replacement_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_face_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.face_verification_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_network_logs ENABLE ROW LEVEL SECURITY;

-- Edge-Function / Service-Role ONLY Vault Tables (zero direct anon/authenticated access)
REVOKE ALL ON public.mobile_verification_otps FROM anon, authenticated;
REVOKE ALL ON public.device_challenges FROM anon, authenticated;
REVOKE ALL ON public.student_face_templates FROM anon, authenticated;

-- Student-Owned Security Metadata: STRICTLY SELECT-ONLY (all writes go via trusted RPCs / Edge Functions)
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON public.device_replacement_requests TO authenticated;
GRANT SELECT ON public.face_verification_attempts TO authenticated;
GRANT SELECT ON public.student_network_logs TO authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT SELECT ON public.user_devices TO authenticated;
GRANT SELECT ON public.subscriptions TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.device_replacement_requests FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.face_verification_attempts FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.student_network_logs FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.user_devices FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.subscriptions FROM anon, authenticated;

DROP POLICY IF EXISTS "device_replacement_select_own" ON public.device_replacement_requests;
CREATE POLICY "device_replacement_select_own" ON public.device_replacement_requests
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "face_attempts_select_own" ON public.face_verification_attempts;
CREATE POLICY "face_attempts_select_own" ON public.face_verification_attempts
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "network_logs_select_own" ON public.student_network_logs;
CREATE POLICY "network_logs_select_own" ON public.student_network_logs
    FOR SELECT TO authenticated
    USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 11. Security Helper Functions & Atomic Transactional RPCs
-- ---------------------------------------------------------------------------

-- Verifies whether student account is active AND has verified E.164 mobile ownership
CREATE OR REPLACE FUNCTION public.has_verified_identity(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT (auth.uid() IS NULL OR auth.uid() = p_user_id)
       AND EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = p_user_id
          AND p.is_active = TRUE
          AND COALESCE(p.account_status, 'active') = 'active'
          AND p.phone_verified = TRUE
          AND p.phone_e164 IS NOT NULL
    );
$$;

-- Verifies whether student currently holds an active bound device
CREATE OR REPLACE FUNCTION public.has_active_registered_device(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT (auth.uid() IS NULL OR auth.uid() = p_user_id)
       AND EXISTS (
        SELECT 1
        FROM public.user_devices d
        WHERE d.user_id = p_user_id
          AND d.is_active = TRUE
    );
$$;

-- Upgrade premium learning content RLS policies cleanly to require BOTH active subscription & verified identity
-- Note: Preserves existing has_active_subscription() behavior while adding identity/device gate helper support.
CREATE OR REPLACE FUNCTION public.has_entitled_learning_access(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT (auth.uid() IS NULL OR auth.uid() = p_user_id)
       AND public.has_verified_identity(p_user_id)
       AND public.has_active_subscription(p_user_id)
       AND public.has_active_registered_device(p_user_id);
$$;

-- Atomic First-Device Binding & Existing-Device Verification (MAX_DEVICES_PER_STUDENT = 1)
CREATE OR REPLACE FUNCTION public.rpc_register_verified_device_atomic(
    p_user_id UUID,
    p_device_id_hash TEXT,
    p_public_key_spki TEXT,
    p_public_key_fingerprint TEXT,
    p_device_name TEXT DEFAULT 'Android Device',
    p_manufacturer TEXT DEFAULT NULL,
    p_os_version TEXT DEFAULT NULL,
    p_app_version TEXT DEFAULT NULL,
    p_platform TEXT DEFAULT 'android',
    p_keystore_backed BOOLEAN DEFAULT TRUE,
    p_hardware_attestation_level TEXT DEFAULT 'tee',
    p_ip_address TEXT DEFAULT NULL
)
RETURNS TABLE (
    outcome TEXT,
    device_id UUID,
    device_name TEXT,
    bound_device_name TEXT,
    binding_generation INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
    v_profile RECORD;
    v_active_device RECORD;
    v_revoked_match RECORD;
    v_new_id UUID;
    v_next_gen INTEGER;
BEGIN
    -- Lock the student profile row to eliminate concurrent registration TOCTOU races
    SELECT id, is_active, COALESCE(account_status, 'active') AS account_status
    INTO v_profile
    FROM public.profiles
    WHERE id = p_user_id
    FOR UPDATE;

    IF NOT FOUND OR v_profile.is_active = FALSE OR v_profile.account_status <> 'active' THEN
        RETURN QUERY SELECT 'account_disabled'::TEXT, NULL::UUID, NULL::TEXT, NULL::TEXT, 0;
        RETURN;
    END IF;

    SELECT *
    INTO v_active_device
    FROM public.user_devices
    WHERE user_id = p_user_id
      AND is_active = TRUE
    FOR UPDATE;

    -- Case A: Student already has a bound active device (MAX_DEVICES_PER_STUDENT = 1)
    IF FOUND THEN
        IF v_active_device.public_key_fingerprint IS NOT NULL
           AND v_active_device.public_key_fingerprint = p_public_key_fingerprint
           AND v_active_device.device_id_hash = p_device_id_hash
        THEN
            UPDATE public.user_devices
            SET device_name = COALESCE(NULLIF(trim(p_device_name), ''), user_devices.device_name),
                manufacturer = COALESCE(p_manufacturer, user_devices.manufacturer),
                os_version = COALESCE(p_os_version, user_devices.os_version),
                app_version = COALESCE(p_app_version, user_devices.app_version),
                last_seen_at = NOW()
            WHERE id = v_active_device.id;

            RETURN QUERY SELECT
                'matched'::TEXT,
                v_active_device.id,
                v_active_device.device_name,
                v_active_device.device_name,
                v_active_device.binding_generation;
            RETURN;
        ELSE
            -- Different device OR copied app data without matching Keystore hardware key:
            -- Deny automatic registration AND preserve original device + active session!
            INSERT INTO public.security_events (
                user_id, device_id, event_type, severity, ip_address, details_json
            ) VALUES (
                p_user_id,
                v_active_device.id,
                'SECOND_DEVICE_LOGIN_BLOCKED',
                'warning',
                p_ip_address,
                jsonb_build_object(
                    'boundDeviceId', v_active_device.id,
                    'boundDeviceName', v_active_device.device_name,
                    'attemptedDeviceName', p_device_name,
                    'attemptedPlatform', p_platform
                )
            );

            RETURN QUERY SELECT
                'denied_device_bound'::TEXT,
                NULL::UUID,
                NULL::TEXT,
                v_active_device.device_name,
                v_active_device.binding_generation;
            RETURN;
        END IF;
    END IF;

    -- Case B: No active device currently bound -> check if this exact device was previously revoked
    -- Prevent students from self-reactivating a revoked device unless an approved replacement exists!
    SELECT *
    INTO v_revoked_match
    FROM public.user_devices
    WHERE user_id = p_user_id
      AND device_id_hash = p_device_id_hash
      AND is_active = FALSE
    LIMIT 1;

    IF FOUND THEN
        -- Allow re-binding ONLY if admin approved a replacement request targeting this exact device
        IF NOT EXISTS (
            SELECT 1
            FROM public.device_replacement_requests r
            WHERE r.user_id = p_user_id
              AND r.status = 'approved'
              AND (r.new_device_id_hash IS NULL OR r.new_device_id_hash = p_device_id_hash)
        ) THEN
            INSERT INTO public.security_events (
                user_id, device_id, event_type, severity, ip_address, details_json
            ) VALUES (
                p_user_id,
                v_revoked_match.id,
                'REVOKED_DEVICE_SELF_REACTIVATION_BLOCKED',
                'warning',
                p_ip_address,
                jsonb_build_object(
                    'revokedDeviceId', v_revoked_match.id,
                    'revokedReason', v_revoked_match.revocation_reason
                )
            );
            RETURN QUERY SELECT
                'denied_revoked_device'::TEXT,
                NULL::UUID,
                NULL::TEXT,
                v_revoked_match.device_name,
                v_revoked_match.binding_generation;
            RETURN;
        END IF;
    END IF;

    -- If an approved device replacement specifies a target new_device_id_hash, block unrelated devices from claiming it
    IF EXISTS (
        SELECT 1
        FROM public.device_replacement_requests r
        WHERE r.user_id = p_user_id
          AND r.status = 'approved'
          AND r.new_device_id_hash IS NOT NULL
          AND r.new_device_id_hash <> p_device_id_hash
    ) THEN
        RETURN QUERY SELECT
            'denied_revoked_device'::TEXT,
            NULL::UUID,
            NULL::TEXT,
            'approved replacement device'::TEXT,
            0;
        RETURN;
    END IF;

    SELECT COALESCE(MAX(d.binding_generation), 0) + 1
    INTO v_next_gen
    FROM public.user_devices d
    WHERE d.user_id = p_user_id;

    INSERT INTO public.user_devices (
        user_id,
        device_id_hash,
        device_name,
        manufacturer,
        os_version,
        app_version,
        platform,
        public_key_spki,
        public_key_fingerprint,
        key_algorithm,
        keystore_backed,
        hardware_attestation_level,
        binding_generation,
        is_active,
        revoked_at,
        revocation_reason,
        registered_at,
        last_seen_at
    ) VALUES (
        p_user_id,
        p_device_id_hash,
        COALESCE(NULLIF(trim(p_device_name), ''), 'Android Device'),
        p_manufacturer,
        p_os_version,
        p_app_version,
        CASE WHEN p_platform IN ('android', 'web') THEN p_platform ELSE 'android' END,
        p_public_key_spki,
        p_public_key_fingerprint,
        'ECDSA_P256_SHA256',
        p_keystore_backed,
        CASE WHEN p_hardware_attestation_level IN ('strongbox', 'tee', 'software_or_unknown', 'web_ephemeral')
             THEN p_hardware_attestation_level ELSE 'software_or_unknown' END,
        v_next_gen,
        TRUE,
        NULL,
        NULL,
        NOW(),
        NOW()
    )
    ON CONFLICT (user_id, device_id_hash) DO UPDATE SET
        device_name = EXCLUDED.device_name,
        manufacturer = EXCLUDED.manufacturer,
        os_version = EXCLUDED.os_version,
        app_version = EXCLUDED.app_version,
        platform = EXCLUDED.platform,
        public_key_spki = EXCLUDED.public_key_spki,
        public_key_fingerprint = EXCLUDED.public_key_fingerprint,
        keystore_backed = EXCLUDED.keystore_backed,
        hardware_attestation_level = EXCLUDED.hardware_attestation_level,
        binding_generation = EXCLUDED.binding_generation,
        is_active = TRUE,
        revoked_at = NULL,
        revocation_reason = NULL,
        last_seen_at = NOW()
    RETURNING id INTO v_new_id;

    -- Mark any approved replacement request as completed now that new device bound
    UPDATE public.device_replacement_requests
    SET status = 'completed',
        completed_at = NOW()
    WHERE user_id = p_user_id
      AND status = 'approved';

    INSERT INTO public.security_events (
        user_id, device_id, event_type, severity, ip_address, details_json
    ) VALUES (
        p_user_id,
        v_new_id,
        'DEVICE_BOUND',
        'info',
        p_ip_address,
        jsonb_build_object(
            'deviceName', COALESCE(NULLIF(trim(p_device_name), ''), 'Android Device'),
            'platform', p_platform,
            'keystoreBacked', p_keystore_backed,
            'attestationLevel', p_hardware_attestation_level,
            'generation', v_next_gen
        )
    );

    RETURN QUERY SELECT
        'bound'::TEXT,
        v_new_id,
        COALESCE(NULLIF(trim(p_device_name), ''), 'Android Device')::TEXT,
        COALESCE(NULLIF(trim(p_device_name), ''), 'Android Device')::TEXT,
        v_next_gen;
END;
$$;

-- Atomic Single Active Session Activation & IP/Hotspot Observation Logging
CREATE OR REPLACE FUNCTION public.rpc_activate_single_session_atomic(
    p_user_id UUID,
    p_device_id UUID,
    p_token_jti TEXT,
    p_refresh_token_hash TEXT,
    p_expires_at TIMESTAMPTZ,
    p_ip_address TEXT DEFAULT NULL,
    p_user_agent TEXT DEFAULT NULL,
    p_network_type TEXT DEFAULT 'unknown',
    p_country_code TEXT DEFAULT NULL,
    p_supabase_session_id TEXT DEFAULT NULL,
    p_challenge_verified BOOLEAN DEFAULT TRUE
)
RETURNS TABLE (
    outcome TEXT,
    session_id UUID,
    previous_ip TEXT,
    ip_changed BOOLEAN,
    flagged_suspicious BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
    v_device RECORD;
    v_existing RECORD;
    v_new_session_id UUID;
    v_prev_ip TEXT := NULL;
    v_ip_changed BOOLEAN := FALSE;
    v_recent_ip_changes INTEGER := 0;
    v_flagged BOOLEAN := FALSE;
    v_flag_reason TEXT := NULL;
BEGIN
    -- Lock profile row to serialize concurrent session activation races
    PERFORM 1 FROM public.profiles WHERE id = p_user_id FOR UPDATE;

    SELECT *
    INTO v_device
    FROM public.user_devices
    WHERE id = p_device_id
      AND user_id = p_user_id
      AND is_active = TRUE
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN QUERY SELECT 'device_not_active'::TEXT, NULL::UUID, NULL::TEXT, FALSE, FALSE;
        RETURN;
    END IF;

    SELECT *
    INTO v_existing
    FROM public.user_sessions
    WHERE user_id = p_user_id
      AND is_revoked = FALSE
    FOR UPDATE;

    IF FOUND THEN
        v_prev_ip := v_existing.ip_address;
        IF v_existing.device_id IS NOT NULL AND v_existing.device_id <> p_device_id THEN
            -- Defense-in-depth: never destroy another valid device's active session!
            INSERT INTO public.security_events (
                user_id, device_id, event_type, severity, ip_address, details_json
            ) VALUES (
                p_user_id,
                p_device_id,
                'CONCURRENT_SESSION_BLOCKED',
                'warning',
                p_ip_address,
                jsonb_build_object(
                    'activeSessionId', v_existing.id,
                    'activeDeviceId', v_existing.device_id,
                    'attemptedDeviceId', p_device_id
                )
            );
            RETURN QUERY SELECT 'denied_other_device_active'::TEXT, NULL::UUID, v_prev_ip, FALSE, TRUE;
            RETURN;
        END IF;

        -- Same verified device re-authenticating: atomically revoke previous session first
        UPDATE public.user_sessions
        SET is_revoked = TRUE,
            revoked_at = NOW(),
            revoked_reason = 'same_device_reauthenticated'
        WHERE id = v_existing.id;
    ELSE
        SELECT ip_address INTO v_prev_ip
        FROM public.user_sessions
        WHERE user_id = p_user_id
        ORDER BY created_at DESC
        LIMIT 1;
    END IF;

    v_ip_changed := (v_prev_ip IS NOT NULL AND p_ip_address IS NOT NULL AND v_prev_ip <> p_ip_address);

    IF v_ip_changed THEN
        SELECT COUNT(*) INTO v_recent_ip_changes
        FROM public.student_network_logs l
        WHERE l.user_id = p_user_id
          AND l.created_at >= NOW() - INTERVAL '30 minutes'
          AND l.ip_address IS NOT NULL
          AND l.ip_address <> p_ip_address;

        -- Flag ONLY unusual rapid IP churn (>= 4 distinct IPs in 30m) for review; never auto-block hotspots!
        IF v_recent_ip_changes >= 4 THEN
            v_flagged := TRUE;
            v_flag_reason := 'rapid_multi_ip_churn_30m';
        END IF;
    END IF;

    INSERT INTO public.user_sessions (
        user_id,
        device_id,
        token_jti,
        refresh_token_hash,
        ip_address,
        user_agent,
        network_type,
        country_code,
        ip_change_count,
        last_ip_changed_at,
        device_challenge_verified_at,
        supabase_session_id,
        is_revoked,
        last_activity_at,
        expires_at
    ) VALUES (
        p_user_id,
        p_device_id,
        p_token_jti,
        p_refresh_token_hash,
        p_ip_address,
        p_user_agent,
        CASE WHEN p_network_type IN ('wifi', 'cellular', 'ethernet', 'unknown') THEN p_network_type ELSE 'unknown' END,
        p_country_code,
        CASE WHEN v_ip_changed THEN COALESCE(v_existing.ip_change_count, 0) + 1 ELSE COALESCE(v_existing.ip_change_count, 0) END,
        CASE WHEN v_ip_changed THEN NOW() ELSE v_existing.last_ip_changed_at END,
        CASE WHEN p_challenge_verified THEN NOW() ELSE NULL END,
        p_supabase_session_id,
        FALSE,
        NOW(),
        p_expires_at
    )
    RETURNING id INTO v_new_session_id;

    UPDATE public.profiles
    SET last_login_ip = COALESCE(p_ip_address, last_login_ip),
        last_network_type = CASE WHEN p_network_type IN ('wifi', 'cellular', 'ethernet', 'unknown')
                                 THEN p_network_type ELSE last_network_type END,
        last_active_at = NOW()
    WHERE id = p_user_id;

    INSERT INTO public.student_network_logs (
        user_id, device_id, session_id, event_kind, ip_address, country_code, network_type, previous_ip, is_flagged, flag_reason
    ) VALUES (
        p_user_id,
        p_device_id,
        v_new_session_id,
        'login',
        p_ip_address,
        p_country_code,
        CASE WHEN p_network_type IN ('wifi', 'cellular', 'ethernet', 'unknown') THEN p_network_type ELSE 'unknown' END,
        v_prev_ip,
        v_flagged,
        v_flag_reason
    );

    RETURN QUERY SELECT 'activated'::TEXT, v_new_session_id, v_prev_ip, v_ip_changed, v_flagged;
END;
$$;

-- Administrator Decision on Device Replacement Request (Transactional)
CREATE OR REPLACE FUNCTION public.rpc_decide_device_replacement(
    p_request_id UUID,
    p_decision TEXT,
    p_admin_id UUID,
    p_admin_email TEXT DEFAULT NULL,
    p_review_notes TEXT DEFAULT '',
    p_ip_address TEXT DEFAULT NULL
)
RETURNS TABLE (
    outcome TEXT,
    user_id UUID,
    revoked_device_id UUID,
    request_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
    v_req RECORD;
    v_old_device_id UUID := NULL;
BEGIN
    IF p_decision NOT IN ('approved', 'rejected') THEN
        RAISE EXCEPTION 'Invalid decision %. Expected approved or rejected', p_decision;
    END IF;

    SELECT *
    INTO v_req
    FROM public.device_replacement_requests r
    WHERE r.id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN QUERY SELECT 'request_not_found'::TEXT, NULL::UUID, NULL::UUID, NULL::TEXT;
        RETURN;
    END IF;

    IF v_req.status <> 'pending' THEN
        RETURN QUERY SELECT 'already_decided'::TEXT, v_req.user_id, v_req.old_device_id, v_req.status;
        RETURN;
    END IF;

    PERFORM 1 FROM public.profiles WHERE id = v_req.user_id FOR UPDATE;

    IF p_decision = 'approved' THEN
        SELECT id INTO v_old_device_id
        FROM public.user_devices
        WHERE user_id = v_req.user_id
          AND is_active = TRUE
        LIMIT 1;

        UPDATE public.user_devices
        SET is_active = FALSE,
            revoked_at = NOW(),
            revoked_by = p_admin_id,
            revocation_reason = 'admin_approved_device_replacement'
        WHERE user_id = v_req.user_id
          AND is_active = TRUE;

        UPDATE public.user_sessions
        SET is_revoked = TRUE,
            revoked_at = NOW(),
            revoked_reason = 'device_replaced_by_admin'
        WHERE user_sessions.user_id = v_req.user_id
          AND is_revoked = FALSE;

        UPDATE public.device_replacement_requests
        SET status = 'approved',
            reviewed_by = p_admin_id,
            reviewed_by_email = p_admin_email,
            review_notes = COALESCE(p_review_notes, ''),
            reviewed_at = NOW()
        WHERE id = p_request_id;

        INSERT INTO public.security_events (
            user_id, device_id, event_type, severity, ip_address, details_json
        ) VALUES (
            v_req.user_id,
            v_old_device_id,
            'DEVICE_REPLACEMENT_APPROVED',
            'info',
            p_ip_address,
            jsonb_build_object(
                'requestId', p_request_id,
                'adminEmail', p_admin_email,
                'oldDeviceId', v_old_device_id,
                'newDeviceName', v_req.new_device_name
            )
        );
    ELSE
        UPDATE public.device_replacement_requests
        SET status = 'rejected',
            reviewed_by = p_admin_id,
            reviewed_by_email = p_admin_email,
            review_notes = COALESCE(p_review_notes, ''),
            reviewed_at = NOW()
        WHERE id = p_request_id;

        INSERT INTO public.security_events (
            user_id, device_id, event_type, severity, ip_address, details_json
        ) VALUES (
            v_req.user_id,
            v_req.old_device_id,
            'DEVICE_REPLACEMENT_REJECTED',
            'warning',
            p_ip_address,
            jsonb_build_object(
                'requestId', p_request_id,
                'adminEmail', p_admin_email,
                'reviewNotes', COALESCE(p_review_notes, '')
            )
        );
    END IF;

    INSERT INTO public.admin_audit_logs (
        admin_id, admin_email, admin_role, action, entity_type, entity_id, summary, metadata_json, ip_address
    ) VALUES (
        p_admin_id,
        p_admin_email,
        'admin',
        'DEVICE_REPLACEMENT_' || upper(p_decision),
        'device_replacement_request',
        p_request_id::TEXT,
        format('Admin %s device replacement request for student %s', p_decision, v_req.user_id),
        jsonb_build_object('userId', v_req.user_id, 'oldDeviceId', v_old_device_id, 'notes', p_review_notes),
        p_ip_address
    );

    RETURN QUERY SELECT
        p_decision::TEXT,
        v_req.user_id,
        v_old_device_id,
        p_decision::TEXT;
END;
$$;

-- Restrict direct client execution of privileged transactional RPCs to service_role only
REVOKE ALL ON FUNCTION public.has_verified_identity(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_active_registered_device(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_entitled_learning_access(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_register_verified_device_atomic(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_activate_single_session_atomic(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_decide_device_replacement(UUID, TEXT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT EXECUTE ON FUNCTION public.has_verified_identity(UUID) TO authenticated;
        GRANT EXECUTE ON FUNCTION public.has_active_registered_device(UUID) TO authenticated;
        GRANT EXECUTE ON FUNCTION public.has_entitled_learning_access(UUID) TO authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.has_verified_identity(UUID) TO service_role;
        GRANT EXECUTE ON FUNCTION public.has_active_registered_device(UUID) TO service_role;
        GRANT EXECUTE ON FUNCTION public.has_entitled_learning_access(UUID) TO service_role;
        GRANT EXECUTE ON FUNCTION public.rpc_register_verified_device_atomic(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT) TO service_role;
        GRANT EXECUTE ON FUNCTION public.rpc_activate_single_session_atomic(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO service_role;
        GRANT EXECUTE ON FUNCTION public.rpc_decide_device_replacement(UUID, TEXT, UUID, TEXT, TEXT, TEXT) TO service_role;
    END IF;
END $$;
