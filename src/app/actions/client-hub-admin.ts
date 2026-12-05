/**
 * @file client-hub-admin.ts
 * @description Super-Admin-only Server Actions for Client Hub lifecycle governance:
 *              - `toggleClientHubAction`: Enable/disable Hub + Kill Switch global signOut & Realtime eviction
 *              - `provisionClientHubSeatAction`: Two-phase Auth + DB seat provisioning with `deleteUser` rollback & admin-set password
 *              - `revokeHubMemberAction`: Seat revocation + orphaned-client global token revocation
 *              - `issueHubPasswordResetAction`: Admin-set password rotation + global signOut
 *              - `updateClientSeatPermissionsAction`: Client seat role & permission governance
 *              - `reactivateHubMemberAction`: Revoked seat reactivation
 *              - `getHubAuditTimelineAction`: Role-scoped Client Hub audit ledger reader
 * @module actions/client-hub-admin
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

'use server';

import { revalidatePath } from 'next/cache';
import { createClient, getCachedCallerProfile } from '@/app/lib/supabase/server';
import { getAdminClient } from '@/app/lib/supabase/admin';
import { checkRateLimit, recordFailedAttempt } from '@/app/lib/auth-rate-limit';
import {
  auditLogFilterSchema,
  issueHubPasswordResetSchema,
  provisionClientHubSeatSchema,
  reactivateHubMemberSchema,
  revokeHubMemberSchema,
  toggleClientHubSchema,
  updateClientSeatPermissionsSchema,
} from '@/app/lib/client-hub-schemas';
import {
  dispatchHubKillSwitchNotice,
  maskRecipientForAudit,
} from '@/app/lib/hub-email-relay';
import type {
  ClientInviteCredentials,
  HubActionResult,
  HubAuditConfidentialScope,
  HubAuditEventType,
  HubAuditLogEntry,
  HubAuditTargetType,
} from '@/types/client-hub';

interface VerifiedSuperAdmin {
  id: string;
  email: string;
}

function resolveHubLoginUrl(): string {
  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    'https://marcaubi.com';
  return `${baseUrl.replace(/\/+$/, '')}/hub/login`;
}

/**
 * Positive allowlist guard restricting all Client Hub provisioning & Kill Switch actions strictly
 * to active `internal_crm` Super Admins (`role === 'admin'`).
 */
async function assertSuperAdminCaller(): Promise<VerifiedSuperAdmin> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('UNAUTHORIZED: Authentication required.');
  }

  const adminClient = getAdminClient();
  const { data: profile, error: profileError } = await adminClient
    .from('profiles')
    .select('id, email, role, status, account_domain')
    .eq('id', user.id)
    .maybeSingle();

  if (
    profileError ||
    !profile ||
    profile.status !== 'active' ||
    profile.role !== 'admin' ||
    profile.account_domain !== 'internal_crm'
  ) {
    throw new Error('FORBIDDEN: Only active Super Admins may govern Client Hub access.');
  }

  return { id: profile.id, email: profile.email };
}

/**
 * Revokes all Supabase Auth refresh/access tokens for any `client_hub` user who no longer holds
 * an active seat on any `hub_enabled = true` (`archived_at IS NULL`) project.
 */
async function revokeOrphanedClientSessions(candidateUserIds: string[]): Promise<string[]> {
  if (candidateUserIds.length === 0) {
    return [];
  }

  const adminClient = getAdminClient();
  const uniqueIds = Array.from(new Set(candidateUserIds));

  const { data: activeSeats } = await adminClient
    .from('work_members')
    .select('user_id, client_works!inner(hub_enabled, archived_at)')
    .in('user_id', uniqueIds)
    .eq('status', 'active')
    .eq('client_works.hub_enabled', true)
    .is('client_works.archived_at', null);

  const stillActiveIds = new Set((activeSeats ?? []).map((row) => String(row.user_id)));
  const orphanedIds = uniqueIds.filter((uid) => !stillActiveIds.has(uid));

  await Promise.all(
    orphanedIds.map(async (uid) => {
      try {
        await adminClient.auth.admin.signOut(uid, 'global');
      } catch (err: unknown) {
        console.warn('[HUB_ADMIN] Failed global signOut for orphaned client:', uid, err);
      }
    })
  );

  return orphanedIds;
}

/**
 * Super-Admin Kill Switch & Hub Activation action.
 * Enables Hub + bootstraps default channels, or disables Hub + broadcasts `access_revoked`
 * + kills orphaned client sessions globally + dispatches Kill Switch notices.
 */
export async function toggleClientHubAction(
  rawInput: unknown
): Promise<HubActionResult<{ workId: string; hubEnabled: boolean; revokedUserCount: number }>> {
  const parsed = toggleClientHubSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid Hub toggle payload.',
    };
  }

  let caller: VerifiedSuperAdmin;
  try {
    caller = await assertSuperAdminCaller();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Forbidden';
    return {
      success: false,
      code: msg.startsWith('UNAUTHORIZED') ? 'UNAUTHORIZED' : 'FORBIDDEN',
      error: msg,
    };
  }

  const { workId, enabled, dlpClientMode, canSeeFullTeamNames } = parsed.data;
  const adminClient = getAdminClient();

  const { data: work, error: workErr } = await adminClient
    .from('client_works')
    .select('id, project_code, company, client_name, hub_enabled, dlp_client_mode, can_see_full_team_names')
    .eq('id', workId)
    .maybeSingle();

  if (workErr || !work) {
    return { success: false, code: 'NOT_FOUND', error: 'Client project not found.' };
  }

  const updatePayload: Record<string, unknown> = {
    hub_enabled: enabled,
    updated_at: new Date().toISOString(),
  };
  if (enabled) {
    updatePayload.hub_enabled_at = new Date().toISOString();
    updatePayload.hub_enabled_by = caller.id;
  }
  if (dlpClientMode) {
    updatePayload.dlp_client_mode = dlpClientMode;
  }
  if (typeof canSeeFullTeamNames === 'boolean') {
    updatePayload.can_see_full_team_names = canSeeFullTeamNames;
  }

  const { error: updateErr } = await adminClient
    .from('client_works')
    .update(updatePayload)
    .eq('id', workId);

  if (updateErr) {
    return { success: false, code: 'INTERNAL_ERROR', error: 'Failed to update Client Hub status.' };
  }

  let revokedUserCount = 0;

  if (enabled) {
    const { error: bootstrapErr } = await adminClient.rpc('bootstrap_project_hub_channels', {
      p_work_id: workId,
    });
    if (bootstrapErr) {
      console.warn('[HUB_ADMIN] Channel bootstrap warning:', bootstrapErr.message);
    }
  } else {
    const { data: clientMembers } = await adminClient
      .from('work_members')
      .select('user_id, profiles!inner(email, full_name, account_domain)')
      .eq('work_id', workId)
      .eq('status', 'active')
      .in('member_role', ['client_primary', 'client_stakeholder']);

    const clientUserIds = (clientMembers ?? []).map((m) => String(m.user_id));

    try {
      const channel = adminClient.channel(`hub:project:${workId}`, {
        config: { private: true },
      });
      await channel.send({
        type: 'broadcast',
        event: 'access_revoked',
        payload: {
          workId,
          reason: 'HUB_DISABLED',
          revokedAt: new Date().toISOString(),
        },
      });
      await adminClient.removeChannel(channel);
    } catch (rtErr: unknown) {
      console.warn('[HUB_ADMIN] Non-fatal realtime kill-switch broadcast failure:', rtErr);
    }

    const orphanedIds = await revokeOrphanedClientSessions(clientUserIds);
    revokedUserCount = orphanedIds.length;

    const projectTitle = work.company || work.client_name || work.project_code;
    await Promise.all(
      (clientMembers ?? []).map(async (row) => {
        const prof = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
        if (prof && typeof prof.email === 'string') {
          await dispatchHubKillSwitchNotice({
            recipientEmail: prof.email,
            recipientName: prof.full_name || 'Client Partner',
            projectCode: work.project_code,
            projectTitle,
          });
        }
      })
    );
  }

  await Promise.all([
    adminClient.from('team_audit_logs').insert({
      actor_id: caller.id,
      action: enabled ? 'hub_toggled' : 'hub_kill_switch',
      target_user_email: work.project_code,
      details: {
        work_id: workId,
        hub_enabled: enabled,
        dlp_client_mode: dlpClientMode ?? work.dlp_client_mode,
        revoked_sessions: revokedUserCount,
        timestamp: new Date().toISOString(),
      },
    }),
    adminClient.from('hub_audit_logs').insert({
      work_id: workId,
      actor_id: caller.id,
      event_type: enabled ? 'hub_enabled' : 'kill_switch_triggered',
      target_type: 'project',
      target_id: workId,
      confidential_scope: 'standard',
      metadata: {
        hub_enabled: enabled,
        revoked_sessions: revokedUserCount,
        can_see_full_team_names:
          typeof canSeeFullTeamNames === 'boolean'
            ? canSeeFullTeamNames
            : Boolean(work.can_see_full_team_names),
      },
    }),
  ]);

  try {
    revalidatePath(`/admin/works/${workId}`);
    revalidatePath('/admin/client-hub');
    revalidatePath('/hub');
  } catch {
    // Safe outside Next.js request context
  }

  return {
    success: true,
    data: { workId, hubEnabled: enabled, revokedUserCount },
  };
}

/**
 * Two-phase Client Hub external seat provisioning with compensating `deleteUser` rollback on DB errors,
 * admin-managed password assignment (zero SMTP dependency), `client_hub` domain isolation,
 * and immediate `ClientInviteCredentials` return for admin copy-paste handoff.
 */
export async function provisionClientHubSeatAction(
  rawInput: unknown
): Promise<
  HubActionResult<{
    userId: string;
    workId: string;
    emailDelivered: boolean;
    inviteCredentials: ClientInviteCredentials;
  }>
> {
  const parsed = provisionClientHubSeatSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid client seat payload.',
    };
  }

  let caller: VerifiedSuperAdmin;
  try {
    caller = await assertSuperAdminCaller();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Forbidden';
    return {
      success: false,
      code: msg.startsWith('UNAUTHORIZED') ? 'UNAUTHORIZED' : 'FORBIDDEN',
      error: msg,
    };
  }

  const {
    workId,
    email,
    fullName,
    publicDisplayAlias,
    memberRole,
    password,
    canAccessFinancials,
    canFileEscalations,
  } = parsed.data;

  const normalizedEmail = email.trim().toLowerCase();
  const adminClient = getAdminClient();

  const { data: work, error: workErr } = await adminClient
    .from('client_works')
    .select('id, project_code, company, client_name, archived_at')
    .eq('id', workId)
    .maybeSingle();

  if (workErr || !work) {
    return { success: false, code: 'NOT_FOUND', error: 'Client project not found.' };
  }

  if (work.archived_at) {
    return { success: false, code: 'CONFLICT', error: 'Cannot provision client seats on an archived project.' };
  }

  const { data: existingProfile } = await adminClient
    .from('profiles')
    .select('id, role, account_domain, status')
    .eq('email', normalizedEmail)
    .maybeSingle();

  if (existingProfile && existingProfile.account_domain !== 'client_hub') {
    return {
      success: false,
      code: 'CONFLICT',
      error: 'Email belongs to an internal agency CRM account and cannot be provisioned as an external client seat.',
    };
  }

  if (existingProfile && existingProfile.status === 'suspended') {
    return {
      success: false,
      code: 'CONFLICT',
      error: 'This client account is currently suspended and cannot be assigned to a project.',
    };
  }

  let targetUserId = existingProfile?.id ?? '';
  let createdFreshAuthUser = false;

  try {
    if (!existingProfile) {
      const { data: authData, error: authCreateErr } = await adminClient.auth.admin.createUser({
        email: normalizedEmail,
        password,
        email_confirm: true,
        app_metadata: {
          role: 'client',
          account_domain: 'client_hub',
          status: 'active',
          must_change_password: false,
          allowed_tabs: [],
        },
        user_metadata: {
          full_name: fullName,
          must_change_password: false,
        },
      });

      if (authCreateErr || !authData.user) {
        return {
          success: false,
          code: 'CONFLICT',
          error: authCreateErr?.message || 'Failed to provision Auth identity for client seat.',
        };
      }

      targetUserId = authData.user.id;
      createdFreshAuthUser = true;

      const { error: profileUpsertErr } = await adminClient.from('profiles').upsert({
        id: targetUserId,
        email: normalizedEmail,
        full_name: fullName,
        role: 'client',
        account_domain: 'client_hub',
        status: 'active',
        must_change_password: false,
        client_temp_password_expires_at: null,
        allowed_tabs: [],
      });

      if (profileUpsertErr) {
        throw new Error(`Profile upsert failed: ${profileUpsertErr.message}`);
      }
    } else {
      const { data: authUserRes } = await adminClient.auth.admin.getUserById(targetUserId);
      const existingAppMeta = authUserRes?.user?.app_metadata ?? {};

      const { error: authUpdateErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
        password,
        app_metadata: {
          ...existingAppMeta,
          role: 'client',
          account_domain: 'client_hub',
          status: 'active',
          must_change_password: false,
          allowed_tabs: [],
        },
        user_metadata: {
          ...(authUserRes?.user?.user_metadata ?? {}),
          full_name: fullName,
          must_change_password: false,
        },
      });

      if (authUpdateErr) {
        throw new Error(`Auth password update failed: ${authUpdateErr.message}`);
      }

      await adminClient.auth.admin.signOut(targetUserId, 'global');

      const { error: profileUpdateErr } = await adminClient
        .from('profiles')
        .update({
          full_name: fullName,
          must_change_password: false,
          client_temp_password_expires_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', targetUserId);

      if (profileUpdateErr) {
        throw new Error(`Profile update failed: ${profileUpdateErr.message}`);
      }
    }

    const { error: memberErr } = await adminClient.from('work_members').upsert(
      {
        work_id: workId,
        user_id: targetUserId,
        member_role: memberRole,
        public_display_alias: publicDisplayAlias,
        can_access_financials: canAccessFinancials,
        can_direct_message_client: false,
        can_file_escalations: canFileEscalations,
        status: 'active',
        invited_by: caller.id,
        revoked_at: null,
        revoked_by: null,
      },
      { onConflict: 'work_id,user_id' }
    );

    if (memberErr) {
      throw new Error(`Work member assignment failed: ${memberErr.message}`);
    }
  } catch (err: unknown) {
    if (createdFreshAuthUser && targetUserId) {
      let deleted = false;
      for (let attempt = 1; attempt <= 2 && !deleted; attempt += 1) {
        try {
          await adminClient.auth.admin.deleteUser(targetUserId);
          deleted = true;
        } catch (rollbackErr: unknown) {
          console.error('[HUB_PROVISION_ROLLBACK_ERROR]', { targetUserId, attempt, rollbackErr });
        }
      }
      if (!deleted) {
        try {
          await adminClient.from('team_audit_logs').insert({
            actor_id: caller.id,
            action: 'sessions_revoked',
            target_user_email: maskRecipientForAudit(normalizedEmail),
            details: {
              orphan_auth_user_id: targetUserId,
              reason: 'provisioning_rollback_delete_failed',
              timestamp: new Date().toISOString(),
            },
          });
        } catch {
          // Best-effort orphan alert
        }
      }
    }
    const msg = err instanceof Error ? err.message : 'Provisioning failed.';
    return { success: false, code: 'INTERNAL_ERROR', error: msg };
  }

  const emailDelivered = false;

  await Promise.all([
    adminClient.from('team_audit_logs').insert({
      actor_id: caller.id,
      action: 'hub_seat_provisioned',
      target_user_email: maskRecipientForAudit(normalizedEmail),
      details: {
        work_id: workId,
        target_user_id: targetUserId,
        member_role: memberRole,
        fresh_identity: createdFreshAuthUser,
        timestamp: new Date().toISOString(),
      },
    }),
    adminClient.from('hub_audit_logs').insert({
      work_id: workId,
      actor_id: caller.id,
      event_type: 'client_seat_provisioned',
      target_type: 'member',
      target_id: targetUserId,
      confidential_scope: 'standard',
      metadata: {
        member_role: memberRole,
        can_access_financials: canAccessFinancials,
        can_file_escalations: canFileEscalations,
      },
    }),
  ]);

  try {
    revalidatePath(`/admin/works/${workId}`);
    revalidatePath('/admin/client-hub');
  } catch {
    // Safe outside Next.js request context
  }

  return {
    success: true,
    data: {
      userId: targetUserId,
      workId,
      emailDelivered,
      inviteCredentials: {
        email: normalizedEmail,
        password,
        hubLoginUrl: resolveHubLoginUrl(),
        projectCode: work.project_code,
      },
    },
  };
}

/**
 * Revokes an existing Client Hub member's access to a project and immediately kills global
 * sessions if the user has zero remaining active Hub projects.
 */
export async function revokeHubMemberAction(
  rawInput: unknown
): Promise<HubActionResult<{ workId: string; memberId: string; globalSessionRevoked: boolean }>> {
  const parsed = revokeHubMemberSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid revocation payload.',
    };
  }

  let caller: VerifiedSuperAdmin;
  try {
    caller = await assertSuperAdminCaller();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Forbidden';
    return {
      success: false,
      code: msg.startsWith('UNAUTHORIZED') ? 'UNAUTHORIZED' : 'FORBIDDEN',
      error: msg,
    };
  }

  const { workId, memberId, reason } = parsed.data;
  const adminClient = getAdminClient();

  const { data: memberRow, error: fetchErr } = await adminClient
    .from('work_members')
    .select('id, user_id, member_role, status, profiles!inner(email, account_domain)')
    .eq('id', memberId)
    .eq('work_id', workId)
    .maybeSingle();

  if (fetchErr || !memberRow) {
    return { success: false, code: 'NOT_FOUND', error: 'Project member seat not found.' };
  }

  const { error: revokeErr } = await adminClient
    .from('work_members')
    .update({
      status: 'revoked',
      revoked_at: new Date().toISOString(),
      revoked_by: caller.id,
    })
    .eq('id', memberId)
    .eq('work_id', workId);

  if (revokeErr) {
    return { success: false, code: 'INTERNAL_ERROR', error: 'Failed to revoke project seat.' };
  }

  const targetUserId = String(memberRow.user_id);
  const prof = Array.isArray(memberRow.profiles) ? memberRow.profiles[0] : memberRow.profiles;
  const isClientAccount = prof?.account_domain === 'client_hub';

  let globalSessionRevoked = false;
  if (isClientAccount) {
    const orphaned = await revokeOrphanedClientSessions([targetUserId]);
    globalSessionRevoked = orphaned.includes(targetUserId);
  }

  try {
    const channel = adminClient.channel(`hub:user:${targetUserId}`, {
      config: { private: true },
    });
    await channel.send({
      type: 'broadcast',
      event: 'access_revoked',
      payload: { workId, reason: reason || 'SEAT_REVOKED' },
    });
    await adminClient.removeChannel(channel);
  } catch {
    // Non-fatal realtime notification
  }

  await Promise.all([
    adminClient.from('team_audit_logs').insert({
      actor_id: caller.id,
      action: 'hub_seat_revoked',
      target_user_email: prof?.email ? maskRecipientForAudit(String(prof.email)) : targetUserId,
      details: {
        work_id: workId,
        member_id: memberId,
        target_user_id: targetUserId,
        reason: reason ?? null,
        global_session_revoked: globalSessionRevoked,
        timestamp: new Date().toISOString(),
      },
    }),
    adminClient.from('hub_audit_logs').insert({
      work_id: workId,
      actor_id: caller.id,
      event_type: 'member_revoked',
      target_type: 'member',
      target_id: memberId,
      confidential_scope: 'standard',
      metadata: {
        target_user_id: targetUserId,
        global_session_revoked: globalSessionRevoked,
      },
    }),
  ]);

  try {
    revalidatePath(`/admin/works/${workId}`);
    revalidatePath('/admin/client-hub');
  } catch {
    // Safe outside Next.js request context
  }

  return {
    success: true,
    data: { workId, memberId, globalSessionRevoked },
  };
}

/**
 * Rotates a Client Hub member's password to an admin-set credential, immediately revokes
 * all existing sessions globally, and returns `ClientInviteCredentials` for immediate handoff.
 */
export async function issueHubPasswordResetAction(
  rawInput: unknown
): Promise<
  HubActionResult<{
    userId: string;
    workId: string;
    emailDelivered: boolean;
    inviteCredentials: ClientInviteCredentials;
  }>
> {
  const parsed = issueHubPasswordResetSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid password reset payload.',
    };
  }

  let caller: VerifiedSuperAdmin;
  try {
    caller = await assertSuperAdminCaller();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Forbidden';
    return {
      success: false,
      code: msg.startsWith('UNAUTHORIZED') ? 'UNAUTHORIZED' : 'FORBIDDEN',
      error: msg,
    };
  }

  const { workId, userId, password } = parsed.data;
  const resetRateKey = `hub-reset:${caller.id}:${userId}`;
  const resetLimit = checkRateLimit(resetRateKey);
  if (!resetLimit.allowed) {
    return {
      success: false,
      code: 'RATE_LIMITED',
      error: `Password reset rate limit exceeded for this user. Retry in ${resetLimit.remainingLockoutSeconds} seconds.`,
    };
  }
  recordFailedAttempt(resetRateKey);

  const adminClient = getAdminClient();

  const { data: membership, error: memberErr } = await adminClient
    .from('work_members')
    .select('id, work_id, user_id, client_works!inner(project_code), profiles!inner(email, full_name, account_domain, status)')
    .eq('work_id', workId)
    .eq('user_id', userId)
    .maybeSingle();

  if (memberErr || !membership) {
    return { success: false, code: 'NOT_FOUND', error: 'Client Hub member not found on this project.' };
  }

  const prof = Array.isArray(membership.profiles) ? membership.profiles[0] : membership.profiles;
  const cw = Array.isArray(membership.client_works) ? membership.client_works[0] : membership.client_works;
  if (!prof || prof.account_domain !== 'client_hub') {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Password reset via Hub Admin is restricted to external client_hub accounts.',
    };
  }

  const { data: authUserRes } = await adminClient.auth.admin.getUserById(userId);
  const existingAppMeta = authUserRes?.user?.app_metadata ?? {};

  const { error: authUpdateErr } = await adminClient.auth.admin.updateUserById(userId, {
    password,
    app_metadata: {
      ...existingAppMeta,
      role: 'client',
      account_domain: 'client_hub',
      must_change_password: false,
      allowed_tabs: [],
    },
    user_metadata: {
      ...(authUserRes?.user?.user_metadata ?? {}),
      must_change_password: false,
    },
  });

  if (authUpdateErr) {
    return { success: false, code: 'INTERNAL_ERROR', error: 'Failed to update client Hub password.' };
  }

  await adminClient
    .from('profiles')
    .update({
      must_change_password: false,
      client_temp_password_expires_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId);

  await adminClient.auth.admin.signOut(userId, 'global');

  const emailDelivered = false;
  const projectCode = String(cw?.project_code || 'HUB');

  await Promise.all([
    adminClient.from('team_audit_logs').insert({
      actor_id: caller.id,
      action: 'password_reset_dispatched',
      target_user_email: maskRecipientForAudit(String(prof.email)),
      details: {
        work_id: workId,
        target_user_id: userId,
        admin_managed: true,
        timestamp: new Date().toISOString(),
      },
    }),
    adminClient.from('hub_audit_logs').insert({
      work_id: workId,
      actor_id: caller.id,
      event_type: 'password_reset_dispatched',
      target_type: 'member',
      target_id: userId,
      confidential_scope: 'standard',
      metadata: {
        admin_managed: true,
      },
    }),
  ]);

  try {
    revalidatePath(`/admin/works/${workId}`);
    revalidatePath('/admin/client-hub');
  } catch {
    // Safe outside Next.js request context
  }

  return {
    success: true,
    data: {
      userId,
      workId,
      emailDelivered,
      inviteCredentials: {
        email: String(prof.email),
        password,
        hubLoginUrl: resolveHubLoginUrl(),
        projectCode,
      },
    },
  };
}

/**
 * Updates an external client seat's role (`client_primary` / `client_stakeholder`),
 * `#financials` access, and escalation filing permission. Broadcasts `access_revoked`
 * to the user's private channel if `#financials` access was removed.
 */
export async function updateClientSeatPermissionsAction(
  rawInput: unknown
): Promise<
  HubActionResult<{
    workId: string;
    memberId: string;
    memberRole: 'client_primary' | 'client_stakeholder';
    canAccessFinancials: boolean;
    canFileEscalations: boolean;
  }>
> {
  const parsed = updateClientSeatPermissionsSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid seat permissions payload.',
    };
  }

  let caller: VerifiedSuperAdmin;
  try {
    caller = await assertSuperAdminCaller();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Forbidden';
    return {
      success: false,
      code: msg.startsWith('UNAUTHORIZED') ? 'UNAUTHORIZED' : 'FORBIDDEN',
      error: msg,
    };
  }

  const { workId, memberId, memberRole, canAccessFinancials, canFileEscalations } = parsed.data;
  const adminClient = getAdminClient();

  const { data: existingMember, error: fetchErr } = await adminClient
    .from('work_members')
    .select('id, work_id, user_id, member_role, can_access_financials, can_file_escalations')
    .eq('id', memberId)
    .eq('work_id', workId)
    .maybeSingle();

  if (fetchErr || !existingMember) {
    return { success: false, code: 'NOT_FOUND', error: 'Project member seat not found.' };
  }

  if (
    existingMember.member_role !== 'client_primary' &&
    existingMember.member_role !== 'client_stakeholder'
  ) {
    return {
      success: false,
      code: 'CONFLICT',
      error: 'Seat permission governance is restricted to external client seats.',
    };
  }

  const wasFinancialsEnabled = Boolean(existingMember.can_access_financials);
  const financialsRevoked = wasFinancialsEnabled && !canAccessFinancials;

  const { error: updateErr } = await adminClient
    .from('work_members')
    .update({
      member_role: memberRole,
      can_access_financials: canAccessFinancials,
      can_file_escalations: canFileEscalations,
      updated_at: new Date().toISOString(),
    })
    .eq('id', memberId)
    .eq('work_id', workId);

  if (updateErr) {
    return { success: false, code: 'INTERNAL_ERROR', error: 'Failed to update client seat permissions.' };
  }

  const targetUserId = String(existingMember.user_id);

  await adminClient.from('hub_audit_logs').insert({
    work_id: workId,
    actor_id: caller.id,
    event_type: 'seat_permissions_updated',
    target_type: 'member',
    target_id: memberId,
    confidential_scope: 'standard',
    metadata: {
      target_user_id: targetUserId,
      member_role: memberRole,
      can_access_financials: canAccessFinancials,
      can_file_escalations: canFileEscalations,
    },
  });

  try {
    const projectChannel = adminClient.channel(`hub:project:${workId}`, {
      config: { private: true },
    });
    await projectChannel.send({
      type: 'broadcast',
      event: 'project_updated',
      payload: { workId, memberId, updatedAt: new Date().toISOString() },
    });
    await adminClient.removeChannel(projectChannel);

    if (financialsRevoked) {
      const userChannel = adminClient.channel(`hub:user:${targetUserId}`, {
        config: { private: true },
      });
      await userChannel.send({
        type: 'broadcast',
        event: 'access_revoked',
        payload: { workId, reason: 'FINANCIALS_ACCESS_REVOKED' },
      });
      await adminClient.removeChannel(userChannel);
    }
  } catch {
    // Non-fatal realtime notification
  }

  try {
    revalidatePath(`/admin/works/${workId}`);
    revalidatePath('/admin/client-hub');
    revalidatePath('/hub');
  } catch {
    // Safe outside Next.js request context
  }

  return {
    success: true,
    data: {
      workId,
      memberId,
      memberRole,
      canAccessFinancials,
      canFileEscalations,
    },
  };
}

/**
 * Reactivates a previously revoked project seat (`status = 'active'`, clears `revoked_at` / `revoked_by`)
 * and records both `hub_audit_logs` (`seat_reactivated`) and `team_audit_logs`.
 */
export async function reactivateHubMemberAction(
  rawInput: unknown
): Promise<HubActionResult<{ workId: string; memberId: string; status: 'active' }>> {
  const parsed = reactivateHubMemberSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid reactivation payload.',
    };
  }

  let caller: VerifiedSuperAdmin;
  try {
    caller = await assertSuperAdminCaller();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Forbidden';
    return {
      success: false,
      code: msg.startsWith('UNAUTHORIZED') ? 'UNAUTHORIZED' : 'FORBIDDEN',
      error: msg,
    };
  }

  const { workId, memberId } = parsed.data;
  const adminClient = getAdminClient();

  const { data: memberRow, error: fetchErr } = await adminClient
    .from('work_members')
    .select('id, user_id, member_role, status, profiles!inner(email, status)')
    .eq('id', memberId)
    .eq('work_id', workId)
    .maybeSingle();

  if (fetchErr || !memberRow) {
    return { success: false, code: 'NOT_FOUND', error: 'Project member seat not found.' };
  }

  const prof = Array.isArray(memberRow.profiles) ? memberRow.profiles[0] : memberRow.profiles;
  if (prof?.status === 'suspended') {
    return {
      success: false,
      code: 'CONFLICT',
      error: 'Cannot reactivate seat while the underlying user profile is suspended.',
    };
  }

  const { error: updateErr } = await adminClient
    .from('work_members')
    .update({
      status: 'active',
      revoked_at: null,
      revoked_by: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', memberId)
    .eq('work_id', workId);

  if (updateErr) {
    return { success: false, code: 'INTERNAL_ERROR', error: 'Failed to reactivate project seat.' };
  }

  const targetUserId = String(memberRow.user_id);

  await Promise.all([
    adminClient.from('team_audit_logs').insert({
      actor_id: caller.id,
      action: 'hub_seat_reactivated',
      target_user_email: prof?.email ? maskRecipientForAudit(String(prof.email)) : targetUserId,
      details: {
        work_id: workId,
        member_id: memberId,
        target_user_id: targetUserId,
        timestamp: new Date().toISOString(),
      },
    }),
    adminClient.from('hub_audit_logs').insert({
      work_id: workId,
      actor_id: caller.id,
      event_type: 'seat_reactivated',
      target_type: 'member',
      target_id: memberId,
      confidential_scope: 'standard',
      metadata: {
        target_user_id: targetUserId,
        member_role: String(memberRow.member_role),
      },
    }),
  ]);

  try {
    revalidatePath(`/admin/works/${workId}`);
    revalidatePath('/admin/client-hub');
    revalidatePath('/hub');
  } catch {
    // Safe outside Next.js request context
  }

  return {
    success: true,
    data: { workId, memberId, status: 'active' },
  };
}

/**
 * Queries `hub_audit_logs` for a project (or global timeline when `workId` is omitted)
 * with role-scoped visibility: Super Admins (`admin`) see all entries; active Project
 * Managers (`sales_manager`) see only `confidential_scope = 'standard'` entries for
 * works they actively manage. Uses `getCachedCallerProfile()` to avoid duplicate auth/profile lookups.
 */
export async function getHubAuditTimelineAction(
  rawInput: unknown
): Promise<HubActionResult<HubAuditLogEntry[]>> {
  const parsed = auditLogFilterSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid audit log filter payload.',
    };
  }

  const { user, profile: callerProfile, error: profErr } = await getCachedCallerProfile();

  if (!user) {
    return { success: false, code: 'UNAUTHORIZED', error: 'Authentication required.' };
  }

  if (
    profErr ||
    !callerProfile ||
    callerProfile.status !== 'active' ||
    callerProfile.account_domain !== 'internal_crm' ||
    (callerProfile.role !== 'admin' && callerProfile.role !== 'sales_manager')
  ) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Only active Super Admins and Project Managers may inspect Hub audit logs.',
    };
  }

  const adminClient = getAdminClient();
  const { workId, eventType, limit, offset } = parsed.data;
  const isSuperAdmin = callerProfile.role === 'admin';

  let managedWorkIds: string[] | null = null;
  if (!isSuperAdmin) {
    if (workId) {
      const { data: pmSeat } = await adminClient
        .from('work_members')
        .select('id, expires_at')
        .eq('work_id', workId)
        .eq('user_id', callerProfile.id)
        .eq('member_role', 'manager')
        .eq('status', 'active')
        .maybeSingle();

      const isExpired =
        pmSeat?.expires_at && new Date(String(pmSeat.expires_at)).getTime() <= Date.now();
      if (!pmSeat || isExpired) {
        return {
          success: false,
          code: 'FORBIDDEN',
          error: 'Project Managers may only inspect audit logs for works they actively manage.',
        };
      }
    } else {
      const { data: pmSeats } = await adminClient
        .from('work_members')
        .select('work_id, expires_at')
        .eq('user_id', callerProfile.id)
        .eq('member_role', 'manager')
        .eq('status', 'active');

      const nowMs = Date.now();
      managedWorkIds = (pmSeats ?? [])
        .filter((s) => !s.expires_at || new Date(String(s.expires_at)).getTime() > nowMs)
        .map((s) => String(s.work_id));

      if (managedWorkIds.length === 0) {
        return { success: true, data: [] };
      }
    }
  }

  let query = adminClient
    .from('hub_audit_logs')
    .select(
      'id, work_id, actor_id, event_type, target_type, target_id, confidential_scope, metadata, created_at, profiles(full_name)'
    )
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (workId) {
    query = query.eq('work_id', workId);
  } else if (managedWorkIds !== null) {
    query = query.in('work_id', managedWorkIds);
  }

  if (!isSuperAdmin) {
    query = query.eq('confidential_scope', 'standard');
  }
  if (eventType) {
    query = query.eq('event_type', eventType);
  }

  const { data: rows, error: queryErr } = await query;
  if (queryErr) {
    return {
      success: false,
      code: 'INTERNAL_ERROR',
      error: 'Failed to load Client Hub audit timeline.',
    };
  }

  const entries: HubAuditLogEntry[] = (rows ?? []).map((row) => {
    const prof = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    const rawMeta =
      row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, string | number | boolean | null>)
        : {};

    return {
      id: String(row.id),
      work_id: row.work_id ? String(row.work_id) : null,
      actor_id: row.actor_id ? String(row.actor_id) : null,
      actor_name: prof?.full_name ? String(prof.full_name) : null,
      event_type: String(row.event_type) as HubAuditEventType,
      target_type: row.target_type ? (String(row.target_type) as HubAuditTargetType) : null,
      target_id: row.target_id ? String(row.target_id) : null,
      confidential_scope: String(row.confidential_scope) as HubAuditConfidentialScope,
      metadata: rawMeta,
      created_at: String(row.created_at),
    };
  });

  return { success: true, data: entries };
}
