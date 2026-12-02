/**
 * Marca Ubi Enterprise Agency CRM & Client Hub Platform
 * Migration: 20261202000005_client_hub_rls_realtime_storage_rpcs.sql
 * Sprint: 1 (Authorization Helpers, 16-Table RLS Engine, Sanitized Realtime Broadcasts, Storage & Directory RPCs)
 * Description:
 *   1. Deploys STABLE SECURITY DEFINER helpers (can_access_hub_project, is_active_work_manager,
 *      is_active_work_staff, can_read_hub_channel, can_write_hub_channel) enforcing active profiles,
 *      positive CRM/delivery roles, expires_at cutoffs, and zero work_members RLS recursion (42P17).
 *   2. Enables RLS and deploys positive-allowlist policies across all 16 Client Hub tables.
 *   3. Deploys sanitized realtime.send() private broadcast triggers (zero PII/description leakage),
 *      creates the private hub-media bucket, wraps realtime.messages/storage.objects DDL safely for
 *      managed-owner environments, and creates hub_participant_directory() & bootstrap_project_hub_channels().
 */

BEGIN;

-- 1. Authoritative Hub Authorization Helpers (STABLE SECURITY DEFINER, initPlan cached)
CREATE OR REPLACE FUNCTION public.can_access_hub_project(p_work_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT public.is_super_admin() OR EXISTS (
        SELECT 1
        FROM public.profiles AS p
        JOIN public.work_members AS wm ON wm.user_id = p.id AND wm.work_id = p_work_id
        JOIN public.client_works AS cw ON cw.id = wm.work_id
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND cw.archived_at IS NULL
          AND cw.is_sample = false
          AND wm.status = 'active'
          AND (wm.expires_at IS NULL OR wm.expires_at > now())
          AND (
              (
                  p.role = 'client'
                  AND p.account_domain = 'client_hub'
                  AND wm.member_role IN ('client_primary', 'client_stakeholder')
                  AND cw.hub_enabled = true
              )
              OR (
                  p.account_domain = 'internal_crm'
                  AND (
                      (wm.member_role = 'manager' AND p.role IN ('admin', 'sales_manager'))
                      OR (wm.member_role IN ('employee', 'freelancer') AND p.role IN ('admin', 'sales_manager', 'employee', 'freelancer'))
                  )
              )
          )
    );
$$;

REVOKE ALL ON FUNCTION public.can_access_hub_project(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_hub_project(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_active_work_manager(p_work_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.work_members AS wm
        JOIN public.profiles AS p ON p.id = wm.user_id
        JOIN public.client_works AS cw ON cw.id = wm.work_id
        WHERE wm.work_id = p_work_id
          AND wm.user_id = (SELECT auth.uid())
          AND wm.member_role = 'manager'
          AND wm.status = 'active'
          AND (wm.expires_at IS NULL OR wm.expires_at > now())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND p.role IN ('admin', 'sales_manager')
          AND cw.is_sample = false
          AND cw.archived_at IS NULL
    );
$$;

REVOKE ALL ON FUNCTION public.is_active_work_manager(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_work_manager(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_active_work_staff(p_work_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.work_members AS wm
        JOIN public.profiles AS p ON p.id = wm.user_id
        JOIN public.client_works AS cw ON cw.id = wm.work_id
        WHERE wm.work_id = p_work_id
          AND wm.user_id = (SELECT auth.uid())
          AND wm.status = 'active'
          AND (wm.expires_at IS NULL OR wm.expires_at > now())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND (
              (wm.member_role = 'manager' AND p.role IN ('admin', 'sales_manager'))
              OR (wm.member_role IN ('employee', 'freelancer') AND p.role IN ('admin', 'sales_manager', 'employee', 'freelancer'))
          )
          AND cw.is_sample = false
          AND cw.archived_at IS NULL
    );
$$;

REVOKE ALL ON FUNCTION public.is_active_work_staff(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_work_staff(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_read_hub_channel(p_channel_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.hub_channels AS ch
        JOIN public.client_works AS cw ON cw.id = ch.work_id
        JOIN public.profiles AS p ON p.id = (SELECT auth.uid())
        LEFT JOIN public.work_members AS wm
               ON wm.work_id = ch.work_id
              AND wm.user_id = p.id
              AND wm.status = 'active'
              AND (wm.expires_at IS NULL OR wm.expires_at > now())
        LEFT JOIN public.hub_channel_members AS hcm
               ON hcm.channel_id = ch.id
              AND hcm.user_id = p.id
        WHERE ch.id = p_channel_id
          AND p.status = 'active'
          AND cw.is_sample = false
          AND (
              (p.role = 'admin' AND p.account_domain = 'internal_crm')
              OR (
                  cw.archived_at IS NULL
                  AND ch.is_archived = false
                  AND wm.id IS NOT NULL
                  AND COALESCE(hcm.access_mode, 'allow') <> 'deny'
                  AND (
                      (p.role = 'client' AND p.account_domain = 'client_hub' AND wm.member_role IN ('client_primary', 'client_stakeholder') AND cw.hub_enabled = true)
                      OR (
                          p.account_domain = 'internal_crm'
                          AND (
                              (wm.member_role = 'manager' AND p.role IN ('admin', 'sales_manager'))
                              OR (wm.member_role IN ('employee', 'freelancer') AND p.role IN ('admin', 'sales_manager', 'employee', 'freelancer'))
                          )
                      )
                  )
                  AND (
                      CASE
                          WHEN ch.channel_type = 'super_admin_client_only' OR lower(ch.slug) IN ('financials', 'executive-retainer') THEN
                              p.role = 'client' AND p.account_domain = 'client_hub'
                              AND (wm.member_role = 'client_primary' OR (wm.member_role = 'client_stakeholder' AND (wm.can_access_financials = true OR hcm.access_mode = 'allow')))
                          WHEN ch.channel_type = 'team_internal' THEN
                              p.account_domain = 'internal_crm'
                              AND p.role IN ('admin', 'sales_manager', 'employee', 'freelancer')
                              AND (wm.member_role = 'manager' OR (wm.member_role IN ('employee', 'freelancer') AND (hcm.access_mode = 'allow' OR ch.discipline_tag IS NULL OR ch.discipline_tag = 'general' OR ch.discipline_tag = wm.discipline_tag)))
                          WHEN ch.channel_type = 'direct_monitored' THEN
                              wm.member_role = 'manager'
                              OR (p.id IN (ch.dm_participant_a, ch.dm_participant_b) AND (wm.member_role IN ('client_primary', 'client_stakeholder') OR wm.can_direct_message_client = true OR hcm.access_mode = 'allow'))
                          WHEN ch.channel_type = 'public_project' THEN
                              wm.member_role IN ('manager', 'client_primary', 'client_stakeholder')
                              OR (wm.member_role IN ('employee', 'freelancer') AND (hcm.access_mode = 'allow' OR ch.discipline_tag = 'general' OR (ch.discipline_tag IS NOT NULL AND ch.discipline_tag = wm.discipline_tag)))
                          ELSE false
                      END
                  )
              )
          )
    );
$$;

REVOKE ALL ON FUNCTION public.can_read_hub_channel(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_hub_channel(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_write_hub_channel(p_channel_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT public.can_read_hub_channel(p_channel_id)
       AND EXISTS (
           SELECT 1
           FROM public.hub_channels AS ch
           JOIN public.client_works AS cw ON cw.id = ch.work_id
           WHERE ch.id = p_channel_id
             AND ch.is_archived = false
             AND cw.archived_at IS NULL
       );
$$;

REVOKE ALL ON FUNCTION public.can_write_hub_channel(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_write_hub_channel(UUID) TO authenticated, service_role;

-- 2. Enable RLS & Grants Across All 16 Hub Tables
ALTER TABLE public.hub_projects_safe ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_task_internal_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_channel_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_message_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_voice_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_drive_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_dlp_whitelist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_dlp_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_escalations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_storage_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.work_members, public.work_tasks, public.hub_task_internal_notes,
    public.hub_channels, public.hub_channel_members, public.hub_messages,
    public.hub_message_revisions, public.hub_message_reactions, public.hub_voice_notes,
    public.hub_drive_links, public.hub_dlp_whitelist, public.hub_dlp_incidents,
    public.hub_escalations, public.hub_storage_usage, public.hub_audit_logs
FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.work_members, public.work_tasks,
    public.hub_task_internal_notes, public.hub_channels, public.hub_channel_members,
    public.hub_drive_links, public.hub_dlp_whitelist TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.hub_messages, public.hub_escalations TO authenticated;
GRANT SELECT, UPDATE ON public.hub_dlp_incidents TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.hub_message_reactions TO authenticated;
GRANT SELECT, INSERT ON public.hub_voice_notes TO authenticated;
GRANT SELECT ON public.hub_message_revisions, public.hub_audit_logs, public.hub_storage_usage TO authenticated;

-- 2a. hub_projects_safe & work_members (recursion-free via SECURITY DEFINER helpers)
DROP POLICY IF EXISTS "hub_projects_safe_select_policy" ON public.hub_projects_safe;
CREATE POLICY "hub_projects_safe_select_policy" ON public.hub_projects_safe
FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (archived_at IS NULL AND public.can_access_hub_project(work_id))
);

DROP POLICY IF EXISTS "work_members_select_policy" ON public.work_members;
CREATE POLICY "work_members_select_policy" ON public.work_members
FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR user_id = (SELECT auth.uid())
    OR public.is_active_work_manager(work_id)
);

DROP POLICY IF EXISTS "work_members_write_policy" ON public.work_members;
CREATE POLICY "work_members_write_policy" ON public.work_members
FOR ALL TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        member_role IN ('employee', 'freelancer')
        AND public.is_active_work_manager(work_id)
    )
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (
        member_role IN ('employee', 'freelancer')
        AND can_access_financials = false
        AND can_file_escalations = false
        AND public.is_active_work_manager(work_id)
    )
);

-- 2b. work_tasks & hub_task_internal_notes
DROP POLICY IF EXISTS "work_tasks_select_policy" ON public.work_tasks;
CREATE POLICY "work_tasks_select_policy" ON public.work_tasks
FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        public.can_access_hub_project(work_id)
        AND (is_client_visible = true OR public.is_active_work_staff(work_id))
    )
);

DROP POLICY IF EXISTS "work_tasks_insert_policy" ON public.work_tasks;
CREATE POLICY "work_tasks_insert_policy" ON public.work_tasks
FOR INSERT TO authenticated
WITH CHECK (
    (SELECT public.is_super_admin())
    OR public.is_active_work_manager(work_id)
);

DROP POLICY IF EXISTS "work_tasks_update_policy" ON public.work_tasks;
CREATE POLICY "work_tasks_update_policy" ON public.work_tasks
FOR UPDATE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        public.can_access_hub_project(work_id)
        AND (
            public.is_active_work_manager(work_id)
            OR (assignee_id = (SELECT auth.uid()) AND public.is_active_work_staff(work_id))
            OR (
                is_client_visible = true
                AND status = 'client_approval'
                AND EXISTS (
                    SELECT 1 FROM public.work_members AS wm
                    JOIN public.profiles AS p ON p.id = wm.user_id
                    WHERE wm.work_id = work_tasks.work_id
                      AND wm.user_id = (SELECT auth.uid())
                      AND wm.status = 'active'
                      AND (wm.expires_at IS NULL OR wm.expires_at > now())
                      AND wm.member_role IN ('client_primary', 'client_stakeholder')
                      AND p.status = 'active'
                      AND p.role = 'client'
                )
            )
        )
    )
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR public.can_access_hub_project(work_id)
);

DROP POLICY IF EXISTS "work_tasks_delete_policy" ON public.work_tasks;
CREATE POLICY "work_tasks_delete_policy" ON public.work_tasks
FOR DELETE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR public.is_active_work_manager(work_id)
);

DROP POLICY IF EXISTS "hub_task_internal_notes_staff_policy" ON public.hub_task_internal_notes;
DROP POLICY IF EXISTS "hub_task_internal_notes_select_policy" ON public.hub_task_internal_notes;
DROP POLICY IF EXISTS "hub_task_internal_notes_insert_policy" ON public.hub_task_internal_notes;
DROP POLICY IF EXISTS "hub_task_internal_notes_update_policy" ON public.hub_task_internal_notes;
DROP POLICY IF EXISTS "hub_task_internal_notes_delete_policy" ON public.hub_task_internal_notes;

CREATE POLICY "hub_task_internal_notes_select_policy" ON public.hub_task_internal_notes
FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR public.is_active_work_staff(work_id)
);

CREATE POLICY "hub_task_internal_notes_insert_policy" ON public.hub_task_internal_notes
FOR INSERT TO authenticated
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (author_id = (SELECT auth.uid()) AND public.is_active_work_staff(work_id))
);

CREATE POLICY "hub_task_internal_notes_update_policy" ON public.hub_task_internal_notes
FOR UPDATE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR public.is_active_work_manager(work_id)
    OR (author_id = (SELECT auth.uid()) AND public.is_active_work_staff(work_id))
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR public.is_active_work_manager(work_id)
    OR (author_id = (SELECT auth.uid()) AND public.is_active_work_staff(work_id))
);

CREATE POLICY "hub_task_internal_notes_delete_policy" ON public.hub_task_internal_notes
FOR DELETE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR public.is_active_work_manager(work_id)
    OR (author_id = (SELECT auth.uid()) AND public.is_active_work_staff(work_id))
);

-- 2c. hub_channels, hub_channel_members, hub_messages, revisions, reactions, voice & drive
DROP POLICY IF EXISTS "hub_channels_select_policy" ON public.hub_channels;
CREATE POLICY "hub_channels_select_policy" ON public.hub_channels
FOR SELECT TO authenticated
USING (public.can_read_hub_channel(id));

DROP POLICY IF EXISTS "hub_channels_insert_policy" ON public.hub_channels;
CREATE POLICY "hub_channels_insert_policy" ON public.hub_channels
FOR INSERT TO authenticated
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (
        channel_type <> 'super_admin_client_only'
        AND lower(slug) NOT IN ('financials', 'executive-retainer')
        AND public.is_active_work_manager(work_id)
    )
);

DROP POLICY IF EXISTS "hub_channels_update_policy" ON public.hub_channels;
CREATE POLICY "hub_channels_update_policy" ON public.hub_channels
FOR UPDATE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (channel_type <> 'super_admin_client_only' AND public.is_active_work_manager(work_id))
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (channel_type <> 'super_admin_client_only' AND public.is_active_work_manager(work_id))
);

DROP POLICY IF EXISTS "hub_channels_delete_policy" ON public.hub_channels;
CREATE POLICY "hub_channels_delete_policy" ON public.hub_channels
FOR DELETE TO authenticated
USING ((SELECT public.is_super_admin()));

DROP POLICY IF EXISTS "hub_channel_members_select_policy" ON public.hub_channel_members;
CREATE POLICY "hub_channel_members_select_policy" ON public.hub_channel_members
FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (user_id = (SELECT auth.uid()) AND public.can_read_hub_channel(channel_id))
    OR (
        public.is_active_work_manager(work_id)
        AND EXISTS (
            SELECT 1 FROM public.hub_channels AS ch
            WHERE ch.id = hub_channel_members.channel_id
              AND ch.channel_type <> 'super_admin_client_only'
        )
    )
);

DROP POLICY IF EXISTS "hub_channel_members_write_policy" ON public.hub_channel_members;
DROP POLICY IF EXISTS "hub_channel_members_insert_policy" ON public.hub_channel_members;
DROP POLICY IF EXISTS "hub_channel_members_update_policy" ON public.hub_channel_members;
DROP POLICY IF EXISTS "hub_channel_members_delete_policy" ON public.hub_channel_members;

CREATE POLICY "hub_channel_members_insert_policy" ON public.hub_channel_members
FOR INSERT TO authenticated
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (
        public.is_active_work_manager(work_id)
        AND EXISTS (
            SELECT 1 FROM public.hub_channels AS ch
            WHERE ch.id = hub_channel_members.channel_id
              AND ch.channel_type <> 'super_admin_client_only'
        )
    )
);

CREATE POLICY "hub_channel_members_update_policy" ON public.hub_channel_members
FOR UPDATE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (user_id = (SELECT auth.uid()) AND public.can_read_hub_channel(channel_id))
    OR (
        public.is_active_work_manager(work_id)
        AND EXISTS (
            SELECT 1 FROM public.hub_channels AS ch
            WHERE ch.id = hub_channel_members.channel_id
              AND ch.channel_type <> 'super_admin_client_only'
        )
    )
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (user_id = (SELECT auth.uid()) AND public.can_read_hub_channel(channel_id))
    OR (
        public.is_active_work_manager(work_id)
        AND EXISTS (
            SELECT 1 FROM public.hub_channels AS ch
            WHERE ch.id = hub_channel_members.channel_id
              AND ch.channel_type <> 'super_admin_client_only'
        )
    )
);

CREATE POLICY "hub_channel_members_delete_policy" ON public.hub_channel_members
FOR DELETE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        public.is_active_work_manager(work_id)
        AND EXISTS (
            SELECT 1 FROM public.hub_channels AS ch
            WHERE ch.id = hub_channel_members.channel_id
              AND ch.channel_type <> 'super_admin_client_only'
        )
    )
);

DROP POLICY IF EXISTS "hub_messages_select_policy" ON public.hub_messages;
CREATE POLICY "hub_messages_select_policy" ON public.hub_messages
FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (deleted_at IS NULL AND public.can_read_hub_channel(channel_id))
);

DROP POLICY IF EXISTS "hub_messages_insert_policy" ON public.hub_messages;
CREATE POLICY "hub_messages_insert_policy" ON public.hub_messages
FOR INSERT TO authenticated
WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND public.can_write_hub_channel(channel_id)
);

DROP POLICY IF EXISTS "hub_messages_update_policy" ON public.hub_messages;
CREATE POLICY "hub_messages_update_policy" ON public.hub_messages
FOR UPDATE TO authenticated
USING ((SELECT public.is_super_admin()) OR public.can_write_hub_channel(channel_id))
WITH CHECK ((SELECT public.is_super_admin()) OR public.can_write_hub_channel(channel_id));

DROP POLICY IF EXISTS "hub_message_revisions_select_policy" ON public.hub_message_revisions;
CREATE POLICY "hub_message_revisions_select_policy" ON public.hub_message_revisions
FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        public.can_read_hub_channel(channel_id)
        AND (
            public.is_active_work_manager(work_id)
            OR (
                revision_reason NOT IN ('dlp_redaction', 'moderator_action', 'soft_delete')
                AND EXISTS (
                    SELECT 1 FROM public.hub_messages AS m
                    WHERE m.id = hub_message_revisions.message_id
                      AND m.deleted_at IS NULL
                      AND m.dlp_flagged = false
                )
            )
        )
    )
);

DROP POLICY IF EXISTS "hub_message_reactions_select_policy" ON public.hub_message_reactions;
CREATE POLICY "hub_message_reactions_select_policy" ON public.hub_message_reactions
FOR SELECT TO authenticated
USING (
    public.can_read_hub_channel(channel_id)
    AND EXISTS (
        SELECT 1 FROM public.hub_messages AS m
        WHERE m.id = hub_message_reactions.message_id
          AND ((SELECT public.is_super_admin()) OR m.deleted_at IS NULL)
    )
);

DROP POLICY IF EXISTS "hub_message_reactions_insert_policy" ON public.hub_message_reactions;
CREATE POLICY "hub_message_reactions_insert_policy" ON public.hub_message_reactions
FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND public.can_write_hub_channel(channel_id));

DROP POLICY IF EXISTS "hub_message_reactions_delete_policy" ON public.hub_message_reactions;
CREATE POLICY "hub_message_reactions_delete_policy" ON public.hub_message_reactions
FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()) AND public.can_write_hub_channel(channel_id));

DROP POLICY IF EXISTS "hub_voice_notes_select_policy" ON public.hub_voice_notes;
CREATE POLICY "hub_voice_notes_select_policy" ON public.hub_voice_notes
FOR SELECT TO authenticated
USING (
    public.can_read_hub_channel(channel_id)
    AND EXISTS (
        SELECT 1 FROM public.hub_messages AS m
        WHERE m.id = hub_voice_notes.message_id
          AND ((SELECT public.is_super_admin()) OR m.deleted_at IS NULL)
    )
);

DROP POLICY IF EXISTS "hub_voice_notes_insert_policy" ON public.hub_voice_notes;
CREATE POLICY "hub_voice_notes_insert_policy" ON public.hub_voice_notes
FOR INSERT TO authenticated
WITH CHECK (
    uploader_id = (SELECT auth.uid())
    AND public.can_write_hub_channel(channel_id)
    AND EXISTS (
        SELECT 1 FROM public.hub_messages AS m
        WHERE m.id = hub_voice_notes.message_id
          AND m.sender_id = (SELECT auth.uid())
          AND m.message_kind = 'voice_note'
          AND m.deleted_at IS NULL
    )
);

DROP POLICY IF EXISTS "hub_drive_links_select_policy" ON public.hub_drive_links;
CREATE POLICY "hub_drive_links_select_policy" ON public.hub_drive_links
FOR SELECT TO authenticated
USING (
    (
        (channel_id IS NOT NULL AND public.can_read_hub_channel(channel_id))
        OR (channel_id IS NULL AND public.can_access_hub_project(work_id))
    )
    AND (
        message_id IS NULL
        OR EXISTS (
            SELECT 1 FROM public.hub_messages AS m
            WHERE m.id = hub_drive_links.message_id
              AND ((SELECT public.is_super_admin()) OR m.deleted_at IS NULL)
        )
    )
    AND (
        task_id IS NULL
        OR (SELECT public.is_super_admin())
        OR public.is_active_work_staff(work_id)
        OR EXISTS (
            SELECT 1 FROM public.work_tasks AS t
            WHERE t.id = hub_drive_links.task_id
              AND t.is_client_visible = true
        )
    )
);

DROP POLICY IF EXISTS "hub_drive_links_write_policy" ON public.hub_drive_links;
DROP POLICY IF EXISTS "hub_drive_links_insert_policy" ON public.hub_drive_links;
DROP POLICY IF EXISTS "hub_drive_links_update_policy" ON public.hub_drive_links;
DROP POLICY IF EXISTS "hub_drive_links_delete_policy" ON public.hub_drive_links;

CREATE POLICY "hub_drive_links_insert_policy" ON public.hub_drive_links
FOR INSERT TO authenticated
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (
        created_by = (SELECT auth.uid())
        AND (
            message_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.hub_messages AS m
                WHERE m.id = hub_drive_links.message_id
                  AND m.deleted_at IS NULL
                  AND m.dlp_flagged = false
                  AND (m.sender_id = (SELECT auth.uid()) OR public.is_active_work_manager(work_id))
            )
        )
        AND (
            task_id IS NULL
            OR public.is_active_work_staff(work_id)
        )
        AND (
            (channel_id IS NULL AND public.is_active_work_manager(work_id))
            OR (channel_id IS NOT NULL AND public.can_write_hub_channel(channel_id) AND (is_pinned_asset = false OR public.is_active_work_manager(work_id)))
        )
    )
);

CREATE POLICY "hub_drive_links_update_policy" ON public.hub_drive_links
FOR UPDATE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        (channel_id IS NULL AND public.is_active_work_manager(work_id))
        OR (channel_id IS NOT NULL AND public.can_write_hub_channel(channel_id) AND (created_by = (SELECT auth.uid()) OR public.is_active_work_manager(work_id)))
    )
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (
        (channel_id IS NULL AND public.is_active_work_manager(work_id))
        OR (channel_id IS NOT NULL AND public.can_write_hub_channel(channel_id) AND (public.is_active_work_manager(work_id) OR (created_by = (SELECT auth.uid()) AND is_pinned_asset = false)))
    )
);

CREATE POLICY "hub_drive_links_delete_policy" ON public.hub_drive_links
FOR DELETE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        (channel_id IS NULL AND public.is_active_work_manager(work_id))
        OR (channel_id IS NOT NULL AND public.can_write_hub_channel(channel_id) AND (created_by = (SELECT auth.uid()) OR public.is_active_work_manager(work_id)))
    )
);

-- 2d. DLP Whitelist, DLP Incidents, Escalations, Storage Usage & Audit Logs
DROP POLICY IF EXISTS "hub_dlp_whitelist_mgmt_policy" ON public.hub_dlp_whitelist;
CREATE POLICY "hub_dlp_whitelist_mgmt_policy" ON public.hub_dlp_whitelist
FOR ALL TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR public.is_active_work_manager(work_id)
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR public.is_active_work_manager(work_id)
);

DROP POLICY IF EXISTS "hub_dlp_incidents_select_policy" ON public.hub_dlp_incidents;
CREATE POLICY "hub_dlp_incidents_select_policy" ON public.hub_dlp_incidents
FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        public.is_active_work_manager(work_id)
        AND EXISTS (
            SELECT 1 FROM public.hub_channels AS ch
            WHERE ch.id = hub_dlp_incidents.channel_id
              AND ch.channel_type <> 'super_admin_client_only'
        )
    )
);

DROP POLICY IF EXISTS "hub_dlp_incidents_update_policy" ON public.hub_dlp_incidents;
CREATE POLICY "hub_dlp_incidents_update_policy" ON public.hub_dlp_incidents
FOR UPDATE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        public.is_active_work_manager(work_id)
        AND EXISTS (
            SELECT 1 FROM public.hub_channels AS ch
            WHERE ch.id = hub_dlp_incidents.channel_id
              AND ch.channel_type <> 'super_admin_client_only'
        )
    )
)
WITH CHECK (reviewed_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS "hub_escalations_select_policy" ON public.hub_escalations;
CREATE POLICY "hub_escalations_select_policy" ON public.hub_escalations
FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        target_scope = 'super_admin_only'
        AND raised_by = (SELECT auth.uid())
        AND public.can_access_hub_project(work_id)
    )
    OR (
        target_scope = 'manager_and_admin'
        AND category NOT IN ('manager_complaint', 'billing_dispute')
        AND public.can_access_hub_project(work_id)
        AND (
            raised_by = (SELECT auth.uid())
            OR public.is_active_work_manager(work_id)
            OR EXISTS (
                SELECT 1 FROM public.work_members AS wm
                WHERE wm.work_id = hub_escalations.work_id
                  AND wm.user_id = (SELECT auth.uid())
                  AND wm.member_role IN ('client_primary', 'client_stakeholder')
                  AND wm.status = 'active'
                  AND (wm.expires_at IS NULL OR wm.expires_at > now())
            )
        )
    )
);

DROP POLICY IF EXISTS "hub_escalations_insert_policy" ON public.hub_escalations;
CREATE POLICY "hub_escalations_insert_policy" ON public.hub_escalations
FOR INSERT TO authenticated
WITH CHECK (
    raised_by = (SELECT auth.uid())
    AND public.can_access_hub_project(work_id)
    AND (channel_id IS NULL OR public.can_read_hub_channel(channel_id))
    AND EXISTS (
        SELECT 1 FROM public.work_members AS wm
        WHERE wm.work_id = hub_escalations.work_id
          AND wm.user_id = (SELECT auth.uid())
          AND wm.status = 'active'
          AND (wm.expires_at IS NULL OR wm.expires_at > now())
          AND (wm.member_role = 'client_primary' OR (wm.member_role = 'client_stakeholder' AND wm.can_file_escalations = true))
    )
);

DROP POLICY IF EXISTS "hub_escalations_update_policy" ON public.hub_escalations;
CREATE POLICY "hub_escalations_update_policy" ON public.hub_escalations
FOR UPDATE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (raised_by = (SELECT auth.uid()) AND public.can_access_hub_project(work_id) AND status = 'pending_verification')
    OR (target_scope = 'manager_and_admin' AND category NOT IN ('manager_complaint', 'billing_dispute') AND public.is_active_work_manager(work_id))
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (raised_by = (SELECT auth.uid()) AND status IN ('resolved', 'reopened'))
    OR (target_scope = 'manager_and_admin' AND category NOT IN ('manager_complaint', 'billing_dispute') AND public.is_active_work_manager(work_id))
);

DROP POLICY IF EXISTS "hub_storage_usage_select_policy" ON public.hub_storage_usage;
CREATE POLICY "hub_storage_usage_select_policy" ON public.hub_storage_usage
FOR SELECT TO authenticated
USING ((SELECT public.is_super_admin()) OR user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "hub_audit_logs_select_policy" ON public.hub_audit_logs;
CREATE POLICY "hub_audit_logs_select_policy" ON public.hub_audit_logs
FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (confidential_scope = 'standard' AND public.is_active_work_manager(work_id))
);

-- 3. Realtime Private Broadcast RLS & Sanitized Payload Triggers (zero PII / hidden-task leakage)
DO $$
BEGIN
    IF to_regclass('realtime.messages') IS NOT NULL THEN
        ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;

        DROP POLICY IF EXISTS "hub_realtime_messages_select" ON realtime.messages;
        CREATE POLICY "hub_realtime_messages_select" ON realtime.messages
        FOR SELECT TO authenticated
        USING (
            (realtime.topic() ~ '^hub:channel:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             AND public.can_read_hub_channel(
                 CASE WHEN realtime.topic() ~ '^hub:channel:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                      THEN split_part(realtime.topic(), ':', 3)::uuid END
             ))
            OR (realtime.topic() ~ '^hub:project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                AND public.can_access_hub_project(
                    CASE WHEN realtime.topic() ~ '^hub:project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                         THEN split_part(realtime.topic(), ':', 3)::uuid END
                ))
            OR (realtime.topic() ~ '^hub:user:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                AND (
                    CASE WHEN realtime.topic() ~ '^hub:user:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                         THEN split_part(realtime.topic(), ':', 3)::uuid END
                ) = (SELECT auth.uid())
                AND EXISTS (SELECT 1 FROM public.profiles AS p WHERE p.id = (SELECT auth.uid()) AND p.status = 'active'))
        );

        DROP POLICY IF EXISTS "hub_realtime_messages_insert_deny" ON realtime.messages;
        CREATE POLICY "hub_realtime_messages_insert_deny" ON realtime.messages
        FOR INSERT TO authenticated
        WITH CHECK (false);
    END IF;
EXCEPTION
    WHEN insufficient_privilege THEN
        RAISE NOTICE 'Skipped realtime.messages DDL because caller lacks realtime.messages table ownership; apply via supabase_realtime_admin / Dashboard.';
END $$;

CREATE OR REPLACE FUNCTION public.broadcast_hub_channel_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, realtime, pg_temp
AS $$
DECLARE
    v_channel_id UUID;
    v_payload JSONB;
    v_event TEXT;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_channel_id := OLD.channel_id;
    ELSE
        v_channel_id := NEW.channel_id;
    END IF;

    IF to_regnamespace('realtime') IS NULL OR NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'realtime' AND p.proname = 'send'
    ) THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF TG_TABLE_NAME = 'hub_messages' THEN
        IF TG_OP = 'DELETE' THEN
            RETURN OLD;
        END IF;
        v_event := CASE WHEN TG_OP = 'INSERT' THEN 'message_created' ELSE 'message_updated' END;
        v_payload := jsonb_build_object(
            'table', 'hub_messages',
            'operation', TG_OP,
            'id', NEW.id,
            'channel_id', NEW.channel_id,
            'work_id', NEW.work_id,
            'parent_message_id', NEW.parent_message_id,
            'message_kind', NEW.message_kind,
            'dlp_flagged', NEW.dlp_flagged,
            'is_pinned', NEW.is_pinned,
            'edited_at', NEW.edited_at,
            'deleted_at', NEW.deleted_at,
            'updated_at', NEW.updated_at
        );
    ELSE
        v_event := 'reaction_toggled';
        IF TG_OP = 'DELETE' THEN
            v_payload := jsonb_build_object(
                'table', 'hub_message_reactions',
                'operation', TG_OP,
                'message_id', OLD.message_id,
                'channel_id', v_channel_id,
                'emoji', OLD.emoji
            );
        ELSE
            v_payload := jsonb_build_object(
                'table', 'hub_message_reactions',
                'operation', TG_OP,
                'message_id', NEW.message_id,
                'channel_id', v_channel_id,
                'emoji', NEW.emoji
            );
        END IF;
    END IF;

    PERFORM realtime.send(v_payload, v_event, 'hub:channel:' || v_channel_id::text, true);
    RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.broadcast_hub_channel_changes() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_broadcast_hub_messages ON public.hub_messages;
CREATE TRIGGER trg_broadcast_hub_messages
    AFTER INSERT OR UPDATE ON public.hub_messages
    FOR EACH ROW EXECUTE FUNCTION public.broadcast_hub_channel_changes();

DROP TRIGGER IF EXISTS trg_broadcast_hub_reactions ON public.hub_message_reactions;
CREATE TRIGGER trg_broadcast_hub_reactions
    AFTER INSERT OR DELETE ON public.hub_message_reactions
    FOR EACH ROW EXECUTE FUNCTION public.broadcast_hub_channel_changes();

CREATE OR REPLACE FUNCTION public.broadcast_hub_project_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, realtime, pg_temp
AS $$
DECLARE
    v_work_id UUID;
    v_payload JSONB;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_work_id := OLD.work_id;
    ELSE
        v_work_id := NEW.work_id;
    END IF;

    IF to_regnamespace('realtime') IS NULL OR NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'realtime' AND p.proname = 'send'
    ) THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF TG_TABLE_NAME = 'hub_projects_safe' THEN
        IF TG_OP = 'DELETE' THEN
            RETURN OLD;
        END IF;
        v_payload := jsonb_build_object(
            'table', 'hub_projects_safe',
            'operation', TG_OP,
            'work_id', v_work_id,
            'hub_enabled', NEW.hub_enabled,
            'client_progress_percent', NEW.client_progress_percent,
            'delivery_stage', NEW.delivery_stage,
            'health_status', NEW.health_status,
            'updated_at', NEW.updated_at
        );
    ELSIF TG_TABLE_NAME = 'work_tasks' THEN
        IF TG_OP = 'INSERT' THEN
            IF NOT COALESCE(NEW.is_client_visible, false) THEN
                RETURN NEW;
            END IF;
        ELSIF TG_OP = 'UPDATE' THEN
            IF NOT COALESCE(NEW.is_client_visible, false) AND NOT COALESCE(OLD.is_client_visible, false) THEN
                RETURN NEW;
            END IF;
        ELSIF TG_OP = 'DELETE' THEN
            IF NOT COALESCE(OLD.is_client_visible, false) THEN
                RETURN OLD;
            END IF;
        END IF;

        IF TG_OP = 'DELETE' THEN
            v_payload := jsonb_build_object(
                'table', 'work_tasks',
                'operation', 'HIDDEN_OR_DELETED',
                'id', OLD.id,
                'work_id', v_work_id
            );
        ELSIF NOT COALESCE(NEW.is_client_visible, false) THEN
            v_payload := jsonb_build_object(
                'table', 'work_tasks',
                'operation', 'HIDDEN_OR_DELETED',
                'id', NEW.id,
                'work_id', v_work_id
            );
        ELSE
            v_payload := jsonb_build_object(
                'table', 'work_tasks',
                'operation', TG_OP,
                'id', NEW.id,
                'work_id', NEW.work_id,
                'milestone_id', NEW.milestone_id,
                'title', NEW.title,
                'client_summary', NEW.client_summary,
                'status', NEW.status,
                'updated_at', NEW.updated_at
            );
        END IF;
    ELSE
        RETURN COALESCE(NEW, OLD);
    END IF;

    PERFORM realtime.send(v_payload, 'project_updated', 'hub:project:' || v_work_id::text, true);
    RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.broadcast_hub_project_changes() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_broadcast_hub_projects_safe ON public.hub_projects_safe;
CREATE TRIGGER trg_broadcast_hub_projects_safe
    AFTER UPDATE OF hub_enabled, client_progress_percent, delivery_stage, health_status, milestones ON public.hub_projects_safe
    FOR EACH ROW EXECUTE FUNCTION public.broadcast_hub_project_changes();

DROP TRIGGER IF EXISTS trg_broadcast_hub_visible_tasks ON public.work_tasks;
CREATE TRIGGER trg_broadcast_hub_visible_tasks
    AFTER INSERT OR UPDATE OR DELETE ON public.work_tasks
    FOR EACH ROW EXECUTE FUNCTION public.broadcast_hub_project_changes();

-- 4. Private Storage Bucket 'hub-media' & Safe RLS
DO $$
BEGIN
    IF to_regclass('storage.buckets') IS NOT NULL THEN
        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES ('hub-media', 'hub-media', false, 2621440, ARRAY['audio/mp4', 'audio/webm', 'audio/ogg'])
        ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 2621440, allowed_mime_types = ARRAY['audio/mp4', 'audio/webm', 'audio/ogg'];
    END IF;
EXCEPTION
    WHEN insufficient_privilege THEN
        RAISE NOTICE 'Skipped storage.buckets upsert because caller lacks storage.buckets ownership.';
END $$;

DO $$
BEGIN
    IF to_regclass('storage.objects') IS NOT NULL THEN
        DROP POLICY IF EXISTS "hub_media_select_policy" ON storage.objects;
        CREATE POLICY "hub_media_select_policy" ON storage.objects FOR SELECT TO authenticated
        USING (
            bucket_id = 'hub-media'
            AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$'
            AND EXISTS (
                SELECT 1 FROM public.hub_channels AS ch
                WHERE ch.id = (CASE WHEN bucket_id = 'hub-media' AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$' THEN (storage.foldername(name))[2]::uuid END)
                  AND ch.work_id = (CASE WHEN bucket_id = 'hub-media' AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$' THEN (storage.foldername(name))[1]::uuid END)
            )
            AND public.can_read_hub_channel(CASE WHEN bucket_id = 'hub-media' AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$' THEN (storage.foldername(name))[2]::uuid END)
        );

        DROP POLICY IF EXISTS "hub_media_insert_policy" ON storage.objects;
        CREATE POLICY "hub_media_insert_policy" ON storage.objects FOR INSERT TO authenticated
        WITH CHECK (
            bucket_id = 'hub-media'
            AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$'
            AND EXISTS (
                SELECT 1 FROM public.hub_channels AS ch
                WHERE ch.id = (CASE WHEN bucket_id = 'hub-media' AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$' THEN (storage.foldername(name))[2]::uuid END)
                  AND ch.work_id = (CASE WHEN bucket_id = 'hub-media' AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$' THEN (storage.foldername(name))[1]::uuid END)
            )
            AND public.can_write_hub_channel(CASE WHEN bucket_id = 'hub-media' AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$' THEN (storage.foldername(name))[2]::uuid END)
            AND EXISTS (
                SELECT 1 FROM public.hub_storage_usage AS su
                WHERE su.storage_path = name
                  AND su.user_id = (SELECT auth.uid())
                  AND su.work_id = (CASE WHEN bucket_id = 'hub-media' AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$' THEN (storage.foldername(name))[1]::uuid END)
                  AND su.channel_id = (CASE WHEN bucket_id = 'hub-media' AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$' THEN (storage.foldername(name))[2]::uuid END)
                  AND su.status = 'reserved'
                  AND su.expires_at > now()
                  AND (
                      CASE
                          WHEN (metadata->>'size') ~ '^[0-9]+$' THEN (metadata->>'size')::bigint
                          ELSE 0
                      END
                  ) BETWEEN 1 AND su.byte_size
            )
        );

        DROP POLICY IF EXISTS "hub_media_update_policy" ON storage.objects;
        CREATE POLICY "hub_media_update_policy" ON storage.objects FOR UPDATE TO authenticated USING (false) WITH CHECK (false);

        DROP POLICY IF EXISTS "hub_media_delete_policy" ON storage.objects;
        CREATE POLICY "hub_media_delete_policy" ON storage.objects FOR DELETE TO authenticated
        USING (bucket_id = 'hub-media' AND (SELECT public.is_super_admin()));
    END IF;
EXCEPTION
    WHEN insufficient_privilege THEN
        RAISE NOTICE 'Skipped storage.objects DDL because caller lacks storage.objects ownership; apply via supabase_storage_admin / Dashboard.';
END $$;

-- 5. Masked Participant Directory & Channel Bootstrap RPCs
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
    SELECT wm.user_id, wm.public_display_alias, p.avatar_url, wm.member_role AS hub_badge_role, wm.discipline_tag, wm.can_direct_message_client
    FROM public.work_members AS wm
    JOIN public.profiles AS p ON p.id = wm.user_id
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
           split_part(btrim(p.full_name), ' ', 1) || ' · Marca Ubi Leadership' AS public_display_alias,
           p.avatar_url,
           'admin'::TEXT,
           'general'::TEXT,
           false
    FROM public.profiles AS p
    WHERE p.role = 'admin'
      AND p.account_domain = 'internal_crm'
      AND p.status = 'active'
      AND NOT EXISTS (SELECT 1 FROM public.work_members AS wm2 WHERE wm2.work_id = p_work_id AND wm2.user_id = p.id)
      AND (
          EXISTS (
              SELECT 1 FROM public.client_works AS cw
              WHERE cw.id = p_work_id AND p.id IN (cw.hub_enabled_by, cw.account_lead_id, cw.creative_lead_id, cw.tech_lead_id)
          )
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

CREATE OR REPLACE FUNCTION public.bootstrap_project_hub_channels(p_work_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Only Super Admin may bootstrap project Client Hub channels.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.hub_channels (work_id, slug, name, description, channel_type, discipline_tag, created_by)
    VALUES
        (p_work_id, 'general', '#general', 'Project kickoffs, weekly updates, and milestone alignment.', 'public_project', 'general', v_uid),
        (p_work_id, 'design', '#design', 'Creative direction, UI/UX reviews, and Figma/Drive deliverables.', 'public_project', 'design', v_uid),
        (p_work_id, 'development', '#development', 'Engineering builds, staging previews, and QA releases.', 'public_project', 'development', v_uid),
        (p_work_id, 'internal-ops', '#internal-ops', 'Agency-only sprint coordination. Invisible to external clients.', 'team_internal', 'ops', v_uid),
        (p_work_id, 'financials', '#financials', 'Confidential Super Admin & Primary Client billing and commercial room.', 'super_admin_client_only', NULL, v_uid)
    ON CONFLICT (work_id, slug) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_project_hub_channels(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bootstrap_project_hub_channels(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.soft_delete_hub_message(p_message_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_msg RECORD;
    v_is_super_admin BOOLEAN := public.is_super_admin();
    v_is_manager BOOLEAN;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;

    SELECT id, channel_id, work_id, sender_id, dlp_flagged, deleted_at, created_at
    INTO v_msg
    FROM public.hub_messages
    WHERE id = p_message_id
    FOR UPDATE;

    IF NOT FOUND OR v_msg.deleted_at IS NOT NULL THEN
        RETURN false;
    END IF;

    IF NOT v_is_super_admin AND NOT public.can_write_hub_channel(v_msg.channel_id) THEN
        RAISE EXCEPTION 'Forbidden soft-delete.' USING ERRCODE = '42501';
    END IF;

    IF v_msg.dlp_flagged AND NOT v_is_super_admin THEN
        RAISE EXCEPTION 'DLP-flagged messages cannot be deleted.' USING ERRCODE = '42501';
    END IF;

    v_is_manager := public.is_active_work_manager(v_msg.work_id);
    IF NOT v_is_super_admin AND NOT v_is_manager THEN
        IF v_msg.sender_id IS DISTINCT FROM v_uid THEN
            RAISE EXCEPTION 'Forbidden soft-delete.' USING ERRCODE = '42501';
        END IF;
        IF now() > v_msg.created_at + INTERVAL '15 minutes' THEN
            RAISE EXCEPTION 'Author soft-delete window (15 minutes) has expired.' USING ERRCODE = '42501';
        END IF;
    END IF;

    UPDATE public.hub_messages
    SET deleted_at = timezone('utc'::text, now()),
        deleted_by = v_uid
    WHERE id = p_message_id;

    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.soft_delete_hub_message(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_hub_message(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
