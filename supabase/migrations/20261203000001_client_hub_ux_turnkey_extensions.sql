/**
 * Marca Ubi Enterprise Agency CRM & Client Hub Platform
 * Migration: 20261203000001_client_hub_ux_turnkey_extensions.sql
 * Description:
 *   1. Adds can_see_full_team_names toggle to client_works and hub_projects_safe.
 *   2. Updates guard_client_works_hub_toggle(), sync_hub_projects_safe(), and hub_participant_directory()
 *      so Super Admin team-name visibility is tamper-resistant and reflected in the directory RPC.
 *   3. Expands hub_audit_logs event_type CHECK constraint for turnkey admin & workspace actions.
 *   4. Creates get_admin_hub_notification_counts() and get_hub_channel_unread_counts() RPCs.
 */

BEGIN;

-- 1. Team Full-Name Visibility Toggle on client_works and hub_projects_safe
ALTER TABLE public.client_works
    ADD COLUMN IF NOT EXISTS can_see_full_team_names BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.hub_projects_safe
    ADD COLUMN IF NOT EXISTS can_see_full_team_names BOOLEAN NOT NULL DEFAULT false;

UPDATE public.hub_projects_safe AS hps
SET can_see_full_team_names = cw.can_see_full_team_names
FROM public.client_works AS cw
WHERE cw.id = hps.work_id
  AND hps.can_see_full_team_names IS DISTINCT FROM cw.can_see_full_team_names;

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
               OR NEW.can_see_full_team_names IS DISTINCT FROM false
           ))
           OR (TG_OP = 'UPDATE' AND (
               NEW.hub_enabled IS DISTINCT FROM OLD.hub_enabled
               OR NEW.dlp_client_mode IS DISTINCT FROM OLD.dlp_client_mode
               OR NEW.hub_enabled_at IS DISTINCT FROM OLD.hub_enabled_at
               OR NEW.hub_enabled_by IS DISTINCT FROM OLD.hub_enabled_by
               OR NEW.can_see_full_team_names IS DISTINCT FROM OLD.can_see_full_team_names
           )) THEN
            RAISE EXCEPTION 'Only Super Admin may enable, disable, or change DLP mode or team visibility for Client Hub access.'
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
            NEW.can_see_full_team_names := false;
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
        can_see_full_team_names, hub_enabled_at, milestones, deliverables_url, kickoff_date,
        target_delivery_date, archived_at, created_at, updated_at
    ) VALUES (
        NEW.id, NEW.project_code, COALESCE(NULLIF(btrim(NEW.company), ''), NEW.client_name),
        NEW.company, NEW.service_scope, NEW.delivery_stage, NEW.health_status,
        NEW.client_progress_percent, NEW.hub_enabled, NEW.dlp_client_mode,
        NEW.can_see_full_team_names, NEW.hub_enabled_at, v_sanitized_milestones,
        NEW.deliverables_url, NEW.kickoff_date, NEW.target_delivery_date, NEW.archived_at,
        NEW.created_at, NEW.updated_at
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
        can_see_full_team_names = EXCLUDED.can_see_full_team_names,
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

-- 2. Participant Directory RPC with Conditional Full-Name Visibility
CREATE OR REPLACE FUNCTION public.hub_participant_directory(p_work_id UUID)
RETURNS TABLE (
    user_id UUID,
    public_display_alias TEXT,
    avatar_url TEXT,
    hub_badge_role TEXT,
    discipline_tag TEXT,
    can_direct_message_client BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
    IF auth.uid() IS NULL OR NOT public.can_access_hub_project(p_work_id) THEN
        RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT wm.user_id,
           CASE
               WHEN cw.can_see_full_team_names = true
                    AND wm.member_role IN ('manager', 'employee', 'freelancer')
                   THEN COALESCE(NULLIF(btrim(p.full_name), ''), wm.public_display_alias)
               ELSE wm.public_display_alias
           END AS public_display_alias,
           p.avatar_url,
           wm.member_role AS hub_badge_role,
           wm.discipline_tag,
           wm.can_direct_message_client
    FROM public.work_members AS wm
    JOIN public.profiles AS p ON p.id = wm.user_id
    JOIN public.client_works AS cw ON cw.id = wm.work_id
    WHERE wm.work_id = p_work_id
      AND wm.status = 'active'
      AND (wm.expires_at IS NULL OR wm.expires_at > now())
      AND p.status = 'active'
      AND (
          (wm.member_role IN ('client_primary', 'client_stakeholder') AND p.role = 'client' AND p.account_domain = 'client_hub')
          OR (wm.member_role = 'manager' AND p.account_domain = 'internal_crm' AND p.role IN ('admin', 'sales_manager'))
          OR (wm.member_role IN ('employee', 'freelancer') AND p.account_domain = 'internal_crm' AND p.role IN ('admin', 'sales_manager', 'employee', 'freelancer'))
      )
    UNION
    SELECT p.id AS user_id,
           CASE
               WHEN cw.can_see_full_team_names = true
                   THEN COALESCE(NULLIF(btrim(p.full_name), ''), COALESCE(NULLIF(split_part(btrim(p.full_name), ' ', 1), ''), 'Admin') || ' · Marca Ubi Leadership')
               ELSE COALESCE(NULLIF(split_part(btrim(p.full_name), ' ', 1), ''), 'Admin') || ' · Marca Ubi Leadership'
           END AS public_display_alias,
           p.avatar_url,
           'admin'::TEXT,
           'general'::TEXT,
           false
    FROM public.profiles AS p
    JOIN public.client_works AS cw ON cw.id = p_work_id
    WHERE p.role = 'admin'
      AND p.account_domain = 'internal_crm'
      AND p.status = 'active'
      AND NOT EXISTS (SELECT 1 FROM public.work_members AS wm2 WHERE wm2.work_id = p_work_id AND wm2.user_id = p.id)
      AND (
          p.id IN (cw.hub_enabled_by, cw.account_lead_id, cw.creative_lead_id, cw.tech_lead_id)
          OR EXISTS (
              SELECT 1 FROM public.hub_messages AS hm
              WHERE hm.work_id = p_work_id AND hm.sender_id = p.id
          )
      )
    ORDER BY hub_badge_role ASC, public_display_alias ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.hub_participant_directory(UUID) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.hub_participant_directory(UUID) TO authenticated;

-- 3. Expanded Audit Log Event Types
ALTER TABLE public.hub_audit_logs
    DROP CONSTRAINT IF EXISTS hub_audit_logs_event_type_check;

ALTER TABLE public.hub_audit_logs
    ADD CONSTRAINT hub_audit_logs_event_type_check CHECK (event_type IN (
        'hub_enabled',
        'hub_disabled',
        'kill_switch_triggered',
        'client_seat_provisioned',
        'seat_permissions_updated',
        'seat_reactivated',
        'member_enrolled',
        'member_updated',
        'member_revoked',
        'password_reset_dispatched',
        'channel_created',
        'channel_reclassified',
        'channel_archived',
        'super_admin_private_read',
        'pm_dm_intervened',
        'dlp_incident_detected',
        'dlp_redacted',
        'dlp_pattern_whitelisted',
        'dlp_pattern_removed',
        'escalation_created',
        'escalation_updated',
        'escalation_resolved',
        'deliverable_approved',
        'revision_requested',
        'task_created',
        'task_updated',
        'storage_quota_warning_650mb',
        'storage_quota_blocked_800mb'
    ));

ALTER TABLE public.team_audit_logs
    DROP CONSTRAINT IF EXISTS chk_team_audit_actions;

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
        'hub_kill_switch',
        'hub_seat_reactivated'
    ));

-- 4. Role-Scoped Admin Hub Notification Counts RPC
CREATE OR REPLACE FUNCTION public.get_admin_hub_notification_counts(p_user_id UUID)
RETURNS TABLE (
    unread_client_messages BIGINT,
    open_escalations BIGINT,
    unreviewed_dlp BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
    v_domain TEXT;
    v_status TEXT;
    v_caller UUID;
BEGIN
    v_caller := auth.uid();
    IF (v_caller IS NULL AND current_setting('role', true) = 'authenticated')
       OR (v_caller IS NOT NULL AND v_caller <> p_user_id AND NOT public.is_super_admin()) THEN
        RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;

    SELECT p.role, p.account_domain, p.status
    INTO v_role, v_domain, v_status
    FROM public.profiles AS p
    WHERE p.id = p_user_id;

    IF v_status IS DISTINCT FROM 'active'
       OR v_domain IS DISTINCT FROM 'internal_crm'
       OR v_role NOT IN ('admin', 'sales_manager') THEN
        RETURN QUERY SELECT 0::BIGINT, 0::BIGINT, 0::BIGINT;
        RETURN;
    END IF;

    IF v_role = 'admin' THEN
        RETURN QUERY
        SELECT
            (
                SELECT COUNT(*)
                FROM public.hub_messages AS hm
                JOIN public.hub_channels AS ch ON ch.id = hm.channel_id AND ch.work_id = hm.work_id
                JOIN public.client_works AS cw ON cw.id = hm.work_id
                LEFT JOIN public.hub_channel_members AS hcm
                    ON hcm.channel_id = ch.id AND hcm.user_id = p_user_id
                WHERE hm.deleted_at IS NULL
                  AND hm.sender_id IS DISTINCT FROM p_user_id
                  AND hm.sender_role_snapshot IN ('client_primary', 'client_stakeholder')
                  AND cw.archived_at IS NULL
                  AND cw.is_sample = false
                  AND cw.hub_enabled = true
                  AND ch.is_archived = false
                  AND COALESCE(hcm.access_mode, 'allow') <> 'deny'
                  AND hm.created_at > COALESCE(hcm.last_read_at, cw.hub_enabled_at, '-infinity'::timestamptz)
            )::BIGINT AS unread_client_messages,
            (
                SELECT COUNT(*)
                FROM public.hub_escalations AS esc
                JOIN public.client_works AS cw ON cw.id = esc.work_id
                WHERE esc.status <> 'resolved'
                  AND cw.archived_at IS NULL
                  AND cw.is_sample = false
            )::BIGINT AS open_escalations,
            (
                SELECT COUNT(*)
                FROM public.hub_dlp_incidents AS dlp
                JOIN public.client_works AS cw ON cw.id = dlp.work_id
                WHERE dlp.reviewed_at IS NULL
                  AND cw.archived_at IS NULL
                  AND cw.is_sample = false
            )::BIGINT AS unreviewed_dlp;
        RETURN;
    END IF;

    -- sales_manager: scoped to active projects they manage, excluding super_admin_only escalations & channels
    RETURN QUERY
    SELECT
        (
            SELECT COUNT(*)
            FROM public.hub_messages AS hm
            JOIN public.hub_channels AS ch ON ch.id = hm.channel_id AND ch.work_id = hm.work_id
            JOIN public.client_works AS cw ON cw.id = hm.work_id
            JOIN public.work_members AS wm
                ON wm.work_id = cw.id
               AND wm.user_id = p_user_id
               AND wm.member_role = 'manager'
               AND wm.status = 'active'
               AND (wm.expires_at IS NULL OR wm.expires_at > now())
            LEFT JOIN public.hub_channel_members AS hcm
                ON hcm.channel_id = ch.id AND hcm.user_id = p_user_id
            WHERE hm.deleted_at IS NULL
              AND hm.sender_id IS DISTINCT FROM p_user_id
              AND hm.sender_role_snapshot IN ('client_primary', 'client_stakeholder')
              AND cw.archived_at IS NULL
              AND cw.is_sample = false
              AND cw.hub_enabled = true
              AND ch.is_archived = false
              AND ch.channel_type <> 'super_admin_client_only'
              AND COALESCE(hcm.access_mode, 'allow') <> 'deny'
              AND hm.created_at > COALESCE(hcm.last_read_at, wm.created_at, cw.hub_enabled_at, '-infinity'::timestamptz)
        )::BIGINT AS unread_client_messages,
        (
            SELECT COUNT(*)
            FROM public.hub_escalations AS esc
            JOIN public.client_works AS cw ON cw.id = esc.work_id
            JOIN public.work_members AS wm
                ON wm.work_id = cw.id
               AND wm.user_id = p_user_id
               AND wm.member_role = 'manager'
               AND wm.status = 'active'
               AND (wm.expires_at IS NULL OR wm.expires_at > now())
            WHERE esc.status <> 'resolved'
              AND esc.target_scope <> 'super_admin_only'
              AND cw.archived_at IS NULL
              AND cw.is_sample = false
        )::BIGINT AS open_escalations,
        (
            SELECT COUNT(*)
            FROM public.hub_dlp_incidents AS dlp
            JOIN public.hub_channels AS ch ON ch.id = dlp.channel_id
            JOIN public.client_works AS cw ON cw.id = dlp.work_id
            JOIN public.work_members AS wm
                ON wm.work_id = cw.id
               AND wm.user_id = p_user_id
               AND wm.member_role = 'manager'
               AND wm.status = 'active'
               AND (wm.expires_at IS NULL OR wm.expires_at > now())
            WHERE dlp.reviewed_at IS NULL
              AND ch.channel_type <> 'super_admin_client_only'
              AND cw.archived_at IS NULL
              AND cw.is_sample = false
        )::BIGINT AS unreviewed_dlp;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_hub_notification_counts(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_hub_notification_counts(UUID) TO authenticated, service_role;

-- 5. Per-Channel Unread Counts RPC
CREATE OR REPLACE FUNCTION public.get_hub_channel_unread_counts(p_user_id UUID, p_work_id UUID)
RETURNS TABLE (
    channel_id UUID,
    unread_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller UUID;
BEGIN
    v_caller := auth.uid();
    IF (v_caller IS NULL AND current_setting('role', true) = 'authenticated')
       OR (v_caller IS NOT NULL AND v_caller <> p_user_id AND NOT public.is_super_admin()) THEN
        RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT ch.id AS channel_id,
           COUNT(hm.id)::BIGINT AS unread_count
    FROM public.hub_channels AS ch
    JOIN public.client_works AS cw ON cw.id = ch.work_id
    LEFT JOIN public.work_members AS wm
        ON wm.work_id = ch.work_id
       AND wm.user_id = p_user_id
       AND wm.status = 'active'
       AND (wm.expires_at IS NULL OR wm.expires_at > now())
    LEFT JOIN public.hub_channel_members AS hcm
        ON hcm.channel_id = ch.id
       AND hcm.user_id = p_user_id
    LEFT JOIN public.hub_messages AS hm
        ON hm.channel_id = ch.id
       AND hm.work_id = ch.work_id
       AND hm.deleted_at IS NULL
       AND hm.sender_id <> p_user_id
       AND hm.created_at > COALESCE(hcm.last_read_at, wm.created_at, cw.hub_enabled_at, '-infinity'::timestamptz)
    WHERE ch.work_id = p_work_id
      AND ch.is_archived = false
      AND cw.is_sample = false
      AND COALESCE(hcm.access_mode, 'allow') <> 'deny'
      AND public.can_access_hub_project(p_work_id)
      AND public.can_read_hub_channel(ch.id)
    GROUP BY ch.id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_hub_channel_unread_counts(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_hub_channel_unread_counts(UUID, UUID) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
