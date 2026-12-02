/**
 * Marca Ubi Enterprise Agency CRM & Client Hub Platform
 * Migration: 20261202000004_client_hub_dlp_escalations_quota_audit.sql
 * Sprint: 1 (Security Audit Ledger, Brand-Copy DLP Whitelist, DLP Incidents, Escalations & Quota Lock)
 * Description:
 *   1. Creates append-only public.hub_audit_logs, public.hub_dlp_whitelist, and public.hub_dlp_incidents
 *      with trigger-enforced forensic field locks during manager review.
 *   2. Creates public.hub_escalations (ESC-1001+) with enforce_escalation_governance() forcing
 *      manager_complaint and billing_dispute to super_admin_only and locking immutable fields.
 *   3. Creates public.hub_storage_usage and pg_advisory_xact_lock quota reservation/commit/sweep RPCs
 *      enforcing the 650 MiB warning and 800 MiB hard cap plus hub_keepalive_ping().
 */

BEGIN;

-- 1. Operational & Security Audit Ledger
CREATE TABLE IF NOT EXISTS public.hub_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID REFERENCES public.client_works(id) ON DELETE SET NULL,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL CHECK (event_type IN (
        'hub_enabled', 'hub_disabled', 'client_seat_provisioned',
        'member_enrolled', 'member_updated', 'member_revoked',
        'channel_created', 'channel_reclassified', 'channel_archived',
        'super_admin_private_read', 'pm_dm_intervened', 'dlp_incident_detected',
        'escalation_created', 'escalation_updated', 'escalation_resolved',
        'deliverable_approved', 'revision_requested',
        'storage_quota_warning_650mb', 'storage_quota_blocked_800mb', 'kill_switch_triggered'
    )),
    target_type TEXT CHECK (target_type IN ('project', 'channel', 'member', 'message', 'escalation', 'storage', 'task')),
    target_id UUID,
    confidential_scope TEXT NOT NULL DEFAULT 'standard' CHECK (confidential_scope IN ('standard', 'super_admin_only')),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_hub_audit_logs_work_created ON public.hub_audit_logs (work_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hub_audit_logs_event_created ON public.hub_audit_logs (event_type, created_at DESC);
REVOKE UPDATE, DELETE ON public.hub_audit_logs FROM PUBLIC, anon, authenticated;

-- 2. Brand-Copy DLP Whitelist (exempts curated emails/handles e.g. support@clientbrand.com)
CREATE TABLE IF NOT EXISTS public.hub_dlp_whitelist (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    pattern_type TEXT NOT NULL CHECK (pattern_type IN ('email_address', 'phone_number', 'domain')),
    pattern_value TEXT NOT NULL CHECK (length(btrim(pattern_value)) BETWEEN 3 AND 160),
    reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 300),
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_hub_dlp_whitelist_work_val UNIQUE (work_id, pattern_value)
);

CREATE INDEX IF NOT EXISTS idx_hub_dlp_whitelist_work ON public.hub_dlp_whitelist (work_id);

-- 3. DLP Forensic Incidents
CREATE TABLE IF NOT EXISTS public.hub_dlp_incidents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    channel_id UUID NOT NULL,
    message_id UUID,
    offender_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    detection_layer TEXT NOT NULL CHECK (detection_layer IN ('server_action', 'postgres_trigger', 'filename_upload')),
    incident_type TEXT NOT NULL CHECK (
        incident_type IN ('phone_number', 'email_address', 'whatsapp_link', 'telegram_link', 'external_booking_link', 'obfuscated_contact')
    ),
    action_taken TEXT NOT NULL CHECK (action_taken IN ('redacted', 'flagged_only', 'blocked')),
    raw_excerpt TEXT NOT NULL CHECK (octet_length(raw_excerpt) <= 4000),
    matched_pattern TEXT CHECK (matched_pattern IS NULL OR length(matched_pattern) <= 120),
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    review_notes TEXT CHECK (review_notes IS NULL OR length(review_notes) <= 1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT fk_hub_dlp_incidents_channel_work FOREIGN KEY (channel_id, work_id) REFERENCES public.hub_channels(id, work_id) ON DELETE CASCADE,
    CONSTRAINT fk_hub_dlp_incidents_msg FOREIGN KEY (message_id, channel_id, work_id) REFERENCES public.hub_messages(id, channel_id, work_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_hub_dlp_incidents_work_created ON public.hub_dlp_incidents (work_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hub_dlp_incidents_unreviewed ON public.hub_dlp_incidents (work_id, created_at DESC) WHERE reviewed_at IS NULL;
REVOKE DELETE ON public.hub_dlp_incidents FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_dlp_incident_review_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
    IF current_setting('role', true) IN ('authenticated', 'anon') THEN
        IF NEW.id IS DISTINCT FROM OLD.id
           OR NEW.work_id IS DISTINCT FROM OLD.work_id
           OR NEW.channel_id IS DISTINCT FROM OLD.channel_id
           OR NEW.message_id IS DISTINCT FROM OLD.message_id
           OR NEW.offender_id IS DISTINCT FROM OLD.offender_id
           OR NEW.detection_layer IS DISTINCT FROM OLD.detection_layer
           OR NEW.incident_type IS DISTINCT FROM OLD.incident_type
           OR NEW.action_taken IS DISTINCT FROM OLD.action_taken
           OR NEW.raw_excerpt IS DISTINCT FROM OLD.raw_excerpt
           OR NEW.matched_pattern IS DISTINCT FROM OLD.matched_pattern
           OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
            RAISE EXCEPTION 'Forensic DLP incident evidence fields are immutable.' USING ERRCODE = '42501';
        END IF;

        NEW.reviewed_by := auth.uid();
        NEW.reviewed_at := timezone('utc'::text, now());
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_dlp_incident_review_update() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_guard_dlp_incident_review_update ON public.hub_dlp_incidents;
CREATE TRIGGER trg_guard_dlp_incident_review_update
    BEFORE UPDATE ON public.hub_dlp_incidents
    FOR EACH ROW EXECUTE FUNCTION public.guard_dlp_incident_review_update();

-- 4. Escalation SLA Desk (ESC-1001+)
CREATE SEQUENCE IF NOT EXISTS public.escalation_code_seq AS BIGINT START WITH 1001 INCREMENT BY 1 NO CYCLE;

CREATE TABLE IF NOT EXISTS public.hub_escalations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escalation_code TEXT NOT NULL UNIQUE DEFAULT ('ESC-' || nextval('public.escalation_code_seq')::text),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    channel_id UUID,
    message_id UUID,
    raised_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    category TEXT NOT NULL CHECK (category IN ('delivery_delay', 'quality_concern', 'access_issue', 'billing_dispute', 'manager_complaint', 'other')),
    severity TEXT NOT NULL DEFAULT 'high' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    target_scope TEXT NOT NULL DEFAULT 'manager_and_admin' CHECK (target_scope IN ('manager_and_admin', 'super_admin_only')),
    status TEXT NOT NULL DEFAULT 'submitted' CHECK (
        status IN ('submitted', 'acknowledged', 'in_remediation', 'pending_verification', 'reopened', 'super_admin_locked', 'resolved')
    ),
    subject TEXT NOT NULL CHECK (length(btrim(subject)) BETWEEN 3 AND 200),
    description TEXT NOT NULL CHECK (length(btrim(description)) BETWEEN 10 AND 8000),
    assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    sla_due_at TIMESTAMPTZ NOT NULL DEFAULT (timezone('utc'::text, now()) + INTERVAL '4 hours'),
    acknowledged_at TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ,
    resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    resolution_summary TEXT CHECK (resolution_summary IS NULL OR length(btrim(resolution_summary)) <= 4000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT fk_hub_escalations_channel_work FOREIGN KEY (channel_id, work_id) REFERENCES public.hub_channels(id, work_id) ON DELETE SET NULL,
    CONSTRAINT fk_hub_escalations_msg FOREIGN KEY (message_id, channel_id, work_id) REFERENCES public.hub_messages(id, channel_id, work_id) ON DELETE SET NULL,
    CONSTRAINT chk_hub_escalations_msg_requires_channel CHECK (message_id IS NULL OR channel_id IS NOT NULL),
    CONSTRAINT chk_hub_escalations_confidential_scope CHECK (category NOT IN ('manager_complaint', 'billing_dispute') OR target_scope = 'super_admin_only')
);

CREATE INDEX IF NOT EXISTS idx_hub_escalations_work_scope_sla ON public.hub_escalations (work_id, target_scope, status, sla_due_at ASC);
CREATE INDEX IF NOT EXISTS idx_hub_escalations_raised_by ON public.hub_escalations (raised_by, created_at DESC) WHERE raised_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hub_escalations_open_sla ON public.hub_escalations (sla_due_at ASC) WHERE status <> 'resolved';

DROP TRIGGER IF EXISTS trg_hub_escalations_updated_at ON public.hub_escalations;
CREATE TRIGGER trg_hub_escalations_updated_at
    BEFORE UPDATE ON public.hub_escalations
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

REVOKE DELETE ON public.hub_escalations FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_escalation_governance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_super_admin BOOLEAN := public.is_super_admin();
    v_is_auth_caller BOOLEAN := current_setting('role', true) IN ('authenticated', 'anon');
BEGIN
    IF NEW.category IN ('manager_complaint', 'billing_dispute') THEN
        NEW.target_scope := 'super_admin_only';
        IF TG_OP = 'INSERT' THEN
            NEW.status := 'super_admin_locked';
            NEW.assigned_to := NULL;
        END IF;
    ELSIF TG_OP = 'INSERT' AND v_is_auth_caller AND NOT v_is_super_admin THEN
        NEW.status := 'submitted';
        NEW.assigned_to := NULL;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF v_is_auth_caller THEN
            NEW.raised_by := v_uid;
            IF NOT v_is_super_admin THEN
                NEW.escalation_code := 'ESC-' || lpad(nextval('public.escalation_code_seq')::text, 4, '0');
                NEW.created_at := timezone('utc'::text, now());
                NEW.sla_due_at := timezone('utc'::text, now()) + INTERVAL '4 hours';
                NEW.acknowledged_at := NULL;
                NEW.resolved_at := NULL;
                NEW.resolved_by := NULL;
                NEW.resolution_summary := NULL;
            END IF;
        END IF;
    ELSE
        IF v_is_auth_caller THEN
            IF NEW.id IS DISTINCT FROM OLD.id
               OR NEW.escalation_code IS DISTINCT FROM OLD.escalation_code
               OR NEW.work_id IS DISTINCT FROM OLD.work_id
               OR NEW.raised_by IS DISTINCT FROM OLD.raised_by
               OR NEW.category IS DISTINCT FROM OLD.category
               OR NEW.severity IS DISTINCT FROM OLD.severity
               OR NEW.channel_id IS DISTINCT FROM OLD.channel_id
               OR NEW.message_id IS DISTINCT FROM OLD.message_id
               OR NEW.subject IS DISTINCT FROM OLD.subject
               OR NEW.description IS DISTINCT FROM OLD.description
               OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
                RAISE EXCEPTION 'Immutable escalation fields cannot be altered.' USING ERRCODE = '42501';
            END IF;
        END IF;

        IF OLD.target_scope = 'super_admin_only' AND NEW.target_scope IS DISTINCT FROM 'super_admin_only' THEN
            RAISE EXCEPTION 'Confidential super_admin_only escalation scope cannot be downgraded.' USING ERRCODE = '42501';
        END IF;

        IF v_is_auth_caller AND NOT v_is_super_admin THEN
            IF NEW.target_scope = 'super_admin_only' AND OLD.raised_by IS DISTINCT FROM v_uid THEN
                RAISE EXCEPTION 'Only Super Admin may modify super_admin_only escalations.' USING ERRCODE = '42501';
            END IF;

            IF OLD.raised_by = v_uid THEN
                IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
                   OR NEW.sla_due_at IS DISTINCT FROM OLD.sla_due_at
                   OR NEW.resolution_summary IS DISTINCT FROM OLD.resolution_summary
                   OR NEW.acknowledged_at IS DISTINCT FROM OLD.acknowledged_at THEN
                    RAISE EXCEPTION 'Escalation raiser cannot alter assignment, SLA deadlines, or remediation metadata.' USING ERRCODE = '42501';
                END IF;
                IF OLD.status <> 'pending_verification' OR NEW.status NOT IN ('resolved', 'reopened') THEN
                    RAISE EXCEPTION 'Clients may only verify or reopen escalations in pending_verification.' USING ERRCODE = '42501';
                END IF;
            ELSE
                IF NEW.sla_due_at IS DISTINCT FROM OLD.sla_due_at THEN
                    RAISE EXCEPTION 'Managers cannot alter SLA deadlines.' USING ERRCODE = '42501';
                END IF;
                IF OLD.status = 'resolved' THEN
                    RAISE EXCEPTION 'Resolved escalations cannot be reopened or altered by managers.' USING ERRCODE = '42501';
                END IF;
                IF NEW.status NOT IN ('acknowledged', 'in_remediation', 'pending_verification') THEN
                    RAISE EXCEPTION 'Managers may only transition escalations to acknowledged, in_remediation, or pending_verification.' USING ERRCODE = '42501';
                END IF;
                IF NEW.assigned_to IS NOT NULL AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
                    IF NOT EXISTS (
                        SELECT 1 FROM public.work_members AS wm
                        JOIN public.profiles AS p ON p.id = wm.user_id
                        WHERE wm.work_id = OLD.work_id
                          AND wm.user_id = NEW.assigned_to
                          AND wm.status = 'active'
                          AND (wm.expires_at IS NULL OR wm.expires_at > now())
                          AND wm.member_role IN ('manager', 'employee')
                          AND p.status = 'active'
                          AND p.role IN ('admin', 'sales_manager', 'employee')
                    ) THEN
                        RAISE EXCEPTION 'Escalation assignee must be an active internal staff member on this project.' USING ERRCODE = '23514';
                    END IF;
                END IF;
                IF NEW.acknowledged_at IS DISTINCT FROM OLD.acknowledged_at
                   OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at
                   OR NEW.resolved_by IS DISTINCT FROM OLD.resolved_by THEN
                    RAISE EXCEPTION 'Escalation acknowledgment and resolution timestamps are server-stamped.' USING ERRCODE = '42501';
                END IF;
            END IF;
        END IF;

        IF NEW.status = 'acknowledged' AND OLD.status IS DISTINCT FROM 'acknowledged' THEN
            NEW.acknowledged_at := timezone('utc'::text, now());
        ELSIF NEW.status = 'resolved' AND OLD.status IS DISTINCT FROM 'resolved' THEN
            NEW.resolved_at := timezone('utc'::text, now());
            NEW.resolved_by := COALESCE(v_uid, NEW.resolved_by);
        ELSIF NEW.status = 'reopened' THEN
            NEW.resolved_at := NULL;
            NEW.resolved_by := NULL;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_escalation_governance() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_enforce_escalation_governance ON public.hub_escalations;
CREATE TRIGGER trg_enforce_escalation_governance
    BEFORE INSERT OR UPDATE ON public.hub_escalations
    FOR EACH ROW EXECUTE FUNCTION public.enforce_escalation_governance();

-- 5. Free-Tier Storage Quota Ledger (650 MiB Alert / 800 MiB Hard Cap) & Keepalive RPC
CREATE TABLE IF NOT EXISTS public.hub_storage_usage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    channel_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    storage_path TEXT NOT NULL UNIQUE CHECK (
        storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$'
    ),
    byte_size BIGINT NOT NULL CHECK (byte_size > 0 AND byte_size <= 2621440),
    status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'committed', 'expired', 'deleted')),
    reserved_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (timezone('utc'::text, now()) + INTERVAL '10 minutes'),
    committed_at TIMESTAMPTZ,
    released_at TIMESTAMPTZ,
    CONSTRAINT fk_hub_storage_usage_channel_work FOREIGN KEY (channel_id, work_id) REFERENCES public.hub_channels(id, work_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_hub_storage_usage_active_bytes ON public.hub_storage_usage (status, byte_size) WHERE status IN ('reserved', 'committed');
CREATE INDEX IF NOT EXISTS idx_hub_storage_usage_stale_reserved ON public.hub_storage_usage (expires_at) WHERE status = 'reserved';
CREATE INDEX IF NOT EXISTS idx_hub_storage_usage_user_reserved ON public.hub_storage_usage (user_id, status) WHERE status = 'reserved';

CREATE OR REPLACE FUNCTION public.sweep_stale_hub_media_reservations()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_expired_count INT := 0;
    v_used_bytes BIGINT := 0;
BEGIN
    UPDATE public.hub_storage_usage
    SET status = 'expired', released_at = timezone('utc'::text, now())
    WHERE status = 'reserved' AND expires_at <= timezone('utc'::text, now());
    GET DIAGNOSTICS v_expired_count = ROW_COUNT;

    SELECT COALESCE(sum(byte_size), 0)::BIGINT INTO v_used_bytes
    FROM public.hub_storage_usage WHERE status IN ('reserved', 'committed');

    RETURN jsonb_build_object(
        'expired_swept', v_expired_count,
        'active_bytes', v_used_bytes,
        'warn_650mb_reached', (v_used_bytes >= 681574400),
        'cap_800mb_reached', (v_used_bytes >= 838860800)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.sweep_stale_hub_media_reservations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_stale_hub_media_reservations() TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_hub_media_slot(
    p_work_id UUID, p_channel_id UUID, p_storage_path TEXT, p_byte_size BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    c_warn_bytes CONSTANT BIGINT := 681574400; -- 650 MiB
    c_cap_bytes  CONSTANT BIGINT := 838860800; -- 800 MiB
    c_max_file   CONSTANT BIGINT := 2621440;   -- 2.5 MiB
    v_channel_work_id UUID;
    v_used_bytes BIGINT;
    v_projected_bytes BIGINT;
    v_user_pending_slots INT;
    v_reservation_id UUID;
    v_warning_logged_recently BOOLEAN;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501'; END IF;
    IF p_byte_size IS NULL OR p_byte_size <= 0 OR p_byte_size > c_max_file THEN
        RAISE EXCEPTION 'Voice note byte_size must be between 1 and 2621440 bytes (2.5 MB).' USING ERRCODE = '22023';
    END IF;

    SELECT ch.work_id INTO v_channel_work_id FROM public.hub_channels AS ch WHERE ch.id = p_channel_id;
    IF v_channel_work_id IS DISTINCT FROM p_work_id THEN RAISE EXCEPTION 'Storage reservation project/channel mismatch.' USING ERRCODE = '23514'; END IF;
    IF NOT public.can_write_hub_channel(p_channel_id) THEN RAISE EXCEPTION 'Forbidden: channel write access denied.' USING ERRCODE = '42501'; END IF;

    IF p_storage_path IS NULL OR p_storage_path !~ ('^' || p_work_id::text || '/' || p_channel_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$') THEN
        RAISE EXCEPTION 'Invalid storage path namespace for project/channel.' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('marca_hub_media_quota_lock', 0));

    UPDATE public.hub_storage_usage SET status = 'expired', released_at = timezone('utc'::text, now())
    WHERE status = 'reserved' AND expires_at <= timezone('utc'::text, now());

    SELECT count(*)::INT INTO v_user_pending_slots FROM public.hub_storage_usage WHERE user_id = v_uid AND status = 'reserved';
    IF v_user_pending_slots >= 5 THEN
        RETURN jsonb_build_object('allowed', false, 'http_status', 429, 'code', 'TOO_MANY_PENDING_UPLOADS', 'cap_bytes', c_cap_bytes);
    END IF;

    SELECT COALESCE(sum(byte_size), 0)::BIGINT INTO v_used_bytes FROM public.hub_storage_usage WHERE status IN ('reserved', 'committed');
    v_projected_bytes := v_used_bytes + p_byte_size;

    IF v_projected_bytes > c_cap_bytes THEN
        INSERT INTO public.hub_audit_logs (work_id, actor_id, event_type, target_type, confidential_scope, metadata)
        VALUES (p_work_id, v_uid, 'storage_quota_blocked_800mb', 'storage', 'super_admin_only', jsonb_build_object('used_bytes', v_used_bytes, 'requested_bytes', p_byte_size, 'hard_cap_bytes', c_cap_bytes));
        RETURN jsonb_build_object('allowed', false, 'http_status', 413, 'code', 'HUB_MEDIA_QUOTA_EXCEEDED', 'used_bytes', v_used_bytes, 'requested_bytes', p_byte_size, 'warn_threshold_bytes', c_warn_bytes, 'cap_bytes', c_cap_bytes);
    END IF;

    INSERT INTO public.hub_storage_usage (work_id, channel_id, user_id, storage_path, byte_size, status)
    VALUES (p_work_id, p_channel_id, v_uid, p_storage_path, p_byte_size, 'reserved') RETURNING id INTO v_reservation_id;

    IF v_projected_bytes >= c_warn_bytes THEN
        SELECT EXISTS (
            SELECT 1 FROM public.hub_audit_logs WHERE event_type = 'storage_quota_warning_650mb' AND created_at >= timezone('utc'::text, now()) - INTERVAL '6 hours'
        ) INTO v_warning_logged_recently;
        IF NOT v_warning_logged_recently THEN
            INSERT INTO public.hub_audit_logs (work_id, actor_id, event_type, target_type, confidential_scope, metadata)
            VALUES (p_work_id, v_uid, 'storage_quota_warning_650mb', 'storage', 'super_admin_only', jsonb_build_object('projected_bytes', v_projected_bytes, 'warn_threshold_bytes', c_warn_bytes, 'cap_bytes', c_cap_bytes));
        END IF;
    END IF;

    RETURN jsonb_build_object('allowed', true, 'http_status', 200, 'reservation_id', v_reservation_id, 'storage_path', p_storage_path, 'used_bytes_after', v_projected_bytes, 'warn_threshold_reached', (v_projected_bytes >= c_warn_bytes), 'warn_threshold_bytes', c_warn_bytes, 'cap_bytes', c_cap_bytes);
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_hub_media_slot(UUID, UUID, TEXT, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_hub_media_slot(UUID, UUID, TEXT, BIGINT) TO authenticated;

CREATE OR REPLACE FUNCTION public.commit_hub_media_slot_on_voice_note()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_reserved_bytes BIGINT;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('marca_hub_media_quota_lock', 0));

    SELECT byte_size
    INTO v_reserved_bytes
    FROM public.hub_storage_usage
    WHERE storage_path = NEW.storage_path
      AND work_id = NEW.work_id
      AND channel_id = NEW.channel_id
      AND user_id = NEW.uploader_id
      AND status = 'reserved'
      AND expires_at > timezone('utc'::text, now())
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Missing or expired media quota reservation for storage_path=%', NEW.storage_path USING ERRCODE = '23514';
    END IF;

    IF NEW.byte_size > v_reserved_bytes THEN
        RAISE EXCEPTION 'Uploaded voice note byte_size (%) exceeds reserved quota slot (%).', NEW.byte_size, v_reserved_bytes USING ERRCODE = '23514';
    END IF;

    UPDATE public.hub_storage_usage
    SET status = 'committed', committed_at = timezone('utc'::text, now()), byte_size = NEW.byte_size
    WHERE storage_path = NEW.storage_path AND work_id = NEW.work_id AND channel_id = NEW.channel_id;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.commit_hub_media_slot_on_voice_note() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_commit_hub_media_slot ON public.hub_voice_notes;
CREATE TRIGGER trg_commit_hub_media_slot
    AFTER INSERT ON public.hub_voice_notes
    FOR EACH ROW EXECUTE FUNCTION public.commit_hub_media_slot_on_voice_note();

CREATE OR REPLACE FUNCTION public.release_hub_media_slot(p_storage_path TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
DECLARE v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501'; END IF;
    UPDATE public.hub_storage_usage
    SET status = 'deleted', released_at = timezone('utc'::text, now())
    WHERE storage_path = p_storage_path AND status = 'reserved' AND (user_id = v_uid OR public.is_super_admin());
    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.release_hub_media_slot(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_hub_media_slot(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.hub_keepalive_ping()
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT timezone('utc'::text, now());
$$;

REVOKE ALL ON FUNCTION public.hub_keepalive_ping() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_keepalive_ping() TO service_role;

COMMIT;
