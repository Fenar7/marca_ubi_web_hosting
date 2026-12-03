/**
 * @file client-hub-escalations.ts
 * @description Server Actions for Client Hub Escalation SLA Desk (`ESC-1001+`, `+4h`/`+24h` SLA,
 *              strict `super_admin_only` isolation for `manager_complaint` & `billing_dispute`)
 *              and `/admin/hub-inbox` DLP moderation (`Redact PII`, `Whitelist Brand Pattern`).
 * @module actions/client-hub-escalations
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/app/lib/supabase/server';
import { getAdminClient } from '@/app/lib/supabase/admin';
import {
  createHubEscalationSchema,
  DLP_REDACTION_PLACEHOLDER,
  updateEscalationStatusSchema,
} from '@/app/lib/client-hub-schemas';
import { isCrmWriteRole } from '@/app/lib/team-permissions-config';
import type {
  HubActionResult,
  HubEscalationItem,
  HubEscalationTargetScope,
} from '@/types/client-hub';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const redactDlpInputSchema = z.object({
  incidentId: z.string().regex(UUID_REGEX, 'Valid Incident ID is required.'),
  workId: z.string().regex(UUID_REGEX, 'Valid Work ID is required.'),
  reviewNotes: z.string().trim().max(1000).optional(),
});

const whitelistDlpInputSchema = z.object({
  workId: z.string().regex(UUID_REGEX, 'Valid Work ID is required.'),
  incidentId: z.string().regex(UUID_REGEX, 'Valid Incident ID is required.').optional(),
  patternType: z.enum(['email_address', 'phone_number', 'domain']),
  patternValue: z.string().trim().min(3).max(160),
  reason: z.string().trim().min(3).max(300),
});

interface ActorProfile {
  userId: string;
  role: string;
  accountDomain: string;
  fullName: string;
}

async function resolveActor(): Promise<ActorProfile> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();

  if (authErr || !user) {
    throw new Error('UNAUTHORIZED: Authentication required.');
  }

  const adminClient = getAdminClient();
  const { data: profile, error: profErr } = await adminClient
    .from('profiles')
    .select('id, role, status, account_domain, full_name')
    .eq('id', user.id)
    .maybeSingle();

  if (profErr || !profile || profile.status !== 'active') {
    throw new Error('FORBIDDEN: Account is inactive or suspended.');
  }

  return {
    userId: String(profile.id),
    role: String(profile.role),
    accountDomain: String(profile.account_domain || 'internal_crm'),
    fullName: String(profile.full_name || 'Agency Member'),
  };
}

async function canModerateWork(workId: string, actor: ActorProfile): Promise<boolean> {
  if (actor.accountDomain !== 'internal_crm' || !isCrmWriteRole(actor.role)) {
    return false;
  }
  if (actor.role === 'admin') {
    return true;
  }
  const adminClient = getAdminClient();
  const { data: wm } = await adminClient
    .from('work_members')
    .select('id, expires_at')
    .eq('work_id', workId)
    .eq('user_id', actor.userId)
    .eq('member_role', 'manager')
    .eq('status', 'active')
    .maybeSingle();
  if (!wm) return false;
  return !wm.expires_at || new Date(String(wm.expires_at)).getTime() > Date.now();
}

/**
 * Files a Hub SLA escalation (`ESC-1001+`). Automatically pins `manager_complaint` and
 * `billing_dispute` to `super_admin_only` with zero Manager notifications/visibility,
 * and computes `+4h` (high/critical) or `+24h` (low/medium) SLA deadlines.
 */
export async function createHubEscalationAction(
  rawInput: unknown
): Promise<HubActionResult<HubEscalationItem>> {
  const parsed = createHubEscalationSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid escalation payload.',
    };
  }

  let actor: ActorProfile;
  try {
    actor = await resolveActor();
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const { workId, channelId, messageId, category, severity, subject, description } = parsed.data;
  const adminClient = getAdminClient();

  if (actor.role !== 'admin') {
    const { data: wm } = await adminClient
      .from('work_members')
      .select('id, can_file_escalations, status, expires_at')
      .eq('work_id', workId)
      .eq('user_id', actor.userId)
      .eq('status', 'active')
      .maybeSingle();

    const active = Boolean(
      wm && (!wm.expires_at || new Date(String(wm.expires_at)).getTime() > Date.now())
    );
    if (!active || !wm?.can_file_escalations) {
      return {
        success: false,
        code: 'FORBIDDEN',
        error: 'Only authorized project seats may file SLA escalations.',
      };
    }
  }

  const isConfidentialExecutive =
    category === 'manager_complaint' || category === 'billing_dispute';
  const targetScope: HubEscalationTargetScope = isConfidentialExecutive
    ? 'super_admin_only'
    : 'manager_and_admin';

  const slaHours = severity === 'critical' || severity === 'high' ? 4 : 24;
  const slaDueAt = new Date(Date.now() + slaHours * 60 * 60 * 1000).toISOString();

  const { data: created, error: insErr } = await adminClient
    .from('hub_escalations')
    .insert({
      work_id: workId,
      channel_id: channelId ?? null,
      message_id: messageId ?? null,
      raised_by: actor.userId,
      category,
      severity,
      target_scope: targetScope,
      status: 'submitted',
      subject: subject.trim(),
      description: description.trim(),
      sla_due_at: slaDueAt,
    })
    .select('*')
    .single();

  if (insErr || !created) {
    return {
      success: false,
      code: 'INTERNAL_ERROR',
      error: insErr?.message || 'Failed to file escalation.',
    };
  }

  await adminClient.from('hub_audit_logs').insert({
    work_id: workId,
    actor_id: actor.userId,
    event_type: 'escalation_created',
    target_type: 'escalation',
    target_id: created.id,
    confidential_scope: isConfidentialExecutive ? 'super_admin_only' : 'standard',
    metadata: {
      escalation_code: created.escalation_code,
      category,
      severity,
      target_scope: targetScope,
    },
  });

  try {
    revalidatePath('/admin/hub-inbox');
    revalidatePath('/hub');
  } catch {
    // Safe no-op
  }

  return { success: true, data: created as HubEscalationItem };
}

/**
 * Transitions an escalation's SLA status (`acknowledged`, `in_remediation`, `resolved`, etc.).
 * Strictly blocks Project Managers from reading or modifying `super_admin_only` tickets.
 */
export async function updateEscalationStatusAction(
  rawInput: unknown
): Promise<HubActionResult<HubEscalationItem>> {
  const parsed = updateEscalationStatusSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid escalation update.',
    };
  }

  let actor: ActorProfile;
  try {
    actor = await resolveActor();
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const { escalationId, workId, status, assignedTo, resolutionSummary } = parsed.data;
  const canModerate = await canModerateWork(workId, actor);
  if (!canModerate) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Only Super Admins or active Project Managers may update escalations.',
    };
  }

  const adminClient = getAdminClient();
  const { data: existing } = await adminClient
    .from('hub_escalations')
    .select('*')
    .eq('id', escalationId)
    .eq('work_id', workId)
    .maybeSingle();

  if (!existing) {
    return { success: false, code: 'NOT_FOUND', error: 'Escalation not found.' };
  }

  if (existing.target_scope === 'super_admin_only' && actor.role !== 'admin') {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Confidential executive escalations may only be managed by Super Admins.',
    };
  }

  const nowIso = new Date().toISOString();
  const { data: updated, error: updErr } = await adminClient
    .from('hub_escalations')
    .update({
      status,
      ...(assignedTo !== undefined ? { assigned_to: assignedTo } : {}),
      ...(resolutionSummary !== undefined ? { resolution_summary: resolutionSummary } : {}),
      ...(status === 'acknowledged' && !existing.acknowledged_at
        ? { acknowledged_at: nowIso }
        : {}),
      ...(status === 'resolved' ? { resolved_at: nowIso, resolved_by: actor.userId } : {}),
    })
    .eq('id', escalationId)
    .eq('work_id', workId)
    .select('*')
    .single();

  if (updErr || !updated) {
    return {
      success: false,
      code: 'INTERNAL_ERROR',
      error: updErr?.message || 'Failed to update escalation.',
    };
  }

  await adminClient.from('hub_audit_logs').insert({
    work_id: workId,
    actor_id: actor.userId,
    event_type: status === 'resolved' ? 'escalation_resolved' : 'escalation_updated',
    target_type: 'escalation',
    target_id: escalationId,
    confidential_scope:
      existing.target_scope === 'super_admin_only' ? 'super_admin_only' : 'standard',
    metadata: { next_status: status },
  });

  try {
    revalidatePath('/admin/hub-inbox');
    revalidatePath('/admin/client-hub');
    revalidatePath('/hub');
  } catch {
    // Safe no-op
  }

  return { success: true, data: updated as HubEscalationItem };
}

/**
 * Redacts PII on a flagged message and marks the DLP incident as reviewed from `/admin/hub-inbox`.
 */
export async function redactDlpMessageAction(
  rawInput: unknown
): Promise<HubActionResult<{ incidentId: string }>> {
  const parsed = redactDlpInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid DLP redaction input.',
    };
  }

  let actor: ActorProfile;
  try {
    actor = await resolveActor();
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const { incidentId, workId, reviewNotes } = parsed.data;
  if (!(await canModerateWork(workId, actor))) {
    return { success: false, code: 'FORBIDDEN', error: 'Moderation access denied.' };
  }

  const adminClient = getAdminClient();
  const { data: incident } = await adminClient
    .from('hub_dlp_incidents')
    .select('id, message_id, channel_id')
    .eq('id', incidentId)
    .eq('work_id', workId)
    .maybeSingle();

  if (!incident) {
    return { success: false, code: 'NOT_FOUND', error: 'DLP incident not found.' };
  }

  if (actor.role !== 'admin' && incident.channel_id) {
    const { data: channel } = await adminClient
      .from('hub_channels')
      .select('channel_type')
      .eq('id', incident.channel_id)
      .eq('work_id', workId)
      .maybeSingle();

    if (channel?.channel_type === 'super_admin_client_only') {
      return {
        success: false,
        code: 'FORBIDDEN',
        error: 'Confidential executive channel DLP incidents may only be moderated by Super Admins.',
      };
    }
  }

  if (incident.message_id) {
    await adminClient
      .from('hub_messages')
      .update({
        body: DLP_REDACTION_PLACEHOLDER,
        dlp_flagged: true,
      })
      .eq('id', incident.message_id)
      .eq('work_id', workId);
  }

  await adminClient
    .from('hub_dlp_incidents')
    .update({
      reviewed_by: actor.userId,
      reviewed_at: new Date().toISOString(),
      review_notes: reviewNotes?.trim() || 'Redacted PII via Moderation Inbox',
    })
    .eq('id', incidentId)
    .eq('work_id', workId);

  await adminClient.from('hub_audit_logs').insert({
    work_id: workId,
    actor_id: actor.userId,
    event_type: 'dlp_redacted',
    target_type: 'message',
    target_id: incident.message_id ?? null,
    confidential_scope: 'standard',
    metadata: {
      incident_id: incidentId,
      review_notes: reviewNotes?.trim() || 'Redacted PII via Moderation Inbox',
    },
  });

  try {
    revalidatePath('/admin/hub-inbox');
    revalidatePath('/admin/client-hub');
    revalidatePath('/hub');
  } catch {
    // Safe no-op
  }

  return { success: true, data: { incidentId } };
}

/**
 * Adds a curated brand-copy pattern to `hub_dlp_whitelist` and marks the triggering
 * DLP incident reviewed from `/admin/hub-inbox`.
 */
export async function whitelistDlpPatternAction(
  rawInput: unknown
): Promise<HubActionResult<{ patternValue: string }>> {
  const parsed = whitelistDlpInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid whitelist pattern.',
    };
  }

  let actor: ActorProfile;
  try {
    actor = await resolveActor();
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const { workId, incidentId, patternType, patternValue, reason } = parsed.data;
  if (!(await canModerateWork(workId, actor))) {
    return { success: false, code: 'FORBIDDEN', error: 'Moderation access denied.' };
  }

  const adminClient = getAdminClient();
  if (incidentId) {
    const { data: incident } = await adminClient
      .from('hub_dlp_incidents')
      .select('id, channel_id')
      .eq('id', incidentId)
      .eq('work_id', workId)
      .maybeSingle();

    if (!incident) {
      return { success: false, code: 'NOT_FOUND', error: 'DLP incident not found.' };
    }

    if (actor.role !== 'admin' && incident.channel_id) {
      const { data: channel } = await adminClient
        .from('hub_channels')
        .select('channel_type')
        .eq('id', incident.channel_id)
        .eq('work_id', workId)
        .maybeSingle();

      if (channel?.channel_type === 'super_admin_client_only') {
        return {
          success: false,
          code: 'FORBIDDEN',
          error: 'Confidential executive channel DLP incidents may only be moderated by Super Admins.',
        };
      }
    }
  }

  const { error: wlErr } = await adminClient.from('hub_dlp_whitelist').upsert(
    {
      work_id: workId,
      pattern_type: patternType,
      pattern_value: patternValue.trim(),
      reason: reason.trim(),
      created_by: actor.userId,
    },
    { onConflict: 'work_id,pattern_value' }
  );

  if (wlErr) {
    return { success: false, code: 'INTERNAL_ERROR', error: wlErr.message };
  }

  if (incidentId) {
    await adminClient
      .from('hub_dlp_incidents')
      .update({
        reviewed_by: actor.userId,
        reviewed_at: new Date().toISOString(),
        review_notes: `Whitelisted brand pattern: ${patternValue.trim()}`,
      })
      .eq('id', incidentId)
      .eq('work_id', workId);
  }

  await adminClient.from('hub_audit_logs').insert({
    work_id: workId,
    actor_id: actor.userId,
    event_type: 'dlp_pattern_whitelisted',
    target_type: 'project',
    target_id: workId,
    confidential_scope: 'standard',
    metadata: {
      incident_id: incidentId ?? null,
      pattern_type: patternType,
      pattern_value: patternValue.trim(),
      reason: reason.trim(),
    },
  });

  try {
    revalidatePath('/admin/hub-inbox');
    revalidatePath('/admin/client-hub');
  } catch {
    // Safe no-op
  }

  return { success: true, data: { patternValue: patternValue.trim() } };
}
