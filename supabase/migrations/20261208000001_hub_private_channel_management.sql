BEGIN;
ALTER TABLE public.hub_channels ADD COLUMN IF NOT EXISTS is_private BOOLEAN NOT NULL DEFAULT false;

-- Realtime can retain a previously authorized socket after membership changes.
-- Broadcast only an invalidation; the refreshed feed is checked through RLS.
CREATE OR REPLACE FUNCTION public.broadcast_hub_channel_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, realtime, pg_temp AS $$
DECLARE
  v_channel_id uuid;
BEGIN
  v_channel_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.channel_id ELSE NEW.channel_id END;
  IF to_regnamespace('realtime') IS NOT NULL AND EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'realtime' AND p.proname = 'send'
  ) THEN
    PERFORM realtime.send('{}'::jsonb, 'hub_channel_changed', 'hub:channel:' || v_channel_id::text, true);
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
REVOKE ALL ON FUNCTION public.broadcast_hub_channel_changes() FROM PUBLIC, anon;

-- Changing privacy would expose existing history. Require a new channel until
-- a dedicated, audited transition with explicit history handling exists.
CREATE OR REPLACE FUNCTION public.prevent_hub_channel_privacy_change()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.is_private IS DISTINCT FROM OLD.is_private THEN
    RAISE EXCEPTION 'Channel privacy cannot be changed after creation' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_prevent_hub_channel_privacy_change ON public.hub_channels;
CREATE TRIGGER trg_prevent_hub_channel_privacy_change BEFORE UPDATE ON public.hub_channels
FOR EACH ROW EXECUTE FUNCTION public.prevent_hub_channel_privacy_change();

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

CREATE OR REPLACE FUNCTION public.manage_hub_channel(
  p_work_id uuid, p_channel_id uuid, p_name text, p_description text,
  p_audience text, p_member_ids uuid[]
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_channel uuid := p_channel_id;
  v_private boolean;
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
  IF cardinality(v_members) > 200 OR array_position(v_members, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid member selection' USING ERRCODE = '23514';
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
    SELECT ch.is_private, ch.channel_type INTO v_private, v_type FROM public.hub_channels ch
      WHERE ch.id = v_channel AND ch.work_id = p_work_id AND NOT ch.is_archived FOR UPDATE;
    IF NOT FOUND OR NOT v_private OR v_type <> 'public_project' THEN
      RAISE EXCEPTION 'Only private project channel membership can be managed here' USING ERRCODE = '42501';
    END IF;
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
      'channel', v_channel, jsonb_build_object('private', v_private, 'member_count', cardinality(v_members)));
  RETURN v_channel;
END $$;
REVOKE ALL ON FUNCTION public.manage_hub_channel(uuid,uuid,text,text,text,uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_hub_channel(uuid,uuid,text,text,text,uuid[]) TO authenticated;

-- Serialize the authorization check with private membership changes so a
-- read receipt cannot recreate a grant after that grant has been revoked.
CREATE OR REPLACE FUNCTION public.mark_hub_channel_read(p_work_id uuid, p_channel_id uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
BEGIN
  PERFORM 1 FROM public.hub_channels
    WHERE id = p_channel_id AND work_id = p_work_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.can_read_hub_channel(p_channel_id) THEN
    RAISE EXCEPTION 'Channel access denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.hub_channel_members (channel_id, work_id, user_id, last_read_at)
    VALUES (p_channel_id, p_work_id, auth.uid(), v_now)
    ON CONFLICT (channel_id, user_id) DO UPDATE SET last_read_at = EXCLUDED.last_read_at;
  RETURN v_now;
END $$;
REVOKE ALL ON FUNCTION public.mark_hub_channel_read(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_hub_channel_read(uuid, uuid) TO authenticated;

-- This gateway is callable only by the trusted server. It holds the same row
-- lock as membership updates while checking the actor and inserting the
-- already validated and DLP-processed message.
CREATE OR REPLACE FUNCTION public.insert_authorized_hub_message(p_actor uuid, p_message jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
DECLARE
  v_channel uuid := (p_message->>'channel_id')::uuid;
  v_work uuid := (p_message->>'work_id')::uuid;
  v_message public.hub_messages%ROWTYPE;
  v_link jsonb;
  v_voice jsonb := p_message->'voice_note';
  v_incident jsonb := p_message->'dlp_incident';
BEGIN
  IF p_actor IS NULL OR (p_message->>'sender_id')::uuid IS DISTINCT FROM p_actor THEN
    RAISE EXCEPTION 'Invalid sender' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.hub_channels WHERE id = v_channel AND work_id = v_work FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Channel not found' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.client_works WHERE id = v_work FOR SHARE;
  PERFORM 1 FROM public.profiles WHERE id = p_actor FOR SHARE;
  PERFORM 1 FROM public.work_members WHERE work_id = v_work AND user_id = p_actor FOR SHARE;
  PERFORM set_config('request.jwt.claim.sub', p_actor::text, true);
  IF NOT public.can_write_hub_channel(v_channel) THEN
    RAISE EXCEPTION 'Channel access denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot,
    sender_role_snapshot, message_kind, body, parent_message_id, quoted_message_id, client_nonce, dlp_flagged)
  VALUES (v_channel, v_work, p_actor, p_message->>'sender_display_snapshot',
    p_message->>'sender_role_snapshot', p_message->>'message_kind', p_message->>'body',
    NULLIF(p_message->>'parent_message_id', '')::uuid, NULLIF(p_message->>'quoted_message_id', '')::uuid,
    (p_message->>'client_nonce')::uuid, COALESCE((p_message->>'dlp_flagged')::boolean, false))
  RETURNING * INTO v_message;
  FOR v_link IN SELECT value FROM jsonb_array_elements(COALESCE(p_message->'drive_links', '[]'::jsonb)) LOOP
    INSERT INTO public.hub_drive_links (message_id, channel_id, work_id, created_by,
      drive_file_id, resource_type, raw_url, canonical_url, preview_embed_url, resource_key, title)
    VALUES (v_message.id, v_channel, v_work, p_actor, v_link->>'drive_file_id',
      v_link->>'resource_type', v_link->>'raw_url', v_link->>'canonical_url',
      v_link->>'preview_embed_url', v_link->>'resource_key', v_link->>'title');
  END LOOP;
  IF v_voice IS NOT NULL AND v_voice <> 'null'::jsonb THEN
    INSERT INTO public.hub_voice_notes (message_id, channel_id, work_id, uploader_id,
      storage_path, mime_type, byte_size, duration_ms, waveform_peaks)
    VALUES (v_message.id, v_channel, v_work, p_actor, v_voice->>'storage_path',
      v_voice->>'mime_type', (v_voice->>'byte_size')::integer, (v_voice->>'duration_ms')::integer,
      ARRAY(SELECT value::smallint FROM jsonb_array_elements_text(v_voice->'waveform_peaks') AS value));
  END IF;
  IF v_incident IS NOT NULL AND v_incident <> 'null'::jsonb THEN
    INSERT INTO public.hub_dlp_incidents (work_id, channel_id, message_id, offender_id,
      detection_layer, incident_type, action_taken, raw_excerpt, matched_pattern)
    VALUES (v_work, v_channel, v_message.id, p_actor, 'server_action', v_incident->>'incident_type',
      v_incident->>'action_taken', v_incident->>'raw_excerpt', v_incident->>'matched_pattern');
    INSERT INTO public.hub_audit_logs (work_id, actor_id, event_type, target_type, target_id, confidential_scope, metadata)
    VALUES (v_work, p_actor, 'dlp_incident_detected', 'message', v_message.id, 'super_admin_only',
      jsonb_build_object('incident_type', v_incident->>'incident_type', 'action_taken', v_incident->>'action_taken'));
  END IF;
  RETURN to_jsonb(v_message) || jsonb_build_object(
    'drive_links', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', d.id, 'drive_file_id', d.drive_file_id,
      'resource_type', d.resource_type, 'canonical_url', d.canonical_url, 'preview_embed_url', d.preview_embed_url,
      'title', d.title, 'is_restricted_hint', d.is_restricted_hint)) FROM public.hub_drive_links d WHERE d.message_id = v_message.id), '[]'::jsonb),
    'voice_note', (SELECT jsonb_build_object('id', v.id, 'storage_path', v.storage_path, 'mime_type', v.mime_type,
      'byte_size', v.byte_size, 'duration_ms', v.duration_ms, 'waveform_peaks', v.waveform_peaks)
      FROM public.hub_voice_notes v WHERE v.message_id = v_message.id)
  );
END $$;
REVOKE ALL ON FUNCTION public.insert_authorized_hub_message(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.insert_authorized_hub_message(uuid, jsonb) TO service_role;

-- A monitored-thread intervention, its oversight notice and audit event share
-- one transaction, so nonce retries cannot create an orphaned notice.
CREATE OR REPLACE FUNCTION public.intervene_authorized_hub_thread(p_actor uuid, p_message jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
DECLARE
  v_channel uuid := (p_message->>'channel_id')::uuid;
  v_work uuid := (p_message->>'work_id')::uuid;
  v_created jsonb;
BEGIN
  PERFORM 1 FROM public.hub_channels
    WHERE id = v_channel AND work_id = v_work AND channel_type = 'direct_monitored'
      AND NOT is_archived FOR UPDATE;
  IF NOT FOUND OR p_actor IS NULL THEN
    RAISE EXCEPTION 'Monitored channel unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.client_works WHERE id = v_work FOR SHARE;
  PERFORM 1 FROM public.profiles WHERE id = p_actor FOR SHARE;
  PERFORM 1 FROM public.work_members WHERE work_id = v_work AND user_id = p_actor FOR SHARE;
  PERFORM set_config('request.jwt.claim.sub', p_actor::text, true);
  IF NOT public.can_write_hub_channel(v_channel) OR NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = p_actor AND p.status = 'active'
      AND p.account_domain = 'internal_crm' AND (p.role = 'admin' OR
        (p.role = 'sales_manager' AND EXISTS (SELECT 1 FROM public.work_members wm
          WHERE wm.work_id = v_work AND wm.user_id = p_actor AND wm.member_role = 'manager'
            AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now()))))
  ) THEN
    RAISE EXCEPTION 'Manager access required' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot,
    sender_role_snapshot, message_kind, body, client_nonce)
  VALUES (v_channel, v_work, NULL, 'Project Oversight', 'system', 'system_event',
    COALESCE(p_message->>'sender_display_snapshot', 'A manager') || ' joined this monitored thread for quality oversight.', gen_random_uuid());
  v_created := public.insert_authorized_hub_message(p_actor, p_message);
  INSERT INTO public.hub_audit_logs (work_id, actor_id, event_type, target_type, target_id, confidential_scope, metadata)
  VALUES (v_work, p_actor, 'pm_dm_intervened', 'channel', v_channel, 'standard',
    jsonb_build_object('message_id', v_created->>'id'));
  RETURN v_created;
END $$;
REVOKE ALL ON FUNCTION public.intervene_authorized_hub_thread(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.intervene_authorized_hub_thread(uuid, jsonb) TO service_role;

COMMIT;
