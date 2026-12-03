-- ============================================================================
-- Migration 013: Security Remediation, Least-Privilege Grants & Admin Bootstrap
-- Additive & idempotent hardening layer applied after Migrations 001-012.
-- Does NOT modify original migration files 001-012.
-- Rollback: supabase/migrations/rollbacks/013_security_remediation_and_grants.rollback.sql
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Harden trigger function search_path & least-privilege execution (001 finding)
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.set_updated_at() SET search_path = pg_catalog, public;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.set_updated_at() TO service_role;
    END IF;
END $$;

-- Harden built-in Supabase event trigger helper if present on hosted instance
DO $$
BEGIN
    IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
        REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
    END IF;
EXCEPTION
    WHEN insufficient_privilege OR undefined_object THEN
        NULL;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Remediate public.has_active_subscription(UUID) (002 finding)
--    - Adds strict caller ownership guard: (auth.uid() IS NULL OR auth.uid() = p_user_id)
--      preventing cross-tenant subscription enumeration over PostgREST RPC.
--    - Fixes safe search_path = pg_catalog, public.
--    - Revokes EXECUTE from PUBLIC and anon; grants exclusively to authenticated, service_role.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_active_subscription(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT (auth.uid() IS NULL OR auth.uid() = p_user_id)
       AND EXISTS (
        SELECT 1
        FROM public.subscriptions s
        WHERE s.user_id = p_user_id
          AND s.status = 'active'
          AND s.expires_at > NOW()
    );
$$;

REVOKE ALL ON FUNCTION public.has_active_subscription(UUID) FROM PUBLIC, anon;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT EXECUTE ON FUNCTION public.has_active_subscription(UUID) TO authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.has_active_subscription(UUID) TO service_role;
    END IF;
END $$;

-- Normalize search_path = pg_catalog, public across all Migration 012 SECURITY DEFINER functions
ALTER FUNCTION public.has_verified_identity(UUID) SET search_path = pg_catalog, public;
ALTER FUNCTION public.has_active_registered_device(UUID) SET search_path = pg_catalog, public;
ALTER FUNCTION public.has_entitled_learning_access(UUID) SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_register_verified_device_atomic(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT)
    SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_activate_single_session_atomic(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN)
    SET search_path = pg_catalog, public;
ALTER FUNCTION public.rpc_decide_device_replacement(UUID, TEXT, UUID, TEXT, TEXT, TEXT)
    SET search_path = pg_catalog, public;

-- Re-assert strict EXECUTE boundaries for all 012 functions
REVOKE ALL ON FUNCTION public.has_verified_identity(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_active_registered_device(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_entitled_learning_access(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_register_verified_device_atomic(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_activate_single_session_atomic(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_decide_device_replacement(UUID, TEXT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Defense-in-Depth Table & Default Privileges (Eliminate TRUNCATE / anon / writable defaults)
-- ---------------------------------------------------------------------------
-- Ensure future objects in schema public never receive implicit PUBLIC/anon/authenticated grants
DO $$
BEGIN
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
EXCEPTION
    WHEN insufficient_privilege THEN
        NULL;
END $$;

-- 3A. Zero direct client (PUBLIC/anon/authenticated) access on all 27 backend/vault/admin tables
DO $$
DECLARE
    v_tbl TEXT;
    v_vault_tables TEXT[] := ARRAY[
        'lesson_video_sources',
        'payment_transactions',
        'user_sessions',
        'lesson_mcqs',
        'playback_audit_logs',
        'security_events',
        'boards',
        'academic_years',
        'topics',
        'study_resources',
        'question_bank',
        'quizzes',
        'quiz_attempts',
        'exams',
        'exam_attempts',
        'notifications',
        'notification_recipients',
        'roles',
        'admin_users',
        'admin_sessions',
        'admin_audit_logs',
        'app_configurations',
        'lesson_video_assets',
        'video_import_jobs',
        'mobile_verification_otps',
        'device_challenges',
        'student_face_templates'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_vault_tables
    LOOP
        IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
            EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_tbl);
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
                EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', v_tbl);
            END IF;
        END IF;
    END LOOP;
END $$;

-- 3B. Strictly SELECT-only (with RLS policies) for authenticated on 20 student/catalog tables;
--     ZERO anon access and ZERO INSERT/UPDATE/DELETE/TRUNCATE/TRIGGER/REFERENCES for authenticated.
DO $$
DECLARE
    v_tbl TEXT;
    v_readonly_student_tables TEXT[] := ARRAY[
        'profiles',
        'subscriptions',
        'user_devices',
        'lesson_progress',
        'mcq_attempts',
        'subscription_plans',
        'subjects',
        'chapters',
        'lessons',
        'lesson_notes',
        'previous_exam_questions',
        'important_formulas',
        'student_gamification_profiles',
        'student_achievements',
        'student_video_downloads',
        'lesson_concepts',
        'lesson_revision_points',
        'device_replacement_requests',
        'face_verification_attempts',
        'student_network_logs'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_readonly_student_tables
    LOOP
        IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
            EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_tbl);
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', v_tbl);
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
                EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', v_tbl);
            END IF;
        END IF;
    END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Prevent Unauthorized Student Role Escalation on public.profiles
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_profile_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
BEGIN
    IF NEW.role IS DISTINCT FROM 'student' THEN
        IF v_jwt_role IN ('anon', 'authenticated')
           OR current_user IN ('anon', 'authenticated') THEN
            RAISE EXCEPTION 'Unauthorized attempt to assign privileged profile role %', NEW.role
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_profile_role_escalation() FROM PUBLIC, anon, authenticated;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.guard_profile_role_escalation() TO service_role;
    END IF;
END $$;

DROP TRIGGER IF EXISTS trg_profiles_guard_role_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_guard_role_escalation
    BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role_escalation();

-- ---------------------------------------------------------------------------
-- 5. Secure Staging / Initial Super-Admin Provisioning RPC (Service-Role ONLY)
--    Requirements enforced at DB transaction level:
--      1. Verifies intended Supabase Auth user exists in auth.users with matching ID + email.
--      2. Verifies email_confirmed_at IS NOT NULL (and unbanned / non-deleted when columns exist).
--      3. Permits single initial bootstrap only when zero active super_admins exist.
--      4. Rejects weak/plaintext/hardcoded passwords (requires scrypt:<32hex>:<128hex>).
--      5. Records immutable admin_audit_logs + security_events records atomically.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_bootstrap_staging_super_admin(
    p_auth_user_id UUID,
    p_email TEXT,
    p_full_name TEXT,
    p_password_hash TEXT,
    p_reason TEXT DEFAULT 'initial_staging_super_admin_bootstrap',
    p_ip_address TEXT DEFAULT NULL
)
RETURNS TABLE (
    outcome TEXT,
    admin_id UUID,
    email TEXT,
    role_code TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
#variable_conflict use_column
DECLARE
    v_norm_email TEXT := lower(trim(COALESCE(p_email, '')));
    v_norm_name TEXT := trim(COALESCE(p_full_name, ''));
    v_auth_row JSONB;
    v_auth_email TEXT;
    v_active_super_count INTEGER := 0;
BEGIN
    IF p_auth_user_id IS NULL THEN
        RAISE EXCEPTION 'p_auth_user_id is required' USING ERRCODE = '22023';
    END IF;
    IF v_norm_email = '' OR position('@' IN v_norm_email) = 0 THEN
        RAISE EXCEPTION 'Valid p_email is required' USING ERRCODE = '22023';
    END IF;
    IF char_length(v_norm_name) < 2 THEN
        RAISE EXCEPTION 'p_full_name must be at least 2 characters' USING ERRCODE = '22023';
    END IF;
    IF p_password_hash IS NULL OR p_password_hash !~ '^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$' THEN
        RAISE EXCEPTION 'p_password_hash must be a valid scrypt hash' USING ERRCODE = '22023';
    END IF;

    -- Serialize concurrent bootstrap calls and block privilege-escalation replay
    PERFORM pg_advisory_xact_lock(hashtext('c10lms:bootstrap_super_admin:v1'));

    SELECT COUNT(*) INTO v_active_super_count
    FROM public.admin_users a
    WHERE a.role_code = 'super_admin'
      AND a.is_active = TRUE;

    IF v_active_super_count > 0 THEN
        RAISE EXCEPTION 'An active super_admin already exists; bootstrap is single-use only'
            USING ERRCODE = '42501';
    END IF;

    -- Verify intended Supabase Auth user exists & matches both UUID and verified email
    SELECT to_jsonb(u)
    INTO v_auth_row
    FROM auth.users u
    WHERE u.id = p_auth_user_id;

    IF v_auth_row IS NULL THEN
        RAISE EXCEPTION 'Intended Supabase Auth user % not found in auth.users', p_auth_user_id
            USING ERRCODE = 'P0002';
    END IF;

    v_auth_email := lower(trim(COALESCE(v_auth_row->>'email', '')));
    IF v_auth_email <> v_norm_email THEN
        RAISE EXCEPTION 'Supabase Auth user email mismatch for %', p_auth_user_id
            USING ERRCODE = '42501';
    END IF;

    IF (v_auth_row ? 'email_confirmed_at') AND NULLIF(v_auth_row->>'email_confirmed_at', '') IS NULL THEN
        RAISE EXCEPTION 'Intended Supabase Auth user % email is not verified/confirmed', p_auth_user_id
            USING ERRCODE = '42501';
    END IF;

    IF (v_auth_row ? 'deleted_at') AND NULLIF(v_auth_row->>'deleted_at', '') IS NOT NULL THEN
        RAISE EXCEPTION 'Intended Supabase Auth user % has been deleted', p_auth_user_id
            USING ERRCODE = '42501';
    END IF;

    IF (v_auth_row ? 'banned_until')
       AND NULLIF(v_auth_row->>'banned_until', '') IS NOT NULL
       AND (v_auth_row->>'banned_until')::timestamptz > NOW() THEN
        RAISE EXCEPTION 'Intended Supabase Auth user % is currently banned', p_auth_user_id
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.roles r WHERE r.code = 'super_admin') THEN
        RAISE EXCEPTION 'Role super_admin does not exist in public.roles'
            USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.admin_users (
        id,
        full_name,
        email,
        password_hash,
        role_code,
        assigned_subject_ids,
        is_active
    ) VALUES (
        p_auth_user_id,
        v_norm_name,
        v_norm_email,
        p_password_hash,
        'super_admin',
        '[]'::jsonb,
        TRUE
    );

    INSERT INTO public.admin_audit_logs (
        admin_id,
        admin_email,
        admin_role,
        action,
        entity_type,
        entity_id,
        summary,
        metadata_json,
        ip_address
    ) VALUES (
        p_auth_user_id,
        v_norm_email,
        'super_admin',
        'BOOTSTRAP_SUPER_ADMIN',
        'admin_user',
        p_auth_user_id::TEXT,
        format('Bootstrapped initial super_admin tied to verified auth.users %s', p_auth_user_id),
        jsonb_build_object(
            'reason', COALESCE(NULLIF(trim(p_reason), ''), 'initial_staging_super_admin_bootstrap'),
            'authUserVerified', TRUE
        ),
        p_ip_address
    );

    INSERT INTO public.security_events (
        user_id,
        device_id,
        event_type,
        severity,
        ip_address,
        details_json
    ) VALUES (
        NULL,
        NULL,
        'SUPER_ADMIN_PROVISIONED',
        'critical',
        p_ip_address,
        jsonb_build_object(
            'adminId', p_auth_user_id,
            'email', v_norm_email,
            'roleCode', 'super_admin',
            'reason', COALESCE(NULLIF(trim(p_reason), ''), 'initial_staging_super_admin_bootstrap')
        )
    );

    RETURN QUERY SELECT
        'bootstrapped'::TEXT,
        p_auth_user_id,
        v_norm_email,
        'super_admin'::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_bootstrap_staging_super_admin(UUID, TEXT, TEXT, TEXT, TEXT, TEXT)
    FROM PUBLIC, anon, authenticated;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.rpc_bootstrap_staging_super_admin(UUID, TEXT, TEXT, TEXT, TEXT, TEXT)
            TO service_role;
    END IF;
END $$;
