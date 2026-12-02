/**
 * @file 20261201000001_inquiries_works_production_engine.sql
 * @description Production rebuild of Inquiries (/admin/ingestion) and Client Works (/admin/works)
 *              database schemas, triggers, RPCs, audit logs, SLA timers, duplicate matching,
 *              and synthetic benchmark cleanup.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

BEGIN;

-- =============================================================================
-- 1. CLIENT WORKS: PREVENT SYNTHETIC BENCHMARK SPAWNING & CLEAN UP POLLUTION
-- =============================================================================

CREATE OR REPLACE FUNCTION public.auto_spawn_client_work_on_conversion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    target_bucket TEXT;
    default_scope TEXT;
    initial_milestones JSONB;
BEGIN
    -- Synthetic benchmark/seed leads must never pollute active delivery projects.
    IF COALESCE(NEW.brief_payload->>'synthetic_benchmark', 'false') = 'true'
       OR COALESCE(NEW.brief_payload->>'simulated', 'false') = 'true' THEN
        RETURN NEW;
    END IF;

    SELECT bucket INTO target_bucket
    FROM public.funnel_statuses
    WHERE id = NEW.status_id;

    IF target_bucket = 'converted' OR NEW.converted_at IS NOT NULL THEN
        default_scope := COALESCE(NULLIF(TRIM(NEW.service_category), ''), 'Digital Infrastructure & Brand Elevation');

        initial_milestones := jsonb_build_array(
            jsonb_build_object(
                'id', 'm1',
                'title', 'Executive Kickoff & Requirements Alignment',
                'status', 'completed',
                'completed_at', timezone('utc'::text, now())
            ),
            jsonb_build_object(
                'id', 'm2',
                'title', 'Brand Architecture & Design Systems Sprint',
                'status', 'pending',
                'completed_at', null
            ),
            jsonb_build_object(
                'id', 'm3',
                'title', 'Full-Stack Engineering & API Integration',
                'status', 'pending',
                'completed_at', null
            ),
            jsonb_build_object(
                'id', 'm4',
                'title', 'UAT, Performance Auditing & Security Review',
                'status', 'pending',
                'completed_at', null
            ),
            jsonb_build_object(
                'id', 'm5',
                'title', 'Production Handover & SLA Sign-off',
                'status', 'pending',
                'completed_at', null
            )
        );

        INSERT INTO public.client_works (
            lead_id,
            client_name,
            company,
            service_scope,
            contract_value,
            delivery_stage,
            health_status,
            account_lead_id,
            creative_lead_id,
            tech_lead_id,
            milestones,
            kickoff_date,
            target_delivery_date
        ) VALUES (
            NEW.id,
            NEW.name,
            NEW.company,
            default_scope,
            COALESCE(NEW.expected_value, 0.00),
            'kickoff',
            'on_track',
            NEW.assigned_to,
            NULL,
            NULL,
            initial_milestones,
            COALESCE(NEW.converted_at::date, CURRENT_DATE),
            COALESCE(NEW.converted_at::date, CURRENT_DATE) + INTERVAL '45 days'
        )
        ON CONFLICT (lead_id) DO NOTHING;
    END IF;

    RETURN NEW;
END;
$$;

-- Purge auto-spawned client_works belonging to synthetic benchmark or simulated leads.
DELETE FROM public.client_works AS cw
USING public.leads AS l
WHERE cw.lead_id = l.id
  AND (
      COALESCE(l.brief_payload->>'synthetic_benchmark', 'false') = 'true'
      OR COALESCE(l.brief_payload->>'simulated', 'false') = 'true'
  );

-- =============================================================================
-- 2. CLIENT WORKS: EXTEND SCHEMA, WORK_ACTIVITIES AUDIT LOG, RLS & SUMMARY RPC
-- =============================================================================

ALTER TABLE public.client_works
    ADD COLUMN IF NOT EXISTS account_lead_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS notes TEXT,
    ADD COLUMN IF NOT EXISTS deliverables_url TEXT,
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS is_sample BOOLEAN NOT NULL DEFAULT false;

-- Backfill account_lead_id from linked lead owner where unset.
UPDATE public.client_works AS cw
SET account_lead_id = l.assigned_to
FROM public.leads AS l
WHERE cw.lead_id = l.id
  AND cw.account_lead_id IS NULL
  AND l.assigned_to IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_client_works_active_created
    ON public.client_works (created_at DESC)
    WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_client_works_account_lead
    ON public.client_works (account_lead_id)
    WHERE account_lead_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_client_works_stage_health_active
    ON public.client_works (delivery_stage, health_status)
    WHERE archived_at IS NULL;

-- Include account_lead_id in client_works RLS while keeping existing RLS invariants intact.
DROP POLICY IF EXISTS "client_works_select_policy" ON public.client_works;
CREATE POLICY "client_works_select_policy" ON public.client_works
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.status = 'active'
          AND (
              p.role IN ('admin', 'sales_manager', 'viewer')
              OR client_works.account_lead_id = p.id
              OR client_works.creative_lead_id = p.id
              OR client_works.tech_lead_id = p.id
              OR EXISTS (
                  SELECT 1 FROM public.leads l
                  WHERE l.id = client_works.lead_id AND l.assigned_to = p.id
              )
          )
    )
);

DROP POLICY IF EXISTS "client_works_update_policy" ON public.client_works;
CREATE POLICY "client_works_update_policy" ON public.client_works
FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid()
          AND status = 'active'
          AND (
              role IN ('admin', 'sales_manager')
              OR id = client_works.account_lead_id
              OR id = client_works.creative_lead_id
              OR id = client_works.tech_lead_id
          )
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid()
          AND status = 'active'
          AND (
              role IN ('admin', 'sales_manager')
              OR id = client_works.account_lead_id
              OR id = client_works.creative_lead_id
              OR id = client_works.tech_lead_id
          )
    )
);

-- Dedicated work_activities audit log so non-lead-owner directors & manual projects record immutable audit trails.
CREATE TABLE IF NOT EXISTS public.work_activities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL CHECK (event_type IN (
        'created',
        'stage_changed',
        'health_changed',
        'milestone_updated',
        'directors_assigned',
        'details_updated',
        'archived',
        'restored',
        'upsell_linked'
    )),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_work_activities_work_created
    ON public.work_activities (work_id, created_at DESC);

ALTER TABLE public.work_activities ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "work_activities_select_policy" ON public.work_activities;
CREATE POLICY "work_activities_select_policy" ON public.work_activities
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.client_works cw
        WHERE cw.id = work_activities.work_id
    )
);

DROP POLICY IF EXISTS "work_activities_insert_policy" ON public.work_activities;
CREATE POLICY "work_activities_insert_policy" ON public.work_activities
FOR INSERT
TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.client_works cw ON cw.id = work_activities.work_id
        WHERE p.id = auth.uid()
          AND p.status = 'active'
          AND (
              p.role IN ('admin', 'sales_manager')
              OR cw.account_lead_id = p.id
              OR cw.creative_lead_id = p.id
              OR cw.tech_lead_id = p.id
          )
    )
);

GRANT SELECT, INSERT ON public.work_activities TO authenticated;

-- Single-scan RPC for server-accurate Client Works ribbon counts & portfolio telemetry.
CREATE OR REPLACE FUNCTION public.get_works_workspace_summary(
    p_search TEXT DEFAULT NULL,
    p_health TEXT DEFAULT NULL,
    p_stage TEXT DEFAULT NULL,
    p_lead_member_id UUID DEFAULT NULL,
    p_account TEXT DEFAULT NULL,
    p_include_archived BOOLEAN DEFAULT false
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
    v_status TEXT;
    v_allowed_tabs TEXT[];
    v_can_view_financials BOOLEAN := false;
    v_search_esc TEXT;
    v_result JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;

    SELECT role, status, allowed_tabs,
           CASE
               WHEN role = 'admin' THEN true
               ELSE COALESCE((feature_permissions->>'can_view_financials')::boolean, false)
           END
    INTO v_role, v_status, v_allowed_tabs, v_can_view_financials
    FROM public.profiles
    WHERE id = v_uid;

    IF v_status IS DISTINCT FROM 'active'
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
              OR COALESCE(NULLIF(btrim(company), ''), client_name) = btrim(p_account)
          )
    ),
    filtered AS (
        SELECT *
        FROM scoped
        WHERE (p_health IS NULL OR p_health = 'all' OR health_status = p_health)
          AND (p_stage IS NULL OR p_stage = 'all' OR delivery_stage = p_stage)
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
            SELECT count(DISTINCT COALESCE(NULLIF(btrim(company), ''), client_name))::int
            FROM visible WHERE archived_at IS NULL
        ),
        'filtered_total', (SELECT count(*)::int FROM filtered),
        'stage_counts', jsonb_build_object(
            'kickoff', (SELECT count(*)::int FROM scoped WHERE (p_health IS NULL OR p_health = 'all' OR health_status = p_health) AND delivery_stage = 'kickoff'),
            'strategy', (SELECT count(*)::int FROM scoped WHERE (p_health IS NULL OR p_health = 'all' OR health_status = p_health) AND delivery_stage = 'strategy'),
            'design_ui_ux', (SELECT count(*)::int FROM scoped WHERE (p_health IS NULL OR p_health = 'all' OR health_status = p_health) AND delivery_stage = 'design_ui_ux'),
            'development', (SELECT count(*)::int FROM scoped WHERE (p_health IS NULL OR p_health = 'all' OR health_status = p_health) AND delivery_stage = 'development'),
            'review_qa', (SELECT count(*)::int FROM scoped WHERE (p_health IS NULL OR p_health = 'all' OR health_status = p_health) AND delivery_stage = 'review_qa'),
            'delivered', (SELECT count(*)::int FROM scoped WHERE (p_health IS NULL OR p_health = 'all' OR health_status = p_health) AND delivery_stage = 'delivered')
        )
    )
    INTO v_result;

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_works_workspace_summary(TEXT, TEXT, TEXT, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_works_workspace_summary(TEXT, TEXT, TEXT, UUID, TEXT, BOOLEAN) TO authenticated;

-- =============================================================================
-- 3. DECODE LEGACY HTML ENTITIES STORED BY PRE-STORAGE ESCAPING BUG
-- =============================================================================

UPDATE public.inquiries
SET
    name = replace(replace(replace(replace(replace(name, '&#x27;', ''''), '&#39;', ''''), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'),
    company = CASE WHEN company IS NULL THEN NULL ELSE replace(replace(replace(replace(replace(company, '&#x27;', ''''), '&#39;', ''''), '&quot;', '"'), '&lt;', '<'), '&gt;', '>') END,
    summary = replace(replace(replace(replace(replace(summary, '&#x27;', ''''), '&#39;', ''''), '&quot;', '"'), '&lt;', '<'), '&gt;', '>')
WHERE name ~ '&#x27;|&#39;|&quot;|&lt;|&gt;'
   OR company ~ '&#x27;|&#39;|&quot;|&lt;|&gt;'
   OR summary ~ '&#x27;|&#39;|&quot;|&lt;|&gt;';

UPDATE public.inquiries
SET
    name = replace(name, '&amp;', '&'),
    company = CASE WHEN company IS NULL THEN NULL ELSE replace(company, '&amp;', '&') END,
    summary = replace(summary, '&amp;', '&')
WHERE name LIKE '%&amp;%' OR company LIKE '%&amp;%' OR summary LIKE '%&amp;%';

UPDATE public.leads
SET
    name = replace(replace(replace(replace(replace(replace(name, '&#x27;', ''''), '&#39;', ''''), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&amp;', '&'),
    company = CASE WHEN company IS NULL THEN NULL ELSE replace(replace(replace(replace(replace(replace(company, '&#x27;', ''''), '&#39;', ''''), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&amp;', '&') END,
    notes = CASE WHEN notes IS NULL THEN NULL ELSE replace(replace(replace(replace(replace(replace(notes, '&#x27;', ''''), '&#39;', ''''), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '&amp;', '&') END
WHERE name ~ '&(amp|#x27|#39|quot|lt|gt);'
   OR company ~ '&(amp|#x27|#39|quot|lt|gt);'
   OR notes ~ '&(amp|#x27|#39|quot|lt|gt);';

-- =============================================================================
-- 4. INQUIRIES: SLA COLUMNS, EXTENDED TIMELINE, DEDUPE, PROMOTE & BULK RPCS
-- =============================================================================

ALTER TABLE public.inquiries
    ADD COLUMN IF NOT EXISTS first_responded_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS sla_due_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS preferred_channel TEXT CHECK (preferred_channel IN ('Email', 'Phone', 'WhatsApp', 'Any')),
    ADD COLUMN IF NOT EXISTS expected_value NUMERIC(14, 2) CHECK (expected_value IS NULL OR expected_value >= 0),
    ADD COLUMN IF NOT EXISTS priority TEXT CHECK (priority IN ('Low', 'Medium', 'High', 'Critical')),
    ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

UPDATE public.inquiries
SET sla_due_at = received_at + make_interval(mins => COALESCE((SELECT lead_response_sla_minutes FROM public.agency_settings LIMIT 1), 60))
WHERE sla_due_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_inquiries_sla_due_active
    ON public.inquiries (sla_due_at ASC)
    WHERE archived_at IS NULL AND state = 'new' AND first_responded_at IS NULL;

-- Expand allowed inquiry_activity event types while preserving historical rows.
ALTER TABLE public.inquiry_activity
    DROP CONSTRAINT IF EXISTS inquiry_activity_event_type_check;

ALTER TABLE public.inquiry_activity
    ADD CONSTRAINT inquiry_activity_event_type_check CHECK (
        event_type IN (
            'received',
            'linked',
            'triaged',
            'backfilled',
            'assigned',
            'unlinked',
            'promoted',
            'bulk_triaged',
            'touchpoint_logged'
        )
    );

-- Upgrade record_inquiry so staff manual logging supports preferred_channel, expected_value, priority & SLA due calculation.
CREATE OR REPLACE FUNCTION public.record_inquiry(p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    v_origin text := p_input->>'origin';
    v_actor uuid := auth.uid();
    v_scope uuid;
    v_key text := p_input->>'idempotency_key';
    v_hash bytea;
    v_receipt public.inquiry_receipts;
    v_manual boolean := v_origin = 'manual';
    v_mode text := COALESCE(p_input->>'link_mode', 'auto');
    v_channel text := nullif(btrim(p_input->>'original_channel'), '');
    v_name text := btrim(p_input->>'name');
    v_summary text := btrim(p_input->>'summary');
    v_company text := nullif(btrim(p_input->>'company'), '');
    v_email text := nullif(lower(btrim(p_input->>'email')), '');
    v_phone text := nullif(btrim(p_input->>'phone'), '');
    v_digits text := nullif(regexp_replace(v_phone, '[^0-9]', '', 'g'), '');
    v_owner uuid := nullif(p_input->>'assigned_to', '')::uuid;
    v_explicit_id uuid := nullif(p_input->>'linked_lead_id', '')::uuid;
    v_pref_channel text := nullif(btrim(p_input->>'preferred_channel'), '');
    v_priority text := nullif(btrim(p_input->>'priority'), '');
    v_expected_val numeric := CASE
        WHEN nullif(p_input->>'expected_value', '') IS NULL THEN NULL
        ELSE (p_input->>'expected_value')::numeric
    END;
    v_sla_mins integer := 60;
    v_matched_id uuid;
    v_conflict boolean;
    v_received timestamptz;
    v_sla_due timestamptz;
    v_inquiry public.inquiries;
    v_lead public.leads;
    v_existing public.leads;
    v_bucket text;
    v_stage uuid;
    v_action text := 'NEEDS_REVIEW';
    v_outcome text := 'needs_review';
    v_result jsonb;
BEGIN
    IF jsonb_typeof(p_input) IS DISTINCT FROM 'object'
        OR v_origin IS NULL OR v_origin NOT IN ('contact', 'start_project', 'chat_pod', 'website', 'manual')
        OR v_key IS NULL OR v_key !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$'
        OR v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 120
        OR v_summary IS NULL OR length(v_summary) NOT BETWEEN 1 AND 12000
        OR length(v_company) > 200 OR length(v_email) > 255 OR length(v_phone) > 50
        OR v_name ~ '[[:cntrl:]]' OR v_company ~ '[[:cntrl:]]'
        OR translate(v_summary, E'\t\n\r', '') ~ '[[:cntrl:]]'
        OR (p_input->>'service_category' IS NOT NULL AND p_input->>'service_category' NOT IN (
            'Branding', 'Web & Digital', 'Mobile Apps', 'UI/UX Design', 'Full-Suite Advisory', 'Other'
        ))
        OR (v_pref_channel IS NOT NULL AND v_pref_channel NOT IN ('Email', 'Phone', 'WhatsApp', 'Any'))
        OR (v_priority IS NOT NULL AND v_priority NOT IN ('Low', 'Medium', 'High', 'Critical'))
        OR (v_expected_val IS NOT NULL AND (v_expected_val < 0 OR v_expected_val >= 10000000000 OR v_expected_val = 'NaN'::numeric))
        OR v_mode NOT IN ('auto', 'create', 'link', 'review')
        OR ((v_mode = 'link') IS DISTINCT FROM (v_explicit_id IS NOT NULL))
        OR (v_email IS NULL AND (v_digits IS NULL OR length(v_digits) < 7))
        OR (v_email IS NOT NULL AND v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
        OR (v_phone IS NOT NULL AND (v_digits IS NULL OR length(v_digits) NOT BETWEEN 7 AND 15))
        OR jsonb_typeof(COALESCE(p_input->'brief', '{}'::jsonb)) <> 'object'
        OR octet_length(p_input::text) > 131072 THEN
        RAISE EXCEPTION 'Invalid inquiry' USING ERRCODE = '22023';
    END IF;

    IF v_manual THEN
        PERFORM 1 FROM public.profiles WHERE id = v_actor FOR SHARE;
        IF COALESCE(public.inquiry_staff_role(v_actor), '') NOT IN ('admin', 'sales_manager') THEN
            RAISE EXCEPTION 'Inquiry write access denied' USING ERRCODE = '42501';
        END IF;
        IF v_channel IS NULL OR v_channel NOT IN ('email', 'phone', 'referral', 'in_person', 'other') THEN
            RAISE EXCEPTION 'Invalid manual inquiry channel or fields' USING ERRCODE = '22023';
        END IF;
        IF NOT public.inquiry_can_access_leads(v_actor) THEN
            IF v_mode IN ('link', 'create') THEN
                RAISE EXCEPTION 'Lead access required to associate an inquiry' USING ERRCODE = '42501';
            END IF;
            v_mode := 'review';
        END IF;
        v_received := COALESCE(nullif(p_input->>'received_at', '')::timestamptz, now());
        IF NOT isfinite(v_received) OR v_received > now() + interval '5 minutes' THEN
            RAISE EXCEPTION 'Invalid inquiry received time' USING ERRCODE = '22023';
        END IF;
        v_scope := v_actor;
    ELSE
        IF auth.role() IS DISTINCT FROM 'service_role' OR v_actor IS NOT NULL
            OR v_owner IS NOT NULL OR v_mode NOT IN ('auto', 'review') THEN
            RAISE EXCEPTION 'Website inquiry write access denied' USING ERRCODE = '42501';
        END IF;
        v_received := now();
        v_scope := '00000000-0000-0000-0000-000000000000';
    END IF;

    SELECT COALESCE(lead_response_sla_minutes, 60) INTO v_sla_mins FROM public.agency_settings LIMIT 1;
    v_sla_due := v_received + make_interval(mins => GREATEST(v_sla_mins, 5));

    v_hash := sha256(convert_to((p_input - 'idempotency_key')::text, 'UTF8'));
    PERFORM pg_advisory_xact_lock(hashtextextended('inquiry:receipt:' || v_origin || ':' || v_scope || ':' || v_key, 0));

    SELECT receipt.* INTO v_receipt FROM public.inquiry_receipts AS receipt
    WHERE receipt.origin = v_origin AND receipt.actor_scope = v_scope AND receipt.idempotency_key = v_key;

    IF FOUND THEN
        IF v_receipt.request_hash <> v_hash THEN
            RAISE EXCEPTION 'Inquiry retry conflicts with the original request' USING ERRCODE = '23505';
        END IF;
        RETURN v_receipt.response || '{"replayed":true}'::jsonb;
    END IF;

    PERFORM public.assert_inquiry_owner(v_owner, NULL);

    IF v_mode <> 'review' THEN
        PERFORM public.lock_inquiry_identity(v_email, v_digits);
        SELECT match.lead_id, match.conflicting_match INTO v_matched_id, v_conflict
        FROM public.find_inquiry_lead(v_email, v_digits, v_explicit_id) AS match;
        IF v_mode = 'link' AND (v_conflict OR v_matched_id IS NULL) THEN
            RAISE EXCEPTION 'Inquiry association could not be verified' USING ERRCODE = '22023';
        END IF;

        IF NOT v_conflict AND v_matched_id IS NOT NULL AND v_mode <> 'create' THEN
            SELECT lead.* INTO v_existing FROM public.leads AS lead
            WHERE lead.id = v_matched_id AND lead.brief_payload->>'synthetic_benchmark' IS DISTINCT FROM 'true'
              AND lead.brief_payload->>'simulated' IS DISTINCT FROM 'true'
              AND (lower(btrim(lead.email)) = v_email OR nullif(regexp_replace(lead.phone, '[^0-9]', '', 'g'), '') = v_digits)
              AND (v_email IS NULL OR nullif(btrim(lead.email), '') IS NULL OR lower(btrim(lead.email)) = v_email)
              AND (v_digits IS NULL OR nullif(regexp_replace(lead.phone, '[^0-9]', '', 'g'), '') IS NULL OR nullif(regexp_replace(lead.phone, '[^0-9]', '', 'g'), '') = v_digits)
            FOR UPDATE;
            IF NOT FOUND THEN
                IF v_mode = 'link' THEN
                    RAISE EXCEPTION 'Inquiry association could not be verified' USING ERRCODE = '22023';
                END IF;
            ELSE
                SELECT status.bucket INTO v_bucket FROM public.funnel_statuses AS status WHERE status.id = v_existing.status_id;
                IF v_mode = 'link' OR v_bucket IN ('open', 'potential', 'converted') OR v_existing.updated_at >= now() - interval '90 days' THEN
                    v_lead := v_existing;
                    v_outcome := 'linked';
                    v_action := 'MERGE_INQUIRY';
                    UPDATE public.leads
                    SET phone = COALESCE(nullif(btrim(phone), ''), v_phone),
                        company = COALESCE(nullif(btrim(company), ''), v_company),
                        brief_payload = brief_payload || public.project_inquiry_brief(p_input->'brief')
                    WHERE id = v_lead.id;
                ELSE
                    SELECT status.id INTO v_stage FROM public.funnel_statuses AS status
                    WHERE status.id = 'b0000000-0000-0000-0000-000000000001' AND status.is_active AND status.bucket = 'open'
                    FOR SHARE;
                    IF v_stage IS NULL THEN
                        RAISE EXCEPTION 'Inquiry starting stage is unavailable' USING ERRCODE = '55000';
                    END IF;
                    UPDATE public.leads SET email = NULL WHERE id = v_existing.id;
                    v_lead := public.create_inquiry_lead(ROW(
                        NULL, NULL, v_origin, v_channel, v_received, v_name, v_email, v_phone, v_company,
                        p_input->>'service_category', v_summary, COALESCE(p_input->'brief', '{}'::jsonb),
                        NULL, 'created', 'new', v_owner, v_actor, now(), NULL, false,
                        NULL, v_sla_due, v_pref_channel, v_expected_val, v_priority, NULL
                    )::public.inquiries, p_input, v_existing.lead_id);
                    v_outcome := 'created';
                    v_action := 'NEW_LEAD';
                END IF;
            END IF;
        END IF;

        IF v_lead.id IS NULL AND (NOT v_conflict OR v_mode = 'create') AND v_mode <> 'link' THEN
            IF v_conflict THEN
                v_outcome := 'needs_review';
                v_action := 'NEEDS_REVIEW';
            ELSE
                v_lead := public.create_inquiry_lead(ROW(
                    NULL, NULL, v_origin, v_channel, v_received, v_name, v_email, v_phone, v_company,
                    p_input->>'service_category', v_summary, COALESCE(p_input->'brief', '{}'::jsonb),
                    NULL, 'created', 'new', v_owner, v_actor, now(), NULL, false,
                    NULL, v_sla_due, v_pref_channel, v_expected_val, v_priority, NULL
                )::public.inquiries, p_input, NULL);
                IF v_lead.id IS NULL THEN
                    RAISE EXCEPTION 'A lead with this email already exists' USING ERRCODE = '23505';
                END IF;
                v_outcome := 'created';
                v_action := 'NEW_LEAD';
            END IF;
        END IF;
    END IF;

    INSERT INTO public.inquiries (
        origin, original_channel, received_at, sla_due_at, name, email, phone, company, service_category, summary,
        brief, lead_id, outcome, state, assigned_to, created_by, preferred_channel, expected_value, priority
    )
    VALUES (
        v_origin, v_channel, v_received, v_sla_due, v_name, v_email, v_phone, v_company, p_input->>'service_category', v_summary,
        public.project_inquiry_brief(p_input->'brief'), v_lead.id, v_outcome, CASE WHEN v_outcome = 'needs_review' THEN 'new' ELSE 'reviewed' END,
        v_owner, v_actor, v_pref_channel, v_expected_val, v_priority
    )
    RETURNING * INTO v_inquiry;

    IF v_outcome IN ('created', 'linked') THEN
        UPDATE public.inquiries SET first_responded_at = v_received WHERE id = v_inquiry.id;
    END IF;

    INSERT INTO public.inquiry_activity (inquiry_id, actor_id, event_type, metadata)
    VALUES (
        v_inquiry.id, v_actor,
        CASE WHEN v_outcome = 'needs_review' THEN 'received' ELSE 'linked' END,
        jsonb_build_object('outcome', v_outcome, 'lead_id', v_lead.id, 'origin', v_origin, 'assigned_to', v_owner)
    );

    IF v_lead.id IS NOT NULL THEN
        INSERT INTO public.lead_activities (lead_id, actor_id, activity_type, description, metadata)
        VALUES (
            v_lead.id, v_actor,
            CASE WHEN v_outcome = 'linked' THEN 'duplicate_inquiry' ELSE 'system_event' END,
            CASE WHEN v_outcome = 'linked' THEN 'Duplicate inquiry merged with lead' ELSE 'Lead recorded from inquiry' END,
            jsonb_build_object('inquiry_id', v_inquiry.id, 'origin', v_origin, 'action', v_action)
        );
    END IF;

    v_result := jsonb_build_object(
        'id', v_inquiry.id,
        'inquiry_ref', v_inquiry.inquiry_ref,
        'lead_id', v_lead.id,
        'lead_ref', v_lead.lead_id,
        'outcome', v_outcome,
        'action', v_action,
        'replayed', false
    );

    INSERT INTO public.inquiry_receipts (origin, actor_scope, idempotency_key, request_hash, inquiry_id, response)
    VALUES (v_origin, v_scope, v_key, v_hash, v_inquiry.id, v_result);

    RETURN v_result;
END;
$$;

-- Upgrade find_inquiry_matches with normalized 9-digit phone tail matching and corporate domain matching.
CREATE OR REPLACE FUNCTION public.find_inquiry_matches(p_email text, p_phone text)
RETURNS TABLE (id uuid, lead_ref text, name text, company text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
    WITH coordinates AS (
        SELECT nullif(lower(btrim(p_email)), '') AS email,
               nullif(regexp_replace(p_phone, '[^0-9]', '', 'g'), '') AS phone,
               CASE
                   WHEN p_email ~ '@'
                        AND split_part(lower(btrim(p_email)), '@', 2) NOT IN (
                            'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in',
                            'outlook.com', 'hotmail.com', 'live.com', 'icloud.com',
                            'proton.me', 'protonmail.com', 'aol.com'
                        )
                   THEN split_part(lower(btrim(p_email)), '@', 2)
                   ELSE NULL
               END AS corp_domain
    )
    SELECT lead.id, lead.lead_id, lead.name, lead.company
    FROM public.leads AS lead CROSS JOIN coordinates
    WHERE (SELECT public.current_inquiry_role()) IN ('admin', 'sales_manager')
      AND EXISTS (
        SELECT 1 FROM public.profiles AS caller
        WHERE caller.id = (SELECT auth.uid()) AND caller.status = 'active'
          AND (caller.role = 'admin' OR CASE
              WHEN cardinality(caller.allowed_tabs) > 0 THEN 'leads' = ANY (caller.allowed_tabs)
              ELSE caller.role = 'sales_manager' END)
      )
      AND lead.brief_payload->>'synthetic_benchmark' IS DISTINCT FROM 'true'
      AND lead.brief_payload->>'simulated' IS DISTINCT FROM 'true'
      AND (
          (coordinates.email IS NOT NULL AND lower(btrim(lead.email)) = coordinates.email)
          OR (
              coordinates.corp_domain IS NOT NULL
              AND lead.email IS NOT NULL
              AND split_part(lower(btrim(lead.email)), '@', 2) = coordinates.corp_domain
          )
          OR (
              length(coordinates.phone) BETWEEN 7 AND 15 AND (
                  regexp_replace(lead.phone, '[^0-9]', '', 'g') = coordinates.phone
                  OR (
                      length(coordinates.phone) >= 9
                      AND length(regexp_replace(lead.phone, '[^0-9]', '', 'g')) >= 9
                      AND right(regexp_replace(lead.phone, '[^0-9]', '', 'g'), 9) = right(coordinates.phone, 9)
                  )
              )
          )
      )
    ORDER BY lead.created_at DESC, lead.id DESC
    LIMIT 20
$$;

-- Lightweight batch duplicate summary for inbox rows (detects matching CRM leads & sibling open inquiries).
CREATE OR REPLACE FUNCTION public.get_inquiry_duplicate_summary(p_inquiry_ids uuid[])
RETURNS TABLE (
    inquiry_id uuid,
    matching_lead_count integer,
    matching_peer_inquiry_count integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    WITH caller AS (
        SELECT id, role, status, allowed_tabs
        FROM public.profiles
        WHERE id = auth.uid()
    ),
    authorized AS (
        SELECT 1 FROM caller
        WHERE status = 'active'
          AND (
              role = 'admin'
              OR CASE WHEN cardinality(allowed_tabs) > 0 THEN 'ingestion' = ANY(allowed_tabs)
                      ELSE role IN ('sales_manager')
                 END
          )
    ),
    targets AS (
        SELECT i.id,
               nullif(lower(btrim(i.email)), '') AS email,
               nullif(regexp_replace(i.phone, '[^0-9]', '', 'g'), '') AS digits,
               i.lead_id
        FROM public.inquiries i
        WHERE i.id = ANY(COALESCE(p_inquiry_ids, ARRAY[]::uuid[]))
          AND EXISTS (SELECT 1 FROM authorized)
    )
    SELECT t.id AS inquiry_id,
           (
               SELECT count(*)::int FROM public.leads l
               WHERE t.lead_id IS NULL
                 AND COALESCE(l.brief_payload->>'synthetic_benchmark', 'false') <> 'true'
                 AND COALESCE(l.brief_payload->>'simulated', 'false') <> 'true'
                 AND (
                     (t.email IS NOT NULL AND lower(btrim(l.email)) = t.email)
                     OR (
                         t.digits IS NOT NULL AND length(t.digits) >= 8
                         AND right(regexp_replace(l.phone, '[^0-9]', '', 'g'), 8) = right(t.digits, 8)
                     )
                 )
           ) AS matching_lead_count,
           (
               SELECT count(*)::int FROM public.inquiries p
               WHERE p.id <> t.id
                 AND p.archived_at IS NULL
                 AND p.state <> 'closed'
                 AND (
                     (t.email IS NOT NULL AND lower(btrim(p.email)) = t.email)
                     OR (
                         t.digits IS NOT NULL AND length(t.digits) >= 8
                         AND right(regexp_replace(p.phone, '[^0-9]', '', 'g'), 8) = right(t.digits, 8)
                     )
                 )
           ) AS matching_peer_inquiry_count
    FROM targets t;
$$;

REVOKE ALL ON FUNCTION public.get_inquiry_duplicate_summary(uuid[]) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_inquiry_duplicate_summary(uuid[]) TO authenticated;

-- Upgrade assert_inquiry_owner to verify active CRM staff with write permissions.
CREATE OR REPLACE FUNCTION public.assert_inquiry_owner(p_owner uuid, p_lead uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    v_role text;
    v_status text;
BEGIN
    IF p_owner IS NULL THEN
        RETURN;
    END IF;
    SELECT role, status INTO v_role, v_status
    FROM public.profiles
    WHERE id = p_owner
    FOR SHARE;

    IF v_status IS DISTINCT FROM 'active' OR COALESCE(v_role, '') NOT IN ('admin', 'sales_manager', 'sales_executive') THEN
        RAISE EXCEPTION 'Selected assignee is not an active CRM team member' USING ERRCODE = '22023';
    END IF;
END;
$$;

-- Upgrade lock_editable_inquiry to permit authorized active admin/sales_manager or sales_executive owner.
CREATE OR REPLACE FUNCTION public.lock_editable_inquiry(p_inquiry_id uuid, p_expected_updated_at timestamptz)
RETURNS public.inquiries LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    v_inquiry public.inquiries;
    v_role text;
BEGIN
    PERFORM 1 FROM public.profiles WHERE id = auth.uid() FOR SHARE;
    v_role := COALESCE(public.inquiry_staff_role(auth.uid()), '');
    SELECT inquiry.* INTO v_inquiry FROM public.inquiries AS inquiry
    WHERE inquiry.id = p_inquiry_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Inquiry unavailable' USING ERRCODE = '42501';
    END IF;
    IF v_role NOT IN ('admin', 'sales_manager')
       AND NOT (v_role = 'sales_executive' AND v_inquiry.assigned_to = auth.uid()) THEN
        RAISE EXCEPTION 'Inquiry write access denied' USING ERRCODE = '42501';
    END IF;
    IF v_inquiry.updated_at IS DISTINCT FROM p_expected_updated_at THEN
        RAISE EXCEPTION 'Inquiry has changed. Refresh before saving.' USING ERRCODE = '40001';
    END IF;
    RETURN v_inquiry;
END;
$$;

-- Upgrade triage_inquiry to stamp SLA response, preserve owner/state diffs, and sync non-converted linked Lead assignee.
CREATE OR REPLACE FUNCTION public.triage_inquiry(
    p_inquiry_id uuid, p_expected_updated_at timestamptz, p_state text, p_owner_id uuid, p_close_reason text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    v_inquiry public.inquiries;
    v_reason text := nullif(btrim(p_close_reason), '');
    v_event text;
BEGIN
    v_inquiry := public.lock_editable_inquiry(p_inquiry_id, p_expected_updated_at);
    IF p_state IS NULL OR p_state NOT IN ('new', 'reviewed', 'closed')
        OR (p_state = 'closed') IS DISTINCT FROM (v_reason IS NOT NULL)
        OR length(v_reason) > 500 OR v_reason ~ '[[:cntrl:]]' THEN
        RAISE EXCEPTION 'Invalid inquiry triage' USING ERRCODE = '22023';
    END IF;

    PERFORM public.assert_inquiry_owner(p_owner_id, v_inquiry.lead_id);

    IF ROW(v_inquiry.state, v_inquiry.assigned_to, v_inquiry.close_reason) IS DISTINCT FROM ROW(p_state, p_owner_id, v_reason) THEN
        v_event := CASE
            WHEN v_inquiry.state = p_state AND v_inquiry.assigned_to IS DISTINCT FROM p_owner_id THEN 'assigned'
            ELSE 'triaged'
        END;

        INSERT INTO public.inquiry_activity (inquiry_id, actor_id, event_type, metadata)
        VALUES (
            v_inquiry.id,
            auth.uid(),
            v_event,
            jsonb_build_object(
                'state', p_state,
                'prev_state', v_inquiry.state,
                'assigned_to', p_owner_id,
                'prev_assigned_to', v_inquiry.assigned_to,
                'close_reason', v_reason
            )
        );

        -- Keep linked open/potential lead owner synchronized when explicitly reassigned from Inquiries.
        IF v_inquiry.lead_id IS NOT NULL AND v_inquiry.assigned_to IS DISTINCT FROM p_owner_id THEN
            UPDATE public.leads AS l
            SET assigned_to = p_owner_id
            WHERE l.id = v_inquiry.lead_id
              AND l.converted_at IS NULL;
        END IF;

        UPDATE public.inquiries AS inquiry
        SET state = p_state,
            assigned_to = p_owner_id,
            close_reason = v_reason,
            first_responded_at = CASE
                WHEN p_state <> 'new' THEN COALESCE(inquiry.first_responded_at, clock_timestamp())
                ELSE inquiry.first_responded_at
            END,
            updated_at = greatest(clock_timestamp(), inquiry.updated_at + interval '1 microsecond')
        WHERE inquiry.id = v_inquiry.id
        RETURNING * INTO v_inquiry;
    END IF;

    RETURN jsonb_build_object(
        'id', v_inquiry.id,
        'state', v_inquiry.state,
        'assigned_to', v_inquiry.assigned_to,
        'updated_at', v_inquiry.updated_at,
        'close_reason', v_inquiry.close_reason
    );
END;
$$;

-- Upgrade link_inquiry so linking marks reviewed & records SLA first response + propagates notes.
CREATE OR REPLACE FUNCTION public.link_inquiry(
    p_inquiry_id uuid, p_expected_updated_at timestamptz, p_link_mode text, p_lead_id uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    v_inquiry public.inquiries;
    v_lead public.leads;
    v_digits text;
    v_match uuid;
    v_conflict boolean;
    v_outcome text;
    v_action text;
    v_now timestamptz := clock_timestamp();
BEGIN
    v_inquiry := public.lock_editable_inquiry(p_inquiry_id, p_expected_updated_at);
    IF NOT public.inquiry_can_access_leads(auth.uid()) THEN
        RAISE EXCEPTION 'Lead access required to associate an inquiry' USING ERRCODE = '42501';
    END IF;
    IF v_inquiry.lead_id IS NOT NULL OR v_inquiry.state = 'closed'
        OR p_link_mode IS NULL OR p_link_mode NOT IN ('link', 'create')
        OR (p_link_mode = 'link') IS DISTINCT FROM (p_lead_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Inquiry cannot be associated in this state' USING ERRCODE = '22023';
    END IF;

    v_digits := nullif(regexp_replace(v_inquiry.phone, '[^0-9]', '', 'g'), '');
    PERFORM public.lock_inquiry_identity(v_inquiry.email, v_digits);
    SELECT match.lead_id, match.conflicting_match INTO v_match, v_conflict
    FROM public.find_inquiry_lead(v_inquiry.email, v_digits, p_lead_id) AS match;

    IF p_link_mode = 'link' THEN
        IF v_conflict OR v_match IS NULL THEN
            RAISE EXCEPTION 'Inquiry association could not be verified' USING ERRCODE = '22023';
        END IF;
        SELECT lead.* INTO v_lead FROM public.leads AS lead
        WHERE lead.id = v_match AND lead.brief_payload->>'synthetic_benchmark' IS DISTINCT FROM 'true'
          AND lead.brief_payload->>'simulated' IS DISTINCT FROM 'true'
        FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Inquiry association changed. Review the matching lead again.' USING ERRCODE = '40001';
        END IF;
        -- Enrich missing lead fields from inquiry upon link.
        UPDATE public.leads
        SET phone = COALESCE(nullif(btrim(phone), ''), v_inquiry.phone),
            company = COALESCE(nullif(btrim(company), ''), v_inquiry.company),
            notes = CASE
                WHEN nullif(btrim(notes), '') IS NULL THEN v_inquiry.summary
                ELSE notes
            END
        WHERE id = v_lead.id;
        v_outcome := 'linked';
        v_action := 'MERGE_INQUIRY';
    ELSE
        IF v_conflict THEN
            RAISE EXCEPTION 'Conflicting contact details require correction before creating a lead' USING ERRCODE = '22023';
        END IF;
        PERFORM public.assert_inquiry_owner(v_inquiry.assigned_to, NULL);
        v_lead := public.create_inquiry_lead(v_inquiry, jsonb_build_object(
            'company_website', COALESCE(v_inquiry.brief->>'companyWebsite', v_inquiry.brief->>'website'),
            'industry', v_inquiry.brief->>'industry',
            'budget_bracket', COALESCE(v_inquiry.brief->>'budget', v_inquiry.brief->>'budget_amount'),
            'expected_value', v_inquiry.expected_value,
            'preferred_channel', v_inquiry.preferred_channel
        ));
        IF v_lead.id IS NULL THEN
            RAISE EXCEPTION 'A lead with this email already exists' USING ERRCODE = '23505';
        END IF;
        v_outcome := 'created';
        v_action := 'NEW_LEAD';
    END IF;

    UPDATE public.inquiries AS inquiry
    SET lead_id = v_lead.id,
        outcome = v_outcome,
        state = CASE WHEN inquiry.state = 'new' THEN 'reviewed' ELSE inquiry.state END,
        first_responded_at = COALESCE(inquiry.first_responded_at, v_now),
        updated_at = greatest(v_now, inquiry.updated_at + interval '1 microsecond')
    WHERE inquiry.id = v_inquiry.id;

    INSERT INTO public.inquiry_activity (inquiry_id, actor_id, event_type, metadata)
    VALUES (v_inquiry.id, auth.uid(), 'linked', jsonb_build_object('lead_id', v_lead.id, 'outcome', v_outcome));

    INSERT INTO public.lead_activities (lead_id, actor_id, activity_type, description, metadata)
    VALUES (
        v_lead.id, auth.uid(), CASE WHEN v_outcome = 'created' THEN 'system_event' ELSE 'duplicate_inquiry' END,
        CASE WHEN v_outcome = 'created' THEN 'Lead created from inquiry after review' ELSE 'Inquiry linked to lead after review' END,
        jsonb_build_object('inquiry_id', v_inquiry.id, 'origin', v_inquiry.origin, 'action', v_action)
    );

    RETURN jsonb_build_object(
        'id', v_inquiry.id, 'inquiry_ref', v_inquiry.inquiry_ref, 'lead_id', v_lead.id,
        'lead_ref', v_lead.lead_id, 'outcome', v_outcome, 'action', v_action, 'replayed', false
    );
END;
$$;

-- New RPC: Promote an inquiry directly into a commercial Lead / Deal with stage, value, priority, owner & follow-up date.
CREATE OR REPLACE FUNCTION public.promote_inquiry_to_lead(
    p_inquiry_id uuid,
    p_expected_updated_at timestamptz,
    p_stage_name text DEFAULT 'New',
    p_expected_value numeric DEFAULT 0,
    p_priority text DEFAULT 'Medium',
    p_assigned_to uuid DEFAULT NULL,
    p_next_follow_up timestamptz DEFAULT NULL,
    p_company_website text DEFAULT NULL,
    p_industry text DEFAULT NULL,
    p_budget_bracket text DEFAULT NULL,
    p_notes text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_inquiry public.inquiries;
    v_lead public.leads;
    v_source_id uuid;
    v_stage_id uuid;
    v_stage_bucket text;
    v_can_view_financials boolean := false;
    v_safe_value numeric := COALESCE(p_expected_value, 0);
    v_priority text := COALESCE(NULLIF(btrim(p_priority), ''), 'Medium');
    v_now timestamptz := clock_timestamp();
BEGIN
    v_inquiry := public.lock_editable_inquiry(p_inquiry_id, p_expected_updated_at);

    IF NOT public.inquiry_can_access_leads(auth.uid()) THEN
        RAISE EXCEPTION 'Lead access required to promote an inquiry' USING ERRCODE = '42501';
    END IF;

    IF v_inquiry.lead_id IS NOT NULL THEN
        RAISE EXCEPTION 'Inquiry is already linked to a lead' USING ERRCODE = '22023';
    END IF;

    IF to_jsonb(v_inquiry)->>'test_batch' IS NOT NULL THEN
        RAISE EXCEPTION 'Test inquiries cannot be promoted to live leads' USING ERRCODE = '22023';
    END IF;

    IF v_priority NOT IN ('Low', 'Medium', 'High', 'Critical') THEN
        RAISE EXCEPTION 'Invalid priority level' USING ERRCODE = '22023';
    END IF;

    IF v_safe_value < 0 OR v_safe_value >= 10000000000 OR v_safe_value = 'NaN'::numeric THEN
        RAISE EXCEPTION 'Invalid expected deal value' USING ERRCODE = '22023';
    END IF;

    SELECT CASE
        WHEN role = 'admin' THEN true
        ELSE COALESCE((feature_permissions->>'can_view_financials')::boolean, false)
    END
    INTO v_can_view_financials
    FROM public.profiles
    WHERE id = auth.uid();

    IF NOT COALESCE(v_can_view_financials, false) THEN
        v_safe_value := 0;
    END IF;

    PERFORM public.assert_inquiry_owner(COALESCE(p_assigned_to, v_inquiry.assigned_to), NULL);

    SELECT id INTO v_source_id
    FROM public.lead_sources
    WHERE is_active
      AND CASE
          WHEN v_inquiry.origin = 'manual' THEN name = 'Manual Inquiry'
          WHEN v_inquiry.origin = 'chat_pod' THEN name = 'Chat Pod'
          ELSE id = 'a0000000-0000-0000-0000-000000000001'
      END
    LIMIT 1;

    SELECT id, bucket INTO v_stage_id, v_stage_bucket
    FROM public.funnel_statuses
    WHERE is_active
      AND bucket IN ('open', 'potential')
      AND lower(name) = lower(btrim(COALESCE(p_stage_name, 'New')))
    ORDER BY sort_order ASC
    LIMIT 1;

    IF v_stage_id IS NULL THEN
        SELECT id, bucket INTO v_stage_id, v_stage_bucket
        FROM public.funnel_statuses
        WHERE is_active AND bucket = 'open'
        ORDER BY sort_order ASC
        LIMIT 1;
    END IF;

    IF v_source_id IS NULL OR v_stage_id IS NULL THEN
        RAISE EXCEPTION 'Lead source or funnel stage unavailable' USING ERRCODE = '55000';
    END IF;

    IF v_inquiry.email IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.leads l WHERE lower(btrim(l.email)) = lower(btrim(v_inquiry.email))
    ) THEN
        RAISE EXCEPTION 'A lead with this email already exists' USING ERRCODE = '23505';
    END IF;

    INSERT INTO public.leads (
        name, email, phone, company, company_website, industry, service_category,
        budget_bracket, preferred_channel, expected_value, priority, next_follow_up,
        notes, lead_source_id, source_detail, status_id, assigned_to, brief_payload
    )
    VALUES (
        v_inquiry.name,
        v_inquiry.email,
        v_inquiry.phone,
        v_inquiry.company,
        NULLIF(btrim(p_company_website), ''),
        NULLIF(btrim(p_industry), ''),
        COALESCE(v_inquiry.service_category, 'Other'),
        NULLIF(btrim(p_budget_bracket), ''),
        COALESCE(v_inquiry.preferred_channel, CASE WHEN v_inquiry.email IS NOT NULL THEN 'Email' ELSE 'Phone' END),
        v_safe_value,
        v_priority,
        p_next_follow_up,
        COALESCE(NULLIF(btrim(p_notes), ''), v_inquiry.summary),
        v_source_id,
        COALESCE(v_inquiry.original_channel, v_inquiry.origin),
        v_stage_id,
        COALESCE(p_assigned_to, v_inquiry.assigned_to),
        v_inquiry.brief || jsonb_build_object('inquiry_ref', v_inquiry.inquiry_ref, 'inquiry_origin', v_inquiry.origin)
    )
    RETURNING * INTO v_lead;

    UPDATE public.inquiries
    SET lead_id = v_lead.id,
        outcome = 'created',
        state = 'reviewed',
        assigned_to = COALESCE(p_assigned_to, assigned_to),
        expected_value = v_safe_value,
        priority = v_priority,
        first_responded_at = COALESCE(first_responded_at, v_now),
        updated_at = greatest(v_now, updated_at + interval '1 microsecond')
    WHERE id = v_inquiry.id;

    INSERT INTO public.inquiry_activity (inquiry_id, actor_id, event_type, metadata)
    VALUES (
        v_inquiry.id, auth.uid(), 'promoted',
        jsonb_build_object(
            'lead_id', v_lead.id,
            'lead_ref', v_lead.lead_id,
            'stage_bucket', v_stage_bucket,
            'stage_name', p_stage_name,
            'assigned_to', COALESCE(p_assigned_to, v_inquiry.assigned_to)
        )
    );

    INSERT INTO public.lead_activities (lead_id, actor_id, activity_type, description, metadata)
    VALUES (
        v_lead.id, auth.uid(), 'system_event',
        'Promoted directly from website inquiry triage',
        jsonb_build_object('inquiry_id', v_inquiry.id, 'origin', v_inquiry.origin, 'stage', p_stage_name)
    );

    RETURN jsonb_build_object(
        'id', v_inquiry.id,
        'inquiry_ref', v_inquiry.inquiry_ref,
        'lead_id', v_lead.id,
        'lead_ref', v_lead.lead_id,
        'outcome', 'created',
        'replayed', false
    );
END;
$$;

REVOKE ALL ON FUNCTION public.promote_inquiry_to_lead(uuid, timestamptz, text, numeric, text, uuid, timestamptz, text, text, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.promote_inquiry_to_lead(uuid, timestamptz, text, numeric, text, uuid, timestamptz, text, text, text, text) TO authenticated;

-- Unlink an inquiry from an erroneous lead association cleanly.
CREATE OR REPLACE FUNCTION public.unlink_inquiry_lead(p_inquiry_id uuid, p_expected_updated_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    v_inquiry public.inquiries;
    v_prev_lead uuid;
    v_now timestamptz := clock_timestamp();
BEGIN
    v_inquiry := public.lock_editable_inquiry(p_inquiry_id, p_expected_updated_at);
    IF NOT public.inquiry_can_access_leads(auth.uid()) THEN
        RAISE EXCEPTION 'Lead access required' USING ERRCODE = '42501';
    END IF;
    IF v_inquiry.lead_id IS NULL THEN
        RAISE EXCEPTION 'Inquiry is not linked to a lead' USING ERRCODE = '22023';
    END IF;

    v_prev_lead := v_inquiry.lead_id;

    UPDATE public.inquiries
    SET lead_id = NULL,
        outcome = 'needs_review',
        updated_at = greatest(v_now, updated_at + interval '1 microsecond')
    WHERE id = v_inquiry.id
    RETURNING * INTO v_inquiry;

    INSERT INTO public.inquiry_activity (inquiry_id, actor_id, event_type, metadata)
    VALUES (v_inquiry.id, auth.uid(), 'unlinked', jsonb_build_object('previous_lead_id', v_prev_lead));

    RETURN jsonb_build_object('id', v_inquiry.id, 'updated_at', v_inquiry.updated_at);
END;
$$;

REVOKE ALL ON FUNCTION public.unlink_inquiry_lead(uuid, timestamptz) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.unlink_inquiry_lead(uuid, timestamptz) TO authenticated;

-- Bulk triage action RPC for Inquiries multi-select bar.
CREATE OR REPLACE FUNCTION public.bulk_triage_inquiries(
    p_inquiry_ids uuid[],
    p_action text,
    p_assigned_to uuid DEFAULT NULL,
    p_close_reason text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    v_role text := COALESCE(public.inquiry_staff_role(auth.uid()), '');
    v_count integer := 0;
    v_now timestamptz := clock_timestamp();
    v_reason text := nullif(btrim(p_close_reason), '');
BEGIN
    IF v_role NOT IN ('admin', 'sales_manager') THEN
        RAISE EXCEPTION 'Bulk triage access denied' USING ERRCODE = '42501';
    END IF;

    IF p_action NOT IN ('mark_reviewed', 'assign', 'close', 'archive_test') OR array_length(p_inquiry_ids, 1) IS NULL THEN
        RAISE EXCEPTION 'Invalid bulk triage request' USING ERRCODE = '22023';
    END IF;

    IF p_action = 'assign' THEN
        PERFORM public.assert_inquiry_owner(p_assigned_to, NULL);
        UPDATE public.inquiries
        SET assigned_to = p_assigned_to,
            state = CASE WHEN state = 'new' THEN 'reviewed' ELSE state END,
            first_responded_at = COALESCE(first_responded_at, v_now),
            updated_at = greatest(v_now, updated_at + interval '1 microsecond')
        WHERE id = ANY(p_inquiry_ids) AND archived_at IS NULL;
    ELSIF p_action = 'mark_reviewed' THEN
        UPDATE public.inquiries
        SET state = 'reviewed',
            close_reason = NULL,
            first_responded_at = COALESCE(first_responded_at, v_now),
            updated_at = greatest(v_now, updated_at + interval '1 microsecond')
        WHERE id = ANY(p_inquiry_ids) AND archived_at IS NULL;
    ELSIF p_action = 'close' THEN
        IF v_reason IS NULL OR length(v_reason) > 500 THEN
            RAISE EXCEPTION 'A close reason is required' USING ERRCODE = '22023';
        END IF;
        UPDATE public.inquiries
        SET state = 'closed',
            close_reason = v_reason,
            first_responded_at = COALESCE(first_responded_at, v_now),
            updated_at = greatest(v_now, updated_at + interval '1 microsecond')
        WHERE id = ANY(p_inquiry_ids) AND archived_at IS NULL;
    ELSIF p_action = 'archive_test' THEN
        UPDATE public.inquiries
        SET archived_at = v_now,
            updated_at = greatest(v_now, updated_at + interval '1 microsecond')
        WHERE id = ANY(p_inquiry_ids) AND test_batch IS NOT NULL AND archived_at IS NULL;
    END IF;

    GET DIAGNOSTICS v_count = ROW_COUNT;

    INSERT INTO public.inquiry_activity (inquiry_id, actor_id, event_type, metadata)
    SELECT id, auth.uid(), 'bulk_triaged', jsonb_build_object('action', p_action, 'assigned_to', p_assigned_to, 'close_reason', v_reason)
    FROM public.inquiries
    WHERE id = ANY(p_inquiry_ids);

    RETURN jsonb_build_object('updated_count', v_count, 'action', p_action);
END;
$$;

REVOKE ALL ON FUNCTION public.bulk_triage_inquiries(uuid[], text, uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.bulk_triage_inquiries(uuid[], text, uuid, text) TO authenticated;

-- Touchpoint logging RPC (stamps SLA first response & mirrors into lead_activities if linked).
CREATE OR REPLACE FUNCTION public.log_inquiry_touchpoint(
    p_inquiry_id uuid,
    p_channel text,
    p_summary text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    v_inquiry public.inquiries;
    v_role text := COALESCE(public.inquiry_staff_role(auth.uid()), '');
    v_now timestamptz := clock_timestamp();
    v_clean_summary text := nullif(btrim(p_summary), '');
BEGIN
    SELECT * INTO v_inquiry FROM public.inquiries WHERE id = p_inquiry_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Inquiry unavailable' USING ERRCODE = '42501';
    END IF;
    IF v_role NOT IN ('admin', 'sales_manager') AND NOT (v_role = 'sales_executive' AND v_inquiry.assigned_to = auth.uid()) THEN
        RAISE EXCEPTION 'Inquiry touchpoint permission denied' USING ERRCODE = '42501';
    END IF;
    IF p_channel NOT IN ('call', 'email', 'whatsapp', 'meeting', 'note') OR v_clean_summary IS NULL OR length(v_clean_summary) > 2000 THEN
        RAISE EXCEPTION 'Invalid touchpoint details' USING ERRCODE = '22023';
    END IF;

    UPDATE public.inquiries
    SET first_responded_at = COALESCE(first_responded_at, v_now),
        state = CASE WHEN state = 'new' THEN 'reviewed' ELSE state END,
        updated_at = greatest(v_now, updated_at + interval '1 microsecond')
    WHERE id = v_inquiry.id
    RETURNING * INTO v_inquiry;

    INSERT INTO public.inquiry_activity (inquiry_id, actor_id, event_type, metadata)
    VALUES (
        v_inquiry.id, auth.uid(), 'touchpoint_logged',
        jsonb_build_object('channel', p_channel, 'summary', v_clean_summary)
    );

    IF v_inquiry.lead_id IS NOT NULL THEN
        INSERT INTO public.lead_activities (lead_id, actor_id, activity_type, description, metadata)
        VALUES (
            v_inquiry.lead_id, auth.uid(),
            CASE WHEN p_channel = 'call' THEN 'call_logged'
                 WHEN p_channel = 'email' THEN 'email_logged'
                 WHEN p_channel = 'whatsapp' THEN 'whatsapp_logged'
                 WHEN p_channel = 'meeting' THEN 'meeting_logged'
                 ELSE 'note_added' END,
            v_clean_summary,
            jsonb_build_object('inquiry_id', v_inquiry.id, 'channel', p_channel)
        );
    END IF;

    RETURN jsonb_build_object('id', v_inquiry.id, 'first_responded_at', v_inquiry.first_responded_at, 'updated_at', v_inquiry.updated_at);
END;
$$;

REVOKE ALL ON FUNCTION public.log_inquiry_touchpoint(uuid, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.log_inquiry_touchpoint(uuid, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
