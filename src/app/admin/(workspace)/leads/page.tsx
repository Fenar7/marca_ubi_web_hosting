/**
 * @file page.tsx
 * @description Commercial Deals & Inquiries Workspace (/admin/leads).
 *              Server Component executing parallel streaming queries across active client engagements,
 *              deal valuations, pipeline stage state machines, and staff assignments.
 *              Wrapped in React 19 Suspense boundary with zero-CLS LeadsTableSkeleton fallback.
 * @module app/admin/(workspace)/leads/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { Suspense } from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCachedCallerProfile } from '@/app/lib/supabase/server';
import { ROLE_DEFAULT_TABS, type CrmUserRole, type FunnelBucket } from '@/types/crm';
import { dashboardFeature } from '@/app/admin/lib/dashboardContracts';
import { isCrmReadRole } from '@/app/lib/team-permissions-config';
import { buildCommercialSearchFilter } from '@/app/admin/lib/commercialSearch';
import { getCrmDirectoryListWithMeta } from '@/app/admin/lib/crmDirectory';
import { LeadsTableSkeleton, type InlineStatusOption } from '@/app/admin/components/LeadsTable';
import { ResultPagination } from '@/app/admin/components/LeadsTable/ResultPagination';
import { LeadsWorkspaceClient, type HydratedLeadItem } from './LeadsWorkspaceClient';
import { NewLeadHeaderButton } from './NewLeadHeaderButton';
import type { FilterDropdownOption } from '@/app/admin/components/FilterActionBar';
import styles from './leads.module.scss';

export const metadata: Metadata = {
  title: 'Inbound Leads | Marca Ubi Enterprise CRM',
  robots: {
    index: false,
    follow: false,
  },
};

interface FilterableLeadQuery<TResult = unknown> {
  eq(column: string, value: string): FilterableLeadQuery<TResult>;
  ilike(column: string, pattern: string): FilterableLeadQuery<TResult>;
  in(column: string, values: readonly string[]): FilterableLeadQuery<TResult>;
  not(column: string, operator: string, value: null): FilterableLeadQuery<TResult>;
  lt(column: string, value: string): FilterableLeadQuery<TResult>;
  or(filters: string): FilterableLeadQuery<TResult>;
  order(
    column: string,
    opts?: { ascending?: boolean; nullsFirst?: boolean }
  ): FilterableLeadQuery<TResult>;
  range(from: number, to: number): PromiseLike<TResult>;
}

interface LeadQueryResponse {
  data: unknown[] | null;
  error: { code?: string; message: string } | null;
  count: number | null;
}

interface LeadsWorkspaceCountsRow {
  all_count: number;
  active_count: number;
  open_count: number;
  potential_count: number;
  converted_count: number;
  lost_count: number;
  overdue_count: number;
  pipeline_value: number;
}

const SORTABLE_LEAD_COLUMNS: Record<string, string> = {
  lead_id: 'lead_id',
  name: 'name',
  service_category: 'service_category',
  expected_value: 'expected_value',
  priority: 'priority',
  next_follow_up: 'next_follow_up',
  created_at: 'created_at',
};

const VALID_BUCKETS = ['all', 'active', 'open', 'potential', 'converted', 'lost', 'overdue'] as const;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SYNTHETIC_EXCLUSION = 'brief_payload->synthetic_benchmark.is.null,brief_payload->>synthetic_benchmark.neq.true';

interface AdminLeadsPageProps {
  searchParams?: Promise<{
    id?: string;
    leadId?: string;
    stage?: string;
    assigned_to?: string;
    bucket?: string;
    source?: string;
    priority?: string;
    search?: string;
    q?: string;
    action?: string;
    sort?: string;
    dir?: string;
    error?: string;
    page?: string;
  }>;
}

interface LeadsWorkspaceLoaderProps {
  role: CrmUserRole;
  canViewFinancials: boolean;
  page: number;
  pageSize: number;
  bucket?: string;
  stage?: string;
  assignedTo?: string;
  source?: string;
  priority?: string;
  rawSearch?: string;
  searchFilter: string | null;
  searchError: string | null;
  invalidFilter: boolean;
  resolvedSortColumn: string;
  sortAscending: boolean;
  hasErrorBanner: boolean;
}

/**
 * Streams the leads table, filter catalogs, and single-scan bucket counts inside `<Suspense>`
 * so the page shell and header render immediately without blocking on database round-trips.
 */
async function LeadsWorkspaceLoader({
  role,
  canViewFinancials,
  page,
  pageSize,
  bucket,
  stage,
  assignedTo,
  source,
  priority,
  rawSearch,
  searchFilter,
  searchError,
  invalidFilter,
  resolvedSortColumn,
  sortAscending,
  hasErrorBanner,
}: LeadsWorkspaceLoaderProps): Promise<React.ReactElement> {
  if (invalidFilter) {
    return (
      <div className={styles.loadError} role="alert">
        <span>A filter in this link is invalid. Open the leads page without filters to try again.</span>
        <Link href="/admin/leads" className={styles.retryLink}>Clear filters</Link>
      </div>
    );
  }

  const { supabase } = await getCachedCallerProfile();
  const nowIso = new Date().toISOString();
  const requestNowMs = Date.parse(nowIso);
  const todayDate = nowIso.slice(0, 10);

  function applyBaseLeadFilters<TResult>(
    q: FilterableLeadQuery<TResult>,
    includeBucket = true
  ): FilterableLeadQuery<TResult> {
    let query = q;
    if (stage) query = query.eq('status_id', stage);
    if (assignedTo) query = query.eq('assigned_to', assignedTo);
    if (source) query = query.eq('lead_source_id', source);
    if (priority) query = query.ilike('priority', priority);

    const orGroups: string[] = [`or(${SYNTHETIC_EXCLUSION})`];
    if (searchFilter) {
      orGroups.push(`or(${searchFilter})`);
    }

    if (includeBucket && bucket && bucket !== 'all') {
      if (bucket === 'overdue') {
        query = query
          .in('funnel_statuses.bucket', ['open', 'potential'])
          .not('next_follow_up', 'is', null)
          .lt('next_follow_up', nowIso);
        orGroups.push(`or(revisit_date.is.null,revisit_date.lte.${todayDate})`);
      } else if (bucket === 'active') {
        // 'active' corresponds 1:1 to Open Leads triage (open + potential buckets)
        query = query.in('funnel_statuses.bucket', ['open', 'potential']);
      } else {
        query = query.eq('funnel_statuses.bucket', bucket);
      }
    }

    if (orGroups.length === 1) {
      query = query.or(SYNTHETIC_EXCLUSION);
    } else {
      query = query.or(`and(${orGroups.join(',')})`);
    }
    return query;
  }

  // Omit expected_value from the database projection when financial visibility is denied.
  const leadColumns = canViewFinancials
    ? 'id, lead_id, name, company, phone, email, preferred_channel, service_category, expected_value, priority, status_id, assigned_to, lead_source_id, next_follow_up, revisit_date, created_at, funnel_statuses!inner(id, name, bucket, color_code, sort_order)'
    : 'id, lead_id, name, company, phone, email, preferred_channel, service_category, priority, status_id, assigned_to, lead_source_id, next_follow_up, revisit_date, created_at, funnel_statuses!inner(id, name, bucket, color_code, sort_order)';

  const leadsQuery = applyBaseLeadFilters<LeadQueryResponse>(
    supabase.from('leads').select(leadColumns, { count: 'exact' }) as unknown as FilterableLeadQuery<LeadQueryResponse>,
    true
  );

  const countsRpcPromise =
    hasErrorBanner || Boolean(searchError)
      ? Promise.resolve({ data: null, error: null })
      : supabase.rpc('get_leads_workspace_counts', {
          p_stage_id: stage ?? null,
          p_assigned_to: assignedTo ?? null,
          p_source_id: source ?? null,
          p_priority: priority ?? null,
          p_search: rawSearch?.trim() || null,
        });

  const [sourcesRes, directoryRes, statusesRes, leadsRes, countsRpcRes] = await Promise.all([
    supabase
      .from('lead_sources')
      .select('id, name, color_code')
      .order('name'),
    getCrmDirectoryListWithMeta(supabase, undefined, role),
    supabase
      .from('funnel_statuses')
      .select('id, name, bucket, color_code, sort_order')
      .eq('is_active', true)
      .order('sort_order', { ascending: true }),
    leadsQuery
      .order(resolvedSortColumn, { ascending: sortAscending, nullsFirst: false })
      .order('id', { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1),
    countsRpcPromise,
  ]);

  if (leadsRes.error) {
    console.error('[leads-workspace] Failed to load leads:', {
      code: leadsRes.error.code,
      message: leadsRes.error.message,
    });
  }
  if (statusesRes.error) {
    console.error('[leads-workspace] Failed to load stages:', {
      code: statusesRes.error.code,
      message: statusesRes.error.message,
    });
  }
  if (sourcesRes.error) {
    console.error('[leads-workspace] Lead source filters unavailable:', {
      code: sourcesRes.error.code,
      message: sourcesRes.error.message,
    });
  }
  if (countsRpcRes.error) {
    console.error('[leads-workspace] Failed to load workspace counts RPC:', {
      code: countsRpcRes.error.code,
      message: countsRpcRes.error.message,
    });
  }

  if (leadsRes.error || statusesRes.error) {
    return (
      <div className={styles.loadError} role="alert">
        <span>
          {leadsRes.error
            ? `Lead records could not be loaded${leadsRes.error.code ? ` (${leadsRes.error.code})` : ''}.`
            : `Pipeline stages could not be loaded${statusesRes.error?.code ? ` (${statusesRes.error.code})` : ''}.`}
        </span>
        <Link href="/admin/leads" className={styles.retryLink}>Reload leads</Link>
      </div>
    );
  }

  const { members: directoryMembers, incomplete: directoryIncomplete } = directoryRes;

  const availableSources: FilterDropdownOption[] = (sourcesRes.data || []).map((s) => ({
    id: s.id,
    label: s.name,
    colorCode: s.color_code,
  }));

  const availableAssignees: FilterDropdownOption[] = directoryMembers.map((p) => {
    const initials = p.full_name
      ? p.full_name
          .split(' ')
          .filter(Boolean)
          .map((n: string) => n[0])
          .join('')
          .substring(0, 2)
          .toUpperCase()
      : 'MU';

    return {
      id: p.id,
      label: p.full_name,
      avatarText: initials,
    };
  });

  const availableStatuses: InlineStatusOption[] = (statusesRes.data || []).map((s) => ({
    id: s.id,
    name: s.name,
    bucket: s.bucket as FunnelBucket,
    color_code: s.color_code || '#111111',
    sort_order: s.sort_order,
  }));

  const ownerNameById = new Map(directoryMembers.map((member) => [member.id, member.full_name]));
  const sourceById = new Map((sourcesRes.data || []).map((s) => [s.id, s]));

  const rawLeadRows = (leadsRes.data || []) as unknown as Array<{
    id: string;
    lead_id: string;
    name: string;
    company: string | null;
    phone: string | null;
    email: string | null;
    preferred_channel: string | null;
    service_category: string | null;
    expected_value?: number | string | null;
    priority: string | null;
    status_id: string;
    assigned_to: string | null;
    lead_source_id: string;
    next_follow_up: string | null;
    revisit_date: string | null;
    created_at: string;
    funnel_statuses?: unknown;
  }>;

  const leads: HydratedLeadItem[] = rawLeadRows.map((l) => {
    const statusData = l.funnel_statuses as {
      id?: string;
      name?: string;
      bucket?: FunnelBucket;
      color_code?: string;
      sort_order?: number;
    } | null;

    const sourceData = sourceById.get(l.lead_source_id);

    return {
      id: l.id,
      lead_id: l.lead_id,
      name: l.name,
      company: l.company,
      phone: l.phone,
      email: l.email,
      preferred_channel: l.preferred_channel || 'Email',
      service_category: l.service_category || 'Creative Agency',
      expected_value: canViewFinancials ? Number(l.expected_value) || 0 : 0,
      priority: l.priority || 'Medium',
      status_id: l.status_id,
      status_name: statusData?.name || 'Active Deal',
      status_color: statusData?.color_code || '#111111',
      bucket: statusData?.bucket || 'open',
      assigned_to: l.assigned_to,
      assigned_to_name: l.assigned_to
        ? ownerNameById.get(l.assigned_to) || 'Owner unavailable'
        : 'Unassigned',
      lead_source_id: l.lead_source_id,
      lead_source_name: sourceData?.name || null,
      lead_source_color: sourceData?.color_code || null,
      next_follow_up: l.next_follow_up,
      revisit_date: l.revisit_date,
      created_at: l.created_at,
    };
  });

  const missingOwnerDetails =
    directoryIncomplete &&
    (directoryMembers.length === 0 || leads.some((lead) => lead.assigned_to && !ownerNameById.has(lead.assigned_to)));
  const unavailableDetails = [sourcesRes.error && 'Sources', missingOwnerDetails && 'Owner names'].filter(Boolean);
  const lookupNotice = unavailableDetails.length ? `${unavailableDetails.join(' and ')} unavailable.` : undefined;

  const rawCounts =
    !countsRpcRes.error && countsRpcRes.data
      ? (countsRpcRes.data as LeadsWorkspaceCountsRow)
      : null;

  // Fall back to current-page aggregates only if the counts RPC fails so UI remains operational.
  const totalInquiries = rawCounts ? Number(rawCounts.all_count) : (leadsRes.count ?? leads.length);
  const activeTriageCount = rawCounts
    ? Number(rawCounts.active_count)
    : leads.filter((l) => l.bucket === 'open' || l.bucket === 'potential').length;
  const overdueCount = rawCounts
    ? Number(rawCounts.overdue_count)
    : leads.filter(
        (l) =>
          l.next_follow_up &&
          new Date(l.next_follow_up).getTime() < requestNowMs &&
          l.bucket !== 'converted' &&
          l.bucket !== 'lost'
      ).length;
  const totalPipelineValue = canViewFinancials
    ? rawCounts
      ? Number(rawCounts.pipeline_value)
      : leads
          .filter((l) => l.bucket === 'open' || l.bucket === 'potential')
          .reduce((sum, l) => sum + (l.expected_value || 0), 0)
    : 0;

  const globalBucketCounts = rawCounts
    ? {
        all: Number(rawCounts.all_count),
        active: Number(rawCounts.active_count),
        open: Number(rawCounts.open_count),
        potential: Number(rawCounts.potential_count),
        converted: Number(rawCounts.converted_count),
        lost: Number(rawCounts.lost_count),
        overdue: Number(rawCounts.overdue_count),
      }
    : undefined;

  const telemetryMetrics = {
    totalInquiries,
    activeTriageCount,
    overdueCount,
    totalPipelineValue,
  };

  return (
    <>
      {searchError && <p className={styles.loadError} role="alert">{searchError}</p>}
      <LeadsWorkspaceClient
        initialLeads={searchError ? [] : leads}
        availableSources={availableSources}
        availableAssignees={availableAssignees}
        availableStatuses={availableStatuses}
        userRole={role}
        telemetryMetrics={telemetryMetrics}
        globalBucketCounts={globalBucketCounts}
        canViewFinancials={canViewFinancials}
        lookupNotice={lookupNotice}
        pagination={
          !searchError && (
            <ResultPagination
              page={page}
              pageSize={pageSize}
              loadedCount={leads.length}
              totalCount={leadsRes.count}
              scopeDescription="Metrics and bucket counts reflect the full matching workspace."
            />
          )
        }
      />
    </>
  );
}

export default async function AdminLeadsPage(
  props: AdminLeadsPageProps
): Promise<React.ReactElement> {
  // Await Next.js 16 dynamic search parameters.
  // Legacy ?leadId= and ?id= deep links redirect to the dedicated full-page lead workspace.
  const resolvedSearchParams = props.searchParams ? await props.searchParams : undefined;
  const requestedPage = Number(resolvedSearchParams?.page ?? '1');
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100000 ? requestedPage : 1;
  const pageSize = 100;
  if (resolvedSearchParams?.leadId) {
    redirect(`/admin/leads/${resolvedSearchParams.leadId}`);
  }
  if (resolvedSearchParams?.id) {
    redirect(`/admin/leads/${encodeURIComponent(resolvedSearchParams.id)}`);
  }

  // Request-deduplicated auth + profile guard shared with AdminWorkspaceLayout.
  const { user, profile } = await getCachedCallerProfile();

  if (!user) {
    redirect('/admin/login?next=%2Fadmin%2Fleads');
  }

  if (!profile || profile.status !== 'active') {
    redirect('/admin/login?error=account_suspended');
  }

  if (profile.account_domain === 'client_hub') {
    redirect('/hub');
  }

  if (!isCrmReadRole(profile.role)) {
    redirect('/admin/login?error=unauthorized_role_access');
  }

  const role = profile.role;
  const allowedTabs = profile.allowed_tabs;
  const hasLeadsAccess =
    role === 'admin' ||
    (Array.isArray(allowedTabs) && allowedTabs.length > 0
      ? allowedTabs.includes('leads')
      : Boolean(ROLE_DEFAULT_TABS[role]?.leads));

  if (!hasLeadsAccess) {
    redirect('/admin?error=unauthorized_role_access');
  }

  const { bucket, stage, assigned_to: assignedTo, source, priority } = resolvedSearchParams ?? {};
  const rawSearch = resolvedSearchParams?.search ?? resolvedSearchParams?.q;
  const search = buildCommercialSearchFilter(rawSearch);
  const invalidFilter =
    [stage, assignedTo, source].some((value) => value && !UUID_REGEX.test(value)) ||
    Boolean(priority && !['high', 'medium', 'low'].includes(priority.toLowerCase())) ||
    Boolean(bucket && !VALID_BUCKETS.includes(bucket as (typeof VALID_BUCKETS)[number]));

  const canViewFinancials = dashboardFeature(role, profile.feature_permissions, 'can_view_financials');
  const requestedSort = resolvedSearchParams?.sort;
  const resolvedSortColumn =
    requestedSort &&
    SORTABLE_LEAD_COLUMNS[requestedSort] &&
    (canViewFinancials || requestedSort !== 'expected_value')
      ? SORTABLE_LEAD_COLUMNS[requestedSort]
      : 'created_at';
  const sortAscending = resolvedSearchParams?.dir === 'asc';
  const hasErrorBanner = Boolean(resolvedSearchParams?.error);

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h1 className={styles.pageTitle}>Inbound leads</h1>
        <NewLeadHeaderButton userRole={role} />
      </header>

      <Suspense fallback={<LeadsTableSkeleton rowCount={8} />}>
        <LeadsWorkspaceLoader
          role={role}
          canViewFinancials={canViewFinancials}
          page={page}
          pageSize={pageSize}
          bucket={bucket}
          stage={stage}
          assignedTo={assignedTo}
          source={source}
          priority={priority}
          rawSearch={rawSearch}
          searchFilter={search.filter}
          searchError={search.error}
          invalidFilter={invalidFilter}
          resolvedSortColumn={resolvedSortColumn}
          sortAscending={sortAscending}
          hasErrorBanner={hasErrorBanner}
        />
      </Suspense>
    </div>
  );
}
