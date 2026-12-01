/**
 * @file 20261201000003_record_inquiry_lead_creation_repair.sql
 * @description Round 2 CTO security & SQL repair: restores brand-new lead creation in
 *              record_inquiry (replacing v_action <> 'NEEDS_REVIEW' guard with explicit
 *              v_hold_for_review flag) and strips unauthorized expected_value before
 *              invoking create_inquiry_lead.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

BEGIN;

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
    v_effective_input jsonb := p_input;
    v_can_view_financials boolean := false;
    v_sla_mins integer := 60;
    v_matched_id uuid;
    v_conflict boolean;
    v_hold_for_review boolean := false;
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
            v_effective_input := p_input - 'expected_value';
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
                    -- Converted client returning or legacy lead >90d: hold for review if email would collide,
                    -- or associate a new re-engagement opportunity safely without wiping historical contact data.
                    IF v_email IS NOT NULL THEN
                        v_hold_for_review := true;
                        v_outcome := 'needs_review';
                        v_action := 'NEEDS_REVIEW';
                    ELSE
                        v_tmp := v_inquiry;
                        v_lead := public.create_inquiry_lead(v_tmp, v_effective_input, v_existing.lead_id);
                        IF v_lead.id IS NULL THEN
                            v_hold_for_review := true;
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

        IF v_lead.id IS NULL AND NOT v_hold_for_review AND (NOT v_conflict OR v_mode = 'create') AND v_mode <> 'link' THEN
            IF v_conflict THEN
                v_outcome := 'needs_review';
                v_action := 'NEEDS_REVIEW';
            ELSE
                v_tmp := v_inquiry;
                v_lead := public.create_inquiry_lead(v_tmp, v_effective_input, NULL);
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

NOTIFY pgrst, 'reload schema';

COMMIT;
