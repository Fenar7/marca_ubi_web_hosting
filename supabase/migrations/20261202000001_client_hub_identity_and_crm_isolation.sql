/**
 * Marca Ubi Enterprise Agency CRM & Client Hub Platform
 * Migration: 20261202000001_client_hub_identity_and_crm_isolation.sql
 * Sprint: 0 (Security Baseline, Domain Partitioning & Positive Role Isolation)
 * Description:
 *   1. Extends public.profiles roles ('employee', 'freelancer', 'client'), adds account_domain
 *      partitioning ('internal_crm' | 'client_hub') and 72h client_temp_password_expires_at.
 *   2. Enforces immutable role-domain consistency & empty allowed_tabs / zero financial feature
 *      permissions for 'client', 'employee', and 'freelancer' via CHECK constraints and
 *      trg_validate_client_isolation() (supporting clean cross-role downgrades).
 *   3. Creates authoritative STABLE SECURITY DEFINER identity predicates: is_super_admin(),
 *      is_active_crm_staff(), and is_active_profile_self(), and scopes current_user_role() /
 *      current_user_has_tab() strictly to internal_crm commercial roles.
 *   4. Hardens profiles_select_scoped, profiles_update_policy (immutable identity/domain cols),
 *      crm_team_directory, agency_settings, lead_sources, funnel_statuses, client_works, and
 *      work_activities against external Client and Delivery-only access.
 *   5. Replaces negative viewer guard in batch_update_lead_status() and tightens inquiry /
 *      works summary RPCs with account_domain = 'internal_crm' + positive allowlists.
 *   6. Extends chk_team_audit_actions for Client Hub credential lifecycle events.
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
    v_has_elevated_feature BOOLEAN := false;
BEGIN
    IF NEW.feature_permissions IS NOT NULL
       AND jsonb_typeof(NEW.feature_permissions) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'Profile Validation Error: feature_permissions must be a JSON object.'
            USING ERRCODE = '23514';
    END IF;

    IF NEW.feature_permissions IS NOT NULL THEN
        v_has_elevated_feature := EXISTS (
            SELECT 1
            FROM jsonb_each_text(NEW.feature_permissions) AS kv
            WHERE lower(btrim(kv.value)) = 'true'
        );
    END IF;

    IF NEW.role = 'client' THEN
        IF TG_OP = 'INSERT' THEN
            IF v_has_elevated_feature THEN
                RAISE EXCEPTION 'Client Isolation Violation: External client profiles cannot hold elevated feature_permissions.'
                    USING ERRCODE = '23514';
            END IF;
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
                IF v_has_elevated_feature
                   OR NEW.account_domain IS DISTINCT FROM 'client_hub'
                   OR NEW.allowed_tabs IS DISTINCT FROM '{}'::TEXT[]
                   OR NEW.feature_permissions IS DISTINCT FROM v_locked_permissions THEN
                    RAISE EXCEPTION 'Client Isolation Violation: External client isolation invariants cannot be relaxed.'
                        USING ERRCODE = '23514';
                END IF;
            ELSE
                -- Cross-role downgrade to client: block explicit new grants, then strip prior CRM permissions
                IF NEW.feature_permissions IS DISTINCT FROM OLD.feature_permissions AND v_has_elevated_feature THEN
                    RAISE EXCEPTION 'Client Isolation Violation: Cannot grant elevated feature_permissions while transitioning to client role.'
                        USING ERRCODE = '23514';
                END IF;
                IF NEW.allowed_tabs IS DISTINCT FROM OLD.allowed_tabs
                   AND NEW.allowed_tabs IS DISTINCT FROM '{}'::TEXT[] THEN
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
        IF TG_OP = 'INSERT' THEN
            IF v_has_elevated_feature THEN
                RAISE EXCEPTION 'Delivery Role Isolation Violation: employee/freelancer roles cannot hold CRM feature_permissions.'
                    USING ERRCODE = '23514';
            END IF;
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
                IF v_has_elevated_feature
                   OR NEW.allowed_tabs IS DISTINCT FROM '{}'::TEXT[]
                   OR NEW.feature_permissions IS DISTINCT FROM v_locked_permissions THEN
                    RAISE EXCEPTION 'Delivery Role Isolation Violation: Cannot grant CRM tabs or feature flags to delivery contributors.'
                        USING ERRCODE = '23514';
                END IF;
            ELSE
                -- Cross-role downgrade to delivery contributor: block explicit new grants, then strip prior CRM permissions
                IF NEW.feature_permissions IS DISTINCT FROM OLD.feature_permissions AND v_has_elevated_feature THEN
                    RAISE EXCEPTION 'Delivery Role Isolation Violation: Cannot grant CRM feature_permissions while transitioning to delivery contributor.'
                        USING ERRCODE = '23514';
                END IF;
                IF NEW.allowed_tabs IS DISTINCT FROM OLD.allowed_tabs
                   AND NEW.allowed_tabs IS DISTINCT FROM '{}'::TEXT[] THEN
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

REVOKE ALL ON FUNCTION public.validate_client_isolation() FROM PUBLIC, anon;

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

CREATE OR REPLACE FUNCTION public.is_active_profile_self()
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
    );
$$;

REVOKE ALL ON FUNCTION public.is_active_profile_self() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_profile_self() TO authenticated, service_role;

-- Restrict legacy current_user_role() & current_user_has_tab() to active internal CRM commercial staff
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT p.role
    FROM public.profiles AS p
    WHERE p.id = (SELECT auth.uid())
      AND p.status = 'active'
      AND p.account_domain = 'internal_crm'
      AND p.role IN ('admin', 'sales_manager', 'sales_executive', 'viewer');
$$;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.current_user_has_tab(p_tab TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    has_tab BOOLEAN;
BEGIN
    SELECT (p_tab = ANY(allowed_tabs))
    INTO has_tab
    FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND status = 'active'
      AND account_domain = 'internal_crm'
      AND role IN ('admin', 'sales_manager', 'sales_executive', 'viewer');

    RETURN COALESCE(has_tab, false);
END;
$$;

REVOKE ALL ON FUNCTION public.current_user_has_tab(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_has_tab(TEXT) TO authenticated, service_role;

-- 4. Harden profiles RLS (select + update) & crm_team_directory
DROP POLICY IF EXISTS "profiles_select_scoped" ON public.profiles;
CREATE POLICY "profiles_select_scoped" ON public.profiles
FOR SELECT TO authenticated
USING (
    (SELECT public.current_user_role()) IN ('admin', 'sales_manager')
    OR (
        id = (SELECT auth.uid())
        AND (SELECT public.is_active_profile_self())
    )
);

CREATE OR REPLACE FUNCTION public.self_update_preserves_locked_fields(
    p_id UUID,
    p_email TEXT,
    p_role TEXT,
    p_account_domain TEXT,
    p_status TEXT,
    p_job_title TEXT,
    p_invited_by UUID,
    p_created_at TIMESTAMPTZ,
    p_allowed_tabs TEXT[],
    p_feature_permissions JSONB,
    p_must_change_password BOOLEAN,
    p_last_login_at TIMESTAMPTZ,
    p_client_temp_password_expires_at TIMESTAMPTZ
)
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
          AND p.id = p_id
          AND p.status = 'active'
          AND p.email IS NOT DISTINCT FROM p_email
          AND p.role IS NOT DISTINCT FROM p_role
          AND p.account_domain IS NOT DISTINCT FROM p_account_domain
          AND p.status IS NOT DISTINCT FROM p_status
          AND p.job_title IS NOT DISTINCT FROM p_job_title
          AND p.invited_by IS NOT DISTINCT FROM p_invited_by
          AND p.created_at IS NOT DISTINCT FROM p_created_at
          AND p.allowed_tabs IS NOT DISTINCT FROM p_allowed_tabs
          AND p.feature_permissions IS NOT DISTINCT FROM p_feature_permissions
          AND p.must_change_password IS NOT DISTINCT FROM p_must_change_password
          AND p.last_login_at IS NOT DISTINCT FROM p_last_login_at
          AND p.client_temp_password_expires_at IS NOT DISTINCT FROM p_client_temp_password_expires_at
    );
$$;

REVOKE ALL ON FUNCTION public.self_update_preserves_locked_fields(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TIMESTAMPTZ, TEXT[], JSONB, BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.self_update_preserves_locked_fields(
    UUID, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TIMESTAMPTZ, TEXT[], JSONB, BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ
) TO authenticated, service_role;

DROP POLICY IF EXISTS "profiles_update_policy" ON public.profiles;
CREATE POLICY "profiles_update_policy" ON public.profiles
FOR UPDATE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        id = (SELECT auth.uid())
        AND (SELECT public.is_active_profile_self())
    )
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (
        SELECT public.self_update_preserves_locked_fields(
            id,
            email,
            role,
            account_domain,
            status,
            job_title,
            invited_by,
            created_at,
            allowed_tabs,
            feature_permissions,
            must_change_password,
            last_login_at,
            client_temp_password_expires_at
        )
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

-- 5. Lock CRM reference, settings, client_works & work_activities away from client/employee/freelancer roles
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

DROP POLICY IF EXISTS "client_works_select_policy" ON public.client_works;
CREATE POLICY "client_works_select_policy" ON public.client_works
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND p.role IN ('admin', 'sales_manager', 'sales_executive', 'viewer')
          AND (
              p.role IN ('admin', 'sales_manager', 'viewer')
              OR client_works.account_lead_id = p.id
              OR client_works.creative_lead_id = p.id
              OR client_works.tech_lead_id = p.id
              OR EXISTS (
                  SELECT 1
                  FROM public.leads AS l
                  WHERE l.id = client_works.lead_id
                    AND l.assigned_to = p.id
              )
          )
    )
);

DROP POLICY IF EXISTS "client_works_insert_policy" ON public.client_works;
CREATE POLICY "client_works_insert_policy" ON public.client_works
FOR INSERT TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND p.role IN ('admin', 'sales_manager')
    )
);

DROP POLICY IF EXISTS "client_works_update_policy" ON public.client_works;
CREATE POLICY "client_works_update_policy" ON public.client_works
FOR UPDATE TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND p.role IN ('admin', 'sales_manager', 'sales_executive')
          AND (
              p.role IN ('admin', 'sales_manager')
              OR p.id = client_works.account_lead_id
              OR p.id = client_works.creative_lead_id
              OR p.id = client_works.tech_lead_id
          )
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND p.role IN ('admin', 'sales_manager', 'sales_executive')
          AND (
              p.role IN ('admin', 'sales_manager')
              OR p.id = client_works.account_lead_id
              OR p.id = client_works.creative_lead_id
              OR p.id = client_works.tech_lead_id
          )
    )
);

DROP POLICY IF EXISTS "client_works_delete_policy" ON public.client_works;
CREATE POLICY "client_works_delete_policy" ON public.client_works
FOR DELETE TO authenticated
USING ((SELECT public.is_super_admin()));

DROP POLICY IF EXISTS "work_activities_select_policy" ON public.work_activities;
CREATE POLICY "work_activities_select_policy" ON public.work_activities
FOR SELECT TO authenticated
USING (
    (SELECT public.is_active_crm_staff())
    AND EXISTS (
        SELECT 1
        FROM public.client_works AS cw
        WHERE cw.id = work_activities.work_id
    )
);

DROP POLICY IF EXISTS "work_activities_insert_policy" ON public.work_activities;
CREATE POLICY "work_activities_insert_policy" ON public.work_activities
FOR INSERT TO authenticated
WITH CHECK (
    work_activities.actor_id = (SELECT auth.uid())
    AND EXISTS (
        SELECT 1
        FROM public.profiles AS p
        JOIN public.client_works AS cw ON cw.id = work_activities.work_id
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND p.role IN ('admin', 'sales_manager', 'sales_executive')
          AND (
              p.role IN ('admin', 'sales_manager')
              OR cw.account_lead_id = p.id
              OR cw.creative_lead_id = p.id
              OR cw.tech_lead_id = p.id
          )
    )
);

-- 6. Replace negative viewer check in batch_update_lead_status() & enforce domain in existing CRM RPCs
CREATE OR REPLACE FUNCTION public.batch_update_lead_status(
  p_lead_ids uuid[],
  p_status_id uuid,
  p_actor_id uuid,
  p_lost_reason text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_role text;
  v_actor_domain text;
  v_actor_name text;
  v_target_stage record;
  v_affected_count integer := 0;
  v_lead record;
  v_sanitized_note text := TRIM(COALESCE(p_note, ''));
  v_sanitized_lost text := NULLIF(TRIM(COALESCE(p_lost_reason, '')), '');
BEGIN
  IF auth.uid() IS NULL OR auth.uid() != p_actor_id THEN
    RAISE EXCEPTION 'Caller identity mismatch.' USING ERRCODE = '42501';
  END IF;

  SELECT role, account_domain, full_name
  INTO v_actor_role, v_actor_domain, v_actor_name
  FROM public.profiles
  WHERE id = p_actor_id AND status = 'active';

  IF NOT FOUND
     OR v_actor_domain IS DISTINCT FROM 'internal_crm'
     OR v_actor_role NOT IN ('admin', 'sales_manager', 'sales_executive') THEN
    RAISE EXCEPTION 'Privilege Violation: Active commercial CRM write role required.' USING ERRCODE = '42501';
  END IF;

  IF length(v_sanitized_note) > 2000 OR v_sanitized_note ~ '[<>]' OR regexp_replace(v_sanitized_note, E'[\n\r\t]', '', 'g') ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Invalid transition note parameters.' USING ERRCODE = '22023';
  END IF;

  IF v_sanitized_lost IS NOT NULL AND (length(v_sanitized_lost) > 500 OR v_sanitized_lost ~ '[<>]' OR regexp_replace(v_sanitized_lost, E'[\n\r\t]', '', 'g') ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'Invalid lost reason parameters.' USING ERRCODE = '22023';
  END IF;

  SELECT id, name, bucket INTO v_target_stage
  FROM public.funnel_statuses
  WHERE id = p_status_id AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target funnel status not found or inactive.' USING ERRCODE = '02000';
  END IF;

  IF v_target_stage.bucket = 'converted' THEN
    RAISE EXCEPTION 'Guarded conversion requires the dedicated atomic conversion workflow.' USING ERRCODE = '22023';
  END IF;

  FOR v_lead IN
    SELECT l.id, l.status_id, l.assigned_to, l.converted_at, fs.name AS current_stage_name, fs.bucket AS current_bucket
    FROM public.leads l
    JOIN public.funnel_statuses fs ON fs.id = l.status_id
    WHERE l.id = ANY(p_lead_ids)
    ORDER BY l.id ASC
    FOR UPDATE OF l
  LOOP
    IF v_actor_role = 'sales_executive' AND v_lead.assigned_to IS DISTINCT FROM p_actor_id THEN
      RAISE EXCEPTION 'Privilege Violation: Sales executives may only update deals assigned to their portfolio. Deal ID: %', v_lead.id USING ERRCODE = '42501';
    END IF;

    IF v_lead.converted_at IS NOT NULL OR v_lead.current_bucket = 'converted' THEN
      RAISE EXCEPTION 'Forbidden: Converted deals must be explicitly unlocked via Unlock & Revert before stage changes. Deal ID: %', v_lead.id USING ERRCODE = '42501';
    END IF;

    PERFORM set_config('app.skip_audit_trigger', 'true', true);

    UPDATE public.leads
    SET
      status_id = p_status_id,
      converted_at = CASE
        WHEN v_target_stage.bucket != 'converted' THEN NULL
        ELSE converted_at
      END,
      lost_reason = CASE
        WHEN v_target_stage.bucket = 'lost' THEN v_sanitized_lost
        ELSE NULL
      END,
      updated_at = NOW()
    WHERE id = v_lead.id;

    PERFORM set_config('app.skip_audit_trigger', 'false', true);

    INSERT INTO public.lead_activities (
      lead_id, actor_id, activity_type, description, metadata, created_at
    ) VALUES (
      v_lead.id,
      p_actor_id,
      'status_change',
      'Batch updated stage from ' || v_lead.current_stage_name || ' to ' || v_target_stage.name || ' by ' || v_actor_name ||
        CASE WHEN v_sanitized_note != '' THEN '. Note: ' || v_sanitized_note ELSE '' END,
      jsonb_build_object(
        'batch_mutation', true,
        'old_stage', v_lead.current_stage_name,
        'new_stage', v_target_stage.name,
        'new_status_name', v_target_stage.name,
        'new_status_id', p_status_id,
        'lost_reason', v_sanitized_lost
      ),
      NOW()
    );

    v_affected_count := v_affected_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'affected_count', v_affected_count,
    'target_status_name', v_target_stage.name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.batch_update_lead_status(uuid[], uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.batch_update_lead_status(uuid[], uuid, uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.inquiry_staff_role(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
    SELECT profile.role
    FROM public.profiles AS profile
    WHERE profile.id = p_user_id
      AND profile.status = 'active'
      AND profile.account_domain = 'internal_crm'
      AND profile.role IN ('admin', 'sales_manager', 'sales_executive', 'viewer')
      AND (profile.role = 'admin' OR CASE
          WHEN cardinality(profile.allowed_tabs) > 0 THEN 'ingestion' = ANY (profile.allowed_tabs)
          ELSE profile.role = 'sales_manager'
      END);
$$;

REVOKE ALL ON FUNCTION public.inquiry_staff_role(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.inquiry_can_access_leads(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = p_user_id
          AND profile.status = 'active'
          AND profile.account_domain = 'internal_crm'
          AND profile.role IN ('admin', 'sales_manager', 'sales_executive', 'viewer')
          AND (profile.role = 'admin' OR CASE
              WHEN cardinality(profile.allowed_tabs) > 0 THEN 'leads' = ANY (profile.allowed_tabs)
              ELSE profile.role IN ('sales_manager', 'sales_executive', 'viewer')
          END)
    );
$$;

REVOKE ALL ON FUNCTION public.inquiry_can_access_leads(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_works_workspace_summary(
    p_search TEXT DEFAULT NULL,
    p_health TEXT DEFAULT NULL,
    p_stage TEXT DEFAULT NULL,
    p_lead_member_id UUID DEFAULT NULL,
    p_account TEXT DEFAULT NULL,
    p_include_archived BOOLEAN DEFAULT false,
    p_due_soon BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role TEXT;
    v_domain TEXT;
    v_status TEXT;
    v_allowed_tabs TEXT[];
    v_can_view_financials BOOLEAN := false;
    v_search_esc TEXT;
    v_result JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;

    SELECT role, account_domain, status, allowed_tabs,
           CASE
               WHEN role = 'admin' THEN true
               ELSE COALESCE((feature_permissions->>'can_view_financials')::boolean, false)
           END
    INTO v_role, v_domain, v_status, v_allowed_tabs, v_can_view_financials
    FROM public.profiles
    WHERE id = v_uid;

    IF v_status IS DISTINCT FROM 'active'
       OR v_domain IS DISTINCT FROM 'internal_crm'
       OR v_role NOT IN ('admin', 'sales_manager', 'sales_executive', 'viewer')
       OR (v_role <> 'admin' AND NOT (
           CASE WHEN cardinality(v_allowed_tabs) > 0 THEN 'works' = ANY(v_allowed_tabs)
                ELSE v_role IN ('sales_manager', 'sales_executive', 'viewer')
           END
       )) THEN
        RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;

    IF p_search IS NOT NULL AND length(btrim(p_search)) > 0 THEN
        v_search_esc := '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';
    END IF;

    WITH visible AS (
        SELECT cw.*
        FROM public.client_works AS cw
        WHERE cw.is_sample = false
          AND (
              v_role IN ('admin', 'sales_manager', 'viewer')
              OR cw.account_lead_id = v_uid
              OR cw.creative_lead_id = v_uid
              OR cw.tech_lead_id = v_uid
              OR EXISTS (
                  SELECT 1 FROM public.leads l
                  WHERE l.id = cw.lead_id AND l.assigned_to = v_uid
              )
          )
    ),
    scoped AS (
        SELECT *
        FROM visible
        WHERE (p_include_archived OR archived_at IS NULL)
          AND (
              v_search_esc IS NULL
              OR client_name ILIKE v_search_esc ESCAPE '\'
              OR COALESCE(company, '') ILIKE v_search_esc ESCAPE '\'
              OR project_code ILIKE v_search_esc ESCAPE '\'
              OR service_scope ILIKE v_search_esc ESCAPE '\'
          )
          AND (
              p_lead_member_id IS NULL
              OR account_lead_id = p_lead_member_id
              OR creative_lead_id = p_lead_member_id
              OR tech_lead_id = p_lead_member_id
          )
          AND (
              p_account IS NULL
              OR length(btrim(p_account)) = 0
              OR COALESCE(NULLIF(btrim(company), ''), btrim(client_name)) = btrim(p_account)
          )
          AND (
              NOT COALESCE(p_due_soon, false)
              OR (
                  delivery_stage <> 'delivered'
                  AND target_delivery_date IS NOT NULL
                  AND target_delivery_date <= CURRENT_DATE + INTERVAL '14 days'
              )
          )
    ),
    health_scoped AS (
        SELECT *
        FROM scoped
        WHERE (
            p_health IS NULL
            OR p_health = 'all'
            OR (p_health = 'attention' AND health_status IN ('at_risk', 'blocked'))
            OR (p_health <> 'attention' AND health_status = p_health)
        )
    ),
    filtered AS (
        SELECT *
        FROM health_scoped
        WHERE (p_stage IS NULL OR p_stage = 'all' OR delivery_stage = p_stage)
    )
    SELECT jsonb_build_object(
        'total_active', (SELECT count(*)::int FROM visible WHERE archived_at IS NULL),
        'total_archived', (SELECT count(*)::int FROM visible WHERE archived_at IS NOT NULL),
        'needs_attention', (SELECT count(*)::int FROM visible WHERE archived_at IS NULL AND health_status IN ('at_risk', 'blocked')),
        'due_soon_or_overdue', (
            SELECT count(*)::int FROM visible
            WHERE archived_at IS NULL
              AND delivery_stage <> 'delivered'
              AND target_delivery_date IS NOT NULL
              AND target_delivery_date <= CURRENT_DATE + INTERVAL '14 days'
        ),
        'delivered_count', (SELECT count(*)::int FROM visible WHERE archived_at IS NULL AND delivery_stage = 'delivered'),
        'total_contract_value', CASE
            WHEN v_can_view_financials THEN COALESCE((SELECT sum(contract_value)::numeric FROM visible WHERE archived_at IS NULL), 0)
            ELSE 0
        END,
        'distinct_accounts_count', (
            SELECT count(DISTINCT COALESCE(NULLIF(btrim(company), ''), btrim(client_name)))::int
            FROM visible WHERE archived_at IS NULL
        ),
        'filtered_total', (SELECT count(*)::int FROM filtered),
        'stage_counts', jsonb_build_object(
            'kickoff', (SELECT count(*)::int FROM health_scoped WHERE delivery_stage = 'kickoff'),
            'strategy', (SELECT count(*)::int FROM health_scoped WHERE delivery_stage = 'strategy'),
            'design_ui_ux', (SELECT count(*)::int FROM health_scoped WHERE delivery_stage = 'design_ui_ux'),
            'development', (SELECT count(*)::int FROM health_scoped WHERE delivery_stage = 'development'),
            'review_qa', (SELECT count(*)::int FROM health_scoped WHERE delivery_stage = 'review_qa'),
            'delivered', (SELECT count(*)::int FROM health_scoped WHERE delivery_stage = 'delivered')
        )
    )
    INTO v_result;

    RETURN v_result;
END;
$$;

DROP FUNCTION IF EXISTS public.get_works_workspace_summary(TEXT, TEXT, TEXT, UUID, TEXT, BOOLEAN);
REVOKE ALL ON FUNCTION public.get_works_workspace_summary(TEXT, TEXT, TEXT, UUID, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_works_workspace_summary(TEXT, TEXT, TEXT, UUID, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

-- 7. Extend team_audit_logs action whitelist for Client Hub credential lifecycle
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
