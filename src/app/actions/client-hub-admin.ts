/**
 * @file client-hub-admin.ts
 * @description Super-Admin-only Server Actions for Client Hub lifecycle governance:
 *              - `toggleClientHubAction`: Enable/disable Hub + Kill Switch global signOut & Realtime eviction
 *              - `provisionClientHubSeatAction`: Two-phase Auth + DB seat provisioning with `deleteUser` rollback & 72h TTL
 *              - `revokeHubMemberAction`: Seat revocation + orphaned-client global token revocation
 *              - `issueHubPasswordResetAction`: Forced 72h temporary password rotation + global signOut
 * @module actions/client-hub-admin
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/app/lib/supabase/server';
import { getAdminClient } from '@/app/lib/supabase/admin';
import { checkRateLimit, recordFailedAttempt } from '@/app/lib/auth-rate-limit';
import {
  issueHubPasswordResetSchema,
  provisionClientHubSeatSchema,
  revokeHubMemberSchema,
  toggleClientHubSchema,
} from '@/app/lib/client-hub-schemas';
import {
  dispatchHubInviteEmail,
  dispatchHubKillSwitchNotice,
  dispatchHubPasswordResetEmail,
  maskRecipientForAudit,
} from '@/app/lib/hub-email-relay';
import type { HubActionResult } from '@/types/client-hub';

const TEMP_PASSWORD_TTL_HOURS = 72;

interface VerifiedSuperAdmin {
  id: string;
  email: string;
}

/**
 * Generates a 20-character cryptographically random temporary password containing uppercase,
 * lowercase, numeric, and symbol characters matching `ResetPasswordSchema` complexity.
 */
function generateCryptographicTempPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*_-+=';
  const all = `${upper}${lower}${digits}${symbols}`;

  const chars: string[] = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];

  for (let i = chars.length; i < 20; i += 1) {
    chars.push(all[crypto.randomInt(all.length)]);
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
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
 * + kills orphaned client sessions globally + dispatches Kill Switch SMTP notices.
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

  const { workId, enabled, dlpClientMode } = parsed.data;
  const adminClient = getAdminClient();

  const { data: work, error: workErr } = await adminClient
    .from('client_works')
    .select('id, project_code, company, client_name, hub_enabled, dlp_client_mode')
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
      action: enabled ? 'hub_enabled' : 'hub_kill_switch',
      target_type: 'client_works',
      target_id: workId,
      confidential_scope: 'standard',
      metadata: {
        hub_enabled: enabled,
        revoked_sessions: revokedUserCount,
      },
    }),
  ]);

  try {
    revalidatePath(`/admin/works/${workId}`);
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
 * 72-hour temporary password TTL, `client_hub` domain isolation, and Custom SMTP invitation dispatch.
 */
export async function provisionClientHubSeatAction(
  rawInput: unknown
): Promise<HubActionResult<{ userId: string; workId: string; emailDelivered: boolean }>> {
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
  let tempPassword: string | null = null;
  const expiresAtIso = new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 60 * 60 * 1000).toISOString();

  try {
    if (!existingProfile) {
      tempPassword = generateCryptographicTempPassword();
      const { data: authData, error: authCreateErr } = await adminClient.auth.admin.createUser({
        email: normalizedEmail,
        password: tempPassword,
        email_confirm: true,
        app_metadata: {
          role: 'client',
          account_domain: 'client_hub',
          status: 'active',
          must_change_password: true,
          allowed_tabs: [],
        },
        user_metadata: {
          full_name: fullName,
          must_change_password: true,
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
        must_change_password: true,
        client_temp_password_expires_at: expiresAtIso,
        allowed_tabs: [],
      });

      if (profileUpsertErr) {
        throw new Error(`Profile upsert failed: ${profileUpsertErr.message}`);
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

  let emailDelivered = false;
  if (tempPassword) {
    const relayRes = await dispatchHubInviteEmail({
      recipientEmail: normalizedEmail,
      recipientName: fullName,
      projectCode: work.project_code,
      projectTitle: work.company || work.client_name || work.project_code,
      temporaryPassword: tempPassword,
      hubLoginUrl: resolveHubLoginUrl(),
      expiresInHours: TEMP_PASSWORD_TTL_HOURS,
    });
    emailDelivered = relayRes.delivered;
  }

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
      action: 'hub_seat_provisioned',
      target_type: 'work_members',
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
  } catch {
    // Safe outside Next.js request context
  }

  return {
    success: true,
    data: { userId: targetUserId, workId, emailDelivered },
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
      action: 'hub_seat_revoked',
      target_type: 'work_members',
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
  } catch {
    // Safe outside Next.js request context
  }

  return {
    success: true,
    data: { workId, memberId, globalSessionRevoked },
  };
}

/**
 * Issues a forced 72-hour temporary password reset for a Client Hub member, immediately revokes
 * all existing sessions globally, and dispatches the masked SMTP reset notification.
 */
export async function issueHubPasswordResetAction(
  rawInput: unknown
): Promise<HubActionResult<{ userId: string; workId: string; emailDelivered: boolean }>> {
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

  const { workId, userId } = parsed.data;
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

  const tempPassword = generateCryptographicTempPassword();
  const expiresAtIso = new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 60 * 60 * 1000).toISOString();

  const { data: authUserRes } = await adminClient.auth.admin.getUserById(userId);
  const existingAppMeta = authUserRes?.user?.app_metadata ?? {};

  const { error: authUpdateErr } = await adminClient.auth.admin.updateUserById(userId, {
    password: tempPassword,
    app_metadata: {
      ...existingAppMeta,
      role: 'client',
      account_domain: 'client_hub',
      must_change_password: true,
      allowed_tabs: [],
    },
    user_metadata: {
      ...(authUserRes?.user?.user_metadata ?? {}),
      must_change_password: true,
    },
  });

  if (authUpdateErr) {
    return { success: false, code: 'INTERNAL_ERROR', error: 'Failed to rotate temporary password.' };
  }

  await adminClient
    .from('profiles')
    .update({
      must_change_password: true,
      client_temp_password_expires_at: expiresAtIso,
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId);

  await adminClient.auth.admin.signOut(userId, 'global');

  const relayRes = await dispatchHubPasswordResetEmail({
    recipientEmail: String(prof.email),
    recipientName: String(prof.full_name || 'Client Partner'),
    projectCode: String(cw?.project_code || 'HUB'),
    temporaryPassword: tempPassword,
    hubLoginUrl: resolveHubLoginUrl(),
    expiresInHours: TEMP_PASSWORD_TTL_HOURS,
  });

  await Promise.all([
    adminClient.from('team_audit_logs').insert({
      actor_id: caller.id,
      action: 'password_reset_dispatched',
      target_user_email: maskRecipientForAudit(String(prof.email)),
      details: {
        work_id: workId,
        target_user_id: userId,
        expires_at: expiresAtIso,
        timestamp: new Date().toISOString(),
      },
    }),
    adminClient.from('hub_audit_logs').insert({
      work_id: workId,
      actor_id: caller.id,
      action: 'password_reset_dispatched',
      target_type: 'profiles',
      target_id: userId,
      confidential_scope: 'standard',
      metadata: {
        expires_at: expiresAtIso,
      },
    }),
  ]);

  return {
    success: true,
    data: { userId, workId, emailDelivered: relayRes.delivered },
  };
}
