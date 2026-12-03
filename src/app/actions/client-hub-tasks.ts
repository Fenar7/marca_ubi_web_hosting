/**
 * @file client-hub-tasks.ts
 * @description Server Actions for Client Hub squad roster assignment, milestone-linked tasks,
 *              My Desk contributor status transitions, client deliverable sign-off, and
 *              agency-only internal task notes (PRD Sprint 3).
 * @module actions/client-hub-tasks
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/app/lib/supabase/server';
import { getAdminClient } from '@/app/lib/supabase/admin';
import {
  addTaskInternalNoteSchema,
  assignWorkMemberSchema,
  clientRespondDeliverableSchema,
  parseGoogleDriveUrl,
  updateMyDeskTaskStatusSchema,
  upsertWorkTaskSchema,
} from '@/app/lib/client-hub-schemas';
import { isClientRole, isCrmWriteRole, isDeliveryStaffRole } from '@/app/lib/team-permissions-config';
import type {
  HubActionResult,
  HubTaskInternalNoteItem,
  WorkMemberItem,
  WorkTaskItem,
} from '@/types/client-hub';

interface AuthenticatedActor {
  userId: string;
  role: string;
  accountDomain: string;
  fullName: string;
}

async function resolveActiveActor(): Promise<AuthenticatedActor> {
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
    userId: profile.id,
    role: String(profile.role),
    accountDomain: String(profile.account_domain || 'internal_crm'),
    fullName: String(profile.full_name || 'Agency Member'),
  };
}

async function isActiveProjectManager(workId: string, actor: AuthenticatedActor): Promise<boolean> {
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

  if (!wm) {
    return false;
  }
  return !wm.expires_at || new Date(wm.expires_at).getTime() > Date.now();
}

/**
 * Assigns or updates an internal squad member (`manager`, `employee`, `freelancer`) or external
 * client seat (`client_primary`, `client_stakeholder`) on a Client Work project.
 * Only Super Admins may assign `manager` or client roles; active project Managers may assign
 * internal delivery staff (`employee` / `freelancer`).
 */
export async function assignWorkMemberAction(
  rawInput: unknown
): Promise<HubActionResult<WorkMemberItem>> {
  const parsed = assignWorkMemberSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid squad assignment payload.',
    };
  }

  let actor: AuthenticatedActor;
  try {
    actor = await resolveActiveActor();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unauthorized';
    return { success: false, code: msg.startsWith('UNAUTHORIZED') ? 'UNAUTHORIZED' : 'FORBIDDEN', error: msg };
  }

  const {
    workId,
    userId,
    memberRole,
    disciplineTag,
    publicDisplayAlias,
    canAccessFinancials,
    canDirectMessageClient,
    canFileEscalations,
    expiresAt,
  } = parsed.data;

  const isSuperAdmin = actor.role === 'admin' && actor.accountDomain === 'internal_crm';
  const canManage = await isActiveProjectManager(workId, actor);
  if (!canManage) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Only Super Admin or an active Project Manager may manage the project squad.',
    };
  }

  if (!isSuperAdmin && !['employee', 'freelancer'].includes(memberRole)) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Only Super Admin may assign manager or external client seats.',
    };
  }

  const adminClient = getAdminClient();
  const { data: targetProfile, error: profErr } = await adminClient
    .from('profiles')
    .select('id, role, status, account_domain')
    .eq('id', userId)
    .maybeSingle();

  if (profErr || !targetProfile || targetProfile.status !== 'active') {
    return { success: false, code: 'NOT_FOUND', error: 'Target user profile is not active.' };
  }

  const isTargetClientRole = memberRole === 'client_primary' || memberRole === 'client_stakeholder';
  if (isTargetClientRole && (targetProfile.account_domain !== 'client_hub' || !isClientRole(targetProfile.role))) {
    return {
      success: false,
      code: 'CONFLICT',
      error: 'Client seats must reference an active client_hub profile.',
    };
  }

  if (!isTargetClientRole && (targetProfile.account_domain !== 'internal_crm' || isClientRole(targetProfile.role))) {
    return {
      success: false,
      code: 'CONFLICT',
      error: 'Agency squad roles must reference an active internal_crm profile.',
    };
  }

  const { data: memberRow, error: upsertErr } = await adminClient
    .from('work_members')
    .upsert(
      {
        work_id: workId,
        user_id: userId,
        member_role: memberRole,
        discipline_tag: disciplineTag ?? null,
        public_display_alias: publicDisplayAlias,
        can_access_financials: isTargetClientRole ? canAccessFinancials : false,
        can_direct_message_client: isTargetClientRole ? false : canDirectMessageClient,
        can_file_escalations: isTargetClientRole ? canFileEscalations : false,
        status: 'active',
        invited_by: actor.userId,
        expires_at: expiresAt ?? null,
        revoked_at: null,
        revoked_by: null,
      },
      { onConflict: 'work_id,user_id' }
    )
    .select('*')
    .single();

  if (upsertErr || !memberRow) {
    return {
      success: false,
      code: 'INTERNAL_ERROR',
      error: upsertErr?.message || 'Failed to save squad member assignment.',
    };
  }

  await adminClient.from('hub_audit_logs').insert({
    work_id: workId,
    actor_id: actor.userId,
    event_type: 'member_enrolled',
    target_type: 'member',
    target_id: String(memberRow.id),
    confidential_scope: 'standard',
    metadata: {
      assigned_user_id: userId,
      member_role: memberRole,
      discipline_tag: disciplineTag ?? null,
    },
  });

  try {
    revalidatePath(`/admin/works/${workId}`);
    revalidatePath('/admin/my-desk');
    revalidatePath('/admin/client-hub');
  } catch {
    // Safe no-op outside Next.js request context
  }

  return { success: true, data: memberRow as WorkMemberItem };
}

/**
 * Creates or updates a milestone-linked task in `work_tasks`.
 * Restricted to Super Admin and active Project Managers on `workId`.
 */
export async function upsertWorkTaskAction(
  rawInput: unknown
): Promise<HubActionResult<WorkTaskItem>> {
  const parsed = upsertWorkTaskSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid work task payload.',
    };
  }

  let actor: AuthenticatedActor;
  try {
    actor = await resolveActiveActor();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unauthorized';
    return { success: false, code: msg.startsWith('UNAUTHORIZED') ? 'UNAUTHORIZED' : 'FORBIDDEN', error: msg };
  }

  const {
    taskId,
    workId,
    milestoneId,
    assigneeId,
    title,
    description,
    status,
    isClientVisible,
    clientSummary,
    deliverableDriveUrl,
    brandAssetsMeta,
    sortOrder,
    dueDate,
  } = parsed.data;

  const canManage = await isActiveProjectManager(workId, actor);
  if (!canManage) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Only Super Admin or an active Project Manager may create or configure project tasks.',
    };
  }

  const adminClient = getAdminClient();

  if (assigneeId) {
    const { data: assigneeSeat } = await adminClient
      .from('work_members')
      .select('id, member_role, status, expires_at')
      .eq('work_id', workId)
      .eq('user_id', assigneeId)
      .eq('status', 'active')
      .in('member_role', ['manager', 'employee', 'freelancer'])
      .maybeSingle();

    if (!assigneeSeat || (assigneeSeat.expires_at && new Date(assigneeSeat.expires_at).getTime() <= Date.now())) {
      return {
        success: false,
        code: 'CONFLICT',
        error: 'Task assignee must be an active internal squad member on this project.',
      };
    }
  }

  let normalizedDriveUrl: string | null = null;
  if (deliverableDriveUrl) {
    const parsedDrive = parseGoogleDriveUrl(deliverableDriveUrl);
    if (!parsedDrive) {
      return {
        success: false,
        code: 'VALIDATION_ERROR',
        error: 'Deliverable link must be a valid Google Drive, Docs, Sheets, Slides, or Folder URL.',
      };
    }
    normalizedDriveUrl = parsedDrive.canonical_url;
  }

  if (taskId) {
    const { data: existingTask } = await adminClient
      .from('work_tasks')
      .select('id, work_id, status')
      .eq('id', taskId)
      .eq('work_id', workId)
      .maybeSingle();

    if (!existingTask) {
      return { success: false, code: 'NOT_FOUND', error: 'Task not found on this project.' };
    }

    if (
      actor.role !== 'admin' &&
      existingTask.status === 'client_approved' &&
      status !== 'client_approved' &&
      status !== 'completed'
    ) {
      return {
        success: false,
        code: 'FORBIDDEN',
        error: 'Client-approved deliverables cannot be regressed by non-admins.',
      };
    }

    if (actor.role !== 'admin' && status === 'client_approved' && existingTask.status !== 'client_approved') {
      return {
        success: false,
        code: 'FORBIDDEN',
        error: 'Only clients may stamp client_approved sign-off; move task to client_approval or completed.',
      };
    }

    const { data: updated, error: updErr } = await adminClient
      .from('work_tasks')
      .update({
        milestone_id: milestoneId,
        assignee_id: assigneeId ?? null,
        title,
        description: description ?? null,
        status,
        is_client_visible: isClientVisible,
        client_summary: clientSummary ?? null,
        deliverable_drive_url: normalizedDriveUrl,
        brand_assets_meta: brandAssetsMeta,
        sort_order: sortOrder,
        due_date: dueDate ?? null,
      })
      .eq('id', taskId)
      .eq('work_id', workId)
      .select('*')
      .single();

    if (updErr || !updated) {
      return { success: false, code: 'INTERNAL_ERROR', error: updErr?.message || 'Failed to update task.' };
    }

    await adminClient.from('hub_audit_logs').insert({
      work_id: workId,
      actor_id: actor.userId,
      event_type: 'task_updated',
      target_type: 'task',
      target_id: taskId,
      confidential_scope: 'standard',
      metadata: { status, assignee_id: assigneeId ?? null },
    });

    try {
      revalidatePath(`/admin/works/${workId}`);
      revalidatePath('/admin/my-desk');
      revalidatePath('/admin/client-hub');
    } catch {
      // Safe no-op
    }
    return { success: true, data: updated as WorkTaskItem };
  }

  if (actor.role !== 'admin' && status === 'client_approved') {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'New tasks cannot be pre-approved as client_approved.',
    };
  }

  const { data: created, error: insErr } = await adminClient
    .from('work_tasks')
    .insert({
      work_id: workId,
      milestone_id: milestoneId,
      assignee_id: assigneeId ?? null,
      created_by: actor.userId,
      title,
      description: description ?? null,
      status,
      is_client_visible: isClientVisible,
      client_summary: clientSummary ?? null,
      deliverable_drive_url: normalizedDriveUrl,
      brand_assets_meta: brandAssetsMeta,
      sort_order: sortOrder,
      due_date: dueDate ?? null,
    })
    .select('*')
    .single();

  if (insErr || !created) {
    return { success: false, code: 'INTERNAL_ERROR', error: insErr?.message || 'Failed to create task.' };
  }

  await adminClient.from('hub_audit_logs').insert({
    work_id: workId,
    actor_id: actor.userId,
    event_type: 'task_created',
    target_type: 'task',
    target_id: String(created.id),
    confidential_scope: 'standard',
    metadata: { milestone_id: milestoneId, status, assignee_id: assigneeId ?? null },
  });

  try {
    revalidatePath(`/admin/works/${workId}`);
    revalidatePath('/admin/my-desk');
    revalidatePath('/admin/client-hub');
  } catch {
    // Safe no-op
  }
  return { success: true, data: created as WorkTaskItem };
}

/**
 * Transitions task status and optional deliverable Drive link from `/admin/my-desk`.
 * Enforces strict assignee ownership (`assignee_id === actor.userId` unless Super Admin/Manager)
 * and prevents mutating tasks already marked `client_approved` or `completed`.
 */
export async function updateMyDeskTaskStatusAction(
  rawInput: unknown
): Promise<HubActionResult<WorkTaskItem>> {
  const parsed = updateMyDeskTaskStatusSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid My Desk task update payload.',
    };
  }

  let actor: AuthenticatedActor;
  try {
    actor = await resolveActiveActor();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unauthorized';
    return { success: false, code: msg.startsWith('UNAUTHORIZED') ? 'UNAUTHORIZED' : 'FORBIDDEN', error: msg };
  }

  if (
    actor.accountDomain !== 'internal_crm' ||
    (!isDeliveryStaffRole(actor.role) && !isCrmWriteRole(actor.role))
  ) {
    return { success: false, code: 'FORBIDDEN', error: 'Only active internal staff may update My Desk tasks.' };
  }

  const { taskId, workId, status, deliverableDriveUrl } = parsed.data;
  const adminClient = getAdminClient();

  const { data: taskRow, error: taskErr } = await adminClient
    .from('work_tasks')
    .select('*')
    .eq('id', taskId)
    .eq('work_id', workId)
    .maybeSingle();

  if (taskErr || !taskRow) {
    return { success: false, code: 'NOT_FOUND', error: 'Assigned task not found.' };
  }

  const isManager = await isActiveProjectManager(workId, actor);
  if (!isManager && taskRow.assignee_id !== actor.userId) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Contributors may only update tasks directly assigned to them.',
    };
  }

  if (taskRow.status === 'client_approved' || taskRow.status === 'completed') {
    return {
      success: false,
      code: 'CONFLICT',
      error: 'Approved or completed tasks are locked and cannot be moved back by contributors.',
    };
  }

  let nextDriveUrl = taskRow.deliverable_drive_url as string | null;
  if (deliverableDriveUrl !== undefined) {
    if (deliverableDriveUrl === null) {
      nextDriveUrl = null;
    } else {
      const parsedDrive = parseGoogleDriveUrl(deliverableDriveUrl);
      if (!parsedDrive) {
        return {
          success: false,
          code: 'VALIDATION_ERROR',
          error: 'Deliverable link must be a valid Google Drive URL.',
        };
      }
      nextDriveUrl = parsedDrive.canonical_url;
    }
  }

  const { data: updated, error: updErr } = await adminClient
    .from('work_tasks')
    .update({
      status,
      deliverable_drive_url: nextDriveUrl,
    })
    .eq('id', taskId)
    .eq('work_id', workId)
    .select('*')
    .single();

  if (updErr || !updated) {
    return { success: false, code: 'INTERNAL_ERROR', error: updErr?.message || 'Failed to update task status.' };
  }

  await adminClient.from('hub_audit_logs').insert({
    work_id: workId,
    actor_id: actor.userId,
    event_type: 'task_updated',
    target_type: 'task',
    target_id: taskId,
    confidential_scope: 'standard',
    metadata: {
      previous_status: taskRow.status,
      new_status: status,
    },
  });

  try {
    revalidatePath('/admin/my-desk');
    revalidatePath(`/admin/works/${workId}`);
    revalidatePath('/admin/client-hub');
  } catch {
    // Safe no-op
  }

  return { success: true, data: updated as WorkTaskItem };
}

/**
 * External Client deliverable review action (`client_approved` or `revision_requested`) on visible
 * tasks awaiting `client_approval`. Stamps sign-off metadata and logs a `#general` milestone card.
 */
export async function clientRespondDeliverableAction(
  rawInput: unknown
): Promise<HubActionResult<WorkTaskItem>> {
  const parsed = clientRespondDeliverableSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid deliverable response payload.',
    };
  }

  let actor: AuthenticatedActor;
  try {
    actor = await resolveActiveActor();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unauthorized';
    return { success: false, code: msg.startsWith('UNAUTHORIZED') ? 'UNAUTHORIZED' : 'FORBIDDEN', error: msg };
  }

  const { taskId, workId, decision, revisionFeedback } = parsed.data;
  const adminClient = getAdminClient();

  const { data: memberRow } = await adminClient
    .from('work_members')
    .select('id, member_role, public_display_alias, status, expires_at')
    .eq('work_id', workId)
    .eq('user_id', actor.userId)
    .eq('status', 'active')
    .in('member_role', ['client_primary', 'client_stakeholder'])
    .maybeSingle();

  if (!memberRow || (memberRow.expires_at && new Date(memberRow.expires_at).getTime() <= Date.now())) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Only active external Client Hub members may approve or request revisions on deliverables.',
    };
  }

  const { data: workRow } = await adminClient
    .from('client_works')
    .select('hub_enabled, archived_at')
    .eq('id', workId)
    .maybeSingle();

  if (!workRow || !workRow.hub_enabled || workRow.archived_at) {
    return { success: false, code: 'HUB_DISABLED', error: 'Client Hub is currently paused for this project.' };
  }

  const { data: taskRow } = await adminClient
    .from('work_tasks')
    .select('*')
    .eq('id', taskId)
    .eq('work_id', workId)
    .maybeSingle();

  if (!taskRow || !taskRow.is_client_visible) {
    return { success: false, code: 'NOT_FOUND', error: 'Visible deliverable task not found.' };
  }

  if (taskRow.status !== 'client_approval') {
    return {
      success: false,
      code: 'CONFLICT',
      error: 'Deliverable can only be reviewed while awaiting client_approval.',
    };
  }

  const nowIso = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    status: decision,
    revision_feedback: decision === 'revision_requested' ? revisionFeedback?.trim() || null : null,
  };

  if (decision === 'client_approved') {
    updatePayload.client_approved_by = actor.userId;
    updatePayload.client_approved_at = nowIso;
    updatePayload.completed_at = nowIso;
  } else {
    updatePayload.completed_at = null;
  }

  const { data: updated, error: updErr } = await adminClient
    .from('work_tasks')
    .update(updatePayload)
    .eq('id', taskId)
    .eq('work_id', workId)
    .select('*')
    .single();

  if (updErr || !updated) {
    return { success: false, code: 'INTERNAL_ERROR', error: updErr?.message || 'Failed to record sign-off.' };
  }

  await adminClient.from('hub_audit_logs').insert({
    work_id: workId,
    actor_id: actor.userId,
    event_type: decision === 'client_approved' ? 'deliverable_approved' : 'revision_requested',
    target_type: 'task',
    target_id: taskId,
    confidential_scope: 'standard',
    metadata: { decision, revision_feedback: revisionFeedback?.trim() ?? null },
  });

  const { data: generalChannel } = await adminClient
    .from('hub_channels')
    .select('id')
    .eq('work_id', workId)
    .eq('slug', 'general')
    .maybeSingle();

  if (generalChannel?.id) {
    const actionLabel = decision === 'client_approved' ? 'Approved Deliverable' : 'Requested Revision';
    const cardBody =
      decision === 'client_approved'
        ? `${actionLabel}: "${taskRow.title}" signed off by ${memberRow.public_display_alias}.`
        : `${actionLabel}: "${taskRow.title}": ${revisionFeedback?.trim()}`;

    await adminClient.from('hub_messages').insert({
      channel_id: generalChannel.id,
      work_id: workId,
      sender_id: actor.userId,
      sender_display_snapshot: memberRow.public_display_alias,
      sender_role_snapshot: memberRow.member_role,
      message_kind: 'milestone_card',
      body: cardBody,
      client_nonce: crypto.randomUUID(),
    });
  }

  try {
    revalidatePath(`/admin/works/${workId}`);
    revalidatePath('/admin/client-hub');
    revalidatePath('/hub');
  } catch {
    // Safe no-op
  }

  return { success: true, data: updated as WorkTaskItem };
}

/**
 * Appends an agency-only internal note to `hub_task_internal_notes` (strictly invisible to clients).
 * Rejects any `client_hub` or client role caller.
 */
export async function addTaskInternalNoteAction(
  rawInput: unknown
): Promise<HubActionResult<HubTaskInternalNoteItem>> {
  const parsed = addTaskInternalNoteSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid internal note payload.',
    };
  }

  let actor: AuthenticatedActor;
  try {
    actor = await resolveActiveActor();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unauthorized';
    return { success: false, code: msg.startsWith('UNAUTHORIZED') ? 'UNAUTHORIZED' : 'FORBIDDEN', error: msg };
  }

  if (actor.accountDomain !== 'internal_crm' || isClientRole(actor.role)) {
    return { success: false, code: 'FORBIDDEN', error: 'External clients cannot author internal notes.' };
  }

  const { taskId, workId, internalNote } = parsed.data;
  const adminClient = getAdminClient();

  if (actor.role !== 'admin') {
    const { data: staffSeat } = await adminClient
      .from('work_members')
      .select('id, expires_at')
      .eq('work_id', workId)
      .eq('user_id', actor.userId)
      .eq('status', 'active')
      .in('member_role', ['manager', 'employee', 'freelancer'])
      .maybeSingle();

    if (!staffSeat || (staffSeat.expires_at && new Date(staffSeat.expires_at).getTime() <= Date.now())) {
      return {
        success: false,
        code: 'FORBIDDEN',
        error: 'Only active project squad staff may write internal task notes.',
      };
    }
  }

  const { data: taskRow } = await adminClient
    .from('work_tasks')
    .select('id')
    .eq('id', taskId)
    .eq('work_id', workId)
    .maybeSingle();

  if (!taskRow) {
    return { success: false, code: 'NOT_FOUND', error: 'Task not found for this project.' };
  }

  const { data: created, error: insErr } = await adminClient
    .from('hub_task_internal_notes')
    .insert({
      task_id: taskId,
      work_id: workId,
      author_id: actor.userId,
      internal_note: internalNote,
    })
    .select('*')
    .single();

  if (insErr || !created) {
    return { success: false, code: 'INTERNAL_ERROR', error: insErr?.message || 'Failed to save internal note.' };
  }

  try {
    revalidatePath(`/admin/works/${workId}`);
    revalidatePath('/admin/my-desk');
  } catch {
    // Safe no-op
  }

  return { success: true, data: created as HubTaskInternalNoteItem };
}
