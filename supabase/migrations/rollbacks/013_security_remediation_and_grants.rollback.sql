-- ============================================================================
-- Rollback for Migration 013: Security Remediation, Least-Privilege Grants & Admin Bootstrap
-- Reverses helper function additions cleanly while preserving table data and
-- maintaining explicit RLS enablement from Migrations 002-012.
-- ============================================================================

REVOKE ALL ON FUNCTION public.rpc_bootstrap_staging_super_admin(UUID, TEXT, TEXT, TEXT, TEXT, TEXT)
    FROM PUBLIC, anon, authenticated, service_role;
DROP FUNCTION IF EXISTS public.rpc_bootstrap_staging_super_admin(UUID, TEXT, TEXT, TEXT, TEXT, TEXT);

DROP TRIGGER IF EXISTS trg_profiles_guard_role_escalation ON public.profiles;
REVOKE ALL ON FUNCTION public.guard_profile_role_escalation()
    FROM PUBLIC, anon, authenticated, service_role;
DROP FUNCTION IF EXISTS public.guard_profile_role_escalation();

-- Restore prior search_path values from Migrations 001, 002, and 012
ALTER FUNCTION public.set_updated_at() RESET search_path;

CREATE OR REPLACE FUNCTION public.has_active_subscription(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.subscriptions s
        WHERE s.user_id = p_user_id
          AND s.status = 'active'
          AND s.expires_at > NOW()
    );
$$;

ALTER FUNCTION public.has_verified_identity(UUID) SET search_path = public;
ALTER FUNCTION public.has_active_registered_device(UUID) SET search_path = public;
ALTER FUNCTION public.has_entitled_learning_access(UUID) SET search_path = public;
ALTER FUNCTION public.rpc_register_verified_device_atomic(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT, TEXT)
    SET search_path = public;
ALTER FUNCTION public.rpc_activate_single_session_atomic(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN)
    SET search_path = public;
ALTER FUNCTION public.rpc_decide_device_replacement(UUID, TEXT, UUID, TEXT, TEXT, TEXT)
    SET search_path = public;
