'use server';

/**
 * @file works.ts
 * @description Next.js 16 Server Actions for Client Works & Project Deliverables (/admin/works).
 *              Provides full project lifecycle CRUD: direct/linked project creation, detail editing,
 *              full milestone checklist management, production stage transitions, health tracking,
 *              Account/Creative/Tech Lead assignment (rejecting viewer seats), archiving, deletion,
 *              and immutable audit logging in public.work_activities with best-effort lead_activities mirroring.
 * @module actions/works
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { revalidatePath } from 'next/cache';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/app/lib/supabase/server';
import {
  getCrmDirectoryListWithMeta,
  getCrmDirectoryMap,
} from '@/app/admin/lib/crmDirectory';
import { dashboardFeature } from '@/app/admin/lib/dashboardContracts';
import { isCrmReadRole, isCrmWriteRole } from '@/app/lib/team-permissions-config';
import {
  archiveClientWorkSchema,
  assignClientWorkLeadsSchema,
  createClientWorkSchema,
  deleteClientWorkSchema,
  updateClientWorkDetailsSchema,
  updateClientWorkHealthSchema,
  updateClientWorkMilestoneSchema,
  updateClientWorkStageSchema,
  upsertWorkMilestonesSchema,
} from '@/app/lib/client-works-schemas';
import {
  ROLE_DEFAULT_TABS,
  type ClientWorkItem,
  type ClientWorkMilestone,
  type CrmUserRole,
  type WorkActivityEventType,
  type WorkActivityItem,
} from '@/types/crm';

export interface WorksActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  validationErrors?: Record<string, string>;
}

interface AuthorizedCallerContext {
  authorized: true;
  supabase: SupabaseClient;
  callerProfile: {
    id: string;
    role: CrmUserRole;
    status: string;
    full_name: string;
  };
  canViewFinancials: boolean;
}

type AuthFailure = {
  authorized: false;
  error: string;
};

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const ASSIGNABLE_STAFF_ROLES = ['admin', 'sales_manager', 'sales_executive'] as const;

const DEFAULT_STARTER_MILESTONES: ReadonlyArray<{ title: string; status: ClientWorkMilestone['status'] }> = [
  { title: 'Executive Kickoff & Requirements Alignment', status: 'completed' },
  { title: 'Brand Architecture & Design Systems Sprint', status: 'pending' },
  { title: 'Full-Stack Engineering & API Integration', status: 'pending' },
  { title: 'UAT, Performance Auditing & Security Review', status: 'pending' },
  { title: 'Production Handover & SLA Sign-off', status: 'pending' },
];

function revalidateWorkPaths(workId?: string): void {
  revalidatePath('/admin/works');
  revalidatePath('/admin/works/[id]', 'page');
  if (workId) {
    revalidatePath(`/admin/works/${workId}`);
  }
}

function collectZodErrors(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>): Record<string, string> {
  const validationErrors: Record<string, string> = {};
  for (const issue of issues) {
    const field = issue.path[0]?.toString() || 'form';
    if (!validationErrors[field]) {
      validationErrors[field] = issue.message;
    }
  }
  return validationErrors;
}

/**
 * Verifies caller authentication, active account status, and Client Works tab access.
 * Viewers are permitted read-only access when their tab configuration allows 'works'.
 */
async function authenticateWorksReader(): Promise<AuthorizedCallerContext | AuthFailure> {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      authorized: false,
      error: 'Unauthorized: Active CRM session required to access client works.',
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, role, status, full_name, allowed_tabs, feature_permissions')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return {
      authorized: false,
      error: 'Forbidden: Operational identity profile not found.',
    };
  }

  if (profile.status !== 'active') {
    return {
      authorized: false,
      error: 'Forbidden: Suspended accounts are barred from client project access.',
    };
  }

  const rawRole = profile.role;
  if (!isCrmReadRole(rawRole)) {
    return {
      authorized: false,
      error: 'Forbidden: Client Works workspace is restricted to authorized CRM personnel.',
    };
  }

  const role = rawRole;
  const allowedTabs = profile.allowed_tabs as string[] | null | undefined;
  const hasWorksAccess =
    role === 'admin' ||
    (Array.isArray(allowedTabs) && allowedTabs.length > 0
      ? allowedTabs.includes('works')
      : Boolean(ROLE_DEFAULT_TABS[role]?.works));

  if (!hasWorksAccess) {
    return {
      authorized: false,
      error: 'Forbidden: Client Works workspace access is disabled for your account.',
    };
  }

  const canViewFinancials = dashboardFeature(
    role,
    profile.feature_permissions,
    'can_view_financials'
  );

  return {
    authorized: true,
    supabase,
    callerProfile: {
      id: profile.id as string,
      role,
      status: profile.status as string,
      full_name: (profile.full_name as string) || 'CRM Staff',
    },
    canViewFinancials,
  };
}

/**
 * Verifies caller authentication, active status, tab permission, and non-viewer write authority.
 */
async function authenticateAndAuthorizeCaller(): Promise<AuthorizedCallerContext | AuthFailure> {
  const readerCheck = await authenticateWorksReader();
  if (!readerCheck.authorized) {
    return readerCheck;
  }

  if (!isCrmWriteRole(readerCheck.callerProfile.role)) {
    return {
      authorized: false,
      error: 'Forbidden: Write authority across client deliverables requires active CRM write role.',
    };
  }

  return readerCheck;
}

/**
 * Enforces project-level write authorization matching client_works_update_policy:
 * Admins, Sales Managers, or assigned Account / Creative / Tech Leads.
 */
function canMutateWork(
  caller: AuthorizedCallerContext['callerProfile'],
  work: {
    account_lead_id?: string | null;
    creative_lead_id?: string | null;
    tech_lead_id?: string | null;
  }
): boolean {
  return (
    caller.role === 'admin' ||
    caller.role === 'sales_manager' ||
    work.account_lead_id === caller.id ||
    work.creative_lead_id === caller.id ||
    work.tech_lead_id === caller.id
  );
}

/**
 * Validates that every supplied staff UUID corresponds to an active, non-viewer CRM member.
 * Explicitly rejects 'viewer' seats and inactive/unknown profiles.
 */
async function validateNonViewerAssignees(
  supabase: SupabaseClient,
  callerRole: CrmUserRole,
  candidateIds: Array<string | null | undefined>
): Promise<{ valid: true; nameById: Map<string, string> } | { valid: false; error: string }> {
  const uniqueIds = [...new Set(candidateIds.filter((id): id is string => Boolean(id)))];
  if (uniqueIds.length === 0) {
    return { valid: true, nameById: new Map() };
  }

  const directory = await getCrmDirectoryListWithMeta(
    supabase,
    [...ASSIGNABLE_STAFF_ROLES],
    callerRole
  );

  const memberById = new Map(directory.members.map((m) => [m.id, m]));
  const nameById = new Map<string, string>();

  for (const id of uniqueIds) {
    const member = memberById.get(id);
    if (!member || !isCrmWriteRole(member.role)) {
      return {
        valid: false,
        error:
          'Assigned project leads must hold active CRM write roles (admin, sales_manager, sales_executive).',
      };
    }
    nameById.set(id, member.full_name);
  }

  return { valid: true, nameById };
}

/**
 * Writes an immutable audit event to public.work_activities (checking { error } explicitly)
 * and best-effort mirrors a corresponding entry into public.lead_activities when lead_id is present.
 */
async function logWorkActivityAndMirrorLead(params: {
  supabase: SupabaseClient;
  workId: string;
  actorId: string;
  eventType: WorkActivityEventType;
  metadata: Record<string, unknown>;
  leadId?: string | null;
  leadActivityType?: 'note_added' | 'status_change';
  leadDescription?: string;
}): Promise<{ auditError: string | null }> {
  const {
    supabase,
    workId,
    actorId,
    eventType,
    metadata,
    leadId,
    leadActivityType = 'note_added',
    leadDescription,
  } = params;

  const { error: workActError } = await supabase.from('work_activities').insert({
    work_id: workId,
    actor_id: actorId,
    event_type: eventType,
    metadata,
  });

  if (workActError) {
    console.error('[works] Failed to insert work_activities row:', workActError.message);
    return { auditError: workActError.message };
  }

  if (leadId && leadDescription) {
    try {
      const { error: leadActError } = await supabase.from('lead_activities').insert({
        lead_id: leadId,
        actor_id: actorId,
        activity_type: leadActivityType,
        description: leadDescription,
        metadata: {
          work_id: workId,
          event_type: eventType,
          ...metadata,
        },
      });
      if (leadActError) {
        console.warn('[works] Best-effort lead_activities mirror skipped:', leadActError.message);
      }
    } catch (err: unknown) {
      console.warn(
        '[works] Best-effort lead_activities mirror threw:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return { auditError: null };
}

/**
 * Hydrates a raw client_works row into ClientWorkItem, masking contract_value when restricted.
 */
async function hydrateClientWorkRow(
  supabase: SupabaseClient,
  row: Record<string, unknown>,
  canViewFinancials: boolean
): Promise<ClientWorkItem> {
  const accountLeadId = (row.account_lead_id as string) || null;
  const creativeLeadId = (row.creative_lead_id as string) || null;
  const techLeadId = (row.tech_lead_id as string) || null;
  const staffIds = [accountLeadId, creativeLeadId, techLeadId].filter(
    (id): id is string => Boolean(id)
  );
  const directoryMap = await getCrmDirectoryMap(supabase, staffIds);

  return {
    id: row.id as string,
    project_code: row.project_code as string,
    lead_id: (row.lead_id as string) || null,
    client_name: row.client_name as string,
    company: (row.company as string) || null,
    service_scope: (row.service_scope as string) || 'Not recorded',
    contract_value: canViewFinancials ? Number(row.contract_value) || 0 : 0,
    delivery_stage: (row.delivery_stage as ClientWorkItem['delivery_stage']) || 'kickoff',
    health_status: (row.health_status as ClientWorkItem['health_status']) || 'on_track',
    account_lead_id: accountLeadId,
    creative_lead_id: creativeLeadId,
    tech_lead_id: techLeadId,
    milestones: Array.isArray(row.milestones)
      ? (row.milestones as ClientWorkMilestone[])
      : [],
    target_delivery_date: (row.target_delivery_date as string) || null,
    kickoff_date: (row.kickoff_date as string) || '',
    notes: (row.notes as string) || null,
    deliverables_url: (row.deliverables_url as string) || null,
    archived_at: (row.archived_at as string) || null,
    is_sample: Boolean(row.is_sample),
    created_at: (row.created_at as string) || '',
    updated_at: (row.updated_at as string) || '',
    account_lead:
      accountLeadId && directoryMap.has(accountLeadId)
        ? { full_name: directoryMap.get(accountLeadId)! }
        : null,
    creative_lead:
      creativeLeadId && directoryMap.has(creativeLeadId)
        ? { full_name: directoryMap.get(creativeLeadId)! }
        : null,
    tech_lead:
      techLeadId && directoryMap.has(techLeadId)
        ? { full_name: directoryMap.get(techLeadId)! }
        : null,
  };
}

/**
 * Creates a new Client Work project (either direct engagement or linked to an existing lead).
 * Restricted to active administrators and sales managers per client_works_insert_policy.
 */
export async function createClientWorkAction(
  input: unknown
): Promise<WorksActionResult<ClientWorkItem>> {
  const parsed = createClientWorkSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed for project creation.',
      validationErrors: collectZodErrors(parsed.error.issues),
    };
  }

  const authCheck = await authenticateAndAuthorizeCaller();
  if (!authCheck.authorized) {
    return { success: false, error: authCheck.error };
  }

  const { supabase, callerProfile, canViewFinancials } = authCheck;

  if (callerProfile.role !== 'admin' && callerProfile.role !== 'sales_manager') {
    return {
      success: false,
      error: 'Forbidden: Only administrators and sales managers can create client projects.',
    };
  }

  const data = parsed.data;
  if (data.contractValue !== undefined && !canViewFinancials) {
    return {
      success: false,
      error: 'Forbidden: Financial permissions are required to set contract values.',
    };
  }

  const assigneeIds = [
    data.accountLeadId,
    data.creativeLeadId,
    data.techLeadId,
    ...(data.milestones ?? []).map((m) => m.assignee_id),
  ];
  const staffValidation = await validateNonViewerAssignees(
    supabase,
    callerProfile.role,
    assigneeIds
  );
  if (!staffValidation.valid) {
    return { success: false, error: staffValidation.error };
  }

  const nowIso = new Date().toISOString();
  const normalizedMilestones: ClientWorkMilestone[] =
    data.milestones && data.milestones.length > 0
      ? data.milestones.map((m) => ({
          id: m.id,
          title: m.title,
          status: m.status,
          completed_at:
            m.status === 'completed' ? m.completed_at || nowIso : null,
          due_date: m.due_date ?? null,
          assignee_id: m.assignee_id ?? null,
          deliverable_url: m.deliverable_url ?? null,
        }))
      : DEFAULT_STARTER_MILESTONES.map((m, idx) => ({
          id: `m${idx + 1}`,
          title: m.title,
          status: m.status,
          completed_at: m.status === 'completed' ? nowIso : null,
        }));

  const insertPayload: Record<string, unknown> = {
    lead_id: data.leadId ?? null,
    client_name: data.clientName,
    company: data.company ?? null,
    service_scope: data.serviceScope,
    contract_value: canViewFinancials ? data.contractValue ?? 0 : 0,
    delivery_stage: data.deliveryStage,
    health_status: data.deliveryStage === 'delivered' ? 'completed' : data.healthStatus,
    account_lead_id: data.accountLeadId ?? null,
    creative_lead_id: data.creativeLeadId ?? null,
    tech_lead_id: data.techLeadId ?? null,
    milestones: normalizedMilestones,
    kickoff_date: data.kickoffDate || nowIso.slice(0, 10),
    target_delivery_date: data.targetDeliveryDate ?? null,
    deliverables_url: data.deliverablesUrl ?? null,
    notes: data.notes ?? null,
    is_sample: false,
  };

  const selectCols = [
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

  const { data: createdRow, error: insertError } = await supabase
    .from('client_works')
    .insert(insertPayload)
    .select(selectCols)
    .maybeSingle();

  if (insertError || !createdRow) {
    const isDuplicateLead = insertError?.code === '23505';
    return {
      success: false,
      error: isDuplicateLead
        ? 'A client project is already linked to that lead.'
        : insertError
        ? `Failed to create client project: ${insertError.message}`
        : 'Project creation rejected by database security policy.',
    };
  }

  const rowRecord = createdRow as unknown as Record<string, unknown>;
  const createdId = rowRecord.id as string;

  const { auditError } = await logWorkActivityAndMirrorLead({
    supabase,
    workId: createdId,
    actorId: callerProfile.id,
    eventType: 'created',
    metadata: {
      project_code: rowRecord.project_code,
      client_name: data.clientName,
      company: data.company ?? null,
      service_scope: data.serviceScope,
      delivery_stage: insertPayload.delivery_stage,
      lead_id: data.leadId ?? null,
    },
    leadId: data.leadId ?? null,
    leadDescription: `Client project ${rowRecord.project_code} created by ${callerProfile.full_name}.`,
  });

  if (auditError) {
    const { error: rollbackError } = await supabase
      .from('client_works')
      .delete()
      .eq('id', createdId);
    if (rollbackError) {
      console.error('[works] Compensating delete rollback failed:', rollbackError.message);
    }
    return {
      success: false,
      error: `Project creation aborted because audit log failed: ${auditError}`,
    };
  }

  const hydrated = await hydrateClientWorkRow(supabase, rowRecord, canViewFinancials);
  revalidateWorkPaths(createdId);
  if (data.leadId) {
    revalidatePath('/admin/leads');
    revalidatePath('/admin/deals');
  }

  return { success: true, data: hydrated };
}

/**
 * Updates core project metadata (client name, company, scope, dates, deliverables URL, notes).
 * Strictly enforces can_view_financials before allowing modifications to contract_value.
 */
export async function updateClientWorkDetailsAction(
  input: unknown
): Promise<WorksActionResult<ClientWorkItem>> {
  const parsed = updateClientWorkDetailsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed for project detail update.',
      validationErrors: collectZodErrors(parsed.error.issues),
    };
  }

  const authCheck = await authenticateAndAuthorizeCaller();
  if (!authCheck.authorized) {
    return { success: false, error: authCheck.error };
  }

  const { supabase, callerProfile, canViewFinancials } = authCheck;
  const data = parsed.data;

  if (data.contractValue !== undefined && !canViewFinancials) {
    return {
      success: false,
      error: 'Forbidden: Financial permissions are required to modify contract value.',
    };
  }

  const { data: currentWork, error: fetchError } = await supabase
    .from('client_works')
    .select(
      [
        'id',
        'lead_id',
        'project_code',
        'account_lead_id',
        'creative_lead_id',
        'tech_lead_id',
        'archived_at',
        'client_name',
        'company',
        'service_scope',
        ...(canViewFinancials ? ['contract_value'] : []),
        'kickoff_date',
        'target_delivery_date',
        'deliverables_url',
        'notes',
        'updated_at',
      ].join(', ')
    )
    .eq('id', data.workId)
    .maybeSingle();

  const currentWorkRecord = currentWork as unknown as Record<string, unknown> | null;

  if (fetchError || !currentWorkRecord) {
    return {
      success: false,
      error: 'Client work project not found or inaccessible under security boundaries.',
    };
  }

  if (currentWorkRecord.archived_at) {
    return {
      success: false,
      error: 'Archived projects cannot be edited. Restore the project first.',
    };
  }

  if (!canMutateWork(callerProfile, currentWorkRecord)) {
    return {
      success: false,
      error: 'Forbidden: Only administrators, sales managers, or assigned project leads can edit project details.',
    };
  }

  const updatePayload: Record<string, unknown> = {
    client_name: data.clientName,
    company: data.company ?? null,
    service_scope: data.serviceScope,
    target_delivery_date: data.targetDeliveryDate ?? null,
    deliverables_url: data.deliverablesUrl ?? null,
    notes: data.notes ?? null,
    updated_at: new Date().toISOString(),
  };

  if (data.kickoffDate) {
    updatePayload.kickoff_date = data.kickoffDate;
  }

  if (data.contractValue !== undefined && canViewFinancials) {
    updatePayload.contract_value = data.contractValue;
  }

  const selectCols = [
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

  const { data: updatedRow, error: updateError } = await supabase
    .from('client_works')
    .update(updatePayload)
    .eq('id', data.workId)
    .select(selectCols)
    .maybeSingle();

  if (updateError || !updatedRow) {
    return {
      success: false,
      error: updateError
        ? `Failed to update project details: ${updateError.message}`
        : 'Detail update rejected: Project not found or prohibited by security policies.',
    };
  }

  const { auditError } = await logWorkActivityAndMirrorLead({
    supabase,
    workId: data.workId,
    actorId: callerProfile.id,
    eventType: 'details_updated',
    metadata: {
      client_name: data.clientName,
      company: data.company ?? null,
      service_scope: data.serviceScope,
      target_delivery_date: data.targetDeliveryDate ?? null,
      deliverables_url: data.deliverablesUrl ?? null,
      contract_value_updated: data.contractValue !== undefined && canViewFinancials,
    },
    leadId: currentWorkRecord.lead_id as string | null,
    leadDescription: `Project ${String(currentWorkRecord.project_code)} details updated by ${callerProfile.full_name}.`,
  });

  if (auditError) {
    const rollbackPayload: Record<string, unknown> = {
      client_name: currentWorkRecord.client_name,
      company: currentWorkRecord.company ?? null,
      service_scope: currentWorkRecord.service_scope,
      kickoff_date: currentWorkRecord.kickoff_date,
      target_delivery_date: currentWorkRecord.target_delivery_date ?? null,
      deliverables_url: currentWorkRecord.deliverables_url ?? null,
      notes: currentWorkRecord.notes ?? null,
      updated_at: currentWorkRecord.updated_at,
    };
    if (canViewFinancials && 'contract_value' in currentWorkRecord) {
      rollbackPayload.contract_value = currentWorkRecord.contract_value;
    }
    const { error: rollbackError } = await supabase
      .from('client_works')
      .update(rollbackPayload)
      .eq('id', data.workId);
    if (rollbackError) {
      console.error('[works] Compensating detail rollback failed:', rollbackError.message);
    }
    return {
      success: false,
      error: `Project details update aborted because audit log failed: ${auditError}`,
    };
  }

  const hydrated = await hydrateClientWorkRow(
    supabase,
    updatedRow as unknown as Record<string, unknown>,
    canViewFinancials
  );
  revalidateWorkPaths(data.workId);

  return { success: true, data: hydrated };
}

/**
 * Replaces the full milestone array for a project (add, rename, status, due date, assignee, URL, reorder, remove).
 */
export async function upsertWorkMilestonesAction(
  input: unknown
): Promise<WorksActionResult<ClientWorkMilestone[]>> {
  const parsed = upsertWorkMilestonesSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed for milestones update.',
      validationErrors: collectZodErrors(parsed.error.issues),
    };
  }

  const authCheck = await authenticateAndAuthorizeCaller();
  if (!authCheck.authorized) {
    return { success: false, error: authCheck.error };
  }

  const { supabase, callerProfile } = authCheck;
  const { workId, milestones } = parsed.data;

  const { data: currentWork, error: fetchError } = await supabase
    .from('client_works')
    .select('id, lead_id, project_code, account_lead_id, creative_lead_id, tech_lead_id, archived_at, milestones, updated_at')
    .eq('id', workId)
    .maybeSingle();

  if (fetchError || !currentWork) {
    return {
      success: false,
      error: 'Client work project not found or inaccessible under security boundaries.',
    };
  }

  if (currentWork.archived_at) {
    return {
      success: false,
      error: 'Archived projects cannot be edited. Restore the project first.',
    };
  }

  if (!canMutateWork(callerProfile, currentWork)) {
    return {
      success: false,
      error: 'Forbidden: Only administrators, sales managers, or assigned project leads can modify milestones.',
    };
  }

  const staffValidation = await validateNonViewerAssignees(
    supabase,
    callerProfile.role,
    milestones.map((m) => m.assignee_id)
  );
  if (!staffValidation.valid) {
    return { success: false, error: staffValidation.error };
  }

  const existingMap = new Map(
    ((currentWork.milestones as ClientWorkMilestone[]) || []).map((m) => [m.id, m])
  );
  const nowIso = new Date().toISOString();

  const normalized: ClientWorkMilestone[] = milestones.map((m) => {
    const previous = existingMap.get(m.id);
    const completedAt =
      m.status === 'completed'
        ? previous?.status === 'completed' && previous.completed_at
          ? previous.completed_at
          : m.completed_at || nowIso
        : null;

    return {
      id: m.id,
      title: m.title,
      status: m.status,
      completed_at: completedAt,
      due_date: m.due_date ?? null,
      assignee_id: m.assignee_id ?? null,
      deliverable_url: m.deliverable_url ?? null,
    };
  });

  const { data: updatedRows, error: updateError } = await supabase
    .from('client_works')
    .update({
      milestones: normalized,
      updated_at: nowIso,
    })
    .eq('id', workId)
    .select('id');

  if (updateError || !updatedRows || updatedRows.length === 0) {
    return {
      success: false,
      error: updateError
        ? `Database update failed: ${updateError.message}`
        : 'Milestones update rejected: Project not found or prohibited by security policies.',
    };
  }

  const completedCount = normalized.filter((m) => m.status === 'completed').length;
  const { auditError } = await logWorkActivityAndMirrorLead({
    supabase,
    workId,
    actorId: callerProfile.id,
    eventType: 'milestone_updated',
    metadata: {
      total_milestones: normalized.length,
      completed_count: completedCount,
      titles: normalized.map((m) => m.title),
    },
    leadId: currentWork.lead_id as string | null,
    leadDescription: `Project ${currentWork.project_code} milestones updated (${completedCount}/${normalized.length} completed) by ${callerProfile.full_name}.`,
  });

  if (auditError) {
    const { error: rollbackError } = await supabase
      .from('client_works')
      .update({
        milestones: currentWork.milestones ?? [],
        updated_at: currentWork.updated_at,
      })
      .eq('id', workId);
    if (rollbackError) {
      console.error('[works] Compensating milestones rollback failed:', rollbackError.message);
    }
    return {
      success: false,
      error: `Milestones update aborted because audit log failed: ${auditError}`,
    };
  }

  revalidateWorkPaths(workId);
  return { success: true, data: normalized };
}

/**
 * Toggles or updates an individual milestone within a client work engagement.
 * Preserved signature for quick checklist interactions.
 */
export async function updateClientWorkMilestoneAction(
  input: unknown
): Promise<WorksActionResult<ClientWorkMilestone[]>> {
  const parsed = updateClientWorkMilestoneSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed for milestone update.',
      validationErrors: collectZodErrors(parsed.error.issues),
    };
  }

  const { workId, milestoneId, status } = parsed.data;

  const authCheck = await authenticateAndAuthorizeCaller();
  if (!authCheck.authorized) {
    return { success: false, error: authCheck.error };
  }

  const { supabase, callerProfile } = authCheck;

  const { data: currentWork, error: fetchError } = await supabase
    .from('client_works')
    .select('id, lead_id, project_code, account_lead_id, creative_lead_id, tech_lead_id, archived_at, milestones, updated_at')
    .eq('id', workId)
    .maybeSingle();

  if (fetchError || !currentWork) {
    return {
      success: false,
      error: 'Client work project not found or inaccessible under security boundaries.',
    };
  }

  if (currentWork.archived_at) {
    return {
      success: false,
      error: 'Archived projects cannot be edited. Restore the project first.',
    };
  }

  if (!canMutateWork(callerProfile, currentWork)) {
    return {
      success: false,
      error: 'Forbidden: Only administrators, sales managers, or assigned project leads can modify project milestones.',
    };
  }

  const rawMilestones = (currentWork.milestones as ClientWorkMilestone[]) || [];
  let found = false;
  let targetMilestoneTitle = milestoneId;

  const updatedMilestones: ClientWorkMilestone[] = rawMilestones.map((m) => {
    if (m.id === milestoneId) {
      found = true;
      targetMilestoneTitle = m.title;
      return {
        ...m,
        status,
        completed_at: status === 'completed' ? new Date().toISOString() : null,
      };
    }
    return m;
  });

  if (!found) {
    return {
      success: false,
      error: `Milestone "${milestoneId}" does not exist on this project.`,
    };
  }

  const { data: updatedRows, error: updateError } = await supabase
    .from('client_works')
    .update({
      milestones: updatedMilestones,
      updated_at: new Date().toISOString(),
    })
    .eq('id', workId)
    .select('id');

  if (updateError || !updatedRows || updatedRows.length === 0) {
    return {
      success: false,
      error: updateError
        ? `Database update failed: ${updateError.message}`
        : 'Milestone update rejected: Project not found or prohibited by security policies.',
    };
  }

  const { auditError } = await logWorkActivityAndMirrorLead({
    supabase,
    workId,
    actorId: callerProfile.id,
    eventType: 'milestone_updated',
    metadata: {
      milestone_id: milestoneId,
      title: targetMilestoneTitle,
      status,
    },
    leadId: currentWork.lead_id as string | null,
    leadDescription: `Deliverable milestone updated: "${targetMilestoneTitle}" marked as ${status} by ${callerProfile.full_name}.`,
  });

  if (auditError) {
    const { error: rollbackError } = await supabase
      .from('client_works')
      .update({
        milestones: rawMilestones,
        updated_at: currentWork.updated_at,
      })
      .eq('id', workId);
    if (rollbackError) {
      console.error('[works] Compensating milestone rollback failed:', rollbackError.message);
    }
    return {
      success: false,
      error: `Milestone update aborted because audit log failed: ${auditError}`,
    };
  }

  revalidateWorkPaths(workId);
  return {
    success: true,
    data: updatedMilestones,
  };
}

/**
 * Transitions a client work engagement across production delivery stages.
 * Reads and logs optional transition notes. Automatically marks health_status 'completed' on 'delivered'.
 */
export async function updateClientWorkStageAction(
  input: unknown
): Promise<WorksActionResult<{ stage: string; healthStatus: string }>> {
  const parsed = updateClientWorkStageSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed for production stage transition.',
      validationErrors: collectZodErrors(parsed.error.issues),
    };
  }

  const { workId, stage, notes } = parsed.data;

  const authCheck = await authenticateAndAuthorizeCaller();
  if (!authCheck.authorized) {
    return { success: false, error: authCheck.error };
  }

  const { supabase, callerProfile } = authCheck;

  const { data: currentWork, error: fetchError } = await supabase
    .from('client_works')
    .select('id, lead_id, project_code, account_lead_id, creative_lead_id, tech_lead_id, archived_at, delivery_stage, health_status, updated_at')
    .eq('id', workId)
    .maybeSingle();

  if (fetchError || !currentWork) {
    return {
      success: false,
      error: 'Client work project not found or inaccessible under security boundaries.',
    };
  }

  if (currentWork.archived_at) {
    return {
      success: false,
      error: 'Archived projects cannot be edited. Restore the project first.',
    };
  }

  if (!canMutateWork(callerProfile, currentWork)) {
    return {
      success: false,
      error: 'Forbidden: Only administrators, sales managers, or assigned project leads can transition production stages.',
    };
  }

  const previousStage = currentWork.delivery_stage as string;
  const previousHealth = currentWork.health_status as string;
  const nextHealth =
    stage === 'delivered'
      ? 'completed'
      : previousStage === 'delivered'
      ? 'on_track'
      : previousHealth;

  const updatePayload: Record<string, unknown> = {
    delivery_stage: stage,
    updated_at: new Date().toISOString(),
  };

  if (nextHealth !== previousHealth) {
    updatePayload.health_status = nextHealth;
  }

  const { data: updatedRows, error: updateError } = await supabase
    .from('client_works')
    .update(updatePayload)
    .eq('id', workId)
    .select('id');

  if (updateError || !updatedRows || updatedRows.length === 0) {
    return {
      success: false,
      error: updateError
        ? `Failed to transition delivery stage: ${updateError.message}`
        : 'Stage transition rejected: Project not found or prohibited by security policies.',
    };
  }

  const { auditError } = await logWorkActivityAndMirrorLead({
    supabase,
    workId,
    actorId: callerProfile.id,
    eventType: 'stage_changed',
    metadata: {
      previous_stage: currentWork.delivery_stage,
      new_stage: stage,
      notes: notes ?? null,
    },
    leadId: currentWork.lead_id as string | null,
    leadActivityType: 'status_change',
    leadDescription: `Production delivery stage transitioned from ${currentWork.delivery_stage} to ${stage} by ${callerProfile.full_name}.${notes ? ` Note: ${notes}` : ''}`,
  });

  if (auditError) {
    const { error: rollbackError } = await supabase
      .from('client_works')
      .update({
        delivery_stage: previousStage,
        health_status: previousHealth,
        updated_at: currentWork.updated_at,
      })
      .eq('id', workId);
    if (rollbackError) {
      console.error('[works] Compensating stage rollback failed:', rollbackError.message);
    }
    return {
      success: false,
      error: `Stage transition aborted because audit log failed: ${auditError}`,
    };
  }

  revalidateWorkPaths(workId);
  return {
    success: true,
    data: {
      stage,
      healthStatus: nextHealth,
    },
  };
}

/**
 * Updates operational delivery health status (on_track, at_risk, blocked, completed)
 * and persists the optional reason in work_activities.
 */
export async function updateClientWorkHealthAction(
  input: unknown
): Promise<WorksActionResult<{ healthStatus: string }>> {
  const parsed = updateClientWorkHealthSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed for delivery health update.',
      validationErrors: collectZodErrors(parsed.error.issues),
    };
  }

  const { workId, healthStatus, reason } = parsed.data;

  const authCheck = await authenticateAndAuthorizeCaller();
  if (!authCheck.authorized) {
    return { success: false, error: authCheck.error };
  }

  const { supabase, callerProfile } = authCheck;

  const { data: currentWork, error: fetchError } = await supabase
    .from('client_works')
    .select('id, lead_id, project_code, account_lead_id, creative_lead_id, tech_lead_id, archived_at, health_status, updated_at')
    .eq('id', workId)
    .maybeSingle();

  if (fetchError || !currentWork) {
    return {
      success: false,
      error: 'Client work project not found or inaccessible under security boundaries.',
    };
  }

  if (currentWork.archived_at) {
    return {
      success: false,
      error: 'Archived projects cannot be edited. Restore the project first.',
    };
  }

  if (!canMutateWork(callerProfile, currentWork)) {
    return {
      success: false,
      error: 'Forbidden: Only administrators, sales managers, or assigned project leads can update delivery health status.',
    };
  }

  const { data: updatedRows, error: updateError } = await supabase
    .from('client_works')
    .update({
      health_status: healthStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', workId)
    .select('id');

  if (updateError || !updatedRows || updatedRows.length === 0) {
    return {
      success: false,
      error: updateError
        ? `Failed to update delivery health: ${updateError.message}`
        : 'Health update rejected: Project not found or prohibited by security policies.',
    };
  }

  const { auditError } = await logWorkActivityAndMirrorLead({
    supabase,
    workId,
    actorId: callerProfile.id,
    eventType: 'health_changed',
    metadata: {
      previous_health: currentWork.health_status,
      new_health: healthStatus,
      reason: reason ?? null,
    },
    leadId: currentWork.lead_id as string | null,
    leadDescription: `Delivery health updated from ${currentWork.health_status} to ${healthStatus} by ${callerProfile.full_name}.${reason ? ` Reason: ${reason}` : ''}`,
  });

  if (auditError) {
    const { error: rollbackError } = await supabase
      .from('client_works')
      .update({
        health_status: currentWork.health_status,
        updated_at: currentWork.updated_at,
      })
      .eq('id', workId);
    if (rollbackError) {
      console.error('[works] Compensating health rollback failed:', rollbackError.message);
    }
    return {
      success: false,
      error: `Health status update aborted because audit log failed: ${auditError}`,
    };
  }

  revalidateWorkPaths(workId);
  return {
    success: true,
    data: { healthStatus },
  };
}

/**
 * Assigns or updates Account Lead, Creative Director, and Technical Director oversight.
 * Restricted strictly to administrators and sales managers; rejects viewer profile IDs.
 */
export async function assignClientWorkDirectorsAction(
  input: unknown
): Promise<
  WorksActionResult<{
    accountLeadId?: string | null;
    creativeLeadId?: string | null;
    techLeadId?: string | null;
  }>
> {
  const parsed = assignClientWorkLeadsSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed for project team assignment.',
      validationErrors: collectZodErrors(parsed.error.issues),
    };
  }

  const { workId, accountLeadId, creativeLeadId, techLeadId } = parsed.data;

  const authCheck = await authenticateAndAuthorizeCaller();
  if (!authCheck.authorized) {
    return { success: false, error: authCheck.error };
  }

  const { supabase, callerProfile } = authCheck;

  if (callerProfile.role !== 'admin' && callerProfile.role !== 'sales_manager') {
    return {
      success: false,
      error: 'Forbidden: Only administrators and sales managers can reassign project leads.',
    };
  }

  const { data: currentWork, error: fetchError } = await supabase
    .from('client_works')
    .select('id, lead_id, project_code, archived_at, account_lead_id, creative_lead_id, tech_lead_id, updated_at')
    .eq('id', workId)
    .maybeSingle();

  if (fetchError || !currentWork) {
    return {
      success: false,
      error: 'Client work project not found or inaccessible.',
    };
  }

  if (currentWork.archived_at) {
    return {
      success: false,
      error: 'Archived projects cannot be edited. Restore the project first.',
    };
  }

  const staffValidation = await validateNonViewerAssignees(
    supabase,
    callerProfile.role,
    [accountLeadId, creativeLeadId, techLeadId]
  );
  if (!staffValidation.valid) {
    return { success: false, error: staffValidation.error };
  }

  const updatePayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (accountLeadId !== undefined) {
    updatePayload.account_lead_id = accountLeadId;
  }
  if (creativeLeadId !== undefined) {
    updatePayload.creative_lead_id = creativeLeadId;
  }
  if (techLeadId !== undefined) {
    updatePayload.tech_lead_id = techLeadId;
  }

  const { data: updatedRows, error: updateError } = await supabase
    .from('client_works')
    .update(updatePayload)
    .eq('id', workId)
    .select('id');

  if (updateError || !updatedRows || updatedRows.length === 0) {
    return {
      success: false,
      error: updateError
        ? `Failed to assign project leads: ${updateError.message}`
        : 'Lead assignment rejected: Project not found or prohibited by security policies.',
    };
  }

  const summaryParts = [
    accountLeadId !== undefined
      ? `Account Lead: ${accountLeadId ? staffValidation.nameById.get(accountLeadId) || 'Assigned' : 'Unassigned'}`
      : null,
    creativeLeadId !== undefined
      ? `Creative Lead: ${creativeLeadId ? staffValidation.nameById.get(creativeLeadId) || 'Assigned' : 'Unassigned'}`
      : null,
    techLeadId !== undefined
      ? `Tech Lead: ${techLeadId ? staffValidation.nameById.get(techLeadId) || 'Assigned' : 'Unassigned'}`
      : null,
  ].filter(Boolean);

  const { auditError } = await logWorkActivityAndMirrorLead({
    supabase,
    workId,
    actorId: callerProfile.id,
    eventType: 'directors_assigned',
    metadata: {
      account_lead_id: accountLeadId ?? null,
      creative_lead_id: creativeLeadId ?? null,
      tech_lead_id: techLeadId ?? null,
      summary: summaryParts.join(', '),
    },
    leadId: currentWork.lead_id as string | null,
    leadDescription: `Project team updated (${summaryParts.join(', ')}) by ${callerProfile.full_name}.`,
  });

  if (auditError) {
    const { error: rollbackError } = await supabase
      .from('client_works')
      .update({
        account_lead_id: currentWork.account_lead_id ?? null,
        creative_lead_id: currentWork.creative_lead_id ?? null,
        tech_lead_id: currentWork.tech_lead_id ?? null,
        updated_at: currentWork.updated_at,
      })
      .eq('id', workId);
    if (rollbackError) {
      console.error('[works] Compensating team assignment rollback failed:', rollbackError.message);
    }
    return {
      success: false,
      error: `Project team update aborted because audit log failed: ${auditError}`,
    };
  }

  revalidateWorkPaths(workId);
  return {
    success: true,
    data: { accountLeadId, creativeLeadId, techLeadId },
  };
}

/**
 * Archives or restores a client project via archived_at timestamp.
 * Restricted to administrators and sales managers.
 */
export async function archiveClientWorkAction(
  input: unknown
): Promise<WorksActionResult<{ archivedAt: string | null }>> {
  const parsed = archiveClientWorkSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: 'Validation failed for archive state change.',
      validationErrors: collectZodErrors(parsed.error.issues),
    };
  }

  const authCheck = await authenticateAndAuthorizeCaller();
  if (!authCheck.authorized) {
    return { success: false, error: authCheck.error };
  }

  const { supabase, callerProfile } = authCheck;
  if (callerProfile.role !== 'admin' && callerProfile.role !== 'sales_manager') {
    return {
      success: false,
      error: 'Forbidden: Only administrators and sales managers can archive or restore projects.',
    };
  }

  const { workId, archived } = parsed.data;
  const { data: currentWork, error: fetchError } = await supabase
    .from('client_works')
    .select('id, lead_id, project_code, archived_at, updated_at')
    .eq('id', workId)
    .maybeSingle();

  if (fetchError || !currentWork) {
    return {
      success: false,
      error: 'Client work project not found or inaccessible.',
    };
  }

  const nowIso = new Date().toISOString();
  const nextArchivedAt = archived ? nowIso : null;

  const { data: updatedRows, error: updateError } = await supabase
    .from('client_works')
    .update({
      archived_at: nextArchivedAt,
      updated_at: nowIso,
    })
    .eq('id', workId)
    .select('id');

  if (updateError || !updatedRows || updatedRows.length === 0) {
    return {
      success: false,
      error: updateError
        ? `Failed to ${archived ? 'archive' : 'restore'} project: ${updateError.message}`
        : 'Archive action rejected: Project not found or prohibited by security policies.',
    };
  }

  const { auditError } = await logWorkActivityAndMirrorLead({
    supabase,
    workId,
    actorId: callerProfile.id,
    eventType: archived ? 'archived' : 'restored',
    metadata: {
      archived_at: nextArchivedAt,
    },
    leadId: currentWork.lead_id as string | null,
    leadDescription: `Project ${currentWork.project_code} ${archived ? 'archived' : 'restored'} by ${callerProfile.full_name}.`,
  });

  if (auditError) {
    const { error: rollbackError } = await supabase
      .from('client_works')
      .update({
        archived_at: currentWork.archived_at ?? null,
        updated_at: currentWork.updated_at,
      })
      .eq('id', workId);
    if (rollbackError) {
      console.error('[works] Compensating archive rollback failed:', rollbackError.message);
    }
    return {
      success: false,
      error: `Project ${archived ? 'archive' : 'restore'} aborted because audit log failed: ${auditError}`,
    };
  }

  revalidateWorkPaths(workId);
  return { success: true, data: { archivedAt: nextArchivedAt } };
}

/**
 * Permanently deletes a client work project. Strictly restricted to administrators per client_works_delete_policy.
 */
export async function deleteClientWorkAction(
  input: unknown
): Promise<WorksActionResult<{ deletedId: string }>> {
  const parsed = deleteClientWorkSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: 'Invalid project ID for deletion.',
      validationErrors: collectZodErrors(parsed.error.issues),
    };
  }

  const authCheck = await authenticateAndAuthorizeCaller();
  if (!authCheck.authorized) {
    return { success: false, error: authCheck.error };
  }

  const { supabase, callerProfile } = authCheck;
  if (callerProfile.role !== 'admin') {
    return {
      success: false,
      error: 'Forbidden: Only administrators may permanently delete client projects.',
    };
  }

  const { data: currentWork, error: fetchError } = await supabase
    .from('client_works')
    .select('id, lead_id, project_code, client_name, company')
    .eq('id', parsed.data.workId)
    .maybeSingle();

  if (fetchError || !currentWork) {
    return {
      success: false,
      error: 'Client work project not found or inaccessible.',
    };
  }

  if (currentWork.lead_id) {
    try {
      const { error: leadActError } = await supabase.from('lead_activities').insert({
        lead_id: currentWork.lead_id,
        actor_id: callerProfile.id,
        activity_type: 'system_event',
        description: `Client project ${currentWork.project_code} permanently deleted by ${callerProfile.full_name}.`,
        metadata: {
          work_id: currentWork.id,
          project_code: currentWork.project_code,
          client_name: currentWork.client_name,
          company: currentWork.company ?? null,
          event_type: 'deleted',
        },
      });
      if (leadActError) {
        console.warn('[works] Best-effort lead_activities delete log skipped:', leadActError.message);
      }
    } catch (err: unknown) {
      console.warn(
        '[works] Best-effort lead_activities delete log threw:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  const { data: deletedRows, error: deleteError } = await supabase
    .from('client_works')
    .delete()
    .eq('id', parsed.data.workId)
    .select('id');

  if (deleteError || !deletedRows || deletedRows.length === 0) {
    return {
      success: false,
      error: deleteError
        ? `Failed to delete project: ${deleteError.message}`
        : 'Delete rejected: Project not found or prohibited by security policies.',
    };
  }

  revalidateWorkPaths(parsed.data.workId);
  return { success: true, data: { deletedId: parsed.data.workId } };
}

/**
 * Retrieves chronological immutable audit history from public.work_activities for a project.
 * Permits read-only viewer access when the caller has active Client Works tab visibility.
 */
export async function getWorkActivitiesAction(
  workId: string
): Promise<WorksActionResult<WorkActivityItem[]>> {
  if (!workId || !UUID_PATTERN.test(workId)) {
    return { success: false, error: 'Invalid client work ID.' };
  }

  const authCheck = await authenticateWorksReader();
  if (!authCheck.authorized) {
    return { success: false, error: authCheck.error };
  }

  const { supabase } = authCheck;
  const { data: rows, error: queryError } = await supabase
    .from('work_activities')
    .select('id, work_id, actor_id, event_type, metadata, created_at')
    .eq('work_id', workId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (queryError) {
    return {
      success: false,
      error: `Could not load activity history: ${queryError.message}`,
    };
  }

  const activityRows = (rows || []) as Array<{
    id: string;
    work_id: string;
    actor_id: string | null;
    event_type: WorkActivityEventType;
    metadata: Record<string, unknown> | null;
    created_at: string;
  }>;

  const actorIds = [
    ...new Set(activityRows.map((r) => r.actor_id).filter((id): id is string => Boolean(id))),
  ];
  const actorNames = await getCrmDirectoryMap(supabase, actorIds);

  const hydrated: WorkActivityItem[] = activityRows.map((row) => ({
    id: row.id,
    work_id: row.work_id,
    actor_id: row.actor_id,
    actor_name: row.actor_id ? actorNames.get(row.actor_id) ?? 'CRM Staff' : 'System',
    event_type: row.event_type,
    metadata: row.metadata || {},
    created_at: row.created_at,
  }));

  return { success: true, data: hydrated };
}
