import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getCachedCallerProfile } from '@/app/lib/supabase/server';
import { getCrmDirectoryListWithMeta } from '@/app/admin/lib/crmDirectory';
import { dashboardFeature } from '@/app/admin/lib/dashboardContracts';
import { duplicateSummarySchema } from '@/app/lib/inquiry-schemas';
import { ROLE_DEFAULT_TABS } from '@/types/crm';
import { IngestionWorkspaceClient } from './components/IngestionWorkspaceClient';
import {
  canAssignInquiryOwner,
  inboxHref,
  inquiryCursor,
  readInboxFilters,
  slaAttentionThresholdIso,
  type FunnelStageOption,
  type InboxQuery,
  type InquiryRow,
} from './inquiryView';
import styles from './ingestion.module.scss';

export const metadata: Metadata = {
  title: 'Inquiries | Marca Ubi CRM',
  robots: { index: false, follow: false },
};

const PAGE_SIZE = 25;

const BASE_ROW_FIELDS =
  'id,inquiry_ref,origin,original_channel,received_at,sla_due_at,first_responded_at,name,company,email,phone,service_category,preferred_channel,priority,summary,state,assigned_to,lead_id,is_historical,test_batch,updated_at,close_reason';

export interface InquiryHistory {
  id: string;
  event_type:
    | 'received'
    | 'linked'
    | 'triaged'
    | 'backfilled'
    | 'assigned'
    | 'unlinked'
    | 'promoted'
    | 'bulk_triaged'
    | 'touchpoint_logged';
  created_at: string;
}

interface InboxPageProps {
  searchParams: Promise<InboxQuery>;
}

/**
 * Renders the Inquiries command desk (/admin/ingestion).
 * All queries execute under the caller's authenticated Supabase RLS boundary.
 * KPI counts and table rows share the exact same live/test and non-archived population scope.
 */
export default async function AdminIngestionPage({
  searchParams,
}: InboxPageProps) {
  const [{ supabase, user, profile, error: profileError }, query] =
    await Promise.all([getCachedCallerProfile(), searchParams]);

  if (!user) redirect('/admin/login?next=%2Fadmin%2Fingestion');

  if (profileError) {
    console.error('[inquiries] Profile lookup failed', profileError.code);
    return (
      <section className={styles.errorBanner} role="alert">
        <h1>Inquiries unavailable</h1>
        <p>
          Your workspace permissions could not be verified right now. Navigation
          remains available.
        </p>
        <div className={styles.errorActions}>
          <Link href="/admin/ingestion" className={styles.retryLink}>
            Retry
          </Link>
          <Link href="/admin" className={styles.secondaryLink}>
            Back to Overview
          </Link>
        </div>
      </section>
    );
  }

  if (!profile || profile.status !== 'active') {
    redirect('/admin/login?error=account_suspended');
  }

  if (profile.account_domain === 'client_hub') {
    redirect('/hub');
  }

  const { isCrmReadRole } = await import('@/app/lib/team-permissions-config');
  if (!isCrmReadRole(profile.role)) {
    redirect('/admin/login?error=unauthorized_role_access');
  }

  const role = profile.role;
  const tabs = profile.allowed_tabs as string[] | null;
  const hasTab = (tab: 'ingestion' | 'leads') =>
    role === 'admin' ||
    (tabs?.length
      ? tabs.includes(tab)
      : Boolean(ROLE_DEFAULT_TABS[role]?.[tab]));

  if (!hasTab('ingestion')) redirect('/admin?error=unauthorized_role_access');

  const canManageAll = role === 'admin' || role === 'sales_manager';
  const canWrite = canManageAll || role === 'sales_executive';
  const canResolve = canWrite && hasTab('leads');
  const canViewFinancials = dashboardFeature(
    role,
    profile.feature_permissions,
    'can_view_financials',
  );

  const filters = readInboxFilters(query);
  if (filters.inquiry) {
    redirect(
      '/admin/ingestion/' +
        encodeURIComponent(filters.inquiry) +
        '?returnTo=' +
        encodeURIComponent(inboxHref(filters, { inquiry: null })),
    );
  }

  const settingsResult = await supabase
    .from('agency_settings')
    .select('lead_response_sla_minutes')
    .limit(1)
    .maybeSingle();

  const includeTest = filters.scope === 'all';
  const slaMinutes = Math.max(
    5,
    Number(settingsResult.data?.lead_response_sla_minutes ?? 60),
  );
  const now = new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const windowStart = new Date(nowMs - 86_400_000).toISOString();
  const slaThresholdIso = slaAttentionThresholdIso(nowMs, slaMinutes);

  const sourceOrigins = filters.origin
    ? [filters.origin]
    : filters.channel === 'website'
      ? ['contact', 'start_project', 'chat_pod', 'website']
      : filters.channel === 'manual'
        ? ['manual']
        : null;

  /** Shared scope helper guarantees KPI counts and table rows use the exact same live/test & non-archived population. */
  const countInquiries = () => {
    let count = supabase
      .from('inquiries')
      .select('id', { count: 'exact', head: true })
      .is('archived_at', null);
    if (!includeTest) count = count.is('test_batch', null);
    if (sourceOrigins) count = count.in('origin', sourceOrigins);
    return count;
  };

  const rowFields = canViewFinancials
    ? `${BASE_ROW_FIELDS},expected_value`
    : BASE_ROW_FIELDS;

  let list = supabase
    .from('inquiries')
    .select(rowFields)
    .is('archived_at', null);
  if (!includeTest) list = list.is('test_batch', null);
  if (sourceOrigins) list = list.in('origin', sourceOrigins);
  if (filters.originalChannel) {
    list = list.eq('original_channel', filters.originalChannel);
  }
  if (filters.state === 'open') list = list.neq('state', 'closed');
  else if (filters.state) list = list.eq('state', filters.state);
  if (filters.sla === 'attention') {
    list = list
      .eq('state', 'new')
      .is('first_responded_at', null)
      .lte('sla_due_at', slaThresholdIso);
  }
  if (filters.owner === 'unassigned') list = list.is('assigned_to', null);
  else if (filters.owner) list = list.eq('assigned_to', filters.owner);
  if (filters.from) {
    const startUtc = new Date(`${filters.from}T00:00:00+05:30`).toISOString();
    list = list.gte('received_at', startUtc);
  }
  if (filters.to) {
    const nextDayUtc = new Date(
      Date.parse(`${filters.to}T00:00:00+05:30`) + 86_400_000,
    ).toISOString();
    list = list.lt('received_at', nextDayUtc);
  }
  if (filters.window) {
    list = list
      .gte('received_at', windowStart)
      .lte('received_at', nowIso)
      .eq('is_historical', false);
  }
  if (filters.q) {
    const term = '%' + filters.q + '%';
    list = list.or(
      ['name', 'company', 'inquiry_ref', 'email', 'phone', 'summary']
        .map((field) => field + '.ilike.' + term)
        .join(','),
    );
  }

  const ascending = filters.sort === 'oldest';
  const backwards = Boolean(filters.before);
  const cursor = filters.before ?? filters.after;
  if (cursor) {
    const comparison = ascending !== backwards ? 'gt' : 'lt';
    list = list.or(
      'received_at.' +
        comparison +
        '.' +
        cursor.stamp +
        ',and(received_at.eq.' +
        cursor.stamp +
        ',id.' +
        comparison +
        '.' +
        cursor.id +
        ')',
    );
  }

  const [
    rowsResult,
    allCount,
    needsReview,
    unassigned,
    slaAttention,
    directoryResult,
    ownerEligibility,
    stagesResult,
  ] = await Promise.all([
    list
      .order('received_at', { ascending: ascending !== backwards })
      .order('id', { ascending: ascending !== backwards })
      .limit(PAGE_SIZE + 1),
    countInquiries(),
    countInquiries().eq('state', 'new'),
    countInquiries().is('assigned_to', null).neq('state', 'closed'),
    countInquiries()
      .eq('state', 'new')
      .is('first_responded_at', null)
      .lte('sla_due_at', slaThresholdIso),
    getCrmDirectoryListWithMeta(
      supabase,
      ['admin', 'sales_manager', 'sales_executive'],
      role,
    ),
    canManageAll
      ? supabase
          .from('profiles')
          .select('id,role,allowed_tabs')
          .eq('status', 'active')
          .in('role', ['admin', 'sales_manager', 'sales_executive'])
      : null,
    canResolve
      ? supabase
          .from('funnel_statuses')
          .select('id,name,bucket')
          .eq('is_active', true)
          .in('bucket', ['open', 'potential'])
          .order('sort_order', { ascending: true })
      : null,
  ]);

  for (const [area, error] of [
    ['queue', rowsResult.error],
    ['all', allCount.error],
    ['needs review', needsReview.error],
    ['unassigned', unassigned.error],
    ['sla attention', slaAttention.error],
    ['assignment eligibility', ownerEligibility?.error],
    ['stages', stagesResult?.error],
  ] as const) {
    if (error)
      console.error('[inquiries] Query failed', { area, code: error.code });
  }

  const pageRows = ((rowsResult.data ?? []) as unknown as InquiryRow[]).slice(
    0,
    PAGE_SIZE,
  );
  const more = (rowsResult.data?.length ?? 0) > PAGE_SIZE;
  const baseRows = backwards ? pageRows.reverse() : pageRows;

  // Hydrate batch duplicate indicators & linked lead references for visible rows only.
  let rows = baseRows;
  if (baseRows.length > 0) {
    const visibleIds = baseRows.map((row) => row.id);
    const linkedLeadIds = Array.from(
      new Set(
        baseRows
          .map((row) => row.lead_id)
          .filter((leadId): leadId is string => Boolean(leadId)),
      ),
    );

    const [dupResult, leadRefsResult] = await Promise.all([
      supabase.rpc('get_inquiry_duplicate_summary', {
        p_inquiry_ids: visibleIds,
      }),
      linkedLeadIds.length > 0 && hasTab('leads')
        ? supabase.from('leads').select('id,lead_id').in('id', linkedLeadIds)
        : null,
    ]);

    const dupParsed = duplicateSummarySchema.safeParse(dupResult.data);
    const dupMap = new Map(
      (dupParsed.success ? dupParsed.data : []).map((item) => [
        item.inquiry_id,
        item,
      ]),
    );
    const leadRefMap = new Map(
      (leadRefsResult?.data ?? []).map((lead) => [lead.id, lead.lead_id]),
    );

    rows = baseRows.map((row) => {
      const dup = dupMap.get(row.id);
      return {
        ...row,
        expected_value: canViewFinancials ? (row.expected_value ?? null) : null,
        linked_lead_ref: row.lead_id ? (leadRefMap.get(row.lead_id) ?? null) : null,
        matching_lead_count: dup?.matching_lead_count ?? 0,
        matching_peer_inquiry_count: dup?.matching_peer_inquiry_count ?? 0,
      };
    });
  }

  const first = rows[0];
  const last = rows.at(-1);
  const previous =
    first && (backwards ? more : filters.after)
      ? inboxHref(filters, {
          inquiry: null,
          before: inquiryCursor(first),
          after: null,
        })
      : null;
  const next =
    last && (backwards ? filters.before : more)
      ? inboxHref(filters, {
          inquiry: null,
          after: inquiryCursor(last),
          before: null,
        })
      : null;

  const owners = directoryResult.members.map(({ id, full_name }) => ({
    id,
    name: full_name,
  }));
  const eligibleOwnerRoles = new Map(
    (ownerEligibility?.data ?? [])
      .filter(({ role: ownerRole, allowed_tabs }) =>
        canAssignInquiryOwner(ownerRole, allowed_tabs),
      )
      .map(({ id, role: ownerRole }) => [id, ownerRole]),
  );

  // Include the caller's own OwnerOption when a sales_executive has ingestion + leads access
  // so QualifyPromoteForm displays their name instead of falling back to "Unassigned".
  const selfOwnerOption =
    !canManageAll && role === 'sales_executive' && canResolve
      ? owners.find(({ id }) => id === user.id) ?? {
          id: user.id,
          name: profile.full_name ?? user.email ?? 'Me',
        }
      : null;

  const assignmentOwners = canManageAll
    ? owners.filter(({ id }) => eligibleOwnerRoles.has(id))
    : selfOwnerOption
      ? [selfOwnerOption]
      : [];

  const funnelStages: FunnelStageOption[] = (stagesResult?.data ?? []).map(
    (stage) => ({
      id: stage.id,
      name: stage.name,
      bucket: stage.bucket,
    }),
  );

  const listUnavailable = Boolean(rowsResult.error) || rowsResult.data === null;
  return (
    <IngestionWorkspaceClient
      currentUserId={user.id}
      canWrite={canWrite}
      canManageAll={canManageAll}
      canResolve={canResolve}
      canViewFinancials={canViewFinancials}
      slaMinutes={slaMinutes}
      renderedAtIso={nowIso}
      filters={filters}
      rows={rows}
      listUnavailable={listUnavailable}
      metrics={{
        all: allCount.error ? null : allCount.count,
        needsReview: needsReview.error ? null : needsReview.count,
        unassigned: unassigned.error ? null : unassigned.count,
        slaAttention: slaAttention.error ? null : slaAttention.count,
      }}
      owners={owners}
      assignmentOwners={assignmentOwners}
      funnelStages={funnelStages}
      previous={previous}
      next={next}
    />
  );
}
