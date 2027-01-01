BEGIN;

-- Access grants and read positions have different lifetimes. Existing positions
-- survive rollout and subsequent revocation never recreates a membership row.
CREATE TABLE public.hub_channel_read_cursors (
  channel_id uuid NOT NULL REFERENCES public.hub_channels(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL,
  PRIMARY KEY (channel_id, user_id)
);
ALTER TABLE public.hub_channel_read_cursors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hub_channel_read_cursors FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.hub_channel_read_cursors TO authenticated;
CREATE POLICY own_visible_cursor ON public.hub_channel_read_cursors FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND public.can_read_hub_channel(channel_id));
INSERT INTO public.hub_channel_read_cursors (channel_id, user_id, last_read_at)
  SELECT channel_id, user_id, last_read_at FROM public.hub_channel_members;

ALTER TABLE public.hub_channels ADD COLUMN membership_revision integer NOT NULL DEFAULT 1
  CHECK (membership_revision > 0);
-- Channel creation and grant replacement require validation, serialization and audit.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON
  public.hub_channels, public.hub_channel_members FROM PUBLIC, anon, authenticated;
DROP POLICY hub_channel_members_insert_policy ON public.hub_channel_members;
DROP POLICY hub_channel_members_delete_policy ON public.hub_channel_members;
DROP POLICY hub_channel_members_update_policy ON public.hub_channel_members;
GRANT UPDATE (muted) ON public.hub_channel_members TO authenticated;
CREATE POLICY own_visible_mute ON public.hub_channel_members FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND public.can_read_hub_channel(channel_id))
  WITH CHECK (user_id = (SELECT auth.uid()) AND public.can_read_hub_channel(channel_id));

DROP FUNCTION public.manage_hub_channel(uuid,uuid,text,text,text,uuid[]);
CREATE OR REPLACE FUNCTION public.manage_hub_channel(
  p_work_id uuid, p_channel_id uuid, p_name text, p_description text,
  p_audience text, p_member_ids uuid[], p_expected_revision integer DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_channel uuid := p_channel_id;
  v_private boolean;
  v_revision integer;
  v_type text;
  v_slug text;
  v_members uuid[] := COALESCE(p_member_ids, ARRAY[]::uuid[]);
  v_is_admin boolean;
BEGIN
  IF v_actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = v_actor AND p.status = 'active'
      AND p.account_domain = 'internal_crm' AND (p.role = 'admin' OR
        (p.role = 'sales_manager' AND EXISTS (SELECT 1 FROM public.work_members wm
          WHERE wm.work_id = p_work_id AND wm.user_id = v_actor AND wm.member_role = 'manager'
            AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now()))))
  ) OR NOT EXISTS (SELECT 1 FROM public.client_works cw WHERE cw.id = p_work_id AND cw.archived_at IS NULL AND cw.is_sample = false) THEN
    RAISE EXCEPTION 'Not authorized to manage channels' USING ERRCODE = '42501';
  END IF;
  SELECT role = 'admin' INTO v_is_admin FROM public.profiles WHERE id = v_actor;
  IF p_member_ids IS NULL OR (p_channel_id IS NULL AND p_expected_revision IS NOT NULL) OR cardinality(v_members) > 200 OR array_position(v_members, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid member selection' USING ERRCODE = '23514';
  END IF;
  IF p_audience = 'private' AND cardinality(v_members) = 0 THEN
    RAISE EXCEPTION 'Select at least one project member' USING ERRCODE = '23514';
  END IF;
  SELECT ARRAY(SELECT DISTINCT id FROM unnest(v_members) AS id) INTO v_members;
  -- Project managers need to retain access to the private channel they manage.
  IF NOT v_is_admin AND (p_channel_id IS NOT NULL OR p_audience = 'private')
     AND NOT (v_actor = ANY(v_members)) THEN
    v_members := array_append(v_members, v_actor);
  END IF;
  IF cardinality(v_members) > 200 OR EXISTS (
    SELECT 1 FROM unnest(v_members) u(id)
    WHERE u.id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.work_members wm JOIN public.profiles p ON p.id = wm.user_id
      WHERE wm.work_id = p_work_id AND wm.user_id = u.id AND wm.status = 'active'
        AND (wm.expires_at IS NULL OR wm.expires_at > now()) AND p.status = 'active'
        FOR SHARE OF wm, p
    )
  ) THEN RAISE EXCEPTION 'Members must be active project members' USING ERRCODE = '23514'; END IF;
  IF v_channel IS NULL THEN
    IF p_audience NOT IN ('project', 'internal', 'private') OR p_audience IS NULL
      OR length(btrim(COALESCE(p_name,''))) NOT BETWEEN 3 AND 80
      OR length(COALESCE(p_description,'')) > 300 THEN
      RAISE EXCEPTION 'Invalid channel details' USING ERRCODE = '23514';
    END IF;
    v_private := p_audience = 'private';
    v_type := CASE WHEN p_audience = 'internal' THEN 'team_internal' ELSE 'public_project' END;
    v_slug := trim(both '-' FROM regexp_replace(lower(btrim(p_name)), '[^a-z0-9]+', '-', 'g'));
    IF length(v_slug) < 3 OR length(v_slug) > 100 OR v_slug IN ('financials','executive-retainer') THEN
      RAISE EXCEPTION 'Invalid or reserved channel name' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.hub_channels (work_id, slug, name, description, channel_type, discipline_tag, is_private, created_by)
      VALUES (p_work_id, v_slug, btrim(p_name), NULLIF(btrim(p_description), ''), v_type, 'general', v_private, v_actor)
      RETURNING id INTO v_channel;
  ELSE
    SELECT ch.is_private, ch.channel_type, ch.membership_revision INTO v_private, v_type, v_revision FROM public.hub_channels ch
      WHERE ch.id = v_channel AND ch.work_id = p_work_id AND NOT ch.is_archived FOR UPDATE;
    IF NOT FOUND OR NOT v_private OR v_type <> 'public_project' OR NOT public.can_read_hub_channel(v_channel) THEN
      RAISE EXCEPTION 'Only private project channel membership can be managed here' USING ERRCODE = '42501';
    END IF;
    IF v_revision IS DISTINCT FROM p_expected_revision THEN
      RAISE EXCEPTION 'Channel membership has changed' USING ERRCODE = '40001';
    END IF;
    UPDATE public.hub_channels SET membership_revision = membership_revision + 1 WHERE id = v_channel;
    DELETE FROM public.hub_channel_members WHERE channel_id = v_channel AND NOT (user_id = ANY(v_members));
    -- Existing channel subscribers recheck their own access after any change.
    -- No member identities or channel metadata are broadcast to the project.
    PERFORM realtime.send('{}'::jsonb, 'channel_access_changed', 'hub:channel:' || v_channel::text, true);
  END IF;
  IF v_private THEN
    INSERT INTO public.hub_channel_members (channel_id, work_id, user_id, access_mode, granted_by)
      SELECT v_channel, p_work_id, m.id, 'allow', v_actor FROM (SELECT DISTINCT unnest(v_members) AS id) m
      ON CONFLICT (channel_id,user_id) DO UPDATE SET access_mode = 'allow', granted_by = v_actor;
  ELSIF cardinality(v_members) > 0 THEN
    RAISE EXCEPTION 'Membership selection requires a private channel' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.hub_audit_logs (work_id, actor_id, event_type, target_type, target_id, metadata)
    VALUES (p_work_id, v_actor, CASE WHEN p_channel_id IS NULL THEN 'channel_created' ELSE 'member_updated' END,
      'channel', v_channel, jsonb_build_object('private', v_private, 'member_count', cardinality(v_members),
        'previous_revision', v_revision, 'revision', COALESCE(v_revision, 0) + 1));
  PERFORM realtime.send('{}'::jsonb, 'project_updated', 'hub:project:' || p_work_id::text, true);
  RETURN v_channel;
END $$;
REVOKE ALL ON FUNCTION public.manage_hub_channel(uuid,uuid,text,text,text,uuid[],integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_hub_channel(uuid,uuid,text,text,text,uuid[],integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_hub_channel_read(p_work_id uuid, p_channel_id uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
DECLARE
  v_now timestamptz;
BEGIN
  PERFORM 1 FROM public.hub_channels
    WHERE id = p_channel_id AND work_id = p_work_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.can_read_hub_channel(p_channel_id) THEN
    RAISE EXCEPTION 'Channel access denied' USING ERRCODE = '42501';
  END IF;
  v_now := clock_timestamp();
  INSERT INTO public.hub_channel_read_cursors (channel_id, user_id, last_read_at)
    VALUES (p_channel_id, auth.uid(), v_now)
    ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_at = EXCLUDED.last_read_at;
  RETURN v_now;
END $$;
REVOKE ALL ON FUNCTION public.mark_hub_channel_read(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_hub_channel_read(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.broadcast_hub_channel_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, realtime, pg_temp AS $$
DECLARE
  v_channel_id uuid;
  v_event text;
BEGIN
  v_channel_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.channel_id ELSE NEW.channel_id END;
  IF to_regnamespace('realtime') IS NOT NULL AND EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'realtime' AND p.proname = 'send'
  ) THEN
    -- Older subscribers listen for individual event names. All supported
    -- clients refetch the authorized feed and need no identifying payload.
    v_event := CASE WHEN TG_TABLE_NAME = 'hub_message_reactions' THEN 'reaction_toggled'
                    WHEN TG_OP = 'INSERT' THEN 'message_created' ELSE 'message_updated' END;
    PERFORM realtime.send('{}'::jsonb, v_event, 'hub:channel:' || v_channel_id::text, true);
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
REVOKE ALL ON FUNCTION public.broadcast_hub_channel_changes() FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.hub_actor_can_read_channel(p_channel_id uuid, p_actor uuid)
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
        JOIN public.profiles AS p ON p.id = p_actor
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
                  AND (NOT ch.is_private OR hcm.access_mode = 'allow')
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

REVOKE ALL ON FUNCTION public.hub_actor_can_read_channel(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.can_read_hub_channel(p_channel_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.hub_actor_can_read_channel(p_channel_id, (SELECT auth.uid()));
$$;

CREATE FUNCTION public.can_manage_hub_channels(p_work_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT FROM public.client_works w WHERE w.id = p_work_id AND NOT w.is_sample
    AND w.archived_at IS NULL AND (public.is_super_admin() OR public.is_active_work_manager(w.id)));
$$;
REVOKE ALL ON FUNCTION public.can_manage_hub_channels(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_hub_channels(uuid) TO authenticated;

-- A single statement returns grants and their version under the same MVCC snapshot.
CREATE FUNCTION public.hub_channel_member_directory(p_work_id uuid, p_channel_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('revision', ch.membership_revision, 'members', (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('userId', wm.user_id,
      'memberRole', wm.member_role, 'fullName', COALESCE(NULLIF(btrim(p.full_name), ''), 'Unnamed user'),
      'selected', EXISTS (SELECT FROM public.hub_channel_members g WHERE g.channel_id = ch.id
        AND g.user_id = wm.user_id AND g.access_mode = 'allow'))
      ORDER BY p.full_name, wm.user_id), '[]'::jsonb)
    FROM public.work_members wm JOIN public.profiles p ON p.id = wm.user_id
    WHERE wm.work_id = w.id AND wm.status = 'active' AND p.status = 'active'
      AND (wm.expires_at IS NULL OR wm.expires_at > now())
  ))
  FROM public.client_works w LEFT JOIN public.hub_channels ch ON ch.work_id = w.id AND ch.id = p_channel_id
  WHERE w.id = p_work_id AND w.archived_at IS NULL AND NOT w.is_sample
    AND public.can_manage_hub_channels(w.id)
    AND (p_channel_id IS NULL OR (ch.is_private AND NOT ch.is_archived AND ch.channel_type = 'public_project'
      AND public.can_read_hub_channel(ch.id)));
$$;
REVOKE ALL ON FUNCTION public.hub_channel_member_directory(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hub_channel_member_directory(uuid,uuid) TO authenticated;

-- SQL returns one exact count per accessible enabled project, including zero.
-- The channel/time lookup uses idx_hub_messages_unread_scan, including thread replies.
CREATE FUNCTION public.get_hub_portfolio_unread_counts(p_work_ids uuid[])
RETURNS TABLE (work_id uuid, unread_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_work_ids IS NULL OR cardinality(p_work_ids) > 100 OR array_position(p_work_ids, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid project batch' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT w.id, count(hm.id)
    FROM public.client_works w
    LEFT JOIN public.work_members wm ON wm.work_id = w.id AND wm.user_id = auth.uid()
      AND wm.member_role = 'manager' AND NOT public.is_super_admin()
      AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())
    LEFT JOIN public.hub_channels ch ON ch.work_id = w.id AND NOT ch.is_archived AND public.can_read_hub_channel(ch.id)
    LEFT JOIN public.hub_channel_read_cursors r ON r.channel_id = ch.id AND r.user_id = auth.uid()
    LEFT JOIN public.hub_messages hm ON hm.channel_id = ch.id AND hm.deleted_at IS NULL
      AND hm.sender_role_snapshot IN ('client_primary','client_stakeholder')
      AND hm.sender_id IS DISTINCT FROM auth.uid()
      AND hm.created_at > COALESCE(r.last_read_at, wm.created_at, w.hub_enabled_at, '-infinity'::timestamptz)
    WHERE w.id = ANY(p_work_ids) AND w.hub_enabled AND NOT w.is_sample AND w.archived_at IS NULL
      AND (public.is_super_admin() OR public.is_active_work_manager(w.id))
    GROUP BY w.id;
END $$;
REVOKE ALL ON FUNCTION public.get_hub_portfolio_unread_counts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_hub_portfolio_unread_counts(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_admin_hub_notification_counts(p_user_id UUID)
RETURNS TABLE (
    unread_client_messages BIGINT,
    open_escalations BIGINT,
    unreviewed_dlp BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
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
                LEFT JOIN public.hub_channel_read_cursors AS hcm
                    ON hcm.channel_id = ch.id AND hcm.user_id = p_user_id
                WHERE hm.deleted_at IS NULL
                  AND hm.sender_id IS DISTINCT FROM p_user_id
                  AND hm.sender_role_snapshot IN ('client_primary', 'client_stakeholder')
                  AND cw.archived_at IS NULL
                  AND cw.is_sample = false
                  AND cw.hub_enabled = true
                  AND ch.is_archived = false
                  AND public.hub_actor_can_read_channel(ch.id, p_user_id)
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
            LEFT JOIN public.hub_channel_read_cursors AS hcm
                ON hcm.channel_id = ch.id AND hcm.user_id = p_user_id
            WHERE hm.deleted_at IS NULL
              AND hm.sender_id IS DISTINCT FROM p_user_id
              AND hm.sender_role_snapshot IN ('client_primary', 'client_stakeholder')
              AND cw.archived_at IS NULL
              AND cw.is_sample = false
              AND cw.hub_enabled = true
              AND ch.is_archived = false
              AND ch.channel_type <> 'super_admin_client_only'
              AND public.hub_actor_can_read_channel(ch.id, p_user_id)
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
              AND public.hub_actor_can_read_channel(ch.id, p_user_id)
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
SET search_path = pg_catalog, pg_temp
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
    LEFT JOIN public.hub_channel_read_cursors AS hcm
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
      AND public.hub_actor_can_read_channel(ch.id, p_user_id)
      AND public.can_access_hub_project(p_work_id)
      AND public.can_read_hub_channel(ch.id)
    GROUP BY ch.id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_hub_channel_unread_counts(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_hub_channel_unread_counts(UUID, UUID) TO authenticated, service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';
