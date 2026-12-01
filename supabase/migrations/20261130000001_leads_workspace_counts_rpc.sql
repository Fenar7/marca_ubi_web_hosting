-- Migration: 20261130000001_leads_workspace_counts_rpc.sql
-- Description: Single-scan SECURITY DEFINER RPC for /admin/leads workspace bucket counts
--              and role-gated pipeline valuation, replacing 6 head count queries and
--              sequential page-folding loops.
-- Author: Fenar7 <86710532+Fenar7@users.noreply.github.com>

CREATE OR REPLACE FUNCTION public.get_leads_workspace_counts(
  p_stage_id uuid DEFAULT NULL,
  p_assigned_to uuid DEFAULT NULL,
  p_source_id uuid DEFAULT NULL,
  p_priority text DEFAULT NULL,
  p_search text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text;
  v_status text;
  v_feature_permissions jsonb;
  v_can_view_financials boolean;
  v_priority text;
  v_search text;
  v_search_pattern text;
  v_result jsonb;
BEGIN
  -- Enforce authenticated active CRM role boundary at the database layer.
  SELECT p.role, p.status, p.feature_permissions
  INTO v_role, v_status, v_feature_permissions
  FROM public.profiles p
  WHERE p.id = auth.uid();

  IF NOT FOUND
     OR v_status IS DISTINCT FROM 'active'
     OR v_role IS NULL
     OR v_role NOT IN ('admin', 'sales_manager', 'sales_executive', 'viewer') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  -- Enforce financial visibility inside SQL so restricted roles never receive pipeline valuations.
  v_can_view_financials := (v_role IN ('admin', 'sales_manager'));
  IF v_role <> 'admin' AND v_feature_permissions IS NOT NULL THEN
    IF (v_feature_permissions->>'can_view_financials') = 'false' THEN
      v_can_view_financials := false;
    ELSIF (v_feature_permissions->>'can_view_financials') = 'true' THEN
      v_can_view_financials := true;
    END IF;
  END IF;

  v_priority := NULLIF(BTRIM(p_priority), '');
  v_search := NULLIF(BTRIM(p_search), '');

  IF v_search IS NOT NULL THEN
    v_search_pattern := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  ELSE
    v_search_pattern := NULL;
  END IF;

  SELECT jsonb_build_object(
    'all_count', COUNT(*),
    'active_count', COUNT(*) FILTER (WHERE fs.bucket IN ('open', 'potential')),
    'open_count', COUNT(*) FILTER (WHERE fs.bucket = 'open'),
    'potential_count', COUNT(*) FILTER (WHERE fs.bucket = 'potential'),
    'converted_count', COUNT(*) FILTER (WHERE fs.bucket = 'converted'),
    'lost_count', COUNT(*) FILTER (WHERE fs.bucket = 'lost'),
    'overdue_count', COUNT(*) FILTER (
      WHERE fs.bucket IN ('open', 'potential')
        AND l.next_follow_up IS NOT NULL
        AND l.next_follow_up < NOW()
        AND (l.revisit_date IS NULL OR l.revisit_date <= CURRENT_DATE)
    ),
    'pipeline_value', CASE
      WHEN v_can_view_financials THEN COALESCE(
        SUM(l.expected_value) FILTER (
          WHERE fs.bucket IN ('open', 'potential')
            AND l.expected_value IS NOT NULL
            AND l.expected_value >= 0
        ),
        0
      )
      ELSE 0
    END
  )
  INTO v_result
  FROM public.leads l
  JOIN public.funnel_statuses fs ON fs.id = l.status_id
  WHERE (l.brief_payload->'synthetic_benchmark' IS NULL OR l.brief_payload->>'synthetic_benchmark' != 'true')
    AND (p_stage_id IS NULL OR l.status_id = p_stage_id)
    AND (p_assigned_to IS NULL OR l.assigned_to = p_assigned_to)
    AND (p_source_id IS NULL OR l.lead_source_id = p_source_id)
    AND (v_priority IS NULL OR LOWER(l.priority) = LOWER(v_priority))
    AND (
      v_search_pattern IS NULL
      OR l.name ILIKE v_search_pattern ESCAPE '\'
      OR l.company ILIKE v_search_pattern ESCAPE '\'
      OR l.lead_id ILIKE v_search_pattern ESCAPE '\'
      OR l.email ILIKE v_search_pattern ESCAPE '\'
      OR l.phone ILIKE v_search_pattern ESCAPE '\'
    );

  RETURN COALESCE(
    v_result,
    jsonb_build_object(
      'all_count', 0,
      'active_count', 0,
      'open_count', 0,
      'potential_count', 0,
      'converted_count', 0,
      'lost_count', 0,
      'overdue_count', 0,
      'pipeline_value', 0
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_leads_workspace_counts(uuid, uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_leads_workspace_counts(uuid, uuid, uuid, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
