/**
 * Marca Ubi Enterprise Agency CRM & Client Hub Platform
 * Migration: 20261202000002_client_hub_projects_safe_members_tasks.sql
 * Sprint: 1 (Core Relational Schema, Safe Projections, Squad Roster & Task Engine)
 * Description:
 *   1. Extends public.client_works with Client Hub governance flags (hub_enabled, dlp_client_mode,
 *      client_progress_percent) and preserves strict CRM-only RLS.
 *   2. Creates stripped public.hub_projects_safe projection synced via trigger (never exposes
 *      contract_value, lead_id, or internal agency notes).
 *   3. Creates public.work_members, public.work_tasks, and public.hub_task_internal_notes with
 *      role-based field locks and deterministic weighted progress synchronization.
 */

BEGIN;

-- 1. Extend public.client_works with Client Hub governance, DLP mode & deterministic progress
ALTER TABLE public.client_works
    ADD COLUMN IF NOT EXISTS hub_enabled BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS hub_enabled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS hub_enabled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS dlp_client_mode TEXT NOT NULL DEFAULT 'flag_and_alert',
    ADD COLUMN IF NOT EXISTS client_progress_percent SMALLINT NOT NULL DEFAULT 0;

ALTER TABLE public.client_works
    DROP CONSTRAINT IF EXISTS chk_client_works_progress_range,
    DROP CONSTRAINT IF EXISTS chk_client_works_dlp_client_mode;

ALTER TABLE public.client_works
    ADD CONSTRAINT chk_client_works_progress_range CHECK (client_progress_percent BETWEEN 0 AND 100),
    ADD CONSTRAINT chk_client_works_dlp_client_mode CHECK (dlp_client_mode IN ('hard_redact', 'flag_and_alert'));

CREATE INDEX IF NOT EXISTS idx_client_works_hub_enabled
    ON public.client_works (id, project_code)
    WHERE hub_enabled = true AND archived_at IS NULL;

REVOKE ALL ON public.client_works FROM PUBLIC, anon;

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
          AND (
              p.role IN ('admin', 'sales_manager')
              OR (
                  p.role = 'sales_executive'
                  AND (
                      p.id = client_works.account_lead_id
                      OR p.id = client_works.creative_lead_id
                      OR p.id = client_works.tech_lead_id
                  )
              )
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
          AND (
              p.role IN ('admin', 'sales_manager')
              OR (
                  p.role = 'sales_executive'
                  AND (
                      p.id = client_works.account_lead_id
                      OR p.id = client_works.creative_lead_id
                      OR p.id = client_works.tech_lead_id
                  )
              )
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

-- 2. Stripped Read Projection: public.hub_projects_safe (omits contract_value, lead_id, and internal notes)
CREATE TABLE IF NOT EXISTS public.hub_projects_safe (
    work_id UUID PRIMARY KEY REFERENCES public.client_works(id) ON DELETE CASCADE,
    project_code TEXT NOT NULL UNIQUE,
    client_display_name TEXT NOT NULL,
    company TEXT,
    service_scope TEXT NOT NULL,
    delivery_stage TEXT NOT NULL CHECK (
        delivery_stage IN ('kickoff', 'strategy', 'design_ui_ux', 'development', 'review_qa', 'delivered')
    ),
    health_status TEXT NOT NULL CHECK (
        health_status IN ('on_track', 'at_risk', 'blocked', 'completed')
    ),
    client_progress_percent SMALLINT NOT NULL DEFAULT 0 CHECK (client_progress_percent BETWEEN 0 AND 100),
    hub_enabled BOOLEAN NOT NULL DEFAULT false,
    dlp_client_mode TEXT NOT NULL DEFAULT 'flag_and_alert' CHECK (dlp_client_mode IN ('hard_redact', 'flag_and_alert')),
    hub_enabled_at TIMESTAMPTZ,
    milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
    deliverables_url TEXT,
    kickoff_date DATE NOT NULL,
    target_delivery_date DATE,
    archived_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hub_projects_safe_code ON public.hub_projects_safe (project_code);
CREATE INDEX IF NOT EXISTS idx_hub_projects_safe_active_hub ON public.hub_projects_safe (hub_enabled, archived_at, updated_at DESC);

REVOKE ALL ON public.hub_projects_safe FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.hub_projects_safe TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_client_works_hub_toggle()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, auth, pg_temp
AS $$
BEGIN
    IF current_setting('role', true) IN ('authenticated', 'anon')
       AND NOT public.is_super_admin()
       AND pg_trigger_depth() <= 1 THEN
        IF (TG_OP = 'INSERT' AND (
               NEW.hub_enabled = true
               OR NEW.hub_enabled_at IS NOT NULL
               OR NEW.hub_enabled_by IS NOT NULL
               OR NEW.dlp_client_mode IS DISTINCT FROM 'flag_and_alert'
           ))
           OR (TG_OP = 'UPDATE' AND (
               NEW.hub_enabled IS DISTINCT FROM OLD.hub_enabled
               OR NEW.dlp_client_mode IS DISTINCT FROM OLD.dlp_client_mode
               OR NEW.hub_enabled_at IS DISTINCT FROM OLD.hub_enabled_at
               OR NEW.hub_enabled_by IS DISTINCT FROM OLD.hub_enabled_by
           )) THEN
            RAISE EXCEPTION 'Only Super Admin may enable, disable, or change DLP mode for Client Hub access.'
                USING ERRCODE = '42501';
        END IF;

        IF TG_OP = 'UPDATE'
           AND NEW.client_progress_percent IS DISTINCT FROM OLD.client_progress_percent
           AND NEW.milestones IS NOT DISTINCT FROM OLD.milestones THEN
            RAISE EXCEPTION 'client_progress_percent is server-computed and cannot be manually overwritten.'
                USING ERRCODE = '42501';
        END IF;

        IF TG_OP = 'INSERT' THEN
            NEW.hub_enabled := false;
            NEW.dlp_client_mode := 'flag_and_alert';
            NEW.hub_enabled_at := NULL;
            NEW.hub_enabled_by := NULL;
            NEW.client_progress_percent := 0;
        END IF;
    ELSE
        IF NEW.hub_enabled = true AND (TG_OP = 'INSERT' OR NOT COALESCE(OLD.hub_enabled, false)) THEN
            NEW.hub_enabled_at := timezone('utc'::text, now());
            NEW.hub_enabled_by := COALESCE(auth.uid(), NEW.hub_enabled_by);
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_client_works_hub_toggle() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_guard_client_works_hub_toggle ON public.client_works;
CREATE TRIGGER trg_guard_client_works_hub_toggle
    BEFORE INSERT OR UPDATE ON public.client_works
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_client_works_hub_toggle();

CREATE OR REPLACE FUNCTION public.sync_hub_projects_safe()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_sanitized_milestones JSONB := '[]'::jsonb;
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM public.hub_projects_safe WHERE work_id = OLD.id;
        RETURN OLD;
    END IF;

    IF NEW.is_sample THEN
        DELETE FROM public.hub_projects_safe WHERE work_id = NEW.id;
        RETURN NEW;
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', m->>'id',
                'title', m->>'title',
                'status', COALESCE(m->>'status', 'pending'),
                'weight_percent', m->'weight_percent',
                'due_date', m->'due_date',
                'completed_at', m->'completed_at',
                'deliverable_url', m->'deliverable_url'
            )
            ORDER BY ord
        ),
        '[]'::jsonb
    )
    INTO v_sanitized_milestones
    FROM jsonb_array_elements(COALESCE(NEW.milestones, '[]'::jsonb)) WITH ORDINALITY AS t(m, ord)
    WHERE COALESCE((m->>'is_client_visible')::boolean, true) = true;

    INSERT INTO public.hub_projects_safe (
        work_id, project_code, client_display_name, company, service_scope,
        delivery_stage, health_status, client_progress_percent, hub_enabled, dlp_client_mode,
        hub_enabled_at, milestones, deliverables_url, kickoff_date,
        target_delivery_date, archived_at, created_at, updated_at
    ) VALUES (
        NEW.id, NEW.project_code, COALESCE(NULLIF(btrim(NEW.company), ''), NEW.client_name),
        NEW.company, NEW.service_scope, NEW.delivery_stage, NEW.health_status,
        NEW.client_progress_percent, NEW.hub_enabled, NEW.dlp_client_mode,
        NEW.hub_enabled_at, v_sanitized_milestones, NEW.deliverables_url, NEW.kickoff_date,
        NEW.target_delivery_date, NEW.archived_at, NEW.created_at, NEW.updated_at
    )
    ON CONFLICT (work_id) DO UPDATE SET
        project_code = EXCLUDED.project_code,
        client_display_name = EXCLUDED.client_display_name,
        company = EXCLUDED.company,
        service_scope = EXCLUDED.service_scope,
        delivery_stage = EXCLUDED.delivery_stage,
        health_status = EXCLUDED.health_status,
        client_progress_percent = EXCLUDED.client_progress_percent,
        hub_enabled = EXCLUDED.hub_enabled,
        dlp_client_mode = EXCLUDED.dlp_client_mode,
        hub_enabled_at = EXCLUDED.hub_enabled_at,
        milestones = EXCLUDED.milestones,
        deliverables_url = EXCLUDED.deliverables_url,
        kickoff_date = EXCLUDED.kickoff_date,
        target_delivery_date = EXCLUDED.target_delivery_date,
        archived_at = EXCLUDED.archived_at,
        updated_at = EXCLUDED.updated_at;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_hub_projects_safe() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_sync_hub_projects_safe ON public.client_works;
CREATE TRIGGER trg_sync_hub_projects_safe
    AFTER INSERT OR UPDATE OR DELETE ON public.client_works
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_hub_projects_safe();

INSERT INTO public.hub_projects_safe (
    work_id, project_code, client_display_name, company, service_scope,
    delivery_stage, health_status, client_progress_percent, hub_enabled, dlp_client_mode,
    hub_enabled_at, milestones, deliverables_url, kickoff_date,
    target_delivery_date, archived_at, created_at, updated_at
)
SELECT
    cw.id, cw.project_code, COALESCE(NULLIF(btrim(cw.company), ''), cw.client_name),
    cw.company, cw.service_scope, cw.delivery_stage, cw.health_status,
    cw.client_progress_percent, cw.hub_enabled, cw.dlp_client_mode, cw.hub_enabled_at,
    COALESCE((
        SELECT jsonb_agg(
            jsonb_build_object(
                'id', m->>'id', 'title', m->>'title',
                'status', COALESCE(m->>'status', 'pending'),
                'weight_percent', m->'weight_percent', 'due_date', m->'due_date',
                'completed_at', m->'completed_at', 'deliverable_url', m->'deliverable_url'
            ) ORDER BY ord
        )
        FROM jsonb_array_elements(COALESCE(cw.milestones, '[]'::jsonb)) WITH ORDINALITY AS t(m, ord)
        WHERE COALESCE((m->>'is_client_visible')::boolean, true) = true
    ), '[]'::jsonb),
    cw.deliverables_url, cw.kickoff_date, cw.target_delivery_date, cw.archived_at, cw.created_at, cw.updated_at
FROM public.client_works AS cw
WHERE cw.is_sample = false
ON CONFLICT (work_id) DO NOTHING;

-- 3. Project Enrollment & RBAC Roster: public.work_members
CREATE TABLE IF NOT EXISTS public.work_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    member_role TEXT NOT NULL CHECK (
        member_role IN ('manager', 'employee', 'freelancer', 'client_primary', 'client_stakeholder')
    ),
    discipline_tag TEXT CHECK (
        discipline_tag IS NULL OR discipline_tag IN ('general', 'design', 'development', 'qa', 'strategy', 'ops')
    ),
    public_display_alias TEXT NOT NULL CHECK (length(btrim(public_display_alias)) BETWEEN 2 AND 80),
    can_access_financials BOOLEAN NOT NULL DEFAULT false,
    can_direct_message_client BOOLEAN NOT NULL DEFAULT false,
    can_file_escalations BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked')),
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    revoked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT uq_work_members_work_user UNIQUE (work_id, user_id),
    CONSTRAINT chk_work_members_financials_client_only CHECK (
        NOT can_access_financials OR member_role IN ('client_primary', 'client_stakeholder')
    ),
    CONSTRAINT chk_work_members_dm_staff_only CHECK (
        NOT can_direct_message_client OR member_role IN ('manager', 'employee', 'freelancer')
    ),
    CONSTRAINT chk_work_members_escalations_client_only CHECK (
        NOT can_file_escalations OR member_role IN ('client_primary', 'client_stakeholder')
    ),
    CONSTRAINT chk_work_members_revoked_consistency CHECK (
        (status = 'revoked') = (revoked_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_work_members_user_active_expiry ON public.work_members (user_id, work_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_work_members_work_role_status ON public.work_members (work_id, member_role, status);

DROP TRIGGER IF EXISTS trg_work_members_updated_at ON public.work_members;
CREATE TRIGGER trg_work_members_updated_at
    BEFORE UPDATE ON public.work_members
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE FUNCTION public.validate_work_member_profile_match()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_profile_role TEXT;
    v_profile_domain TEXT;
BEGIN
    SELECT p.role, p.account_domain INTO v_profile_role, v_profile_domain
    FROM public.profiles AS p
    WHERE p.id = NEW.user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Target user profile does not exist.' USING ERRCODE = '23503';
    END IF;

    IF NEW.member_role IN ('client_primary', 'client_stakeholder') THEN
        IF v_profile_role <> 'client' OR v_profile_domain <> 'client_hub' THEN
            RAISE EXCEPTION 'Client seat must reference an account with role=client and account_domain=client_hub.' USING ERRCODE = '23514';
        END IF;
        IF NEW.member_role = 'client_primary' THEN
            NEW.can_access_financials := true;
            NEW.can_file_escalations := true;
        END IF;
        NEW.can_direct_message_client := false;
    ELSE
        IF v_profile_domain <> 'internal_crm' OR v_profile_role = 'client' THEN
            RAISE EXCEPTION 'Staff/Manager seat must reference an internal_crm profile.' USING ERRCODE = '23514';
        END IF;
        IF NEW.member_role = 'manager' AND v_profile_role NOT IN ('admin', 'sales_manager') THEN
            RAISE EXCEPTION 'Project Manager membership requires an admin or sales_manager profile.' USING ERRCODE = '23514';
        END IF;
        IF NEW.member_role IN ('employee', 'freelancer') AND v_profile_role NOT IN ('admin', 'sales_manager', 'employee', 'freelancer') THEN
            RAISE EXCEPTION 'Contributor membership cannot be assigned to viewer or client roles.' USING ERRCODE = '23514';
        END IF;
        NEW.can_access_financials := false;
        NEW.can_file_escalations := false;
    END IF;

    IF current_setting('role', true) IN ('authenticated', 'anon') THEN
        IF TG_OP = 'INSERT' THEN
            NEW.invited_by := COALESCE(auth.uid(), NEW.invited_by);
        ELSIF NEW.invited_by IS DISTINCT FROM OLD.invited_by THEN
            RAISE EXCEPTION 'invited_by cannot be altered.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF NEW.status = 'revoked' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'revoked') THEN
        NEW.revoked_at := timezone('utc'::text, now());
        NEW.revoked_by := COALESCE(auth.uid(), NEW.revoked_by);
    ELSIF NEW.status <> 'revoked' THEN
        NEW.revoked_at := NULL;
        NEW.revoked_by := NULL;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_work_member_profile_match() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_validate_work_member_profile_match ON public.work_members;
CREATE TRIGGER trg_validate_work_member_profile_match
    BEFORE INSERT OR UPDATE ON public.work_members
    FOR EACH ROW EXECUTE FUNCTION public.validate_work_member_profile_match();

-- 4. Relational Tasks & Internal Notes
CREATE TABLE IF NOT EXISTS public.work_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    milestone_id TEXT NOT NULL CHECK (length(btrim(milestone_id)) BETWEEN 1 AND 64),
    assignee_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
    description TEXT CHECK (description IS NULL OR octet_length(description) <= 8000),
    status TEXT NOT NULL DEFAULT 'todo' CHECK (
        status IN ('todo', 'in_progress', 'in_review', 'client_approval', 'revision_requested', 'client_approved', 'completed')
    ),
    is_client_visible BOOLEAN NOT NULL DEFAULT true,
    client_summary TEXT CHECK (client_summary IS NULL OR length(btrim(client_summary)) <= 500),
    deliverable_drive_url TEXT CHECK (
        deliverable_drive_url IS NULL OR deliverable_drive_url ~* '^https://(drive|docs)\.google\.com/'
    ),
    brand_assets_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
    revision_feedback TEXT CHECK (revision_feedback IS NULL OR length(btrim(revision_feedback)) <= 2000),
    client_approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    client_approved_at TIMESTAMPTZ,
    sort_order INT NOT NULL DEFAULT 0,
    due_date DATE,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT uq_work_tasks_id_work UNIQUE (id, work_id)
);

CREATE INDEX IF NOT EXISTS idx_work_tasks_work_milestone_order ON public.work_tasks (work_id, milestone_id, sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_work_tasks_assignee_status ON public.work_tasks (assignee_id, status) WHERE assignee_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_work_tasks_client_progress ON public.work_tasks (work_id, milestone_id, status) WHERE is_client_visible = true;

DROP TRIGGER IF EXISTS trg_work_tasks_updated_at ON public.work_tasks;
CREATE TRIGGER trg_work_tasks_updated_at
    BEFORE UPDATE ON public.work_tasks
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TABLE IF NOT EXISTS public.hub_task_internal_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID NOT NULL,
    work_id UUID NOT NULL,
    author_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    internal_note TEXT NOT NULL CHECK (length(btrim(internal_note)) BETWEEN 1 AND 4000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT fk_hub_task_internal_notes_task_work FOREIGN KEY (task_id, work_id) REFERENCES public.work_tasks(id, work_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_hub_task_internal_notes_task_created ON public.hub_task_internal_notes (task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hub_task_internal_notes_work_created ON public.hub_task_internal_notes (work_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_hub_task_internal_notes_updated_at ON public.hub_task_internal_notes;
CREATE TRIGGER trg_hub_task_internal_notes_updated_at
    BEFORE UPDATE ON public.hub_task_internal_notes
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE FUNCTION public.guard_work_task_role_mutations()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_member_role TEXT;
    v_profile_role TEXT;
    v_target_work_id UUID;
BEGIN
    IF current_setting('role', true) NOT IN ('authenticated', 'anon') OR public.is_super_admin() THEN
        IF NEW.status IN ('completed', 'client_approved') AND NEW.completed_at IS NULL THEN
            NEW.completed_at := timezone('utc'::text, now());
        ELSIF NEW.status NOT IN ('completed', 'client_approved') THEN
            NEW.completed_at := NULL;
        END IF;

        IF NEW.status = 'client_approved' AND NEW.client_approved_at IS NULL THEN
            NEW.client_approved_at := timezone('utc'::text, now());
            NEW.client_approved_by := COALESCE(v_uid, NEW.client_approved_by);
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.work_id IS DISTINCT FROM NEW.work_id THEN
        RAISE EXCEPTION 'Tasks cannot be moved across client projects.' USING ERRCODE = '42501';
    END IF;

    v_target_work_id := CASE WHEN TG_OP = 'UPDATE' THEN OLD.work_id ELSE NEW.work_id END;

    SELECT wm.member_role, p.role
    INTO v_member_role, v_profile_role
    FROM public.work_members AS wm
    JOIN public.profiles AS p ON p.id = wm.user_id
    WHERE wm.work_id = v_target_work_id
      AND wm.user_id = v_uid
      AND wm.status = 'active'
      AND (wm.expires_at IS NULL OR wm.expires_at > now())
      AND p.status = 'active';

    IF TG_OP = 'INSERT' THEN
        IF v_member_role <> 'manager' OR v_profile_role NOT IN ('admin', 'sales_manager') THEN
            RAISE EXCEPTION 'Only active project managers may create tasks.' USING ERRCODE = '42501';
        END IF;
        IF NEW.status = 'client_approved'
           OR NEW.client_approved_by IS NOT NULL
           OR NEW.client_approved_at IS NOT NULL THEN
            RAISE EXCEPTION 'Only clients may stamp client_approved sign-off.' USING ERRCODE = '42501';
        END IF;
        NEW.created_by := COALESCE(v_uid, NEW.created_by);
        IF NEW.status = 'completed' AND NEW.completed_at IS NULL THEN
            NEW.completed_at := timezone('utc'::text, now());
        ELSIF NEW.status <> 'completed' THEN
            NEW.completed_at := NULL;
        END IF;
        RETURN NEW;
    END IF;

    IF v_member_role = 'manager' AND v_profile_role IN ('admin', 'sales_manager') THEN
        IF NEW.status = 'client_approved' AND OLD.status IS DISTINCT FROM 'client_approved' THEN
            RAISE EXCEPTION 'Managers cannot fabricate client_approved sign-off; move task to client_approval or completed.' USING ERRCODE = '42501';
        END IF;
        IF NEW.client_approved_by IS DISTINCT FROM OLD.client_approved_by
           OR NEW.client_approved_at IS DISTINCT FROM OLD.client_approved_at THEN
            RAISE EXCEPTION 'Client approval attribution timestamps are immutable.' USING ERRCODE = '42501';
        END IF;
        IF NEW.status IN ('completed', 'client_approved') AND NEW.completed_at IS NULL THEN
            NEW.completed_at := timezone('utc'::text, now());
        ELSIF NEW.status NOT IN ('completed', 'client_approved') THEN
            NEW.completed_at := NULL;
        END IF;
        RETURN NEW;
    ELSIF v_member_role IN ('employee', 'freelancer')
          AND v_profile_role IN ('admin', 'sales_manager', 'employee', 'freelancer') THEN
        IF OLD.assignee_id IS DISTINCT FROM v_uid THEN
            RAISE EXCEPTION 'Contributors may only update tasks assigned to them.' USING ERRCODE = '42501';
        END IF;
        IF OLD.status IN ('client_approved', 'completed') THEN
            RAISE EXCEPTION 'Contributors cannot mutate already approved or completed tasks.' USING ERRCODE = '42501';
        END IF;
        IF OLD.work_id IS DISTINCT FROM NEW.work_id
           OR OLD.milestone_id IS DISTINCT FROM NEW.milestone_id
           OR OLD.assignee_id IS DISTINCT FROM NEW.assignee_id
           OR OLD.created_by IS DISTINCT FROM NEW.created_by
           OR OLD.title IS DISTINCT FROM NEW.title
           OR OLD.description IS DISTINCT FROM NEW.description
           OR OLD.is_client_visible IS DISTINCT FROM NEW.is_client_visible
           OR OLD.client_summary IS DISTINCT FROM NEW.client_summary
           OR OLD.brand_assets_meta IS DISTINCT FROM NEW.brand_assets_meta
           OR OLD.revision_feedback IS DISTINCT FROM NEW.revision_feedback
           OR OLD.client_approved_by IS DISTINCT FROM NEW.client_approved_by
           OR OLD.client_approved_at IS DISTINCT FROM NEW.client_approved_at
           OR OLD.completed_at IS DISTINCT FROM NEW.completed_at
           OR OLD.sort_order IS DISTINCT FROM NEW.sort_order
           OR OLD.due_date IS DISTINCT FROM NEW.due_date THEN
            RAISE EXCEPTION 'Contributors may only update task progress status and deliverable links.' USING ERRCODE = '42501';
        END IF;
        IF NEW.status IN ('client_approved', 'completed') AND OLD.status IS DISTINCT FROM NEW.status THEN
            RAISE EXCEPTION 'Contributors cannot self-approve deliverables; move task to client_approval or in_review.' USING ERRCODE = '42501';
        END IF;
    ELSIF v_member_role IN ('client_primary', 'client_stakeholder') AND v_profile_role = 'client' THEN
        IF NOT OLD.is_client_visible OR OLD.status <> 'client_approval' THEN
            RAISE EXCEPTION 'Clients may only review visible tasks awaiting client_approval.' USING ERRCODE = '42501';
        END IF;
        IF OLD.work_id IS DISTINCT FROM NEW.work_id
           OR OLD.milestone_id IS DISTINCT FROM NEW.milestone_id
           OR OLD.assignee_id IS DISTINCT FROM NEW.assignee_id
           OR OLD.created_by IS DISTINCT FROM NEW.created_by
           OR OLD.title IS DISTINCT FROM NEW.title
           OR OLD.description IS DISTINCT FROM NEW.description
           OR OLD.is_client_visible IS DISTINCT FROM NEW.is_client_visible
           OR OLD.client_summary IS DISTINCT FROM NEW.client_summary
           OR OLD.deliverable_drive_url IS DISTINCT FROM NEW.deliverable_drive_url
           OR OLD.brand_assets_meta IS DISTINCT FROM NEW.brand_assets_meta
           OR OLD.sort_order IS DISTINCT FROM NEW.sort_order
           OR OLD.due_date IS DISTINCT FROM NEW.due_date
           OR OLD.client_approved_by IS DISTINCT FROM NEW.client_approved_by
           OR OLD.client_approved_at IS DISTINCT FROM NEW.client_approved_at
           OR OLD.completed_at IS DISTINCT FROM NEW.completed_at THEN
            RAISE EXCEPTION 'Clients cannot alter internal task metadata during deliverable sign-off.' USING ERRCODE = '42501';
        END IF;
        IF NEW.status NOT IN ('client_approved', 'revision_requested') THEN
            RAISE EXCEPTION 'Client review must transition task to client_approved or revision_requested.' USING ERRCODE = '23514';
        END IF;

        IF NEW.status = 'client_approved' THEN
            NEW.client_approved_at := timezone('utc'::text, now());
            NEW.client_approved_by := v_uid;
            NEW.completed_at := timezone('utc'::text, now());
        ELSE
            NEW.completed_at := NULL;
        END IF;
    ELSE
        RAISE EXCEPTION 'Forbidden task mutation' USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_work_task_role_mutations() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_guard_work_task_role_mutations ON public.work_tasks;
CREATE TRIGGER trg_guard_work_task_role_mutations
    BEFORE INSERT OR UPDATE ON public.work_tasks
    FOR EACH ROW EXECUTE FUNCTION public.guard_work_task_role_mutations();

-- 5. Deterministic Progress Synchronization
CREATE OR REPLACE FUNCTION public.compute_client_work_progress(p_work_id UUID, p_milestones JSONB)
RETURNS SMALLINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_visible_milestone_count INT := 0;
    v_total_weight NUMERIC := 0;
    v_weighted_done NUMERIC := 0;
    v_task_total INT := 0;
    v_task_done INT := 0;
    v_percent INT := 0;
BEGIN
    SELECT count(*)::INT INTO v_visible_milestone_count
    FROM jsonb_array_elements(COALESCE(p_milestones, '[]'::jsonb)) AS m
    WHERE COALESCE((m->>'is_client_visible')::boolean, true) = true
      AND nullif(btrim(m->>'id'), '') IS NOT NULL;

    IF v_visible_milestone_count > 0 THEN
        WITH visible_milestones AS (
            SELECT
                btrim(m->>'id') AS milestone_id,
                COALESCE(m->>'status', 'pending') AS milestone_status,
                GREATEST(
                    COALESCE(NULLIF(btrim(m->>'weight_percent'), '')::NUMERIC, 100.0 / v_visible_milestone_count),
                    0::NUMERIC
                ) AS weight
            FROM jsonb_array_elements(COALESCE(p_milestones, '[]'::jsonb)) AS m
            WHERE COALESCE((m->>'is_client_visible')::boolean, true) = true
              AND nullif(btrim(m->>'id'), '') IS NOT NULL
        ),
        milestone_task_stats AS (
            SELECT
                wt.milestone_id,
                count(*)::INT AS total_visible,
                count(*) FILTER (WHERE wt.status IN ('completed', 'client_approved'))::INT AS done_visible
            FROM public.work_tasks AS wt
            WHERE wt.work_id = p_work_id AND wt.is_client_visible = true
            GROUP BY wt.milestone_id
        ),
        scored AS (
            SELECT
                vm.weight,
                CASE
                    WHEN COALESCE(mts.total_visible, 0) > 0 THEN mts.done_visible::NUMERIC / mts.total_visible::NUMERIC
                    WHEN vm.milestone_status = 'completed' THEN 1.0::NUMERIC
                    WHEN vm.milestone_status IN ('in_progress', 'in_review') THEN 0.5::NUMERIC
                    ELSE 0.0::NUMERIC
                END AS ratio
            FROM visible_milestones AS vm
            LEFT JOIN milestone_task_stats AS mts ON mts.milestone_id = vm.milestone_id
        )
        SELECT COALESCE(sum(weight), 0::NUMERIC), COALESCE(sum(weight * ratio), 0::NUMERIC)
        INTO v_total_weight, v_weighted_done
        FROM scored;

        IF v_total_weight > 0 THEN
            v_percent := ROUND((v_weighted_done / v_total_weight) * 100.0)::INT;
            RETURN LEAST(100, GREATEST(0, v_percent))::SMALLINT;
        END IF;
    END IF;

    SELECT
        count(*)::INT,
        count(*) FILTER (WHERE wt.status IN ('completed', 'client_approved'))::INT
    INTO v_task_total, v_task_done
    FROM public.work_tasks AS wt
    WHERE wt.work_id = p_work_id AND wt.is_client_visible = true;

    IF v_task_total = 0 THEN
        RETURN 0::SMALLINT;
    END IF;

    v_percent := ROUND((v_task_done::NUMERIC / v_task_total::NUMERIC) * 100.0)::INT;
    RETURN LEAST(100, GREATEST(0, v_percent))::SMALLINT;
END;
$$;

REVOKE ALL ON FUNCTION public.compute_client_work_progress(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_client_work_progress(UUID, JSONB) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_client_work_progress_from_milestones()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    NEW.client_progress_percent := public.compute_client_work_progress(NEW.id, NEW.milestones);
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_client_work_progress_from_milestones() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_sync_progress_on_client_works ON public.client_works;
CREATE TRIGGER trg_sync_progress_on_client_works
    BEFORE INSERT OR UPDATE OF milestones ON public.client_works
    FOR EACH ROW EXECUTE FUNCTION public.sync_client_work_progress_from_milestones();

CREATE OR REPLACE FUNCTION public.sync_client_work_progress()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_new_progress SMALLINT;
BEGIN
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        SELECT public.compute_client_work_progress(cw.id, cw.milestones) INTO v_new_progress
        FROM public.client_works AS cw WHERE cw.id = NEW.work_id;
        IF v_new_progress IS NOT NULL THEN
            UPDATE public.client_works
            SET client_progress_percent = v_new_progress
            WHERE id = NEW.work_id AND client_progress_percent IS DISTINCT FROM v_new_progress;
        END IF;
    END IF;

    IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.work_id IS DISTINCT FROM NEW.work_id) THEN
        IF EXISTS (SELECT 1 FROM public.client_works WHERE id = OLD.work_id) THEN
            SELECT public.compute_client_work_progress(cw.id, cw.milestones) INTO v_new_progress
            FROM public.client_works AS cw WHERE cw.id = OLD.work_id;
            IF v_new_progress IS NOT NULL THEN
                UPDATE public.client_works
                SET client_progress_percent = v_new_progress
                WHERE id = OLD.work_id AND client_progress_percent IS DISTINCT FROM v_new_progress;
            END IF;
        END IF;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.sync_client_work_progress() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_sync_client_work_progress ON public.work_tasks;
CREATE TRIGGER trg_sync_client_work_progress
    AFTER INSERT OR UPDATE OF status, is_client_visible, milestone_id, work_id OR DELETE ON public.work_tasks
    FOR EACH ROW EXECUTE FUNCTION public.sync_client_work_progress();

COMMIT;
