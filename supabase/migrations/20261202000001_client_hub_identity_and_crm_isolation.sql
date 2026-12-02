/**
 * Marca Ubi Enterprise Agency CRM & Client Hub Platform
 * Migration: 20261202000001_client_hub_identity_and_crm_isolation.sql
 * Sprint: 0 (Security Baseline, Domain Partitioning & Positive Role Isolation)
 * Description:
 *   1. Extends public.profiles roles ('employee', 'freelancer', 'client'), adds account_domain
 *      partitioning ('internal_crm' | 'client_hub') and 72h client_temp_password_expires_at.
 *   2. Enforces immutable role-domain consistency & empty allowed_tabs / zero financial feature
 *      permissions for 'client', 'employee', and 'freelancer' via CHECK constraints and
 *      trg_validate_client_isolation().
 *   3. Creates authoritative STABLE SECURITY DEFINER identity predicates: is_super_admin() and
 *      is_active_crm_staff() with pinned search_path.
 *   4. Hardens profiles_update_policy, crm_team_directory, agency_settings, lead_sources, and
 *      funnel_statuses against external Client and Delivery-only access.
 *   5. Extends chk_team_audit_actions for Client Hub credential lifecycle events.
 */

BEGIN;

-- 1. Extend public.profiles roles, account_domain & 72h client temp-password expiry
DO $$
DECLARE
    v_conname TEXT;
BEGIN
    FOR v_conname IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
        WHERE c.conrelid = 'public.profiles'::regclass
          AND c.contype = 'c'
          AND a.attname = 'role'
    LOOP
        EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', v_conname);
    END LOOP;
END $$;

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS account_domain TEXT NOT NULL DEFAULT 'internal_crm',
    ADD COLUMN IF NOT EXISTS client_temp_password_expires_at TIMESTAMPTZ;

ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS chk_profiles_role,
    DROP CONSTRAINT IF EXISTS chk_profiles_account_domain,
    DROP CONSTRAINT IF EXISTS chk_profiles_role_domain_consistency,
    DROP CONSTRAINT IF EXISTS chk_profiles_client_isolation,
    DROP CONSTRAINT IF EXISTS chk_profiles_delivery_isolation;

ALTER TABLE public.profiles
    ADD CONSTRAINT chk_profiles_role CHECK (
        role IN ('admin', 'sales_manager', 'sales_executive', 'viewer', 'employee', 'freelancer', 'client')
    ),
    ADD CONSTRAINT chk_profiles_account_domain CHECK (
        account_domain IN ('internal_crm', 'client_hub')
    ),
    ADD CONSTRAINT chk_profiles_role_domain_consistency CHECK (
        (role = 'client' AND account_domain = 'client_hub')
        OR (role <> 'client' AND account_domain = 'internal_crm')
    ),
    ADD CONSTRAINT chk_profiles_client_isolation CHECK (
        role <> 'client'
        OR (
            account_domain = 'client_hub'
            AND allowed_tabs = '{}'::TEXT[]
            AND feature_permissions = '{
                "can_view_financials": false,
                "can_export_data": false,
                "can_reassign_leads": false,
                "can_delete_records": false,
                "can_manage_team": false
            }'::jsonb
        )
    ),
    ADD CONSTRAINT chk_profiles_delivery_isolation CHECK (
        role NOT IN ('employee', 'freelancer')
        OR (
            account_domain = 'internal_crm'
            AND allowed_tabs = '{}'::TEXT[]
            AND feature_permissions = '{
                "can_view_financials": false,
                "can_export_data": false,
                "can_reassign_leads": false,
                "can_delete_records": false,
                "can_manage_team": false
            }'::jsonb
        )
    );

COMMENT ON COLUMN public.profiles.account_domain IS
    'Hard partition boundary separating internal agency personnel (internal_crm) from external portal clients (client_hub).';

COMMENT ON COLUMN public.profiles.client_temp_password_expires_at IS
    'Strict 72-hour expiration deadline for unactivated client temporary passwords issued during onboarding or credential resets.';

CREATE INDEX IF NOT EXISTS idx_profiles_account_domain_role_status
    ON public.profiles (account_domain, role, status);

CREATE INDEX IF NOT EXISTS idx_profiles_active_clients
    ON public.profiles (id)
    WHERE role = 'client' AND status = 'active';

-- 2. Strict client & delivery-contributor isolation trigger
CREATE OR REPLACE FUNCTION public.validate_client_isolation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_locked_permissions CONSTANT JSONB := '{
        "can_view_financials": false,
        "can_export_data": false,
        "can_reassign_leads": false,
        "can_delete_records": false,
        "can_manage_team": false
    }'::jsonb;
    v_default_tabs CONSTANT TEXT[] := ARRAY['command_center', 'leads', 'deals', 'works', 'tasks']::TEXT[];
    v_has_elevated_feature BOOLEAN;
BEGIN
    v_has_elevated_feature := EXISTS (
        SELECT 1
        FROM jsonb_each_text(COALESCE(NEW.feature_permissions, '{}'::jsonb)) AS kv
        WHERE lower(btrim(kv.value)) = 'true'
    );

    IF NEW.role = 'client' THEN
        IF v_has_elevated_feature THEN
            RAISE EXCEPTION 'Client Isolation Violation: External client profiles cannot hold elevated feature_permissions.'
                USING ERRCODE = '23514';
        END IF;

        IF TG_OP = 'INSERT' THEN
            IF NEW.allowed_tabs IS NOT NULL
               AND NEW.allowed_tabs <> '{}'::TEXT[]
               AND NEW.allowed_tabs <> v_default_tabs THEN
                RAISE EXCEPTION 'Client Isolation Violation: External client profiles must have empty allowed_tabs ({}).'
                    USING ERRCODE = '23514';
            END IF;

            NEW.account_domain := 'client_hub';
            NEW.allowed_tabs := '{}'::TEXT[];
            NEW.feature_permissions := v_locked_permissions;
        ELSE
            IF OLD.role = 'client' THEN
                IF NEW.account_domain IS DISTINCT FROM 'client_hub'
                   OR NEW.allowed_tabs IS DISTINCT FROM '{}'::TEXT[]
                   OR NEW.feature_permissions IS DISTINCT FROM v_locked_permissions THEN
                    RAISE EXCEPTION 'Client Isolation Violation: External client isolation invariants cannot be relaxed.'
                        USING ERRCODE = '23514';
                END IF;
            ELSE
                IF NEW.allowed_tabs IS DISTINCT FROM OLD.allowed_tabs
                   AND NEW.allowed_tabs <> '{}'::TEXT[] THEN
                    RAISE EXCEPTION 'Client Isolation Violation: Cannot grant CRM allowed_tabs while transitioning to client role.'
                        USING ERRCODE = '23514';
                END IF;
                NEW.account_domain := 'client_hub';
                NEW.allowed_tabs := '{}'::TEXT[];
                NEW.feature_permissions := v_locked_permissions;
            END IF;
        END IF;

        RETURN NEW;
    END IF;

    NEW.account_domain := 'internal_crm';

    -- Delivery-only internal roles (employee / freelancer) must never receive CRM pipeline tabs or financial flags
    IF NEW.role IN ('employee', 'freelancer') THEN
        IF v_has_elevated_feature THEN
            RAISE EXCEPTION 'Delivery Role Isolation Violation: employee/freelancer roles cannot hold CRM feature_permissions.'
                USING ERRCODE = '23514';
        END IF;

        IF TG_OP = 'INSERT' THEN
            IF NEW.allowed_tabs IS NOT NULL
               AND NEW.allowed_tabs <> '{}'::TEXT[]
               AND NEW.allowed_tabs <> v_default_tabs THEN
                RAISE EXCEPTION 'Delivery Role Isolation Violation: employee/freelancer profiles cannot hold CRM allowed_tabs.'
                    USING ERRCODE = '23514';
            END IF;
            NEW.allowed_tabs := '{}'::TEXT[];
            NEW.feature_permissions := v_locked_permissions;
        ELSE
            IF OLD.role IN ('employee', 'freelancer') THEN
                IF NEW.allowed_tabs IS DISTINCT FROM '{}'::TEXT[]
                   OR NEW.feature_permissions IS DISTINCT FROM v_locked_permissions THEN
                    RAISE EXCEPTION 'Delivery Role Isolation Violation: Cannot grant CRM tabs or feature flags to delivery contributors.'
                        USING ERRCODE = '23514';
                END IF;
            ELSE
                IF NEW.allowed_tabs IS DISTINCT FROM OLD.allowed_tabs
                   AND NEW.allowed_tabs <> '{}'::TEXT[] THEN
                    RAISE EXCEPTION 'Delivery Role Isolation Violation: Cannot grant CRM allowed_tabs while transitioning to delivery contributor role.'
                        USING ERRCODE = '23514';
                END IF;
                NEW.allowed_tabs := '{}'::TEXT[];
                NEW.feature_permissions := v_locked_permissions;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_client_isolation ON public.profiles;
CREATE TRIGGER trg_validate_client_isolation
    BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.validate_client_isolation();

-- 3. Authoritative STABLE SECURITY DEFINER base identity helpers
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.role = 'admin'
          AND p.account_domain = 'internal_crm'
    );
$$;

REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_active_crm_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND p.role IN ('admin', 'sales_manager', 'sales_executive', 'viewer')
    );
$$;

REVOKE ALL ON FUNCTION public.is_active_crm_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_crm_staff() TO authenticated, service_role;

-- 4. Harden profiles_update_policy & crm_team_directory
DROP POLICY IF EXISTS "profiles_update_policy" ON public.profiles;
CREATE POLICY "profiles_update_policy" ON public.profiles
FOR UPDATE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        id = (SELECT auth.uid())
        AND (SELECT p.status FROM public.profiles p WHERE p.id = (SELECT auth.uid())) = 'active'
    )
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (
        id = (SELECT auth.uid())
        AND (SELECT p.status FROM public.profiles p WHERE p.id = (SELECT auth.uid())) = 'active'
        AND role = (SELECT p.role FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND account_domain = (SELECT p.account_domain FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND status = (SELECT p.status FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND allowed_tabs = (SELECT p.allowed_tabs FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND feature_permissions = (SELECT p.feature_permissions FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND must_change_password = (SELECT p.must_change_password FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND client_temp_password_expires_at IS NOT DISTINCT FROM (SELECT p.client_temp_password_expires_at FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
    )
);

CREATE OR REPLACE VIEW public.crm_team_directory
WITH (security_barrier = true, security_invoker = false)
AS
SELECT id, full_name, role, avatar_url
FROM public.profiles
WHERE status = 'active'
  AND account_domain = 'internal_crm'
  AND role IN ('admin', 'sales_manager', 'sales_executive', 'viewer', 'employee', 'freelancer')
  AND (SELECT public.is_active_crm_staff());

REVOKE ALL ON public.crm_team_directory FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.crm_team_directory TO authenticated;

COMMENT ON VIEW public.crm_team_directory IS
    'Active CRM and delivery staff display projection: id, full name, role, avatar only; strictly visible to active commercial CRM staff.';

-- 5. Lock CRM reference & settings tables away from client/employee/freelancer roles
DROP POLICY IF EXISTS "agency_settings_select_policy" ON public.agency_settings;
CREATE POLICY "agency_settings_select_policy" ON public.agency_settings
FOR SELECT TO authenticated
USING ((SELECT public.is_active_crm_staff()));

DROP POLICY IF EXISTS "sources_select_all" ON public.lead_sources;
CREATE POLICY "sources_select_all" ON public.lead_sources
FOR SELECT TO authenticated
USING ((SELECT public.is_active_crm_staff()));

DROP POLICY IF EXISTS "statuses_select_all" ON public.funnel_statuses;
CREATE POLICY "statuses_select_all" ON public.funnel_statuses
FOR SELECT TO authenticated
USING ((SELECT public.is_active_crm_staff()));

-- 6. Extend team_audit_logs action whitelist for Client Hub credential lifecycle
ALTER TABLE public.team_audit_logs DROP CONSTRAINT IF EXISTS chk_team_audit_actions;
ALTER TABLE public.team_audit_logs DROP CONSTRAINT IF EXISTS team_audit_logs_action_check;
ALTER TABLE public.team_audit_logs
    ADD CONSTRAINT chk_team_audit_actions CHECK (action IN (
        'user_created',
        'role_changed',
        'user_suspended',
        'user_activated',
        'leads_bulk_reassigned',
        'password_reset_dispatched',
        'password_reset_completed',
        'permissions_updated',
        'update_agency_settings',
        'user_login',
        'sessions_revoked',
        'client_hub_provisioned',
        'client_hub_revoked',
        'hub_toggled',
        'hub_seat_provisioned',
        'hub_seat_revoked',
        'hub_kill_switch'
    ));

NOTIFY pgrst, 'reload schema';

COMMIT;
