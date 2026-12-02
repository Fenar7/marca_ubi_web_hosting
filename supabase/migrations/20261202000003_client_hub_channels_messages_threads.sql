/**
 * Marca Ubi Enterprise Agency CRM & Client Hub Platform
 * Migration: 20261202000003_client_hub_channels_messages_threads.sql
 * Sprint: 1 (Channels, Membership Overrides, Messages, Single-Level Threads, Voice Notes & Drive Links)
 * Description:
 *   1. Creates public.hub_channels and public.hub_channel_members with #financials privilege locks
 *      and self-update column locks preventing 'deny' bypasses.
 *   2. Creates public.hub_messages and immutable public.hub_message_revisions with TOCTOU FOR SHARE
 *      insert guards, single-level threading, 15m/DLP edit locks, and immutable snapshot/stat columns.
 *   3. Creates public.hub_message_reactions, public.hub_voice_notes (including 'audio/ogg'),
 *      public.hub_drive_links, and keyset-paginated public.get_hub_channel_feed().
 */

BEGIN;

CREATE OR REPLACE FUNCTION public.are_valid_waveform_peaks(p_peaks SMALLINT[])
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = pg_catalog
AS $$
    SELECT cardinality(p_peaks) = 64
       AND NOT EXISTS (
           SELECT 1 FROM unnest(p_peaks) AS v WHERE v IS NULL OR v < 0 OR v > 100
       );
$$;

REVOKE ALL ON FUNCTION public.are_valid_waveform_peaks(SMALLINT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.are_valid_waveform_peaks(SMALLINT[]) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.hub_channels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9:-]{1,98}[a-z0-9]$'),
    name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
    description TEXT CHECK (description IS NULL OR length(btrim(description)) <= 300),
    channel_type TEXT NOT NULL CHECK (
        channel_type IN ('public_project', 'team_internal', 'super_admin_client_only', 'direct_monitored')
    ),
    discipline_tag TEXT CHECK (
        discipline_tag IS NULL OR discipline_tag IN ('general', 'design', 'development', 'qa', 'strategy', 'ops')
    ),
    dm_participant_a UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    dm_participant_b UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    is_archived BOOLEAN NOT NULL DEFAULT false,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    last_message_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT uq_hub_channels_id_work UNIQUE (id, work_id),
    CONSTRAINT uq_hub_channels_work_slug UNIQUE (work_id, slug),
    CONSTRAINT chk_hub_channels_dm_participants CHECK (
        (
            channel_type = 'direct_monitored'
            AND dm_participant_a IS NOT NULL
            AND dm_participant_b IS NOT NULL
            AND dm_participant_a < dm_participant_b
        )
        OR (
            channel_type <> 'direct_monitored'
            AND dm_participant_a IS NULL
            AND dm_participant_b IS NULL
        )
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_hub_channels_dm_pair
    ON public.hub_channels (work_id, dm_participant_a, dm_participant_b)
    WHERE channel_type = 'direct_monitored';

CREATE INDEX IF NOT EXISTS idx_hub_channels_work_type_active
    ON public.hub_channels (work_id, channel_type, is_archived, last_message_at DESC NULLS LAST);

DROP TRIGGER IF EXISTS trg_hub_channels_updated_at ON public.hub_channels;
CREATE TRIGGER trg_hub_channels_updated_at
    BEFORE UPDATE ON public.hub_channels
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE FUNCTION public.guard_financials_channel_privilege()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.work_id IS DISTINCT FROM OLD.work_id THEN
        RAISE EXCEPTION 'Channel work_id cannot be reassigned.' USING ERRCODE = '42501';
    END IF;

    IF TG_OP = 'INSERT' AND current_setting('role', true) IN ('authenticated', 'anon') THEN
        NEW.created_by := COALESCE(auth.uid(), NEW.created_by);
        IF NEW.channel_type = 'direct_monitored' THEN
            IF NOT EXISTS (
                SELECT 1 FROM public.work_members wm
                WHERE wm.work_id = NEW.work_id AND wm.user_id = NEW.dm_participant_a
                  AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())
            ) OR NOT EXISTS (
                SELECT 1 FROM public.work_members wm
                WHERE wm.work_id = NEW.work_id AND wm.user_id = NEW.dm_participant_b
                  AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())
            ) THEN
                RAISE EXCEPTION 'Direct monitored thread participants must be active project members.' USING ERRCODE = '23514';
            END IF;
        END IF;
    END IF;

    IF TG_OP = 'UPDATE' AND current_setting('role', true) IN ('authenticated', 'anon') AND NOT public.is_super_admin() THEN
        IF NEW.dm_participant_a IS DISTINCT FROM OLD.dm_participant_a
           OR NEW.dm_participant_b IS DISTINCT FROM OLD.dm_participant_b
           OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
            RAISE EXCEPTION 'DM participants and channel creator cannot be reassigned.' USING ERRCODE = '42501';
        END IF;
        IF NEW.slug IS DISTINCT FROM OLD.slug
           AND (
               OLD.channel_type = 'direct_monitored'
               OR lower(OLD.slug) IN ('general', 'design', 'development', 'deliverables', 'internal-ops', 'financials', 'executive-retainer')
           ) THEN
            RAISE EXCEPTION 'Default and direct-monitored channel slugs are immutable.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF lower(NEW.slug) IN ('financials', 'executive-retainer')
       AND NEW.channel_type <> 'super_admin_client_only' THEN
        RAISE EXCEPTION 'Reserved financial channel slug must use super_admin_client_only channel_type.' USING ERRCODE = '23514';
    END IF;

    IF NEW.channel_type = 'super_admin_client_only'
       OR (TG_OP = 'UPDATE' AND OLD.channel_type = 'super_admin_client_only')
       OR (TG_OP = 'UPDATE' AND NEW.channel_type IS DISTINCT FROM OLD.channel_type) THEN
        IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT public.is_super_admin() THEN
            RAISE EXCEPTION 'Forbidden: Only Super Admin can create or reclassify super_admin_client_only (#financials) channels.'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_financials_channel_privilege() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_guard_financials_channel_privilege ON public.hub_channels;
CREATE TRIGGER trg_guard_financials_channel_privilege
    BEFORE INSERT OR UPDATE ON public.hub_channels
    FOR EACH ROW EXECUTE FUNCTION public.guard_financials_channel_privilege();

CREATE TABLE IF NOT EXISTS public.hub_channel_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    channel_id UUID NOT NULL,
    work_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    access_mode TEXT NOT NULL DEFAULT 'allow' CHECK (access_mode IN ('allow', 'deny')),
    last_read_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    muted BOOLEAN NOT NULL DEFAULT false,
    granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT fk_hub_channel_members_channel_work FOREIGN KEY (channel_id, work_id) REFERENCES public.hub_channels(id, work_id) ON DELETE CASCADE,
    CONSTRAINT uq_hub_channel_members_channel_user UNIQUE (channel_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_hub_channel_members_user_work ON public.hub_channel_members (user_id, work_id);

DROP TRIGGER IF EXISTS trg_hub_channel_members_updated_at ON public.hub_channel_members;
CREATE TRIGGER trg_hub_channel_members_updated_at
    BEFORE UPDATE ON public.hub_channel_members
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE FUNCTION public.guard_channel_member_privilege()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_channel_type TEXT;
    v_member_role TEXT;
BEGIN
    SELECT channel_type INTO v_channel_type FROM public.hub_channels WHERE id = NEW.channel_id;
    SELECT wm.member_role INTO v_member_role FROM public.work_members AS wm WHERE wm.work_id = NEW.work_id AND wm.user_id = NEW.user_id;

    IF v_channel_type = 'super_admin_client_only' AND NEW.access_mode = 'allow' THEN
        IF v_member_role IS NULL OR v_member_role NOT IN ('client_primary', 'client_stakeholder') THEN
            RAISE EXCEPTION 'Managers, employees, and freelancers cannot be granted access to super_admin_client_only channels.' USING ERRCODE = '42501';
        END IF;
        IF (
            TG_OP = 'INSERT'
            OR NEW.access_mode IS DISTINCT FROM OLD.access_mode
            OR NEW.channel_id IS DISTINCT FROM OLD.channel_id
            OR NEW.work_id IS DISTINCT FROM OLD.work_id
            OR NEW.user_id IS DISTINCT FROM OLD.user_id
        ) AND current_setting('role', true) IN ('authenticated', 'anon') AND NOT public.is_super_admin() THEN
            RAISE EXCEPTION 'Only Super Admin may enroll stakeholders into #financials channels.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF v_channel_type = 'team_internal' AND NEW.access_mode = 'allow' THEN
        IF v_member_role IN ('client_primary', 'client_stakeholder') THEN
            RAISE EXCEPTION 'Clients cannot be enrolled into team_internal channels.' USING ERRCODE = '42501';
        END IF;
    END IF;

    -- Self-updates by non-admin/non-manager users may only mutate last_read_at and muted
    IF TG_OP = 'UPDATE' AND current_setting('role', true) IN ('authenticated', 'anon') AND NOT public.is_super_admin() THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.work_members wm
            WHERE wm.work_id = OLD.work_id
              AND wm.user_id = auth.uid()
              AND wm.member_role = 'manager'
              AND wm.status = 'active'
              AND (wm.expires_at IS NULL OR wm.expires_at > now())
        ) THEN
            IF NEW.channel_id IS DISTINCT FROM OLD.channel_id
               OR NEW.work_id IS DISTINCT FROM OLD.work_id
               OR NEW.user_id IS DISTINCT FROM OLD.user_id
               OR NEW.access_mode IS DISTINCT FROM OLD.access_mode
               OR NEW.granted_by IS DISTINCT FROM OLD.granted_by THEN
                RAISE EXCEPTION 'Members may only update channel read receipts and mute preferences.' USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_channel_member_privilege() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_guard_channel_member_privilege ON public.hub_channel_members;
CREATE TRIGGER trg_guard_channel_member_privilege
    BEFORE INSERT OR UPDATE ON public.hub_channel_members
    FOR EACH ROW EXECUTE FUNCTION public.guard_channel_member_privilege();

CREATE TABLE IF NOT EXISTS public.hub_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    channel_id UUID NOT NULL,
    work_id UUID NOT NULL,
    sender_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    sender_display_snapshot TEXT NOT NULL CHECK (length(btrim(sender_display_snapshot)) BETWEEN 1 AND 100),
    sender_role_snapshot TEXT NOT NULL CHECK (
        sender_role_snapshot IN ('admin', 'manager', 'employee', 'freelancer', 'client_primary', 'client_stakeholder', 'system')
    ),
    message_kind TEXT NOT NULL DEFAULT 'text' CHECK (
        message_kind IN ('text', 'voice_note', 'drive_share', 'system_event', 'milestone_card')
    ),
    body TEXT NOT NULL DEFAULT '' CHECK (octet_length(body) <= 16000),
    parent_message_id UUID REFERENCES public.hub_messages(id) ON DELETE CASCADE,
    quoted_message_id UUID REFERENCES public.hub_messages(id) ON DELETE SET NULL,
    client_nonce UUID NOT NULL,
    reply_count INT NOT NULL DEFAULT 0 CHECK (reply_count >= 0),
    last_reply_at TIMESTAMPTZ,
    reply_participant_ids UUID[] NOT NULL DEFAULT '{}'::UUID[],
    is_pinned BOOLEAN NOT NULL DEFAULT false,
    dlp_flagged BOOLEAN NOT NULL DEFAULT false,
    edited_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    deleted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT fk_hub_messages_channel_work FOREIGN KEY (channel_id, work_id) REFERENCES public.hub_channels(id, work_id) ON DELETE CASCADE,
    CONSTRAINT uq_hub_messages_id_channel_work UNIQUE (id, channel_id, work_id),
    CONSTRAINT uq_hub_messages_idempotency UNIQUE (channel_id, sender_id, client_nonce),
    CONSTRAINT chk_hub_messages_no_self_parent CHECK (parent_message_id IS DISTINCT FROM id),
    CONSTRAINT chk_hub_messages_no_self_quote CHECK (quoted_message_id IS DISTINCT FROM id),
    CONSTRAINT chk_hub_messages_deleted_consistency CHECK ((deleted_at IS NULL AND deleted_by IS NULL) OR deleted_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_hub_messages_channel_feed_cursor ON public.hub_messages (channel_id, created_at DESC, id DESC) WHERE parent_message_id IS NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_hub_messages_thread_replies ON public.hub_messages (parent_message_id, created_at ASC, id ASC) WHERE parent_message_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_hub_messages_pinned ON public.hub_messages (channel_id, created_at DESC) WHERE is_pinned = true AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_hub_messages_unread_scan ON public.hub_messages (channel_id, created_at DESC) WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_hub_messages_updated_at ON public.hub_messages;
CREATE TRIGGER trg_hub_messages_updated_at
    BEFORE UPDATE ON public.hub_messages
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

REVOKE DELETE ON public.hub_messages FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.hub_message_revisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id UUID NOT NULL,
    channel_id UUID NOT NULL,
    work_id UUID NOT NULL,
    revision_number INT NOT NULL CHECK (revision_number >= 1),
    previous_body TEXT NOT NULL,
    edited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    revision_reason TEXT NOT NULL DEFAULT 'user_edit' CHECK (
        revision_reason IN ('user_edit', 'soft_delete', 'dlp_redaction', 'moderator_action')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT fk_hub_message_revisions_msg FOREIGN KEY (message_id, channel_id, work_id) REFERENCES public.hub_messages(id, channel_id, work_id) ON DELETE CASCADE,
    CONSTRAINT uq_hub_message_revisions_num UNIQUE (message_id, revision_number)
);

CREATE INDEX IF NOT EXISTS idx_hub_message_revisions_msg_rev ON public.hub_message_revisions (message_id, revision_number DESC);
REVOKE UPDATE, DELETE ON public.hub_message_revisions FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sql_dlp_contains_contact_info(p_text TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_clean TEXT;
    v_word_hits INT;
    v_digit_hits INT;
BEGIN
    IF p_text IS NULL OR btrim(p_text) = '' THEN
        RETURN false;
    END IF;

    v_clean := normalize(p_text, NFKC);
    v_clean := regexp_replace(v_clean, E'[\u034F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]', '', 'g');
    v_clean := regexp_replace(v_clean, '\s*(?:\[at\]|\(at\)|\{at\}|<at>|_at_|\(a\)|\yat\y)\s*', '@', 'gi');
    v_clean := regexp_replace(v_clean, '\s*(?:\[dot\]|\(dot\)|\{dot\}|<dot>|_dot_|\ydot\y)\s*', '.', 'gi');
    v_clean := regexp_replace(v_clean, '\s*@\s*', '@', 'g');
    v_clean := regexp_replace(v_clean, '([a-z0-9])\s*\.\s*(?=[a-z0-9])', '\1.', 'gi');

    v_word_hits := (SELECT count(*) FROM regexp_matches(v_clean, '\y(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\y', 'gi'));
    v_digit_hits := length(regexp_replace(v_clean, '[^0-9]', '', 'g'));
    IF v_word_hits >= 3 OR (v_word_hits >= 1 AND v_digit_hits >= 4) THEN
        v_clean := regexp_replace(v_clean, '\y(?:zero|oh)\y', '0', 'gi');
        v_clean := regexp_replace(v_clean, '\yone\y', '1', 'gi');
        v_clean := regexp_replace(v_clean, '\ytwo\y', '2', 'gi');
        v_clean := regexp_replace(v_clean, '\ythree\y', '3', 'gi');
        v_clean := regexp_replace(v_clean, '\yfour\y', '4', 'gi');
        v_clean := regexp_replace(v_clean, '\yfive\y', '5', 'gi');
        v_clean := regexp_replace(v_clean, '\ysix\y', '6', 'gi');
        v_clean := regexp_replace(v_clean, '\yseven\y', '7', 'gi');
        v_clean := regexp_replace(v_clean, '\yeight\y', '8', 'gi');
        v_clean := regexp_replace(v_clean, '\ynine\y', '9', 'gi');
    END IF;

    IF v_clean ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' THEN
        RETURN true;
    END IF;

    IF v_clean ~* '(?:wa\.me|chat\.whatsapp\.com|api\.whatsapp\.com|t\.me|telegram\.me|calendly\.com|cal\.com|linkedin\.com\s*/\s*in)\s*/\s*\+?[a-z0-9_-]+' THEN
        RETURN true;
    END IF;

    v_clean := regexp_replace(v_clean, '\y\d{4}-\d{2}-\d{2}\y', ' ', 'g');
    v_clean := regexp_replace(v_clean, '\y(?:PRJ|ESC|LD)-\d{1,6}(?!\d)', ' ', 'gi');
    v_clean := regexp_replace(v_clean, '(?:₹|\$|€|£)\s*(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,6})(?:\.\d{1,2})?(?![\d,])', ' ', 'g');

    RETURN v_clean ~ '(?:\+?\d[\s(),_./-]*){7,}\d';
END;
$$;

REVOKE ALL ON FUNCTION public.sql_dlp_contains_contact_info(TEXT) FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.hub_messages_before_insert_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_parent_channel UUID;
    v_parent_work UUID;
    v_parent_parent UUID;
    v_parent_deleted TIMESTAMPTZ;
    v_quote_channel UUID;
    v_quote_work UUID;
    v_member_role TEXT;
    v_member_alias TEXT;
    v_profile_role TEXT;
    v_profile_name TEXT;
BEGIN
    PERFORM 1 FROM public.client_works WHERE id = NEW.work_id FOR SHARE;
    IF v_uid IS NOT NULL THEN
        PERFORM 1 FROM public.work_members WHERE work_id = NEW.work_id AND user_id = v_uid FOR SHARE;
    END IF;

    IF current_setting('role', true) IN ('authenticated', 'anon') THEN
        IF v_uid IS NULL OR NEW.sender_id IS DISTINCT FROM v_uid THEN
            RAISE EXCEPTION 'Forbidden: sender_id must match authenticated user.' USING ERRCODE = '42501';
        END IF;
        IF NOT public.can_write_hub_channel(NEW.channel_id) THEN
            RAISE EXCEPTION 'Forbidden: channel write access denied or project Hub disabled.' USING ERRCODE = '42501';
        END IF;

        SELECT wm.member_role, wm.public_display_alias, p.role, p.full_name
        INTO v_member_role, v_member_alias, v_profile_role, v_profile_name
        FROM public.profiles AS p
        LEFT JOIN public.work_members AS wm
            ON wm.work_id = NEW.work_id
           AND wm.user_id = p.id
           AND wm.status = 'active'
           AND (wm.expires_at IS NULL OR wm.expires_at > now())
        WHERE p.id = v_uid;

        IF v_profile_role = 'admin' THEN
            NEW.sender_role_snapshot := 'admin';
        ELSIF v_member_role IS NOT NULL THEN
            NEW.sender_role_snapshot := v_member_role;
        ELSE
            RAISE EXCEPTION 'Forbidden: active project membership required.' USING ERRCODE = '42501';
        END IF;

        NEW.sender_display_snapshot := COALESCE(NULLIF(btrim(v_member_alias), ''), NULLIF(btrim(v_profile_name), ''), 'Hub Member');

        IF NOT public.is_super_admin() AND NOT public.is_active_work_manager(NEW.work_id) THEN
            IF NEW.message_kind IN ('system_event', 'milestone_card') THEN
                RAISE EXCEPTION 'Forbidden: system_event and milestone_card messages require leadership privilege.' USING ERRCODE = '42501';
            END IF;
            NEW.is_pinned := false;
        END IF;

        NEW.reply_count := 0;
        NEW.last_reply_at := NULL;
        NEW.reply_participant_ids := '{}';
        NEW.edited_at := NULL;
        NEW.deleted_at := NULL;
        NEW.deleted_by := NULL;
        NEW.dlp_flagged := false;
        NEW.created_at := timezone('utc'::text, now());
        NEW.updated_at := NEW.created_at;

        IF public.sql_dlp_contains_contact_info(NEW.body) THEN
            RAISE EXCEPTION 'Direct client message writes containing unredacted contact info are blocked; route through DLP gateway.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF NEW.parent_message_id IS NOT NULL THEN
        SELECT m.channel_id, m.work_id, m.parent_message_id, m.deleted_at
        INTO v_parent_channel, v_parent_work, v_parent_parent, v_parent_deleted
        FROM public.hub_messages AS m WHERE m.id = NEW.parent_message_id;

        IF NOT FOUND OR v_parent_channel IS DISTINCT FROM NEW.channel_id OR v_parent_work IS DISTINCT FROM NEW.work_id THEN
            RAISE EXCEPTION 'Thread parent must exist in the same channel and project.' USING ERRCODE = '23514';
        END IF;
        IF v_parent_deleted IS NOT NULL THEN
            RAISE EXCEPTION 'Cannot reply to a deleted message.' USING ERRCODE = '23514';
        END IF;
        IF v_parent_parent IS NOT NULL THEN
            RAISE EXCEPTION 'Single-level threading invariant violation: nested replies under thread replies are forbidden.' USING ERRCODE = '23514';
        END IF;
    END IF;

    IF NEW.quoted_message_id IS NOT NULL THEN
        SELECT m.channel_id, m.work_id INTO v_quote_channel, v_quote_work FROM public.hub_messages AS m WHERE m.id = NEW.quoted_message_id;
        IF NOT FOUND OR v_quote_channel IS DISTINCT FROM NEW.channel_id OR v_quote_work IS DISTINCT FROM NEW.work_id THEN
            RAISE EXCEPTION 'Quoted message must belong to the same channel and project.' USING ERRCODE = '23514';
        END IF;
    END IF;

    NEW.body := regexp_replace(COALESCE(NEW.body, ''), E'[\u034F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]', '', 'g');
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.hub_messages_before_insert_guard() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_hub_messages_before_insert ON public.hub_messages;
CREATE TRIGGER trg_hub_messages_before_insert
    BEFORE INSERT ON public.hub_messages
    FOR EACH ROW EXECUTE FUNCTION public.hub_messages_before_insert_guard();

CREATE OR REPLACE FUNCTION public.hub_messages_before_update_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_super_admin BOOLEAN := public.is_super_admin();
    v_is_project_manager BOOLEAN := false;
    v_next_rev INT;
    v_reason TEXT;
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.channel_id IS DISTINCT FROM OLD.channel_id
       OR NEW.work_id IS DISTINCT FROM OLD.work_id
       OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
       OR NEW.sender_display_snapshot IS DISTINCT FROM OLD.sender_display_snapshot
       OR NEW.sender_role_snapshot IS DISTINCT FROM OLD.sender_role_snapshot
       OR NEW.client_nonce IS DISTINCT FROM OLD.client_nonce
       OR NEW.parent_message_id IS DISTINCT FROM OLD.parent_message_id
       OR NEW.quoted_message_id IS DISTINCT FROM OLD.quoted_message_id
       OR NEW.message_kind IS DISTINCT FROM OLD.message_kind
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Immutable message attributes cannot be modified.' USING ERRCODE = '42501';
    END IF;

    IF current_setting('role', true) IN ('authenticated', 'anon') THEN
        IF pg_trigger_depth() <= 1 AND (
            NEW.reply_count IS DISTINCT FROM OLD.reply_count
            OR NEW.last_reply_at IS DISTINCT FROM OLD.last_reply_at
            OR NEW.reply_participant_ids IS DISTINCT FROM OLD.reply_participant_ids
        ) THEN
            RAISE EXCEPTION 'Thread counters are trigger-managed and cannot be mutated directly.' USING ERRCODE = '42501';
        END IF;

        SELECT EXISTS (
            SELECT 1 FROM public.work_members wm
            JOIN public.profiles p ON p.id = wm.user_id
            WHERE wm.work_id = OLD.work_id
              AND wm.user_id = v_uid
              AND wm.member_role = 'manager'
              AND wm.status = 'active'
              AND (wm.expires_at IS NULL OR wm.expires_at > now())
              AND p.status = 'active'
              AND p.role IN ('admin', 'sales_manager')
        ) INTO v_is_project_manager;

        IF NEW.dlp_flagged IS DISTINCT FROM OLD.dlp_flagged THEN
            IF OLD.dlp_flagged AND NOT NEW.dlp_flagged AND NOT v_is_super_admin THEN
                RAISE EXCEPTION 'Only Super Admin may clear dlp_flagged forensic status.' USING ERRCODE = '42501';
            END IF;
            IF NOT (v_is_super_admin OR v_is_project_manager) THEN
                RAISE EXCEPTION 'Only Super Admin or Project Manager may alter dlp_flagged status.' USING ERRCODE = '42501';
            END IF;
        END IF;

        IF NEW.is_pinned IS DISTINCT FROM OLD.is_pinned THEN
            IF NOT (v_is_super_admin OR (v_is_project_manager AND public.can_read_hub_channel(OLD.channel_id))) THEN
                RAISE EXCEPTION 'Only Super Admin or Project Manager may pin messages.' USING ERRCODE = '42501';
            END IF;
        END IF;

        IF NEW.body IS DISTINCT FROM OLD.body THEN
            IF OLD.deleted_at IS NOT NULL THEN
                RAISE EXCEPTION 'Soft-deleted messages cannot be edited.' USING ERRCODE = '42501';
            END IF;
            IF OLD.dlp_flagged AND NOT v_is_super_admin AND NOT v_is_project_manager THEN
                RAISE EXCEPTION 'DLP-flagged messages are forensically locked and cannot be edited.' USING ERRCODE = '42501';
            END IF;
            IF OLD.sender_id IS DISTINCT FROM v_uid AND NOT v_is_super_admin AND NOT v_is_project_manager THEN
                RAISE EXCEPTION 'Only the author or moderation leadership may edit message content.' USING ERRCODE = '42501';
            END IF;
            IF OLD.sender_id = v_uid AND NOT v_is_super_admin AND NOT v_is_project_manager THEN
                IF now() > OLD.created_at + INTERVAL '15 minutes' THEN
                    RAISE EXCEPTION 'Message edit window (15 minutes) has expired.' USING ERRCODE = '42501';
                END IF;
            END IF;
            IF public.sql_dlp_contains_contact_info(NEW.body) THEN
                RAISE EXCEPTION 'Direct client message edits containing unredacted contact info are blocked; route through DLP gateway.' USING ERRCODE = '42501';
            END IF;
            NEW.body := regexp_replace(COALESCE(NEW.body, ''), E'[\u034F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]', '', 'g');
            NEW.edited_at := timezone('utc'::text, now());
        ELSIF NEW.edited_at IS DISTINCT FROM OLD.edited_at THEN
            RAISE EXCEPTION 'edited_at cannot be spoofed without editing message content.' USING ERRCODE = '42501';
        END IF;

        IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
            IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL AND NOT v_is_super_admin THEN
                RAISE EXCEPTION 'Soft-deleted messages cannot be restored by non-admin users.' USING ERRCODE = '42501';
            END IF;
            IF OLD.dlp_flagged AND NOT v_is_super_admin THEN
                RAISE EXCEPTION 'DLP-flagged messages cannot be deleted.' USING ERRCODE = '42501';
            END IF;
            IF OLD.sender_id IS DISTINCT FROM v_uid AND NOT v_is_super_admin AND NOT v_is_project_manager THEN
                RAISE EXCEPTION 'Forbidden soft-delete.' USING ERRCODE = '42501';
            END IF;
            IF OLD.sender_id = v_uid AND NOT v_is_super_admin AND NOT v_is_project_manager THEN
                IF now() > OLD.created_at + INTERVAL '15 minutes' THEN
                    RAISE EXCEPTION 'Author soft-delete window (15 minutes) has expired.' USING ERRCODE = '42501';
                END IF;
            END IF;
            IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
                NEW.deleted_at := timezone('utc'::text, now());
            END IF;
            NEW.deleted_by := CASE WHEN NEW.deleted_at IS NOT NULL THEN COALESCE(v_uid, NEW.deleted_by) ELSE NULL END;
        ELSIF NEW.deleted_by IS DISTINCT FROM OLD.deleted_by THEN
            RAISE EXCEPTION 'deleted_by cannot be mutated directly.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF (NEW.body IS DISTINCT FROM OLD.body) OR (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) THEN
        v_reason := CASE
            WHEN NEW.dlp_flagged AND NOT OLD.dlp_flagged THEN 'dlp_redaction'
            WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
                CASE WHEN v_uid IS DISTINCT FROM OLD.sender_id THEN 'moderator_action' ELSE 'soft_delete' END
            WHEN v_uid IS DISTINCT FROM OLD.sender_id THEN 'moderator_action'
            ELSE 'user_edit'
        END;
        SELECT COALESCE(max(revision_number), 0) + 1 INTO v_next_rev FROM public.hub_message_revisions WHERE message_id = OLD.id;
        INSERT INTO public.hub_message_revisions (message_id, channel_id, work_id, revision_number, previous_body, edited_by, revision_reason)
        VALUES (OLD.id, OLD.channel_id, OLD.work_id, v_next_rev, OLD.body, COALESCE(v_uid, NEW.deleted_by), v_reason);
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.hub_messages_before_update_guard() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_hub_messages_before_update ON public.hub_messages;
CREATE TRIGGER trg_hub_messages_before_update
    BEFORE UPDATE ON public.hub_messages
    FOR EACH ROW EXECUTE FUNCTION public.hub_messages_before_update_guard();

CREATE OR REPLACE FUNCTION public.hub_messages_sync_thread_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_reply_count INT;
    v_last_reply TIMESTAMPTZ;
    v_participants UUID[];
BEGIN
    IF TG_OP = 'INSERT' AND NEW.deleted_at IS NULL THEN
        UPDATE public.hub_channels
        SET last_message_at = GREATEST(COALESCE(last_message_at, NEW.created_at), NEW.created_at)
        WHERE id = NEW.channel_id;
    END IF;

    IF NEW.parent_message_id IS NOT NULL THEN
        PERFORM 1 FROM public.hub_messages WHERE id = NEW.parent_message_id FOR UPDATE;
        SELECT count(*) FILTER (WHERE r.deleted_at IS NULL)::INT, max(r.created_at) FILTER (WHERE r.deleted_at IS NULL)
        INTO v_reply_count, v_last_reply
        FROM public.hub_messages AS r
        WHERE r.parent_message_id = NEW.parent_message_id;

        SELECT COALESCE(array_agg(p.sender_id ORDER BY p.latest_at DESC), '{}'::UUID[]) INTO v_participants
        FROM (
            SELECT r.sender_id, max(r.created_at) AS latest_at
            FROM public.hub_messages AS r
            WHERE r.parent_message_id = NEW.parent_message_id AND r.deleted_at IS NULL AND r.sender_id IS NOT NULL
            GROUP BY r.sender_id
            ORDER BY max(r.created_at) DESC
            LIMIT 5
        ) AS p;

        UPDATE public.hub_messages
        SET reply_count = v_reply_count, last_reply_at = v_last_reply, reply_participant_ids = v_participants
        WHERE id = NEW.parent_message_id;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.hub_messages_sync_thread_stats() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_hub_messages_sync_thread_stats ON public.hub_messages;
CREATE TRIGGER trg_hub_messages_sync_thread_stats
    AFTER INSERT OR UPDATE OF deleted_at ON public.hub_messages
    FOR EACH ROW EXECUTE FUNCTION public.hub_messages_sync_thread_stats();

CREATE TABLE IF NOT EXISTS public.hub_message_reactions (
    message_id UUID NOT NULL,
    channel_id UUID NOT NULL,
    work_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL CHECK (emoji IN ('👍', '✅', '❤️', '🔥', '👀', '🙌')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    PRIMARY KEY (message_id, user_id, emoji),
    CONSTRAINT fk_hub_message_reactions_msg FOREIGN KEY (message_id, channel_id, work_id) REFERENCES public.hub_messages(id, channel_id, work_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_hub_message_reactions_agg ON public.hub_message_reactions (message_id, emoji, created_at);

CREATE TABLE IF NOT EXISTS public.hub_voice_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id UUID NOT NULL UNIQUE,
    channel_id UUID NOT NULL,
    work_id UUID NOT NULL,
    uploader_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    storage_bucket TEXT NOT NULL DEFAULT 'hub-media' CHECK (storage_bucket = 'hub-media'),
    storage_path TEXT NOT NULL UNIQUE CHECK (
        storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$'
    ),
    mime_type TEXT NOT NULL CHECK (
        mime_type IN ('audio/mp4', 'audio/mp4;codecs=mp4a.40.2', 'audio/webm', 'audio/webm;codecs=opus', 'audio/ogg', 'audio/ogg;codecs=opus')
    ),
    byte_size INT NOT NULL CHECK (byte_size > 0 AND byte_size <= 2621440),
    duration_ms INT NOT NULL CHECK (duration_ms > 0 AND duration_ms <= 125000),
    waveform_peaks SMALLINT[] NOT NULL CHECK (public.are_valid_waveform_peaks(waveform_peaks)),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT fk_hub_voice_notes_msg FOREIGN KEY (message_id, channel_id, work_id) REFERENCES public.hub_messages(id, channel_id, work_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_hub_voice_notes_channel_created ON public.hub_voice_notes (channel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hub_voice_notes_work ON public.hub_voice_notes (work_id);

CREATE TABLE IF NOT EXISTS public.hub_drive_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id UUID,
    channel_id UUID,
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    task_id UUID,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    drive_file_id TEXT NOT NULL CHECK (drive_file_id ~ '^[A-Za-z0-9_-]{10,128}$'),
    resource_type TEXT NOT NULL CHECK (resource_type IN ('file', 'document', 'spreadsheet', 'presentation', 'folder')),
    raw_url TEXT NOT NULL CHECK (raw_url ~* '^https://(drive|docs)\.google\.com/'),
    canonical_url TEXT NOT NULL CHECK (canonical_url ~* '^https://(drive|docs)\.google\.com/'),
    preview_embed_url TEXT NOT NULL CHECK (preview_embed_url ~* '^https://(drive|docs)\.google\.com/'),
    resource_key TEXT CHECK (resource_key IS NULL OR resource_key ~ '^[A-Za-z0-9_-]{1,128}$'),
    title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 240),
    is_restricted_hint BOOLEAN NOT NULL DEFAULT false,
    is_pinned_asset BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT fk_hub_drive_links_msg FOREIGN KEY (message_id, channel_id, work_id) REFERENCES public.hub_messages(id, channel_id, work_id) ON DELETE CASCADE,
    CONSTRAINT fk_hub_drive_links_task FOREIGN KEY (task_id, work_id) REFERENCES public.work_tasks(id, work_id) ON DELETE SET NULL,
    CONSTRAINT chk_hub_drive_links_msg_pair CHECK ((message_id IS NULL AND channel_id IS NULL) OR (message_id IS NOT NULL AND channel_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_hub_drive_links_work_pinned ON public.hub_drive_links (work_id, is_pinned_asset, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hub_drive_links_channel ON public.hub_drive_links (channel_id, created_at DESC) WHERE channel_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hub_drive_links_task ON public.hub_drive_links (task_id) WHERE task_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.guard_hub_drive_links_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_msg_created_at TIMESTAMPTZ;
    v_msg_deleted_at TIMESTAMPTZ;
    v_msg_dlp BOOLEAN;
    v_target_work_id UUID;
    v_target_message_id UUID;
BEGIN
    IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT public.is_super_admin() THEN
        IF TG_OP = 'UPDATE' THEN
            IF NEW.work_id IS DISTINCT FROM OLD.work_id
               OR NEW.channel_id IS DISTINCT FROM OLD.channel_id
               OR NEW.message_id IS DISTINCT FROM OLD.message_id
               OR NEW.task_id IS DISTINCT FROM OLD.task_id
               OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
                RAISE EXCEPTION 'Drive link association keys and creator are immutable.' USING ERRCODE = '42501';
            END IF;
        END IF;

        v_target_work_id := OLD.work_id;
        v_target_message_id := OLD.message_id;

        IF v_target_message_id IS NOT NULL THEN
            SELECT m.created_at, m.deleted_at, m.dlp_flagged
            INTO v_msg_created_at, v_msg_deleted_at, v_msg_dlp
            FROM public.hub_messages AS m
            WHERE m.id = v_target_message_id;

            IF v_msg_deleted_at IS NOT NULL OR COALESCE(v_msg_dlp, false) THEN
                RAISE EXCEPTION 'Drive links on deleted or DLP-locked messages cannot be modified or deleted.' USING ERRCODE = '42501';
            END IF;
            IF NOT public.is_active_work_manager(v_target_work_id)
               AND v_msg_created_at IS NOT NULL
               AND now() > v_msg_created_at + INTERVAL '15 minutes' THEN
                RAISE EXCEPTION 'Drive link edit window (15 minutes) has expired.' USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_hub_drive_links_immutable() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_guard_hub_drive_links_immutable ON public.hub_drive_links;
CREATE TRIGGER trg_guard_hub_drive_links_immutable
    BEFORE UPDATE OR DELETE ON public.hub_drive_links
    FOR EACH ROW EXECUTE FUNCTION public.guard_hub_drive_links_immutable();

CREATE OR REPLACE FUNCTION public.get_hub_channel_feed(
    p_channel_id UUID,
    p_before_created_at TIMESTAMPTZ DEFAULT NULL,
    p_before_id UUID DEFAULT NULL,
    p_limit INT DEFAULT 50
)
RETURNS TABLE (
    id UUID, channel_id UUID, work_id UUID, sender_id UUID,
    sender_display_snapshot TEXT, sender_role_snapshot TEXT, message_kind TEXT, body TEXT,
    quoted_message_id UUID, client_nonce UUID, reply_count INT, last_reply_at TIMESTAMPTZ,
    reply_participant_ids UUID[], is_pinned BOOLEAN, dlp_flagged BOOLEAN, edited_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ, reactions JSONB, voice_note JSONB, drive_links JSONB
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
    SELECT
        m.id, m.channel_id, m.work_id, m.sender_id,
        m.sender_display_snapshot, m.sender_role_snapshot, m.message_kind, m.body,
        m.quoted_message_id, m.client_nonce, m.reply_count, m.last_reply_at,
        m.reply_participant_ids, m.is_pinned, m.dlp_flagged, m.edited_at, m.created_at,
        COALESCE(rx.reactions, '[]'::jsonb) AS reactions,
        vn.voice_note,
        COALESCE(dl.drive_links, '[]'::jsonb) AS drive_links
    FROM public.hub_messages AS m
    LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('emoji', r_agg.emoji, 'count', r_agg.cnt, 'reacted_by_me', r_agg.reacted_by_me, 'user_ids', r_agg.user_ids) ORDER BY r_agg.first_at ASC) AS reactions
        FROM (
            SELECT r.emoji, count(*)::INT AS cnt, bool_or(r.user_id = (SELECT auth.uid())) AS reacted_by_me, array_agg(r.user_id ORDER BY r.created_at ASC) AS user_ids, min(r.created_at) AS first_at
            FROM public.hub_message_reactions AS r WHERE r.message_id = m.id GROUP BY r.emoji
        ) AS r_agg
    ) AS rx ON true
    LEFT JOIN LATERAL (
        SELECT jsonb_build_object('id', v.id, 'storage_path', v.storage_path, 'mime_type', v.mime_type, 'byte_size', v.byte_size, 'duration_ms', v.duration_ms, 'waveform_peaks', v.waveform_peaks) AS voice_note
        FROM public.hub_voice_notes AS v WHERE v.message_id = m.id LIMIT 1
    ) AS vn ON true
    LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('id', d.id, 'drive_file_id', d.drive_file_id, 'resource_type', d.resource_type, 'canonical_url', d.canonical_url, 'preview_embed_url', d.preview_embed_url, 'title', d.title, 'is_restricted_hint', d.is_restricted_hint) ORDER BY d.created_at ASC) AS drive_links
        FROM public.hub_drive_links AS d WHERE d.message_id = m.id
    ) AS dl ON true
    WHERE m.channel_id = p_channel_id AND m.parent_message_id IS NULL AND m.deleted_at IS NULL
      AND (p_before_created_at IS NULL OR (m.created_at, m.id) < (p_before_created_at, COALESCE(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
$$;

REVOKE ALL ON FUNCTION public.get_hub_channel_feed(UUID, TIMESTAMPTZ, UUID, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_hub_channel_feed(UUID, TIMESTAMPTZ, UUID, INT) TO authenticated;

COMMIT;
