/**
 * @file 20261201000002_inquiries_works_cto_audit_repairs.sql
 * @description Round 1 CTO audit repairs for Inquiries and Client Works PostgreSQL RPCs,
 *              constraints, RLS actor spoofing prevention, duplicate/financial authorization,
 *              and record_inquiry named composite mapping.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

BEGIN;

-- =============================================================================
-- 1. CLIENT WORKS: RLS ACTOR_ID GUARD & SUMMARY ATTENTION / DUE_SOON FILTERS
-- =============================================================================

DROP POLICY IF EXISTS "work_activities_insert_policy" ON public.work_activities;
CREATE POLICY "work_activities_insert_policy" ON public.work_activities
FOR INSERT
TO authenticated
WITH CHECK (
    work_activities.actor_id = auth.uid()
    AND EXISTS (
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

REVOKE ALL ON FUNCTION public.get_works_workspace_summary(TEXT, TEXT, TEXT, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_works_workspace_summary(TEXT, TEXT, TEXT, UUID, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_works_workspace_summary(TEXT, TEXT, TEXT, UUID, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

-- =============================================================================
-- 2. INQUIRIES: ALIGN PREFERRED_CHANNEL CONSTRAINT & SAFE COMPOSITE HELPERS
-- =============================================================================

ALTER TABLE public.inquiries
    DROP CONSTRAINT IF EXISTS inquiries_preferred_channel_check;

ALTER TABLE public.inquiries
    ADD CONSTRAINT inquiries_preferred_channel_check
    CHECK (preferred_channel IN ('Email', 'Phone', 'WhatsApp', 'Meeting', 'Any'));

-- Ensure create_inquiry_lead maps preferred_channel ('Any' -> 'Email'/'Phone') and priority ('Critical' -> 'High') safely.
CREATE OR REPLACE FUNCTION public.create_inquiry_lead(p_inquiry public.inquiries, p_input jsonb, p_previous_ref text DEFAULT NULL)
RETURNS public.leads LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    v_source uuid;
    v_stage uuid;
    v_lead public.leads;
    v_value numeric;
    v_channel text;
    v_priority text;
BEGIN
    SELECT source.id INTO v_source FROM public.lead_sources AS source
    WHERE source.is_active AND CASE
        WHEN p_inquiry.origin = 'manual' THEN source.name = 'Manual Inquiry'
        WHEN p_inquiry.origin = 'chat_pod' THEN source.name = 'Chat Pod'
        ELSE source.id = 'a0000000-0000-0000-0000-000000000001'
    END
    FOR SHARE;

    SELECT stage.id INTO v_stage FROM public.funnel_statuses AS stage
    WHERE stage.id = 'b0000000-0000-0000-0000-000000000001' AND stage.is_active AND stage.bucket = 'open'
    FOR SHARE;

    IF v_source IS NULL OR v_stage IS NULL THEN
        RAISE EXCEPTION 'Inquiry lead source or starting stage is unavailable' USING ERRCODE = '55000';
    END IF;

    v_value := COALESCE((p_input->>'expected_value')::numeric, p_inquiry.expected_value, 0);
    IF v_value < 0 OR v_value >= 10000000000 OR v_value = 'NaN'::numeric THEN
        RAISE EXCEPTION 'Invalid inquiry valuation' USING ERRCODE = '22023';
    END IF;

    v_channel := COALESCE(NULLIF(btrim(p_input->>'preferred_channel'), ''), NULLIF(btrim(p_inquiry.preferred_channel), ''), '');
    IF v_channel NOT IN ('Phone', 'WhatsApp', 'Email', 'Meeting') THEN
        v_channel := CASE WHEN p_inquiry.email IS NOT NULL THEN 'Email' ELSE 'Phone' END;
    END IF;

    v_priority := COALESCE(NULLIF(btrim(p_inquiry.priority), ''), 'Medium');
    IF v_priority = 'Critical' THEN
        v_priority := 'High';
    ELSIF v_priority NOT IN ('High', 'Medium', 'Low') THEN
        v_priority := 'Medium';
    END IF;

    INSERT INTO public.leads (
        name, email, phone, company, company_website, industry, service_category, budget_bracket,
        preferred_channel, expected_value, priority, notes, lead_source_id, source_detail, status_id, assigned_to, brief_payload
    )
    VALUES (
        p_inquiry.name, p_inquiry.email, p_inquiry.phone, p_inquiry.company,
        nullif(btrim(p_input->>'company_website'), ''), nullif(btrim(p_input->>'industry'), ''),
        COALESCE(p_inquiry.service_category, 'Other'), nullif(btrim(p_input->>'budget_bracket'), ''),
        v_channel,
        v_value,
        v_priority,
        p_inquiry.summary,
        v_source,
        COALESCE(nullif(btrim(p_input->>'source_detail'), ''), p_inquiry.original_channel, p_inquiry.origin),
        v_stage, p_inquiry.assigned_to,
        public.project_inquiry_brief(p_inquiry.brief)
            || jsonb_build_object('inquiry_ref', p_inquiry.inquiry_ref, 'inquiry_origin', p_inquiry.origin)
            || CASE WHEN to_jsonb(p_inquiry)->>'test_batch' IS NULL THEN '{}'::jsonb
                ELSE jsonb_build_object('inquiry_test_batch', to_jsonb(p_inquiry)->>'test_batch', 'synthetic_benchmark', true) END
            || CASE WHEN p_previous_ref IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('previous_lead_id', p_previous_ref) END
    )
    ON CONFLICT (lower(btrim(email))) WHERE email IS NOT NULL DO NOTHING
    RETURNING * INTO v_lead;

    RETURN v_lead;
END;
$$;

-- Restore inquiry_staff_role and lead-ownership protection inside assert_inquiry_owner.
CREATE OR REPLACE FUNCTION public.assert_inquiry_owner(p_owner uuid, p_lead uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
    v_role text;
BEGIN
    IF p_owner IS NULL THEN
        RETURN;
    END IF;
    PERFORM 1 FROM public.profiles WHERE id = p_owner FOR SHARE;
    v_role := public.inquiry_staff_role(p_owner);
    IF COALESCE(v_role, '') NOT IN ('admin', 'sales_manager', 'sales_executive')
        OR (v_role = 'sales_executive' AND p_lead IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.leads WHERE id = p_lead AND assigned_to = p_owner
        ))
    THEN
        RAISE EXCEPTION 'Selected assignee lacks access to this inquiry or linked lead' USING ERRCODE = '22023';
    END IF;
END;
$$;

-- Rewrite record_inquiry using named composite record (eliminates positional ROW() 42804 crash),
-- restores safe re-engagement / reactivation without wiping email = NULL, enforces financial auth,
-- and supports 'Meeting' preferred_channel.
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
    v_can_view_financials boolean := false;
    v_sla_mins integer := 60;
    v_matched_id uuid;
    v_conflict boolean;
    v_received timestamptz;
    v_sla_due timestamptz;
    v_inquiry public.inquiries;
    v_tmp public.inquiries;
    v_lead public.leads;
    v_existing public.leads;
    v_bucket text;
    v_stage uuid;
    v_action text := 'NEEDS_REVIEW';
    v_outcome text := 'needs_review';
    v_clean_brief jsonb;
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
        OR (v_pref_channel IS NOT NULL AND v_pref_channel NOT IN ('Email', 'Phone', 'WhatsApp', 'Meeting', 'Any'))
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
        SELECT CASE
            WHEN role = 'admin' THEN true
            ELSE COALESCE((feature_permissions->>'can_view_financials')::boolean, false)
        END
        INTO v_can_view_financials
        FROM public.profiles
        WHERE id = v_actor;

        IF NOT COALESCE(v_can_view_financials, false) THEN
            v_expected_val := NULL;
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
    v_clean_brief := public.project_inquiry_brief(p_input->'brief')
        || jsonb_strip_nulls(jsonb_build_object('budget', nullif(btrim(p_input->>'budget_bracket'), '')));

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

    -- Persist the inquiry first so generated inquiry_ref exists cleanly before optional lead association.
    INSERT INTO public.inquiries (
        origin, original_channel, received_at, sla_due_at, name, email, phone, company, service_category, summary,
        brief, lead_id, outcome, state, assigned_to, created_by, preferred_channel, expected_value, priority
    )
    VALUES (
        v_origin, v_channel, v_received, v_sla_due, v_name, v_email, v_phone, v_company, p_input->>'service_category', v_summary,
        v_clean_brief, NULL, 'needs_review', 'new', v_owner, v_actor, v_pref_channel, v_expected_val, v_priority
    )
    RETURNING * INTO v_inquiry;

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
                IF v_mode = 'link' OR v_bucket IN ('open', 'potential') THEN
                    v_lead := v_existing;
                    v_outcome := 'linked';
                    v_action := 'MERGE_INQUIRY';
                    UPDATE public.leads
                    SET phone = COALESCE(nullif(btrim(phone), ''), v_phone),
                        company = COALESCE(nullif(btrim(company), ''), v_company),
                        inquiry_count = COALESCE(inquiry_count, 1) + 1,
                        priority = 'High',
                        brief_payload = brief_payload || v_clean_brief
                    WHERE id = v_lead.id;
                ELSIF v_bucket = 'lost' AND v_existing.updated_at >= now() - interval '90 days' THEN
                    SELECT status.id INTO v_stage FROM public.funnel_statuses AS status
                    WHERE status.id = 'b0000000-0000-0000-0000-000000000001' AND status.is_active AND status.bucket = 'open'
                    FOR SHARE;
                    v_lead := v_existing;
                    v_outcome := 'linked';
                    v_action := 'REACTIVATE_LEAD';
                    UPDATE public.leads
                    SET status_id = COALESCE(v_stage, status_id),
                        lost_reason = NULL,
                        phone = COALESCE(nullif(btrim(phone), ''), v_phone),
                        company = COALESCE(nullif(btrim(company), ''), v_company),
                        inquiry_count = COALESCE(inquiry_count, 1) + 1,
                        priority = 'High',
                        brief_payload = brief_payload || v_clean_brief
                    WHERE id = v_lead.id;
                ELSE
                    -- Converted client returning or legacy lead >90d: hold for review if email would collide cleanly,
                    -- or associate new re-engagement opportunity safely without wiping historical contact data.
                    IF v_email IS NOT NULL THEN
                        v_outcome := 'needs_review';
                        v_action := 'NEEDS_REVIEW';
                    ELSE
                        v_tmp := v_inquiry;
                        v_lead := public.create_inquiry_lead(v_tmp, p_input, v_existing.lead_id);
                        IF v_lead.id IS NULL THEN
                            v_outcome := 'needs_review';
                            v_action := 'NEEDS_REVIEW';
                        ELSE
                            v_outcome := 'created';
                            v_action := 'CREATE_NEW_REENGAGEMENT';
                        END IF;
                    END IF;
                END IF;
            END IF;
        END IF;

        IF v_lead.id IS NULL AND v_action <> 'NEEDS_REVIEW' AND (NOT v_conflict OR v_mode = 'create') AND v_mode <> 'link' THEN
            IF v_conflict THEN
                v_outcome := 'needs_review';
                v_action := 'NEEDS_REVIEW';
            ELSE
                v_tmp := v_inquiry;
                v_lead := public.create_inquiry_lead(v_tmp, p_input, NULL);
                IF v_lead.id IS NULL THEN
                    RAISE EXCEPTION 'A lead with this email already exists' USING ERRCODE = '23505';
                END IF;
                v_outcome := 'created';
                v_action := 'NEW_LEAD';
            END IF;
        END IF;
    END IF;

    IF v_lead.id IS NOT NULL THEN
        UPDATE public.inquiries
        SET lead_id = v_lead.id,
            outcome = v_outcome,
            state = 'reviewed',
            first_responded_at = v_received
        WHERE id = v_inquiry.id
        RETURNING * INTO v_inquiry;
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

-- Allow sales_executive (with ingestion + leads tabs) in find_inquiry_matches alongside admin/sales_manager.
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
    WHERE (SELECT public.current_inquiry_role()) IN ('admin', 'sales_manager', 'sales_executive')
      AND EXISTS (
        SELECT 1 FROM public.profiles AS caller
        WHERE caller.id = (SELECT auth.uid()) AND caller.status = 'active'
          AND (caller.role = 'admin' OR CASE
              WHEN cardinality(caller.allowed_tabs) > 0 THEN 'leads' = ANY (caller.allowed_tabs)
              ELSE caller.role IN ('sales_manager', 'sales_executive') END)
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

-- Allow corporate-domain and 9-digit suffix explicit lead verification in find_inquiry_lead without conflicts.
CREATE OR REPLACE FUNCTION public.find_inquiry_lead(p_email text, p_phone text, p_linked_lead_id uuid DEFAULT NULL)
RETURNS TABLE (lead_id uuid, conflicting_match boolean)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    WITH candidates AS (
        SELECT lead.id,
               lower(btrim(lead.email)) AS lead_email,
               nullif(regexp_replace(lead.phone, '[^0-9]', '', 'g'), '') AS lead_digits,
               split_part(lower(btrim(lead.email)), '@', 2) AS lead_domain,
               split_part(lower(btrim(p_email)), '@', 2) AS input_domain,
               lead.created_at
        FROM public.leads AS lead
        WHERE lead.brief_payload->>'synthetic_benchmark' IS DISTINCT FROM 'true'
          AND lead.brief_payload->>'simulated' IS DISTINCT FROM 'true'
          AND (
              (p_email IS NOT NULL AND lower(btrim(lead.email)) = p_email)
              OR (p_phone IS NOT NULL AND nullif(regexp_replace(lead.phone, '[^0-9]', '', 'g'), '') = p_phone)
              OR (
                  p_linked_lead_id IS NOT NULL AND lead.id = p_linked_lead_id AND (
                      (
                          p_email ~ '@'
                          AND split_part(lower(btrim(p_email)), '@', 2) NOT IN (
                              'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in',
                              'outlook.com', 'hotmail.com', 'live.com', 'icloud.com',
                              'proton.me', 'protonmail.com', 'aol.com'
                          )
                          AND split_part(lower(btrim(lead.email)), '@', 2) = split_part(lower(btrim(p_email)), '@', 2)
                      )
                      OR (
                          p_phone IS NOT NULL AND length(p_phone) >= 9
                          AND length(regexp_replace(lead.phone, '[^0-9]', '', 'g')) >= 9
                          AND right(regexp_replace(lead.phone, '[^0-9]', '', 'g'), 9) = right(p_phone, 9)
                      )
                  )
              )
          )
    ),
    conflict_flag AS (
        SELECT EXISTS (
            SELECT 1 FROM candidates
            WHERE (p_email IS NOT NULL AND lead_email IS NOT NULL AND lead_email <> p_email AND p_linked_lead_id IS NULL)
               OR (p_phone IS NOT NULL AND lead_digits IS NOT NULL AND lead_digits <> p_phone AND p_linked_lead_id IS NULL)
        ) AS has_conflict
    )
    SELECT
        COALESCE(
            CASE WHEN p_linked_lead_id IS NOT NULL THEN (SELECT c.id FROM candidates c WHERE c.id = p_linked_lead_id LIMIT 1) END,
            CASE WHEN NOT (SELECT has_conflict FROM conflict_flag) THEN (SELECT c.id FROM candidates c ORDER BY c.created_at DESC, c.id DESC LIMIT 1) END
        ) AS lead_id,
        (SELECT has_conflict FROM conflict_flag) AS conflicting_match;
$$;

-- Harden get_inquiry_duplicate_summary with sales_executive ownership, leads tab check, and test isolation.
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
    access AS (
        SELECT id,
               role,
               (
                   status = 'active'
                   AND role IN ('admin', 'sales_manager', 'sales_executive')
                   AND (role = 'admin' OR CASE
                       WHEN cardinality(allowed_tabs) > 0 THEN 'ingestion' = ANY(allowed_tabs)
                       ELSE role = 'sales_manager'
                   END)
               ) AS can_read_inquiries,
               (
                   status = 'active'
                   AND (role = 'admin' OR CASE
                       WHEN cardinality(allowed_tabs) > 0 THEN 'leads' = ANY(allowed_tabs)
                       ELSE role IN ('sales_manager', 'sales_executive')
                   END)
               ) AS can_read_leads
        FROM caller
    ),
    targets AS (
        SELECT i.id,
               nullif(lower(btrim(i.email)), '') AS email,
               nullif(regexp_replace(i.phone, '[^0-9]', '', 'g'), '') AS digits,
               i.lead_id,
               i.test_batch
        FROM public.inquiries i
        CROSS JOIN access a
        WHERE i.id = ANY((COALESCE(p_inquiry_ids, ARRAY[]::uuid[]))[1:100])
          AND a.can_read_inquiries
          AND (a.role IN ('admin', 'sales_manager') OR (a.role = 'sales_executive' AND i.assigned_to = a.id))
    )
    SELECT t.id AS inquiry_id,
           CASE WHEN (SELECT can_read_leads FROM access) THEN (
               SELECT count(*)::int FROM public.leads l
               WHERE t.lead_id IS NULL
                 AND t.test_batch IS NULL
                 AND COALESCE(l.brief_payload->>'synthetic_benchmark', 'false') <> 'true'
                 AND COALESCE(l.brief_payload->>'simulated', 'false') <> 'true'
                 AND (
                     (SELECT role FROM access) IN ('admin', 'sales_manager')
                     OR l.assigned_to = (SELECT id FROM access)
                 )
                 AND (
                     (t.email IS NOT NULL AND lower(btrim(l.email)) = t.email)
                     OR (
                         t.digits IS NOT NULL AND length(t.digits) >= 8
                         AND right(regexp_replace(l.phone, '[^0-9]', '', 'g'), 8) = right(t.digits, 8)
                     )
                 )
           ) ELSE 0 END AS matching_lead_count,
           (
               SELECT count(*)::int FROM public.inquiries p
               WHERE p.id <> t.id
                 AND p.archived_at IS NULL
                 AND p.state <> 'closed'
                 AND ((t.test_batch IS NULL AND p.test_batch IS NULL) OR (t.test_batch IS NOT NULL))
                 AND (
                     (SELECT role FROM access) IN ('admin', 'sales_manager')
                     OR p.assigned_to = (SELECT id FROM access)
                 )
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

-- Guard triage_inquiry against sales_executive transferring ownership and preserve unconverted lead rules.
CREATE OR REPLACE FUNCTION public.triage_inquiry(
    p_inquiry_id uuid, p_expected_updated_at timestamptz, p_state text, p_owner_id uuid, p_close_reason text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    v_inquiry public.inquiries;
    v_role text := COALESCE(public.inquiry_staff_role(auth.uid()), '');
    v_reason text := nullif(btrim(p_close_reason), '');
    v_event text;
BEGIN
    v_inquiry := public.lock_editable_inquiry(p_inquiry_id, p_expected_updated_at);
    IF v_inquiry.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'Archived inquiries cannot be modified' USING ERRCODE = '22023';
    END IF;
    IF p_state IS NULL OR p_state NOT IN ('new', 'reviewed', 'closed')
        OR (p_state = 'closed') IS DISTINCT FROM (v_reason IS NOT NULL)
        OR length(v_reason) > 500 OR v_reason ~ '[[:cntrl:]]' THEN
        RAISE EXCEPTION 'Invalid inquiry triage' USING ERRCODE = '22023';
    END IF;

    IF v_role = 'sales_executive' AND p_owner_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Sales executives cannot reassign inquiry ownership' USING ERRCODE = '42501';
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

        -- Sync linked non-converted Lead when assigning a concrete rep from admin/sales_manager triage.
        IF v_inquiry.lead_id IS NOT NULL
           AND v_role IN ('admin', 'sales_manager')
           AND p_owner_id IS NOT NULL
           AND v_inquiry.assigned_to IS DISTINCT FROM p_owner_id THEN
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

-- Harden promote_inquiry_to_lead: map Critical->High & Any->Email/Phone, enforce sales_executive ownership,
-- preserve existing inquiry expected_value when caller is non-financial, reject archived/closed inquiries,
-- and lock inquiry identity before insertion.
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
    v_role text := COALESCE(public.inquiry_staff_role(auth.uid()), '');
    v_source_id uuid;
    v_stage_id uuid;
    v_stage_bucket text;
    v_stage_label text;
    v_can_view_financials boolean := false;
    v_safe_value numeric := COALESCE(p_expected_value, 0);
    v_priority text := COALESCE(NULLIF(btrim(p_priority), ''), 'Medium');
    v_lead_priority text;
    v_lead_channel text;
    v_target_owner uuid;
    v_digits text;
    v_now timestamptz := clock_timestamp();
BEGIN
    v_inquiry := public.lock_editable_inquiry(p_inquiry_id, p_expected_updated_at);

    IF NOT public.inquiry_can_access_leads(auth.uid()) THEN
        RAISE EXCEPTION 'Lead access required to promote an inquiry' USING ERRCODE = '42501';
    END IF;

    IF v_inquiry.archived_at IS NOT NULL OR v_inquiry.state = 'closed' THEN
        RAISE EXCEPTION 'Archived or closed inquiries cannot be promoted' USING ERRCODE = '22023';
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
    v_lead_priority := CASE WHEN v_priority = 'Critical' THEN 'High' ELSE v_priority END;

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
        v_safe_value := COALESCE(v_inquiry.expected_value, 0);
    END IF;

    v_target_owner := COALESCE(p_assigned_to, v_inquiry.assigned_to);
    IF v_role = 'sales_executive' THEN
        IF v_target_owner IS DISTINCT FROM auth.uid() THEN
            RAISE EXCEPTION 'Sales executives can only promote leads assigned to themselves' USING ERRCODE = '42501';
        END IF;
    END IF;

    PERFORM public.assert_inquiry_owner(v_target_owner, NULL);

    v_digits := nullif(regexp_replace(v_inquiry.phone, '[^0-9]', '', 'g'), '');
    PERFORM public.lock_inquiry_identity(v_inquiry.email, v_digits);

    SELECT id INTO v_source_id
    FROM public.lead_sources
    WHERE is_active
      AND CASE
          WHEN v_inquiry.origin = 'manual' THEN name = 'Manual Inquiry'
          WHEN v_inquiry.origin = 'chat_pod' THEN name = 'Chat Pod'
          ELSE id = 'a0000000-0000-0000-0000-000000000001'
      END
    LIMIT 1;

    SELECT id, bucket, name INTO v_stage_id, v_stage_bucket, v_stage_label
    FROM public.funnel_statuses
    WHERE is_active
      AND bucket IN ('open', 'potential')
      AND lower(name) = lower(btrim(COALESCE(p_stage_name, 'New')))
    ORDER BY sort_order ASC
    LIMIT 1;

    IF v_stage_id IS NULL THEN
        RAISE EXCEPTION 'Selected target funnel stage is unavailable' USING ERRCODE = '22023';
    END IF;

    IF v_source_id IS NULL THEN
        RAISE EXCEPTION 'Lead source unavailable' USING ERRCODE = '55000';
    END IF;

    IF v_inquiry.email IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.leads l WHERE lower(btrim(l.email)) = lower(btrim(v_inquiry.email))
    ) THEN
        RAISE EXCEPTION 'A lead with this email already exists' USING ERRCODE = '23505';
    END IF;

    v_lead_channel := COALESCE(NULLIF(btrim(v_inquiry.preferred_channel), ''), '');
    IF v_lead_channel NOT IN ('Phone', 'WhatsApp', 'Email', 'Meeting') THEN
        v_lead_channel := CASE WHEN v_inquiry.email IS NOT NULL THEN 'Email' ELSE 'Phone' END;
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
        v_lead_channel,
        v_safe_value,
        v_lead_priority,
        p_next_follow_up,
        COALESCE(NULLIF(btrim(p_notes), ''), v_inquiry.summary),
        v_source_id,
        COALESCE(v_inquiry.original_channel, v_inquiry.origin),
        v_stage_id,
        v_target_owner,
        public.project_inquiry_brief(v_inquiry.brief) || jsonb_build_object('inquiry_ref', v_inquiry.inquiry_ref, 'inquiry_origin', v_inquiry.origin)
    )
    RETURNING * INTO v_lead;

    UPDATE public.inquiries
    SET lead_id = v_lead.id,
        outcome = 'created',
        state = 'reviewed',
        assigned_to = v_target_owner,
        expected_value = CASE WHEN COALESCE(v_can_view_financials, false) THEN v_safe_value ELSE expected_value END,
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
            'stage_name', v_stage_label,
            'assigned_to', v_target_owner
        )
    );

    INSERT INTO public.lead_activities (lead_id, actor_id, activity_type, description, metadata)
    VALUES (
        v_lead.id, auth.uid(), 'system_event',
        'Promoted directly from website inquiry triage',
        jsonb_build_object('inquiry_id', v_inquiry.id, 'origin', v_inquiry.origin, 'stage', v_stage_label)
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

-- Harden unlink_inquiry_lead against archived/closed inquiries.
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
    IF v_inquiry.archived_at IS NOT NULL OR v_inquiry.state = 'closed' THEN
        RAISE EXCEPTION 'Archived or closed inquiries cannot be unlinked' USING ERRCODE = '22023';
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

-- Fix bulk_triage_inquiries: only log activity for actually updated rows, enforce non-null owner on assign, sync open leads.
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
    v_updated_ids uuid[] := ARRAY[]::uuid[];
BEGIN
    IF v_role NOT IN ('admin', 'sales_manager') THEN
        RAISE EXCEPTION 'Bulk triage access denied' USING ERRCODE = '42501';
    END IF;

    IF p_action NOT IN ('mark_reviewed', 'assign', 'close', 'archive_test') OR array_length(p_inquiry_ids, 1) IS NULL THEN
        RAISE EXCEPTION 'Invalid bulk triage request' USING ERRCODE = '22023';
    END IF;

    IF p_action = 'assign' THEN
        IF p_assigned_to IS NULL THEN
            RAISE EXCEPTION 'An assignee is required for bulk assignment' USING ERRCODE = '22023';
        END IF;
        PERFORM public.assert_inquiry_owner(p_assigned_to, NULL);

        WITH updated AS (
            UPDATE public.inquiries
            SET assigned_to = p_assigned_to,
                state = CASE WHEN state = 'new' THEN 'reviewed' ELSE state END,
                first_responded_at = COALESCE(first_responded_at, v_now),
                updated_at = greatest(v_now, updated_at + interval '1 microsecond')
            WHERE id = ANY(p_inquiry_ids) AND archived_at IS NULL
            RETURNING id, lead_id
        )
        SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_updated_ids FROM updated;

        UPDATE public.leads AS l
        SET assigned_to = p_assigned_to
        FROM public.inquiries AS i
        WHERE i.id = ANY(v_updated_ids)
          AND i.lead_id = l.id
          AND l.converted_at IS NULL;
    ELSIF p_action = 'mark_reviewed' THEN
        WITH updated AS (
            UPDATE public.inquiries
            SET state = 'reviewed',
                close_reason = NULL,
                first_responded_at = COALESCE(first_responded_at, v_now),
                updated_at = greatest(v_now, updated_at + interval '1 microsecond')
            WHERE id = ANY(p_inquiry_ids) AND archived_at IS NULL
            RETURNING id
        )
        SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_updated_ids FROM updated;
    ELSIF p_action = 'close' THEN
        IF v_reason IS NULL OR length(v_reason) > 500 THEN
            RAISE EXCEPTION 'A close reason is required' USING ERRCODE = '22023';
        END IF;
        WITH updated AS (
            UPDATE public.inquiries
            SET state = 'closed',
                close_reason = v_reason,
                first_responded_at = COALESCE(first_responded_at, v_now),
                updated_at = greatest(v_now, updated_at + interval '1 microsecond')
            WHERE id = ANY(p_inquiry_ids) AND archived_at IS NULL
            RETURNING id
        )
        SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_updated_ids FROM updated;
    ELSIF p_action = 'archive_test' THEN
        WITH updated AS (
            UPDATE public.inquiries
            SET archived_at = v_now,
                updated_at = greatest(v_now, updated_at + interval '1 microsecond')
            WHERE id = ANY(p_inquiry_ids) AND test_batch IS NOT NULL AND archived_at IS NULL
            RETURNING id
        )
        SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_updated_ids FROM updated;
    END IF;

    v_count := COALESCE(array_length(v_updated_ids, 1), 0);

    IF v_count > 0 THEN
        INSERT INTO public.inquiry_activity (inquiry_id, actor_id, event_type, metadata)
        SELECT unnested_id, auth.uid(), 'bulk_triaged',
               jsonb_build_object('action', p_action, 'assigned_to', p_assigned_to, 'close_reason', v_reason)
        FROM unnest(v_updated_ids) AS unnested_id;
    END IF;

    RETURN jsonb_build_object('updated_count', v_count, 'action', p_action);
END;
$$;

-- Fix log_inquiry_touchpoint mapping to exact lead_activities_activity_type_check enum values
-- and reject archived/closed inquiries.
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
    IF v_inquiry.archived_at IS NOT NULL OR v_inquiry.state = 'closed' THEN
        RAISE EXCEPTION 'Touchpoints cannot be logged on archived or closed inquiries' USING ERRCODE = '22023';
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
                 WHEN p_channel = 'whatsapp' THEN 'whatsapp_sent'
                 WHEN p_channel = 'meeting' THEN 'meeting_notes'
                 ELSE 'note_added' END,
            CASE WHEN p_channel = 'email' THEN '[Email] ' || v_clean_summary ELSE v_clean_summary END,
            jsonb_build_object('inquiry_id', v_inquiry.id, 'channel', p_channel)
        );
    END IF;

    RETURN jsonb_build_object('id', v_inquiry.id, 'first_responded_at', v_inquiry.first_responded_at, 'updated_at', v_inquiry.updated_at);
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
