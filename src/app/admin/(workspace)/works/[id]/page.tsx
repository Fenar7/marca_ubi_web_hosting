/**
 * @file page.tsx
 * @description Dedicated Full-Page Client Project Workspace (/admin/works/[id]).
 *              Replaces the narrow slide-over drawer with a complete Server Component
 *              workbench exposing Milestones CRUD, Project Scope & Dates editing,
 *              Stage & Health controls, Account/Creative/Tech team assignment,
 *              commercial Lead/Deal traceability, and work_activities audit history.
 * @module app/admin/(workspace)/works/[id]/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getAdminClient } from '@/app/lib/supabase/admin';
import { getCachedCallerProfile } from '@/app/lib/supabase/server';
import {
  ROLE_DEFAULT_TABS,
  type ClientWorkDeliveryStage,
  type ClientWorkHealthStatus,
  type ClientWorkItem,
  type ClientWorkMilestone,
  type WorkActivityEventType,
  type WorkActivityItem,
} from '@/types/crm';
import { dashboardFeature } from '@/app/admin/lib/dashboardContracts';
import {
  getCrmDirectoryListWithMeta,
  getCrmDirectoryMap,
} from '@/app/admin/lib/crmDirectory';
import type { WorksStaffMember } from '../components/worksModels';
import type {
  HubDlpClientMode,
  HubTaskInternalNoteItem,
  WorkMemberItem,
  WorkTaskItem,
} from '@/types/client-hub';
import { WorkDetailWorkspaceClient } from './WorkDetailWorkspaceClient';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ASSIGNABLE_STAFF_ROLES = [
  'admin',
  'manager',
  'sales_manager',
  'sales_executive',
  'employee',
  'freelancer',
];

interface WorkDetailPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: WorkDetailPageProps): Promise<Metadata> {
  const { id } = await params;
  if (!UUID_REGEX.test(id)) {
    return { title: 'Project Unavailable | Marca Ubi CRM', robots: { index: false, follow: false } };
  }

  const { supabase, user, profile } = await getCachedCallerProfile();
  if (!user || !profile || profile.status !== 'active') {
    return { title: 'Client Works | Marca Ubi CRM', robots: { index: false, follow: false } };
  }

  const { data } = await supabase
    .from('client_works')
    .select('project_code, client_name, company')
    .eq('id', id)
    .maybeSingle();

  const label = data?.company || data?.client_name || data?.project_code;
  return {
    title: label ? `${data?.project_code} · ${label} | Client Works` : 'Project Details | Marca Ubi CRM',
    robots: { index: false, follow: false },
  };
}

export default async function ClientWorkDetailPage({
  params,
}: WorkDetailPageProps): Promise<React.ReactElement> {
  const [{ id }, caller] = await Promise.all([params, getCachedCallerProfile()]);

  if (!UUID_REGEX.test(id)) {
    notFound();
  }

  const { supabase, user, profile } = caller;

  if (!user) {
    redirect(`/admin/login?next=${encodeURIComponent(`/admin/works/${id}`)}`);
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
  const allowedTabs = profile.allowed_tabs as string[] | null | undefined;

  const hasWorksAccess =
    role === 'admin' ||
    (Array.isArray(allowedTabs) && allowedTabs.length > 0
      ? allowedTabs.includes('works')
      : Boolean(ROLE_DEFAULT_TABS[role]?.works));

  if (!hasWorksAccess) {
    redirect('/admin?error=unauthorized_role_access');
  }

  const canViewFinancials = dashboardFeature(
    role,
    profile.feature_permissions,
    'can_view_financials'
  );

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

  const workColumns = [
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
    'is_sample',
    'created_at',
    'updated_at',
  ].join(', ');

  const [workResult, activitiesResult, directoryResult] = await Promise.all([
    supabase
      .from('client_works')
      .select(workColumns)
      .eq('id', id)
      .maybeSingle(),
    supabase
      .from('work_activities')
      .select('id, work_id, actor_id, event_type, metadata, created_at')
      .eq('work_id', id)
      .order('created_at', { ascending: false })
      .limit(50),
    getCrmDirectoryListWithMeta(supabase, ASSIGNABLE_STAFF_ROLES, role),
  ]);

  if (workResult.error || !workResult.data) {
    if (workResult.error) {
      console.error('[ClientWorkDetailPage] Failed to fetch project:', {
        code: workResult.error.code,
        message: workResult.error.message,
      });
    }
    notFound();
  }

  const raw = workResult.data as unknown as Record<string, unknown>;
  const leadId = typeof raw.lead_id === 'string' && raw.lead_id.length > 0 ? raw.lead_id : null;
  const accountLeadId =
    typeof raw.account_lead_id === 'string' && raw.account_lead_id.length > 0
      ? raw.account_lead_id
      : null;
  const creativeLeadId =
    typeof raw.creative_lead_id === 'string' && raw.creative_lead_id.length > 0
      ? raw.creative_lead_id
      : null;
  const techLeadId =
    typeof raw.tech_lead_id === 'string' && raw.tech_lead_id.length > 0 ? raw.tech_lead_id : null;

  const staffNameById = new Map<string, string>(
    directoryResult.members.map((m) => [m.id, m.full_name])
  );

  const activityActorIds = [
    ...new Set([
      ...(accountLeadId && !staffNameById.has(accountLeadId) ? [accountLeadId] : []),
      ...(creativeLeadId && !staffNameById.has(creativeLeadId) ? [creativeLeadId] : []),
      ...(techLeadId && !staffNameById.has(techLeadId) ? [techLeadId] : []),
      ...((activitiesResult.data || []) as Array<{ actor_id?: string | null }>)
        .map((a) => a.actor_id)
        .filter((actorId): actorId is string => typeof actorId === 'string' && !staffNameById.has(actorId)),
    ]),
  ];

  const [extraStaffMap, linkedLeadResult, hubSafeRes, membersRes, tasksRes, notesRes] =
    await Promise.all([
      activityActorIds.length > 0
        ? getCrmDirectoryMap(supabase, activityActorIds)
        : Promise.resolve(new Map<string, string>()),
      leadId && (canOpenDeals || canOpenLeads)
        ? supabase.from('leads').select('id, lead_id').eq('id', leadId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      supabase
        .from('hub_projects_safe')
        .select('hub_enabled, dlp_client_mode, client_progress_percent, can_see_full_team_names')
        .eq('work_id', id)
        .maybeSingle(),
      supabase
        .from('work_members')
        .select('*')
        .eq('work_id', id)
        .order('created_at', { ascending: false }),
      supabase
        .from('work_tasks')
        .select('*')
        .eq('work_id', id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false }),
      supabase
        .from('hub_task_internal_notes')
        .select('id, task_id, work_id, author_id, internal_note, created_at')
        .eq('work_id', id)
        .order('created_at', { ascending: true }),
    ]);

  for (const [staffId, fullName] of extraStaffMap.entries()) {
    staffNameById.set(staffId, fullName);
  }

  const work: ClientWorkItem = {
    id: String(raw.id),
    project_code: String(raw.project_code || 'PRJ-0000'),
    lead_id: leadId,
    client_name: String(raw.client_name || ''),
    company: typeof raw.company === 'string' ? raw.company : null,
    service_scope:
      typeof raw.service_scope === 'string' && raw.service_scope.trim().length > 0
        ? raw.service_scope
        : 'Not recorded',
    contract_value: canViewFinancials ? Number(raw.contract_value) || 0 : 0,
    delivery_stage: (raw.delivery_stage as ClientWorkDeliveryStage) || 'kickoff',
    health_status: (raw.health_status as ClientWorkHealthStatus) || 'on_track',
    account_lead_id: accountLeadId,
    creative_lead_id: creativeLeadId,
    tech_lead_id: techLeadId,
    milestones: Array.isArray(raw.milestones) ? (raw.milestones as ClientWorkMilestone[]) : [],
    target_delivery_date:
      typeof raw.target_delivery_date === 'string' ? raw.target_delivery_date : null,
    kickoff_date: typeof raw.kickoff_date === 'string' ? raw.kickoff_date : '',
    notes: typeof raw.notes === 'string' ? raw.notes : null,
    deliverables_url: typeof raw.deliverables_url === 'string' ? raw.deliverables_url : null,
    archived_at: typeof raw.archived_at === 'string' ? raw.archived_at : null,
    is_sample: Boolean(raw.is_sample),
    created_at: typeof raw.created_at === 'string' ? raw.created_at : '',
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : '',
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
    linked_lead:
      linkedLeadResult.data && typeof linkedLeadResult.data.lead_id === 'string'
        ? { lead_id: linkedLeadResult.data.lead_id }
        : null,
  };

  const initialActivities: WorkActivityItem[] = (
    (activitiesResult.data || []) as Array<{
      id: string;
      work_id: string;
      actor_id: string | null;
      event_type: string;
      metadata: Record<string, unknown> | null;
      created_at: string;
    }>
  ).map((row) => ({
    id: row.id,
    work_id: row.work_id,
    actor_id: row.actor_id,
    actor_name:
      row.actor_id && staffNameById.has(row.actor_id)
        ? staffNameById.get(row.actor_id)!
        : 'System',
    event_type: row.event_type as WorkActivityEventType,
    metadata: row.metadata ?? {},
    created_at: row.created_at,
  }));

  const staffOptions: WorksStaffMember[] = directoryResult.members.map((m) => ({
    id: m.id,
    full_name: m.full_name,
    role: m.role,
  }));

  const initialHubEnabled = Boolean(hubSafeRes.data?.hub_enabled);
  const initialDlpMode: HubDlpClientMode =
    hubSafeRes.data?.dlp_client_mode === 'flag_and_alert' ? 'flag_and_alert' : 'hard_redact';
  const initialClientProgressPercent = Number(hubSafeRes.data?.client_progress_percent ?? 0);
  const initialCanSeeFullTeamNames = Boolean(hubSafeRes.data?.can_see_full_team_names);
  const initialWorkMembers = (membersRes.data ?? []) as WorkMemberItem[];
  const initialWorkTasks = (tasksRes.data ?? []) as WorkTaskItem[];
  const initialTaskNotes = (notesRes.data ?? []) as HubTaskInternalNoteItem[];

  const clientMemberUserIds = [
    ...new Set(
      initialWorkMembers
        .filter(
          (m) =>
            m.member_role === 'client_primary' || m.member_role === 'client_stakeholder'
        )
        .map((m) => m.user_id)
        .filter((uid): uid is string => typeof uid === 'string' && uid.length > 0)
    ),
  ];

  const clientEmailByUserId: Record<string, string> = {};
  if (clientMemberUserIds.length > 0) {
    const adminClient = getAdminClient();
    const { data: clientProfiles } = await adminClient
      .from('profiles')
      .select('id, email')
      .in('id', clientMemberUserIds);

    for (const row of clientProfiles ?? []) {
      if (typeof row.id === 'string' && typeof row.email === 'string' && row.email.trim()) {
        clientEmailByUserId[row.id] = row.email.trim();
      }
    }
  }

  return (
    <WorkDetailWorkspaceClient
      initialWork={work}
      initialActivities={initialActivities}
      staffOptions={staffOptions}
      userRole={role}
      userId={user.id}
      canOpenDeals={canOpenDeals}
      canOpenLeads={canOpenLeads}
      canViewFinancials={canViewFinancials}
      renderedAtIso={new Date().toISOString()}
      initialHubEnabled={initialHubEnabled}
      initialDlpMode={initialDlpMode}
      initialClientProgressPercent={initialClientProgressPercent}
      initialCanSeeFullTeamNames={initialCanSeeFullTeamNames}
      initialWorkMembers={initialWorkMembers}
      clientEmailByUserId={clientEmailByUserId}
      initialWorkTasks={initialWorkTasks}
      initialTaskNotes={initialTaskNotes}
    />
  );
}
