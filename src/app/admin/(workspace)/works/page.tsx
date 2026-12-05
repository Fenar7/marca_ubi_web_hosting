/**
 * @file page.tsx
 * @description Client Works & Post-Conversion Project Tracking Workspace (/admin/works).
 *              Executes parallel server queries for server-accurate summary metrics, paginated
 *              client deliverables, active non-viewer CRM staff directory, and deep-linked projects.
 * @module app/admin/(workspace)/works/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCachedCallerProfile } from '@/app/lib/supabase/server';
import { isCrmReadRole } from '@/app/lib/team-permissions-config';
import {
  ROLE_DEFAULT_TABS,
  type ClientWorkDeliveryStage,
  type ClientWorkHealthStatus,
  type ClientWorkItem,
  type ClientWorkMilestone,
  type WorksWorkspaceSummary,
} from '@/types/crm';
import {
  clientWorkDeliveryStages,
  clientWorkHealthStatuses,
} from '@/app/lib/client-works-schemas';
import { dashboardFeature } from '@/app/admin/lib/dashboardContracts';
import {
  getCrmDirectoryListWithMeta,
  getCrmDirectoryMap,
} from '@/app/admin/lib/crmDirectory';
import { ResultPagination } from '@/app/admin/components/LeadsTable/ResultPagination';
import { WorksWorkspaceClient } from './WorksWorkspaceClient';
import type { AvailableLeadOption } from './components/worksModels';
import styles from './works.module.scss';

export const metadata: Metadata = {
  title: 'Client Works & Deliverables | Marca Ubi Enterprise CRM',
  robots: {
    index: false,
    follow: false,
  },
};

const PAGE_SIZE = 25;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ASSIGNABLE_STAFF_ROLES = ['admin', 'sales_manager', 'sales_executive'];

interface AdminWorksPageProps {
  searchParams: Promise<{
    q?: string | string[];
    stage?: string | string[];
    health?: string | string[];
    due?: string | string[];
    member?: string | string[];
    account?: string | string[];
    view?: string | string[];
    archived?: string | string[];
    hub?: string | string[];
    page?: string | string[];
    workId?: string | string[];
    action?: string | string[];
    sort?: string | string[];
  }>;
}

function pickParam(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

function getFourteenDaysOutIsoDate(): string {
  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() + 14);
  return cutoff.toISOString().slice(0, 10);
}

function buildWorksSearchOrClause(rawSearch: string): string | null {
  const trimmed = rawSearch.trim();
  if (!trimmed || trimmed.length > 120 || /[%_*\\\x00-\x1f\x7f]/.test(trimmed)) {
    return null;
  }
  const pattern = `"%${trimmed.replace(/"/g, '\\"')}%"`;
  return [
    `client_name.ilike.${pattern}`,
    `company.ilike.${pattern}`,
    `project_code.ilike.${pattern}`,
    `service_scope.ilike.${pattern}`,
  ].join(',');
}

function normalizeSummary(raw: unknown): WorksWorkspaceSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawStages = (obj.stage_counts as Record<string, unknown> | undefined) ?? {};
  return {
    total_active: Number(obj.total_active) || 0,
    total_archived: Number(obj.total_archived) || 0,
    needs_attention: Number(obj.needs_attention) || 0,
    due_soon_or_overdue: Number(obj.due_soon_or_overdue) || 0,
    delivered_count: Number(obj.delivered_count) || 0,
    total_contract_value: Number(obj.total_contract_value) || 0,
    distinct_accounts_count: Number(obj.distinct_accounts_count) || 0,
    filtered_total: Number(obj.filtered_total) || 0,
    stage_counts: {
      kickoff: Number(rawStages.kickoff) || 0,
      strategy: Number(rawStages.strategy) || 0,
      design_ui_ux: Number(rawStages.design_ui_ux) || 0,
      development: Number(rawStages.development) || 0,
      review_qa: Number(rawStages.review_qa) || 0,
      delivered: Number(rawStages.delivered) || 0,
    },
  };
}

function mapRawWorkRow(
  raw: Record<string, unknown>,
  canViewFinancials: boolean,
  staffNameById: Map<string, string>,
  leadById: Map<string, { lead_id: string }>,
  seatCountByWorkId: Map<string, number>
): ClientWorkItem {
  const workId = raw.id as string;
  const accountLeadId = (raw.account_lead_id as string) || null;
  const creativeLeadId = (raw.creative_lead_id as string) || null;
  const techLeadId = (raw.tech_lead_id as string) || null;
  const leadId = (raw.lead_id as string) || null;

  return {
    id: raw.id as string,
    project_code: raw.project_code as string,
    lead_id: leadId,
    client_name: raw.client_name as string,
    company: (raw.company as string) || null,
    service_scope:
      typeof raw.service_scope === 'string' && raw.service_scope.trim()
        ? raw.service_scope
        : 'Not recorded',
    contract_value: canViewFinancials ? Number(raw.contract_value) || 0 : 0,
    delivery_stage:
      (raw.delivery_stage as ClientWorkDeliveryStage) || 'kickoff',
    health_status:
      (raw.health_status as ClientWorkHealthStatus) || 'on_track',
    account_lead_id: accountLeadId,
    creative_lead_id: creativeLeadId,
    tech_lead_id: techLeadId,
    milestones: Array.isArray(raw.milestones)
      ? (raw.milestones as ClientWorkMilestone[])
      : [],
    target_delivery_date: (raw.target_delivery_date as string) || null,
    kickoff_date: (raw.kickoff_date as string) || '',
    notes: (raw.notes as string) || null,
    deliverables_url: (raw.deliverables_url as string) || null,
    archived_at: (raw.archived_at as string) || null,
    hub_enabled: Boolean(raw.hub_enabled),
    dlp_client_mode:
      raw.dlp_client_mode === 'flag_and_alert' ? 'flag_and_alert' : 'hard_redact',
    client_seat_count: seatCountByWorkId.get(workId) ?? 0,
    is_sample: Boolean(raw.is_sample),
    created_at: (raw.created_at as string) || '',
    updated_at: (raw.updated_at as string) || '',
    account_lead:
      accountLeadId && staffNameById.has(accountLeadId)
        ? { full_name: staffNameById.get(accountLeadId)! }
        : null,
    creative_lead:
      creativeLeadId && staffNameById.has(creativeLeadId)
        ? { full_name: staffNameById.get(creativeLeadId)! }
        : null,
    tech_lead:
      techLeadId && staffNameById.has(techLeadId)
        ? { full_name: staffNameById.get(techLeadId)! }
        : null,
    linked_lead: leadId && leadById.has(leadId) ? leadById.get(leadId)! : null,
  };
}

export default async function AdminWorksPage({
  searchParams,
}: AdminWorksPageProps): Promise<React.ReactElement> {
  const [{ supabase, user, profile }, resolvedParams] = await Promise.all([
    getCachedCallerProfile(),
    searchParams,
  ]);

  if (!user) {
    redirect('/admin/login?next=%2Fadmin%2Fworks');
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
  const allowedTabs = profile.allowed_tabs as string[] | null | undefined;

  const hasWorksAccess =
    role === 'admin' ||
    (Array.isArray(allowedTabs) && allowedTabs.length > 0
      ? allowedTabs.includes('works')
      : Boolean(ROLE_DEFAULT_TABS[role]?.works));

  if (!hasWorksAccess) {
    redirect('/admin?error=unauthorized_role_access');
  }

  const rawWorkId = pickParam(resolvedParams.workId);
  if (UUID_REGEX.test(rawWorkId)) {
    redirect(`/admin/works/${rawWorkId}`);
  }

  const canOpenDeals =
    role === 'admin' ||
    (Array.isArray(allowedTabs) && allowedTabs.length > 0
      ? allowedTabs.includes('deals')
      : Boolean(ROLE_DEFAULT_TABS[role]?.deals));

  const canOpenLeads =
    role === 'admin' ||
    (Array.isArray(allowedTabs) && allowedTabs.length > 0
      ? allowedTabs.includes('leads')
      : Boolean(ROLE_DEFAULT_TABS[role]?.leads));

  const canViewFinancials = dashboardFeature(
    role,
    profile.feature_permissions,
    'can_view_financials'
  );

  const rawSearch = pickParam(resolvedParams.q);
  const rawStage = pickParam(resolvedParams.stage);
  const rawHealth = pickParam(resolvedParams.health);
  const rawDue = pickParam(resolvedParams.due);
  const rawMember = pickParam(resolvedParams.member);
  const rawAccount = pickParam(resolvedParams.account);
  const includeArchived = pickParam(resolvedParams.archived) === '1';
  const rawHub = pickParam(resolvedParams.hub);
  const hubFilter = rawHub === 'active' || rawHub === 'off' ? rawHub : null;
  const rawSort = pickParam(resolvedParams.sort);
  const rawPage = Number(pickParam(resolvedParams.page) || '1');

  const page =
    Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage <= 100000
      ? rawPage
      : 1;
  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  const stageFilter = (clientWorkDeliveryStages as readonly string[]).includes(rawStage)
    ? rawStage
    : null;
  const singleHealthFilter = (clientWorkHealthStatuses as readonly string[]).includes(rawHealth)
    ? rawHealth
    : null;
  const isAttentionFilter = rawHealth === 'attention';
  const isDueSoonFilter = rawDue === 'soon';
  const memberFilter = UUID_REGEX.test(rawMember) ? rawMember : null;
  const searchOrClause = buildWorksSearchOrClause(rawSearch);

  const worksSelect = [
    'id',
    'project_code',
    'lead_id',
    'client_name',
    'company',
    'service_scope',
    ...(canViewFinancials ? ['contract_value'] : []),
    'delivery_stage',
    'health_status',
    'account_lead_id',
    'creative_lead_id',
    'tech_lead_id',
    'milestones',
    'target_delivery_date',
    'kickoff_date',
    'notes',
    'deliverables_url',
    'archived_at',
    'hub_enabled',
    'dlp_client_mode',
    'is_sample',
    'created_at',
    'updated_at',
  ].join(', ');

  let worksQuery = supabase
    .from('client_works')
    .select(worksSelect, { count: 'exact' })
    .eq('is_sample', false);

  if (!includeArchived) {
    worksQuery = worksQuery.is('archived_at', null);
  }
  if (hubFilter === 'active') {
    worksQuery = worksQuery.eq('hub_enabled', true);
  } else if (hubFilter === 'off') {
    worksQuery = worksQuery.eq('hub_enabled', false);
  }
  if (stageFilter) {
    worksQuery = worksQuery.eq('delivery_stage', stageFilter);
  }
  if (isAttentionFilter) {
    worksQuery = worksQuery.in('health_status', ['at_risk', 'blocked']);
  } else if (singleHealthFilter) {
    worksQuery = worksQuery.eq('health_status', singleHealthFilter);
  }
  if (isDueSoonFilter) {
    const fourteenDaysOut = getFourteenDaysOutIsoDate();
    worksQuery = worksQuery
      .neq('delivery_stage', 'delivered')
      .not('target_delivery_date', 'is', null)
      .lte('target_delivery_date', fourteenDaysOut);
  }
  if (memberFilter) {
    worksQuery = worksQuery.or(
      `account_lead_id.eq.${memberFilter},creative_lead_id.eq.${memberFilter},tech_lead_id.eq.${memberFilter}`
    );
  }
  if (rawAccount) {
    const escapedAccount = rawAccount.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    worksQuery = worksQuery.or(
      `company.eq."${escapedAccount}",and(company.is.null,client_name.eq."${escapedAccount}"),and(company.eq."",client_name.eq."${escapedAccount}")`
    );
  }
  if (searchOrClause) {
    worksQuery = worksQuery.or(searchOrClause);
  }

  if (rawSort === 'delivery_asc') {
    worksQuery = worksQuery
      .order('target_delivery_date', { ascending: true, nullsFirst: false })
      .order('updated_at', { ascending: false });
  } else if (rawSort === 'value_desc' && canViewFinancials) {
    worksQuery = worksQuery
      .order('contract_value', { ascending: false })
      .order('updated_at', { ascending: false });
  } else if (rawSort === 'created_desc') {
    worksQuery = worksQuery.order('created_at', { ascending: false });
  } else {
    worksQuery = worksQuery.order('updated_at', { ascending: false });
  }

  const canCreateProject = role === 'admin' || role === 'sales_manager';
  const initialOpenNewModal =
    canCreateProject && pickParam(resolvedParams.action) === 'new';
  const leadsSelect = [
    'id',
    'lead_id',
    'name',
    'company',
    'service_category',
    ...(canViewFinancials ? ['expected_value'] : []),
    'assigned_to',
    'converted_at',
    'status_id',
  ].join(', ');

  const [
    summaryResult,
    worksResult,
    directoryResult,
    recentLeadsResult,
    statusesResult,
  ] = await Promise.all([
    supabase.rpc('get_works_workspace_summary', {
      p_search: rawSearch || null,
      p_health: isAttentionFilter ? 'attention' : singleHealthFilter,
      p_stage: stageFilter,
      p_lead_member_id: memberFilter,
      p_account: rawAccount || null,
      p_include_archived: includeArchived,
      p_due_soon: isDueSoonFilter,
    }),
    worksQuery.range(from, to),
    getCrmDirectoryListWithMeta(supabase, ASSIGNABLE_STAFF_ROLES, role),
    canCreateProject
      ? supabase
          .from('leads')
          .select(leadsSelect)
          .or('brief_payload->synthetic_benchmark.is.null,brief_payload->>synthetic_benchmark.neq.true')
          .order('converted_at', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false })
          .limit(50)
      : Promise.resolve({ data: null, error: null }),
    canCreateProject
      ? supabase.from('funnel_statuses').select('id, name, bucket')
      : Promise.resolve({ data: null, error: null }),
  ]);

  const rawWorks = worksResult.data as unknown[] | null;
  const queryError = worksResult.error;
  const totalMatchingCount = worksResult.count;

  const error =
    queryError ??
    (rawWorks === null ? new Error('Missing client works payload') : null);

  if (error) {
    console.error('[AdminWorksPage] Failed to fetch client works:', error.message);
    return (
      <div className={styles.worksWorkspace}>
        <header className={styles.header}>
          <div>
            <h1 className={styles.heading}>Client works</h1>
            <p className={styles.subheading}>
              Manage active client deliverables, milestone progress, and account leadership.
            </p>
          </div>
        </header>
        <div className={styles.dataError} role="alert">
          <span>Projects could not be loaded.</span>
          <Link href="/admin/works">Retry</Link>
        </div>
      </div>
    );
  }

  const allRawRows = (rawWorks || []) as Array<Record<string, unknown>>;

  const staffNameById = new Map<string, string>(
    directoryResult.members.map((m) => [m.id, m.full_name])
  );

  const missingStaffIds = [
    ...new Set(
      allRawRows.flatMap((row) => [
        ...(typeof row.account_lead_id === 'string' && !staffNameById.has(row.account_lead_id)
          ? [row.account_lead_id]
          : []),
        ...(typeof row.creative_lead_id === 'string' && !staffNameById.has(row.creative_lead_id)
          ? [row.creative_lead_id]
          : []),
        ...(typeof row.tech_lead_id === 'string' && !staffNameById.has(row.tech_lead_id)
          ? [row.tech_lead_id]
          : []),
      ])
    ),
  ];

  const leadIds = [
    ...new Set(
      allRawRows
        .map((row) => row.lead_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    ),
  ];

  const recentLeadIds = [
    ...new Set(
      ((recentLeadsResult.data || []) as unknown as Array<{ id?: unknown }>)
        .map((row) => row.id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    ),
  ];

  const workIds = allRawRows
    .map((row) => row.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  const [extraStaffMap, leadCodesResult, linkedLeadRowsResult, clientSeatsResult] =
    await Promise.all([
      missingStaffIds.length > 0
        ? getCrmDirectoryMap(supabase, missingStaffIds)
        : Promise.resolve(new Map<string, string>()),
      leadIds.length > 0
        ? supabase.from('leads').select('id, lead_id').in('id', leadIds)
        : Promise.resolve({ data: null, error: null }),
      canCreateProject && recentLeadIds.length > 0
        ? supabase.from('client_works').select('lead_id').in('lead_id', recentLeadIds)
        : Promise.resolve({ data: null, error: null }),
      workIds.length > 0
        ? supabase
            .from('work_members')
            .select('work_id')
            .in('work_id', workIds)
            .eq('status', 'active')
            .in('member_role', ['client_primary', 'client_stakeholder'])
        : Promise.resolve({ data: null, error: null }),
    ]);

  for (const [id, name] of extraStaffMap.entries()) {
    staffNameById.set(id, name);
  }

  const leadById = new Map<string, { lead_id: string }>();
  if (Array.isArray(leadCodesResult.data)) {
    for (const row of leadCodesResult.data as Array<{ id: string; lead_id: string }>) {
      leadById.set(row.id, { lead_id: row.lead_id });
    }
  }

  const seatCountByWorkId = new Map<string, number>();
  if (Array.isArray(clientSeatsResult.data)) {
    for (const row of clientSeatsResult.data as Array<{ work_id: string }>) {
      seatCountByWorkId.set(row.work_id, (seatCountByWorkId.get(row.work_id) ?? 0) + 1);
    }
  }

  const clientWorks: ClientWorkItem[] = ((rawWorks || []) as Array<Record<string, unknown>>).map(
    (row) => mapRawWorkRow(row, canViewFinancials, staffNameById, leadById, seatCountByWorkId)
  );

  const linkedLeadIdSet = new Set(
    ((linkedLeadRowsResult.data || []) as Array<{ lead_id: string | null }>)
      .map((r) => r.lead_id)
      .filter((id): id is string => Boolean(id))
  );

  const statusById = new Map<string, { name: string; bucket: string }>();
  if (Array.isArray(statusesResult.data)) {
    for (const s of statusesResult.data as Array<{ id: string; name: string; bucket: string }>) {
      statusById.set(s.id, { name: s.name, bucket: s.bucket });
    }
  }

  const availableLeads: AvailableLeadOption[] = (
    ((recentLeadsResult.data || []) as unknown[]) as Array<Record<string, unknown>>
  )
    .filter((l) => typeof l.id === 'string' && !linkedLeadIdSet.has(l.id))
    .slice(0, 25)
    .map((l) => {
      const statusObj =
        typeof l.status_id === 'string' ? statusById.get(l.status_id) ?? null : null;
      const bucket = statusObj?.bucket ?? '';
      return {
        id: l.id as string,
        lead_code: (l.lead_id as string) || 'LEAD',
        name: (l.name as string) || 'Client',
        company: (l.company as string) || null,
        service_category: (l.service_category as string) || null,
        expected_value: canViewFinancials
          ? Number(l.expected_value ?? 0)
          : null,
        assigned_to: (l.assigned_to as string) || null,
        status_name: statusObj?.name ?? null,
        is_converted: bucket === 'converted' || Boolean(l.converted_at),
      };
    });

  const summary = summaryResult.error
    ? null
    : normalizeSummary(summaryResult.data);

  return (
    <div className={styles.worksWorkspace}>
      <WorksWorkspaceClient
        initialWorks={clientWorks}
        summary={summary}
        initialOpenNewModal={initialOpenNewModal}
        renderedAtIso={new Date().toISOString()}
        totalMatchingCount={totalMatchingCount ?? 0}
        userRole={role}
        userId={user.id}
        canOpenDeals={canOpenDeals}
        canOpenLeads={canOpenLeads}
        canViewFinancials={canViewFinancials}
        staffMembers={directoryResult.members}
        availableLeads={availableLeads}
        directoryIncomplete={directoryResult.incomplete}
        pagination={
          <ResultPagination
            page={page}
            pageSize={PAGE_SIZE}
            loadedCount={clientWorks.length}
            totalCount={totalMatchingCount}
            scopeDescription="Search covers project code, client, company, and scope. Summary metrics reflect all active client projects."
          />
        }
      />
    </div>
  );
}
