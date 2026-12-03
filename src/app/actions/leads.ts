'use server';

/**
 * @file leads.ts
 * @description Server Actions for commercial deal management, 360-degree client dossiers,
 *              pipeline stage advancement, omnichannel touchpoint logging, and deal parameter mutations.
 *              Enforces strict Next.js 16 Server Action boundaries, Supabase RLS security policies,
 *              role-based access guards (viewers blocked, sales executives restricted to assigned deals,
 *              administrators and sales managers permitted global commercial mutation scope),
 *              and transaction consistency across `public.leads` and `public.lead_activities`.
 * @module actions/leads
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { revalidatePath } from 'next/cache';
import { createClient } from '@/app/lib/supabase/server';
import { getCrmDirectoryList, getCrmDirectoryMap } from '@/app/admin/lib/crmDirectory';
import { dashboardFeature } from '@/app/admin/lib/dashboardContracts';
import { hasInternalCrmReadAccess, isCrmReadRole, isCrmWriteRole } from '@/app/lib/team-permissions-config';
import { normalizeEmail, normalizePhone, sanitizeHtml } from '@/app/lib/normalization';
import {
  createManualLeadSchema,
  updateLeadAssigneeSchema,
  updateLeadDealParametersSchema,
  convertLeadToDealSchema,
  updateLeadDetailsSchema,
  type UpdateLeadDetailsInput,
} from '@/app/lib/lead-schemas';
import type {
  ClientWorkDeliveryStage,
  ClientWorkHealthStatus,
  CrmUserRole,
  AssigneeOption,
  LeadActionResult,
  LeadDetailPayload,
  LeadWithRelations,
  LeadActivityWithActor,
  FunnelStatus,
  LeadSource,
  Profile,
  LeadPriority,
  LeadActivityType,
  PreferredChannel,
  ServiceCategory,
} from '@/types/crm';

const DEFAULT_NEW_FUNNEL_STATUS_ID = 'b0000000-0000-0000-0000-000000000001';
const DEFAULT_DIRECT_REFERRAL_SOURCE_ID = 'a0000000-0000-0000-0000-000000000003';
const DEFAULT_FOUNDER_OUTREACH_SOURCE_ID = 'a0000000-0000-0000-0000-000000000004';
const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function isValidUuid(id: string): boolean {
  return UUID_REGEX.test(id);
}

/**
 * Creates a new commercial deal dossier manually from the CRM workspace drawer.
 * Enforces RLS invariant `leads_insert_policy`:
 * - Admins and Sales Managers can assign to any active commercial personnel.
 * - Sales Executives are strictly restricted to assigning deals to themselves.
 * - Viewers are rejected with a privilege authorization exception.
 *
 * @param input Raw form values matching `createManualLeadSchema`.
 * @returns {Promise<LeadActionResult>} Outcome containing new lead identifiers or error message.
 */
export async function createManualLead(input: unknown): Promise<LeadActionResult> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        success: false,
        error: 'Unauthorized: Active CRM session required to register a prospective engagement.',
      };
    }

    const { data: callerProfile, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, email, role, status, feature_permissions')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError || !callerProfile) {
      return {
        success: false,
        error: 'Caller profile could not be verified in the agency directory.',
      };
    }

    if (callerProfile.status !== 'active') {
      return {
        success: false,
        error: 'Account suspended: Inactive personnel cannot register prospective engagements.',
      };
    }

    if (!isCrmWriteRole(callerProfile.role)) {
      return {
        success: false,
        error: 'Privilege Violation: Caller role is not permitted to create client records.',
      };
    }

    const canViewFinancials = dashboardFeature(
      callerProfile.role as CrmUserRole,
      callerProfile.feature_permissions,
      'can_view_financials'
    );

    const validationResult = createManualLeadSchema.safeParse(input);
    if (!validationResult.success) {
      const firstIssue = validationResult.error.issues[0];
      return {
        success: false,
        error: firstIssue ? firstIssue.message : 'Invalid prospective lead parameters.',
      };
    }

    const data = validationResult.data;

    const normalizedEmail = normalizeEmail(data.email);
    const phoneResult = normalizePhone(data.phone);
    const normalizedPhone = phoneResult.phone;

    const sanitizedName = sanitizeHtml(data.name) ?? data.name;
    const sanitizedCompany = sanitizeHtml(data.company);
    const sanitizedWebsite = sanitizeHtml(data.companyWebsite);
    const sanitizedIndustry = sanitizeHtml(data.industry);
    const sanitizedNotes = sanitizeHtml(data.notes);
    const sanitizedBudget = canViewFinancials ? sanitizeHtml(data.budgetBracket) : null;
    const initialExpectedValue = canViewFinancials ? data.expectedValue : 0;

    let targetAssigneeId: string | null = null;
    if (callerProfile.role === 'sales_executive') {
      targetAssigneeId = user.id;
    } else {
      targetAssigneeId =
        data.assignedTo && data.assignedTo.trim().length > 0
          ? data.assignedTo
          : user.id;

      if (targetAssigneeId !== user.id) {
        const { data: assigneeProfile } = await supabase
          .from('profiles')
          .select('id, role, status')
          .eq('id', targetAssigneeId)
          .maybeSingle();

        if (
          !assigneeProfile ||
          assigneeProfile.status !== 'active' ||
          !isCrmWriteRole(assigneeProfile.role)
        ) {
          return {
            success: false,
            error: 'Invalid assignee: Target representative must be an active commercial team member.',
          };
        }
      }
    }

    const defaultSourceId =
      callerProfile.role === 'admin'
        ? DEFAULT_FOUNDER_OUTREACH_SOURCE_ID
        : DEFAULT_DIRECT_REFERRAL_SOURCE_ID;
    const finalSourceId = data.leadSourceId || defaultSourceId;

    const { data: newLead, error: insertError } = await supabase
      .from('leads')
      .insert({
        name: sanitizedName,
        company: sanitizedCompany,
        company_website: sanitizedWebsite,
        industry: sanitizedIndustry,
        email: normalizedEmail,
        phone: normalizedPhone,
        preferred_channel: data.preferredChannel,
        lead_source_id: finalSourceId,
        source_detail: 'Manual CRM Workspace Entry',
        service_category: data.serviceCategory,
        budget_bracket: sanitizedBudget,
        priority: data.priority,
        status_id: DEFAULT_NEW_FUNNEL_STATUS_ID,
        assigned_to: targetAssigneeId,
        expected_value: initialExpectedValue,
        notes: sanitizedNotes,
        brief_payload: {
          created_via: 'manual_workspace_drawer',
          creator_id: user.id,
          creator_name: callerProfile.full_name,
          creator_role: callerProfile.role,
          phone_warning: phoneResult.warning,
          created_at: new Date().toISOString(),
        },
      })
      .select('id, lead_id')
      .single();

    if (insertError || !newLead) {
      return {
        success: false,
        error: `Database insertion rejected: ${insertError?.message || 'Unknown persistence fault.'}`,
      };
    }

    await supabase.from('lead_activities').insert({
      lead_id: newLead.id,
      actor_id: user.id,
      activity_type: 'system_event',
      description: `Prospect manually registered and assigned to commercial representative by ${callerProfile.full_name}.`,
      metadata: {
        lead_id_code: newLead.lead_id,
        creator_id: user.id,
        assigned_to: targetAssigneeId,
        source: 'manual_crm_drawer',
      },
    });

    revalidatePath('/admin');
    revalidatePath('/admin/leads');
    revalidatePath('/admin/deals');
    revalidatePath('/admin/tasks');
    revalidatePath('/admin/analytics');

    return {
      success: true,
      id: newLead.id,
      leadId: newLead.lead_id,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal Server Action Error';
    return {
      success: false,
      error: `Execution failure: ${message}`,
    };
  }
}

/**
 * Returns active acquisition sources for manual lead creation and attribution selectors.
 */
export async function getActiveLeadSourcesAction(): Promise<Array<{ id: string; name: string; color_code: string | null }>> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) return [];

  const { data: callerProfile } = await supabase
    .from('profiles')
    .select('role, status, account_domain')
    .eq('id', user.id)
    .maybeSingle();

  if (!hasInternalCrmReadAccess(callerProfile)) return [];

  const { data, error } = await supabase
    .from('lead_sources')
    .select('id, name, color_code')
    .eq('is_active', true)
    .order('name', { ascending: true });

  if (error || !data) return [];
  return data.map((s) => ({
    id: s.id,
    name: s.name,
    color_code: s.color_code ?? null,
  }));
}

export async function getActiveTeamAssignees(): Promise<AssigneeOption[]> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return [];
  }

  const { data: callerProfile } = await supabase
    .from('profiles')
    .select('role, status, account_domain')
    .eq('id', user.id)
    .maybeSingle();

  if (!hasInternalCrmReadAccess(callerProfile)) {
    return [];
  }

  const roster = await getCrmDirectoryList(supabase, ['admin', 'sales_manager', 'sales_executive']);

  return roster.map((p) => ({
    id: p.id,
    fullName: p.full_name,
    email: '',
    role: (p.role as CrmUserRole) || 'sales_executive',
  }));
}

/**
 * Retrieves the comprehensive 360-degree commercial client dossier for a specific deal.
 * Joins related stage progression, lead acquisition source, and assigned representative.
 * Enforces role guards: Sales Executives can only inspect deals assigned to their portfolio.
 *
 * @param leadId Primary key UUID of the deal record.
 * @returns {Promise<LeadActionResult<LeadDetailPayload>>} Full dossier, interaction history, and mutation options.
 */
export async function getLeadDetails(
  leadId: string
): Promise<LeadActionResult<LeadDetailPayload>> {
  try {
    if (!leadId || typeof leadId !== 'string' || !isValidUuid(leadId)) {
      return {
        success: false,
        error: 'Invalid deal identifier format.',
      };
    }

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        success: false,
        error: 'Unauthorized: Active CRM session required to inspect deal details.',
      };
    }

    const { data: callerProfile, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, email, role, status, feature_permissions')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError || !callerProfile) {
      return {
        success: false,
        error: 'Caller profile could not be verified in the agency directory.',
      };
    }

    if (callerProfile.status !== 'active') {
      return {
        success: false,
        error: 'Account suspended: Inactive personnel cannot access commercial dossiers.',
      };
    }

    if (!isCrmReadRole(callerProfile.role)) {
      return {
        success: false,
        error: 'Forbidden: Caller role is not permitted to inspect commercial dossiers.',
      };
    }

    const callerRole = callerProfile.role;
    const canViewFinancials = dashboardFeature(
      callerRole,
      callerProfile.feature_permissions,
      'can_view_financials'
    );

    const leadSelectColumns = [
      'id',
      'lead_id',
      'name',
      'company',
      'company_website',
      'industry',
      'phone',
      'email',
      'preferred_channel',
      'lead_source_id',
      'source_detail',
      'service_category',
      ...(canViewFinancials ? ['budget_bracket', 'expected_value'] : []),
      'priority',
      'status_id',
      'assigned_to',
      'next_follow_up',
      'lost_reason',
      'revisit_date',
      'notes',
      'brief_payload',
      'inquiry_count',
      'created_at',
      'converted_at',
      'updated_at',
      'funnel_statuses(id, name, bucket, color_code, sort_order, is_active, created_at)',
      'lead_sources(id, name, color_code, is_active, created_at)',
    ].join(',\n        ');

    const { data: rawLeadRecord, error: leadError } = await supabase
      .from('leads')
      .select(leadSelectColumns)
      .eq('id', leadId)
      .maybeSingle();

    interface LeadQueryRow {
      id: string;
      lead_id: string;
      name: string;
      company: string | null;
      company_website: string | null;
      industry: string | null;
      phone: string | null;
      email: string | null;
      preferred_channel: string | null;
      lead_source_id: string | null;
      source_detail: string | null;
      service_category: string | null;
      budget_bracket?: string | null;
      expected_value?: number | string | null;
      priority: string | null;
      status_id: string;
      assigned_to: string | null;
      next_follow_up: string | null;
      lost_reason: string | null;
      revisit_date: string | null;
      notes: string | null;
      brief_payload: Record<string, unknown> | null;
      inquiry_count: number | null;
      created_at: string;
      converted_at: string | null;
      updated_at: string;
      funnel_statuses: FunnelStatus | null;
      lead_sources: LeadSource | null;
    }

    const leadRecord = rawLeadRecord as unknown as LeadQueryRow | null;

    if (leadError || !leadRecord) {
      return {
        success: false,
        error: 'Deal record not found or inaccessible.',
      };
    }

    if (callerRole === 'sales_executive' && leadRecord.assigned_to !== user.id) {
      return {
        success: false,
        error: 'Privilege Violation: Sales executives may only access deals assigned to their portfolio.',
      };
    }

    // Parallelize dossier enrichments via security-barrier crm_team_directory so all roles see actor names.
    const [activitiesResult, statusesResult, directoryRoster, linkedWorkResult] = await Promise.all([
      supabase
        .from('lead_activities')
        .select(`
          id,
          lead_id,
          actor_id,
          activity_type,
          description,
          metadata,
          created_at
        `)
        .eq('lead_id', leadId)
        .order('created_at', { ascending: false }),

      supabase
        .from('funnel_statuses')
        .select('id, name, bucket, color_code, sort_order, is_active, created_at')
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),

      getCrmDirectoryList(supabase),

      supabase
        .from('client_works')
        .select('id, project_code, delivery_stage, health_status')
        .eq('lead_id', leadId)
        .maybeSingle(),
    ]);
    const { data: rawActivities } = activitiesResult;
    const { data: rawStatuses } = statusesResult;
    for (const [source, result] of [
      ['activities', activitiesResult],
      ['stages', statusesResult],
    ] as const) {
      if (result.error) console.error('[lead-details] Lookup failed', { source, code: result.error.code });
    }

    const rosterById = new Map(directoryRoster.map((member) => [member.id, member]));
    const missingIds = Array.from(
      new Set([
        ...(leadRecord.assigned_to ? [leadRecord.assigned_to] : []),
        ...((rawActivities || []).map((act) => act.actor_id).filter(Boolean) as string[]),
      ])
    ).filter((id) => !rosterById.has(id));

    const extraNamesById =
      missingIds.length > 0 ? await getCrmDirectoryMap(supabase, missingIds) : new Map<string, string>();

    const NORMALIZED_FINANCIAL_KEYS = new Set([
      'expectedvalue',
      'finalrevenue',
      'budget',
      'budgetamount',
      'budgetbracket',
      'estimatedbudget',
      'contractvalue',
    ]);

    const isFinancialKey = (key: string): boolean =>
      NORMALIZED_FINANCIAL_KEYS.has(key.toLowerCase().replace(/[^a-z0-9]/g, ''));

    const sanitizeMonetaryCopy = (text: string): string => {
      if (canViewFinancials) return text;
      return text
        .replace(/(?:₹|INR|\$)\s?[\d,]+(?:\.\d+)?(?:\s?[kKlLmMbB])?/g, '[Restricted]')
        .replace(/(\bexpected valuation of\b|\bcontract value of\b|\bbudget(?: bracket)? of\b)[^.\n]+/gi, '$1 [Restricted]');
    };

    const sanitizeUnknownValue = (val: unknown, maskSensitive = false): unknown => {
      if (val === null || val === undefined) return val;
      if (typeof val === 'string') return sanitizeMonetaryCopy(val);
      if (typeof val !== 'object') return maskSensitive ? '[Restricted]' : val;
      if (Array.isArray(val)) return val.map((item) => sanitizeUnknownValue(item, maskSensitive));
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (isFinancialKey(k)) {
          out[k] = '[Restricted]';
        } else {
          out[k] = sanitizeUnknownValue(v, maskSensitive);
        }
      }
      return out;
    };

    const sanitizeBriefPayload = (raw: Record<string, unknown> | null): Record<string, unknown> => {
      if (!raw || typeof raw !== 'object') return {};
      if (canViewFinancials) return raw;
      const sanitized: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (isFinancialKey(k)) continue;
        sanitized[k] = sanitizeUnknownValue(v);
      }
      return sanitized;
    };

    const sanitizeActivityMeta = (raw: unknown): Record<string, unknown> => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
      if (canViewFinancials) return raw as Record<string, unknown>;
      const sanitized: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (isFinancialKey(k)) continue;
        sanitized[k] = sanitizeUnknownValue(v);
      }
      return sanitized;
    };

    const activities: LeadActivityWithActor[] = (rawActivities || []).map((act) => {
      const actorMeta = act.actor_id ? rosterById.get(act.actor_id) : undefined;
      const fallbackName = act.actor_id ? extraNamesById.get(act.actor_id) : undefined;
      const resolvedName = actorMeta?.full_name || fallbackName || 'System Staff';
      const resolvedRole: CrmUserRole = isCrmReadRole(actorMeta?.role) ? actorMeta.role : 'viewer';

      return {
        id: act.id,
        lead_id: act.lead_id,
        actor_id: act.actor_id,
        actor_name: resolvedName,
        actor_role: resolvedRole,
        activity_type: act.activity_type as LeadActivityType,
        description: sanitizeMonetaryCopy(act.description),
        metadata: sanitizeActivityMeta(act.metadata),
        created_at: act.created_at,
        actor: act.actor_id
          ? {
              id: act.actor_id,
              full_name: resolvedName,
              role: resolvedRole,
              avatar_url: actorMeta?.avatar_url || null,
              email: null,
            }
          : null,
      };
    });

    const assigneeMeta = leadRecord.assigned_to ? rosterById.get(leadRecord.assigned_to) : undefined;
    const assigneeFallbackName = leadRecord.assigned_to
      ? extraNamesById.get(leadRecord.assigned_to)
      : undefined;

    const lead: LeadWithRelations = {
      id: leadRecord.id,
      lead_id: leadRecord.lead_id,
      name: leadRecord.name,
      company: leadRecord.company,
      company_website: leadRecord.company_website,
      industry: leadRecord.industry,
      phone: leadRecord.phone,
      email: leadRecord.email,
      preferred_channel: (leadRecord.preferred_channel as PreferredChannel) || 'Phone',
      lead_source_id: leadRecord.lead_source_id || '',
      source_detail: leadRecord.source_detail,
      service_category: (leadRecord.service_category as ServiceCategory) || 'Web & Digital',
      budget_bracket: canViewFinancials ? (leadRecord.budget_bracket ?? null) : null,
      priority: (leadRecord.priority as LeadPriority) || 'Medium',
      status_id: leadRecord.status_id,
      assigned_to: leadRecord.assigned_to,
      expected_value: canViewFinancials ? Number(leadRecord.expected_value) || 0 : 0,
      next_follow_up: leadRecord.next_follow_up,
      lost_reason: leadRecord.lost_reason,
      revisit_date: leadRecord.revisit_date,
      notes: leadRecord.notes,
      brief_payload: sanitizeBriefPayload(leadRecord.brief_payload),
      inquiry_count: Number(leadRecord.inquiry_count) || 1,
      created_at: leadRecord.created_at,
      converted_at: leadRecord.converted_at,
      updated_at: leadRecord.updated_at,
      status: leadRecord.funnel_statuses || undefined,
      lead_source: leadRecord.lead_sources || undefined,
      assignee:
        leadRecord.assigned_to && (assigneeMeta || assigneeFallbackName)
          ? ({
              id: leadRecord.assigned_to,
              full_name: assigneeMeta?.full_name || assigneeFallbackName || 'Team Member',
              role: (assigneeMeta?.role as CrmUserRole) || 'sales_executive',
              avatar_url: assigneeMeta?.avatar_url || null,
            } as unknown as Profile)
          : null,
    };

    const availableStatuses: FunnelStatus[] = (rawStatuses || []).map((s) => ({
      id: s.id,
      name: s.name,
      bucket: s.bucket,
      color_code: s.color_code || '#475569',
      sort_order: s.sort_order || 0,
      is_active: s.is_active,
      created_at: s.created_at,
    }));

    const availableAssignees: AssigneeOption[] = directoryRoster
      .filter((p) => ['admin', 'sales_manager', 'sales_executive'].includes(p.role || ''))
      .map((p) => ({
        id: p.id,
        fullName: p.full_name,
        email: '',
        role: (p.role as CrmUserRole) || 'sales_executive',
      }));

    const linkedWork = linkedWorkResult.data
      ? {
          id: linkedWorkResult.data.id,
          project_code: linkedWorkResult.data.project_code,
          delivery_stage: linkedWorkResult.data.delivery_stage as ClientWorkDeliveryStage,
          health_status: linkedWorkResult.data.health_status as ClientWorkHealthStatus,
        }
      : null;

    const payload: LeadDetailPayload = {
      lead,
      activities,
      availableStatuses,
      availableAssignees,
      funnelStatuses: availableStatuses,
      teamAssignees: availableAssignees,
      linkedWork,
      canViewFinancials,
    };

    return {
      success: true,
      data: payload,
      lead,
      activities,
      availableStatuses,
      availableAssignees,
      funnelStatuses: availableStatuses,
      teamAssignees: availableAssignees,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal Server Action Error';
    return {
      success: false,
      error: `Dossier retrieval fault: ${message}`,
    };
  }
}

/**
 * Reassigns commercial deal ownership to another active agency representative.
 * Strictly gated to Administrators and Sales Managers per Master PRD Section 7.
 * Appends a reassignment audit entry to the immutable activity ledger.
 *
 * @param inputOrLeadId Object conforming to `updateLeadAssigneeSchema` or leadId string.
 * @param optionalAssigneeId Target personnel profile UUID when called with positional arguments.
 * @param optionalNote Optional reassignment justification note when called with positional arguments.
 * @returns {Promise<LeadActionResult>} Operation outcome.
 */
export async function updateLeadAssignee(
  inputOrLeadId: unknown,
  optionalAssigneeId?: string,
  optionalNote?: string
): Promise<LeadActionResult> {
  try {
    let normalizedInput: unknown;
    if (typeof inputOrLeadId === 'string') {
      normalizedInput = {
        leadId: inputOrLeadId,
        newAssigneeId: optionalAssigneeId,
        note: optionalNote,
      };
    } else {
      normalizedInput = inputOrLeadId;
    }

    const validationResult = updateLeadAssigneeSchema.safeParse(normalizedInput);
    if (!validationResult.success) {
      const firstIssue = validationResult.error.issues[0];
      return {
        success: false,
        error: firstIssue ? firstIssue.message : 'Invalid reassignment parameters.',
      };
    }

    const data = validationResult.data;

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        success: false,
        error: 'Unauthorized: Active CRM session required to reassign deals.',
      };
    }

    const { data: callerProfile, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, email, role, status')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError || !callerProfile) {
      return {
        success: false,
        error: 'Caller profile could not be verified in the agency directory.',
      };
    }

    if (callerProfile.status !== 'active') {
      return {
        success: false,
        error: 'Account suspended: Inactive personnel cannot reassign deals.',
      };
    }

    if (callerProfile.role !== 'admin' && callerProfile.role !== 'sales_manager') {
      return {
        success: false,
        error: 'Privilege Violation: Deal reassignment requires Administrative or Sales Manager authorization.',
      };
    }

    const { data: destUser, error: destError } = await supabase
      .from('profiles')
      .select('id, full_name, role, status')
      .eq('id', data.newAssigneeId)
      .maybeSingle();

    if (destError || !destUser) {
      return {
        success: false,
        error: 'Target representative does not exist in the agency directory.',
      };
    }

    if (destUser.status !== 'active') {
      return {
        success: false,
        error: 'Cannot assign deal to an inactive or suspended representative.',
      };
    }

    if (!isCrmWriteRole(destUser.role)) {
      return {
        success: false,
        error: 'Cannot assign deal to read-only, delivery, or non-commercial personnel.',
      };
    }

    const { data: currentLead, error: currentLeadError } = await supabase
      .from('leads')
      .select('id, lead_id, assigned_to, converted_at')
      .eq('id', data.leadId)
      .maybeSingle();

    if (currentLeadError || !currentLead) {
      return {
        success: false,
        error: 'Deal record not found or inaccessible.',
      };
    }

    if (currentLead.converted_at && callerProfile.role !== 'admin') {
      return {
        success: false,
        error: 'Forbidden: Converted deals are locked from non-admin modifications.',
      };
    }

    const { error: updateError } = await supabase
      .from('leads')
      .update({ assigned_to: data.newAssigneeId })
      .eq('id', data.leadId);

    if (updateError) {
      return {
        success: false,
        error: `Reassignment update rejected: ${updateError.message}`,
      };
    }

    const sanitizedNote = data.note ? sanitizeHtml(data.note.trim()) : null;
    const descriptionText = sanitizedNote
      ? `Deal reassigned to ${destUser.full_name} by ${callerProfile.full_name}. Note: ${sanitizedNote}`
      : `Deal reassigned to ${destUser.full_name} by ${callerProfile.full_name}.`;

    await supabase.from('lead_activities').insert({
      lead_id: data.leadId,
      actor_id: user.id,
      activity_type: 'reassignment',
      description: descriptionText,
      metadata: {
        previous_assignee_id: currentLead.assigned_to,
        new_assignee_id: data.newAssigneeId,
        new_assignee_name: destUser.full_name,
        reassigned_by: callerProfile.full_name,
        note: sanitizedNote,
      },
    });

    revalidatePath('/admin');
    revalidatePath('/admin/leads');
    revalidatePath('/admin/deals');
    revalidatePath('/admin/tasks');
    revalidatePath('/admin/team');
    revalidatePath(`/admin/leads/${data.leadId}`);
    revalidatePath(`/admin/deals/${data.leadId}`);

    return {
      success: true,
      id: data.leadId,
      leadId: data.leadId,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal Server Action Error';
    return {
      success: false,
      error: `Execution failure: ${message}`,
    };
  }
}

/**
 * Modifies commercial deal parameters (valuation, priority tier, internal notes).
 * Enforces role guards: Sales Executives may only edit deals assigned to their portfolio.
 *
 * @param inputOrLeadId Object conforming to `updateLeadDealParametersSchema` or leadId string.
 * @param optionalPayload Deal parameters when called with positional arguments.
 * @returns {Promise<LeadActionResult>} Operation outcome.
 */
export async function updateLeadDealParameters(
  inputOrLeadId: unknown,
  optionalPayload?: {
    expectedValue?: number;
    priority?: LeadPriority;
    notes?: string | null;
  }
): Promise<LeadActionResult> {
  try {
    let normalizedInput: unknown;
    if (typeof inputOrLeadId === 'string') {
      normalizedInput = {
        leadId: inputOrLeadId,
        expectedValue: optionalPayload?.expectedValue,
        priority: optionalPayload?.priority,
        notes: optionalPayload?.notes,
      };
    } else {
      normalizedInput = inputOrLeadId;
    }

    const validationResult = updateLeadDealParametersSchema.safeParse(normalizedInput);
    if (!validationResult.success) {
      const firstIssue = validationResult.error.issues[0];
      return {
        success: false,
        error: firstIssue ? firstIssue.message : 'Invalid deal parameter values.',
      };
    }

    const data = validationResult.data;

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        success: false,
        error: 'Unauthorized: Active CRM session required to modify deal parameters.',
      };
    }

    const { data: callerProfile, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, email, role, status, feature_permissions')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError || !callerProfile) {
      return {
        success: false,
        error: 'Caller profile could not be verified in the agency directory.',
      };
    }

    if (callerProfile.status !== 'active') {
      return {
        success: false,
        error: 'Account suspended: Inactive personnel cannot modify deal parameters.',
      };
    }

    if (!isCrmWriteRole(callerProfile.role)) {
      return {
        success: false,
        error: 'Privilege Violation: Caller role cannot modify deal parameters.',
      };
    }

    const canViewFinancials = dashboardFeature(
      callerProfile.role as CrmUserRole,
      callerProfile.feature_permissions,
      'can_view_financials'
    );

    if (data.expectedValue !== undefined && !canViewFinancials) {
      return {
        success: false,
        error: 'Privilege Violation: Financial view permission is required to modify deal valuation.',
      };
    }

    const { data: currentLead, error: leadError } = await supabase
      .from('leads')
      .select('id, assigned_to, converted_at')
      .eq('id', data.leadId)
      .maybeSingle();

    if (leadError || !currentLead) {
      return {
        success: false,
        error: 'Deal record not found or inaccessible.',
      };
    }

    if (currentLead.converted_at && callerProfile.role !== 'admin') {
      return {
        success: false,
        error: 'Forbidden: Converted deals are locked from non-admin modifications.',
      };
    }

    if (callerProfile.role === 'sales_executive' && currentLead.assigned_to !== user.id) {
      return {
        success: false,
        error: 'Privilege Violation: Sales executives may only edit deals assigned to their portfolio.',
      };
    }

    const updatePayload: Record<string, unknown> = {};
    if (data.expectedValue !== undefined) {
      updatePayload.expected_value = data.expectedValue;
    }
    if (data.priority !== undefined) {
      updatePayload.priority = data.priority;
    }
    if (data.notes !== undefined) {
      updatePayload.notes =
        data.notes && data.notes.trim().length > 0
          ? sanitizeHtml(data.notes.trim())
          : null;
    }

    if (Object.keys(updatePayload).length > 0) {
      const { error: updateError } = await supabase
        .from('leads')
        .update(updatePayload)
        .eq('id', data.leadId);

      if (updateError) {
        return {
          success: false,
          error: `Deal parameters update rejected: ${updateError.message}`,
        };
      }

      await supabase.from('lead_activities').insert({
        lead_id: data.leadId,
        actor_id: user.id,
        activity_type: 'field_update',
        description: `Deal terms updated by ${callerProfile.full_name}.`,
        metadata: {
          updated_fields: Object.keys(updatePayload),
        },
      });
    }

    revalidatePath('/admin');
    revalidatePath('/admin/leads');
    revalidatePath('/admin/deals');
    revalidatePath('/admin/tasks');
    revalidatePath('/admin/analytics');
    revalidatePath(`/admin/leads/${data.leadId}`);
    revalidatePath(`/admin/deals/${data.leadId}`);

    return {
      success: true,
      id: data.leadId,
      leadId: data.leadId,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal Server Action Error';
    return {
      success: false,
      error: `Execution failure: ${message}`,
    };
  }
}

/**
 * One-click clearance for completed follow-up touchpoints from the scheduler queue.
 * Clears the next_follow_up date and logs completion in the activity ledger.
 *
 * @param leadId Lead identifier.
 * @param note Optional resolution context.
 * @returns {Promise<LeadActionResult>} Operation outcome.
 */
export async function clearLeadFollowUp(
  leadId: string,
  expectedFollowUp: string,
  note?: string
): Promise<LeadActionResult> {
  try {
    const isTimestamp = typeof expectedFollowUp === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(expectedFollowUp) &&
      Number.isFinite(Date.parse(expectedFollowUp));
    if (typeof leadId !== 'string' || !isValidUuid(leadId) || !isTimestamp || (note !== undefined && (typeof note !== 'string' || note.length > 2000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(note)))) {
      return { success: false, error: 'Invalid follow-up details.' };
    }
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return { success: false, error: 'Unauthorized: Session required.' };
    }

    const { data: callerProfile } = await supabase
      .from('profiles')
      .select('role, status, account_domain')
      .eq('id', user.id)
      .maybeSingle();

    if (!callerProfile || callerProfile.status !== 'active') {
      return { success: false, error: 'Account suspended or unverified.' };
    }
    if (callerProfile.account_domain === 'client_hub' || !isCrmWriteRole(callerProfile.role)) {
      return { success: false, error: 'Your role cannot complete follow-ups.' };
    }
    const cleanNote = note ? sanitizeHtml(note) : null;
    if (cleanNote && cleanNote.length > 2000) return { success: false, error: 'Follow-up note is too long.' };
    const { data: completed, error: updateError } = await supabase.rpc('complete_lead_follow_up', {
      p_lead_id: leadId,
      p_expected_follow_up: expectedFollowUp,
      p_note: cleanNote,
    });
    if (updateError) {
      console.error('[clear-follow-up] Transaction failed:', updateError.message);
      return { success: false, error: 'Could not complete this follow-up. Please try again.' };
    }
    if (!completed) return { success: false, error: 'Follow-up changed, was already completed, or is inaccessible. Refresh and try again.' };

    revalidatePath('/admin');
    revalidatePath('/admin/tasks');
    revalidatePath('/admin/leads');
    revalidatePath('/admin/deals');
    revalidatePath(`/admin/leads/${leadId}`);
    revalidatePath(`/admin/deals/${leadId}`);

    return { success: true, id: leadId };
  } catch (err: unknown) {
    console.error('[clear-follow-up] Unexpected failure:', err);
    return { success: false, error: 'Could not complete this follow-up. Please try again.' };
  }
}

/**
 * Converts a raw inbound lead or inquiry into an active commercial deal opportunity.
 * Advances the lead into a qualified stage with target contract valuation, deal priority,
 * and designated representative assignment.
 *
 * @param input Raw input matching convertLeadToDealSchema.
 * @returns {Promise<LeadActionResult>}
 */
export async function convertInboundLeadToDealAction(
  input: unknown
): Promise<LeadActionResult> {
  try {
    const parsed = convertLeadToDealSchema.safeParse(input);

    if (!parsed.success) {
      const validationErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0]?.toString() || 'form';
        validationErrors[field] = issue.message;
      }
      return {
        success: false,
        error: 'Validation failed for lead conversion.',
        validationErrors,
      };
    }

    const { leadId, targetStatusId, expectedValue, assignedTo, priority, notes } = parsed.data;

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        success: false,
        error: 'Unauthorized: Active CRM session required to convert inbound lead.',
      };
    }

    const { data: callerProfile, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, email, role, status, feature_permissions')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError || !callerProfile) {
      return {
        success: false,
        error: 'Forbidden: Operational identity profile not found.',
      };
    }

    if (callerProfile.status !== 'active') {
      return {
        success: false,
        error: 'Forbidden: Inactive or suspended accounts cannot convert leads.',
      };
    }

    // Managerial Authorization Guard: Inbound triage and commercial deal creation restricted to Admin & Sales Manager
    if (callerProfile.role !== 'admin' && callerProfile.role !== 'sales_manager') {
      return {
        success: false,
        error: 'Forbidden: Only administrators and sales managers can convert inbound leads to pipeline deals.',
      };
    }

    const canViewFinancials = dashboardFeature(
      callerProfile.role as CrmUserRole,
      callerProfile.feature_permissions,
      'can_view_financials'
    );

    // Verify existing lead
    const { data: lead, error: leadError } = await supabase
      .from('leads')
      .select('id, lead_id, name, company, status_id, assigned_to, converted_at, expected_value, funnel_statuses(id, name, bucket)')
      .eq('id', leadId)
      .maybeSingle();

    if (leadError || !lead) {
      return {
        success: false,
        error: 'Inbound inquiry not found or inaccessible under security boundaries.',
      };
    }

    const currentBucket = (lead.funnel_statuses as { bucket?: string } | null)?.bucket || '';
    if (lead.converted_at || currentBucket === 'converted') {
      return {
        success: false,
        error: 'Invalid transition: Converted deals cannot be downgraded back to pipeline deals via inbound conversion.',
      };
    }

    // Resolve target status: if not provided or valid, find first potential status
    let resolvedStatusId = targetStatusId;
    let targetStatusName = 'Qualified Deal';

    if (!resolvedStatusId) {
      const { data: statusMatch } = await supabase
        .from('funnel_statuses')
        .select('id, name, bucket, is_active')
        .eq('is_active', true)
        .eq('bucket', 'potential')
        .order('sort_order', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (statusMatch) {
        resolvedStatusId = statusMatch.id;
        targetStatusName = statusMatch.name;
      } else {
        // Fallback to current status
        resolvedStatusId = lead.status_id;
      }
    } else {
      const { data: statusObj } = await supabase
        .from('funnel_statuses')
        .select('id, name, bucket, is_active')
        .eq('id', resolvedStatusId)
        .maybeSingle();

      if (!statusObj || !statusObj.is_active) {
        return {
          success: false,
          error: 'Invalid target stage: Funnel stage does not exist or is currently inactive.',
        };
      }

      if (statusObj.bucket === 'converted' || statusObj.bucket === 'lost') {
        return {
          success: false,
          error: 'Invalid target stage: Inbound conversion must enter an active pipeline stage, not terminal states.',
        };
      }

      targetStatusName = statusObj.name;
    }

    // Determine and validate assignee
    let finalAssignee = lead.assigned_to;
    if (assignedTo && isValidUuid(assignedTo)) {
      const { data: assigneeProfile } = await supabase
        .from('profiles')
        .select('id, role, status, account_domain')
        .eq('id', assignedTo)
        .maybeSingle();

      if (
        !assigneeProfile ||
        assigneeProfile.status !== 'active' ||
        assigneeProfile.account_domain === 'client_hub' ||
        !isCrmWriteRole(assigneeProfile.role)
      ) {
        return {
          success: false,
          error: 'Invalid assignee: Target representative must hold an active commercial role.',
        };
      }
      finalAssignee = assignedTo;
    }

    const cleanNotes = notes ? sanitizeHtml(notes) ?? notes : null;
    const effectiveValuation = canViewFinancials ? expectedValue : Number(lead.expected_value) || 0;

    // Execute atomic update with row verification
    const { data: updatedRows, error: updateError } = await supabase
      .from('leads')
      .update({
        status_id: resolvedStatusId,
        expected_value: effectiveValuation,
        priority,
        assigned_to: finalAssignee,
        updated_at: new Date().toISOString(),
      })
      .eq('id', leadId)
      .select('id');

    if (updateError || !updatedRows || updatedRows.length === 0) {
      return {
        success: false,
        error: updateError
          ? `Database mutation error during lead conversion: ${updateError.message}`
          : 'Lead conversion failed: Inbound inquiry not found or inaccessible.',
      };
    }

    // Log conversion activity
    const activityDesc = canViewFinancials
      ? `Inbound lead converted to active deal (${targetStatusName}) with expected valuation ₹${effectiveValuation.toLocaleString('en-IN')} by ${callerProfile.full_name}.${cleanNotes ? ` Notes: ${cleanNotes}` : ''}`
      : `Inbound lead converted to active deal (${targetStatusName}) by ${callerProfile.full_name}.${cleanNotes ? ` Notes: ${cleanNotes}` : ''}`;

    await supabase.from('lead_activities').insert({
      lead_id: leadId,
      actor_id: user.id,
      activity_type: 'note_added',
      description: activityDesc,
      metadata: {
        converted_to_deal: true,
        previous_status_id: lead.status_id,
        new_status_id: resolvedStatusId,
        ...(canViewFinancials ? { expected_value: effectiveValuation } : {}),
        priority,
        assigned_to: finalAssignee,
      },
    });

    revalidatePath('/admin');
    revalidatePath('/admin/leads');
    revalidatePath('/admin/deals');
    revalidatePath('/admin/tasks');
    revalidatePath(`/admin/leads/${leadId}`);
    revalidatePath(`/admin/deals/${leadId}`);

    return {
      success: true,
      id: leadId,
      leadId,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected lead conversion fault.';
    return { success: false, error: message };
  }
}
/**
 * Updates comprehensive commercial engagement scope, contact coordinates,
 * deal valuation, priority tier, and client notes from the Client 360° Dossier Drawer.
 *
 * @param input Raw payload validated against updateLeadDetailsSchema
 * @returns {Promise<LeadActionResult>} Operation outcome
 */
export async function updateLeadDetailsAction(
  input: UpdateLeadDetailsInput
): Promise<LeadActionResult> {
  try {
    const validationResult = updateLeadDetailsSchema.safeParse(input);
    if (!validationResult.success) {
      const firstIssue = validationResult.error.issues[0];
      return {
        success: false,
        error: firstIssue ? firstIssue.message : 'Invalid lead details parameters.',
      };
    }

    const data = validationResult.data;

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        success: false,
        error: 'Unauthorized: Active CRM session required to modify lead details.',
      };
    }

    const { data: callerProfile, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, email, role, status, feature_permissions')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError || !callerProfile) {
      return {
        success: false,
        error: 'Caller profile could not be verified in the agency directory.',
      };
    }

    if (callerProfile.status !== 'active') {
      return {
        success: false,
        error: 'Account suspended: Inactive personnel cannot modify lead parameters.',
      };
    }

    if (!isCrmWriteRole(callerProfile.role)) {
      return {
        success: false,
        error: 'Privilege Violation: Caller role cannot modify lead parameters.',
      };
    }

    const canViewFinancials = dashboardFeature(
      callerProfile.role as CrmUserRole,
      callerProfile.feature_permissions,
      'can_view_financials'
    );

    const { data: currentLead, error: leadError } = await supabase
      .from('leads')
      .select('id, assigned_to, converted_at, name, company, email, phone')
      .eq('id', data.leadId)
      .maybeSingle();

    if (leadError || !currentLead) {
      return {
        success: false,
        error: 'Lead record not found or inaccessible.',
      };
    }

    if (currentLead.converted_at && callerProfile.role !== 'admin') {
      return {
        success: false,
        error: 'Forbidden: Converted deals are locked from non-admin modifications.',
      };
    }

    if (callerProfile.role === 'sales_executive' && currentLead.assigned_to !== user.id) {
      return {
        success: false,
        error: 'Privilege Violation: Sales executives may only edit leads assigned to their portfolio.',
      };
    }

    // Enforce PostgreSQL chk_lead_contact_info constraint: at least one coordinate must be preserved
    const finalEmail = data.email !== undefined
      ? (data.email && data.email.trim().length > 0 ? normalizeEmail(data.email) : null)
      : currentLead.email;
    const finalPhone = data.phone !== undefined
      ? (data.phone && data.phone.trim().length > 0 ? (normalizePhone(data.phone)?.phone || null) : null)
      : currentLead.phone;

    if (!finalEmail && !finalPhone) {
      return {
        success: false,
        error: 'Invariant Violation: A lead must retain at least one valid contact coordinate (email or phone).',
      };
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (data.name !== undefined) {
      const trimmed = data.name.trim();
      updatePayload.name = sanitizeHtml(trimmed) ?? trimmed;
    }
    if (data.company !== undefined) {
      updatePayload.company = data.company && data.company.trim().length > 0 ? sanitizeHtml(data.company.trim()) : null;
    }
    if (data.companyWebsite !== undefined) {
      updatePayload.company_website = data.companyWebsite && data.companyWebsite.trim().length > 0 ? sanitizeHtml(data.companyWebsite.trim()) : null;
    }
    if (data.industry !== undefined) {
      updatePayload.industry = data.industry && data.industry.trim().length > 0 ? sanitizeHtml(data.industry.trim()) : null;
    }
    if (data.email !== undefined) {
      updatePayload.email = finalEmail;
    }
    if (data.phone !== undefined) {
      updatePayload.phone = finalPhone;
    }
    if (data.preferredChannel !== undefined) {
      updatePayload.preferred_channel = data.preferredChannel;
    }
    if (data.serviceCategory !== undefined) {
      updatePayload.service_category = data.serviceCategory;
    }
    if (canViewFinancials) {
      if (data.budgetBracket !== undefined) {
        updatePayload.budget_bracket = data.budgetBracket && data.budgetBracket.trim().length > 0 ? sanitizeHtml(data.budgetBracket.trim()) : null;
      }
      if (data.expectedValue !== undefined) {
        updatePayload.expected_value = data.expectedValue;
      }
    }
    if (data.priority !== undefined) {
      updatePayload.priority = data.priority;
    }
    if (data.notes !== undefined) {
      updatePayload.notes = data.notes && data.notes.trim().length > 0 ? sanitizeHtml(data.notes.trim()) : null;
    }

    const { error: updateError } = await supabase
      .from('leads')
      .update(updatePayload)
      .eq('id', data.leadId);

    if (updateError) {
      return {
        success: false,
        error: `Lead details update rejected: ${updateError.message}`,
      };
    }

    // Immutable audit ledger entry - strictly enforces PostgreSQL CHECK constraint ('field_update')
    const { error: activityError } = await supabase.from('lead_activities').insert({
      lead_id: data.leadId,
      actor_id: user.id,
      activity_type: 'field_update',
      description: `Lead details & commercial scope updated by ${callerProfile.full_name}`,
      metadata: {
        updated_fields: Object.keys(updatePayload).filter((k) => k !== 'updated_at'),
        updated_at: updatePayload.updated_at,
      },
    });

    if (activityError) {
      console.error('[updateLeadDetailsAction] Activity ledger append failed:', activityError);
    }

    revalidatePath('/admin');
    revalidatePath('/admin/leads');
    revalidatePath('/admin/deals');
    revalidatePath('/admin/tasks');
    revalidatePath(`/admin/leads/${data.leadId}`);
    revalidatePath(`/admin/deals/${data.leadId}`);

    return {
      success: true,
      leadId: data.leadId,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal failure while updating lead details.';
    return {
      success: false,
      error: message,
    };
  }
}
