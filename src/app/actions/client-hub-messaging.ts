/**
 * @file client-hub-messaging.ts
 * @description Server Actions for Client Hub hybrid real-time messaging (PRD Sprint 4):
 *              `client_nonce` idempotent message send, single-level threads, 15m edit lock &
 *              DLP lock, emoji reactions, Super-Admin channel reclassification, cross-project
 *              guarded monitored DMs, manager intervention, and keyset feed pagination.
 * @module actions/client-hub-messaging
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/app/lib/supabase/server';
import { getAdminClient } from '@/app/lib/supabase/admin';
import {
  createMonitoredDirectThreadSchema,
  editOrSoftDeleteHubMessageSchema,
  interveneAsManagerSchema,
  parseGoogleDriveUrl,
  reclassifyChannelSchema,
  scanHubTextForDlp,
  sendHubMessageSchema,
  toggleReactionSchema,
} from '@/app/lib/client-hub-schemas';
import { isClientRole } from '@/app/lib/team-permissions-config';
import type {
  HubActionResult,
  HubChannelItem,
  HubChannelType,
  HubMessageItem,
  HubMessageKind,
} from '@/types/client-hub';

const EDIT_WINDOW_MS = 15 * 60 * 1000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ActiveHubActor {
  userId: string;
  role: string;
  accountDomain: string;
  fullName: string;
}

interface ChannelAccessContext {
  channel: {
    id: string;
    work_id: string;
    slug: string;
    name: string;
    channel_type: HubChannelType;
    dm_participant_a: string | null;
    dm_participant_b: string | null;
    is_archived: boolean;
  };
  displayAlias: string;
  senderRoleSnapshot: HubMessageItem['sender_role_snapshot'];
  canAccessFinancials: boolean;
  isProjectManager: boolean;
}

async function resolveActiveHubActor(): Promise<ActiveHubActor> {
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

async function resolveChannelAccess(
  workId: string,
  channelId: string,
  actor: ActiveHubActor,
  operation: 'read' | 'write' = 'read'
): Promise<{ ok: true; ctx: ChannelAccessContext } | { ok: false; error: HubActionResult<never> }> {
  // Evaluate the same database policy as RLS under the caller's JWT before using
  // the service-role client, which bypasses row-level security.
  const callerClient = await createClient();
  const { data: permitted, error: policyError } = await callerClient.rpc(
    operation === 'write' ? 'can_write_hub_channel' : 'can_read_hub_channel',
    { p_channel_id: channelId }
  );
  if (policyError || permitted !== true) {
    if (policyError) {
      console.error('[hub-messaging] Channel authorization check failed', { code: policyError.code });
    }
    return {
      ok: false,
      error: { success: false, code: 'FORBIDDEN', error: 'Channel access could not be verified.' },
    };
  }

  const adminClient = getAdminClient();

  const [projectRes, channelRes, memberRes] = await Promise.all([
    adminClient
      .from('hub_projects_safe')
      .select('work_id, hub_enabled, archived_at')
      .eq('work_id', workId)
      .maybeSingle(),
    adminClient
      .from('hub_channels')
      .select(
        'id, work_id, slug, name, channel_type, dm_participant_a, dm_participant_b, is_archived'
      )
      .eq('id', channelId)
      .eq('work_id', workId)
      .maybeSingle(),
    adminClient
      .from('work_members')
      .select(
        'id, member_role, public_display_alias, can_access_financials, can_direct_message_client, status, expires_at'
      )
      .eq('work_id', workId)
      .eq('user_id', actor.userId)
      .eq('status', 'active')
      .maybeSingle(),
  ]);

  if (!projectRes.data || projectRes.data.archived_at) {
    return {
      ok: false,
      error: { success: false, code: 'NOT_FOUND', error: 'Project Hub is unavailable or archived.' },
    };
  }

  const isClientCaller = actor.accountDomain === 'client_hub' || isClientRole(actor.role);
  if (isClientCaller && !projectRes.data.hub_enabled) {
    return {
      ok: false,
      error: {
        success: false,
        code: 'HUB_DISABLED',
        error: 'Client Hub is currently disabled for this project.',
      },
    };
  }

  if (!channelRes.data) {
    return {
      ok: false,
      error: { success: false, code: 'NOT_FOUND', error: 'Channel not found on this project.' },
    };
  }

  const ch = channelRes.data as ChannelAccessContext['channel'];
  const wm = memberRes.data;
  const memberActive = Boolean(
    wm && (!wm.expires_at || new Date(String(wm.expires_at)).getTime() > Date.now())
  );

  if (actor.role !== 'admin' && !memberActive) {
    return {
      ok: false,
      error: {
        success: false,
        code: 'SEAT_EXPIRED_OR_REVOKED',
        error: 'Active project membership is required to access this channel.',
      },
    };
  }

  const isProjectManager =
    actor.role === 'admin' || (memberActive && wm?.member_role === 'manager');
  const canAccessFinancials =
    actor.role === 'admin' || Boolean(memberActive && wm?.can_access_financials);

  // Enforce strict channel-type enclave boundaries.
  if (ch.channel_type === 'team_internal' && isClientCaller) {
    return {
      ok: false,
      error: {
        success: false,
        code: 'FORBIDDEN',
        error: 'Internal team channels are restricted to agency personnel.',
      },
    };
  }

  if (ch.channel_type === 'super_admin_client_only' && !canAccessFinancials) {
    return {
      ok: false,
      error: {
        success: false,
        code: 'FORBIDDEN',
        error: 'Only Super Admins and authorized client #financials seats may access this channel.',
      },
    };
  }

  if (ch.channel_type === 'direct_monitored') {
    const isDmParticipant =
      ch.dm_participant_a === actor.userId || ch.dm_participant_b === actor.userId;
    if (!isDmParticipant && !isProjectManager) {
      return {
        ok: false,
        error: {
          success: false,
          code: 'FORBIDDEN',
          error: 'Access denied to this monitored direct thread.',
        },
      };
    }
  }

  const firstName = actor.fullName.trim().split(/\s+/)[0] || 'Agency';
  const displayAlias =
    wm?.public_display_alias ??
    (actor.role === 'admin' ? `${firstName} · Marca Ubi Leadership` : actor.fullName);
  const senderRoleSnapshot: HubMessageItem['sender_role_snapshot'] =
    (wm?.member_role as HubMessageItem['sender_role_snapshot']) ??
    (actor.role === 'admin' ? 'admin' : 'employee');

  return {
    ok: true,
    ctx: {
      channel: ch,
      displayAlias: String(displayAlias),
      senderRoleSnapshot,
      canAccessFinancials,
      isProjectManager,
    },
  };
}

function hydrateDbMessage(row: Record<string, unknown>): HubMessageItem {
  return {
    id: String(row.id),
    channel_id: String(row.channel_id),
    work_id: String(row.work_id),
    sender_id: typeof row.sender_id === 'string' ? row.sender_id : null,
    sender_display_snapshot: String(row.sender_display_snapshot ?? 'System'),
    sender_role_snapshot: (row.sender_role_snapshot ??
      'system') as HubMessageItem['sender_role_snapshot'],
    message_kind: (row.message_kind ?? 'text') as HubMessageKind,
    body: String(row.body ?? ''),
    parent_message_id:
      typeof row.parent_message_id === 'string' ? row.parent_message_id : null,
    quoted_message_id:
      typeof row.quoted_message_id === 'string' ? row.quoted_message_id : null,
    client_nonce: String(row.client_nonce ?? ''),
    reply_count: Number(row.reply_count ?? 0),
    last_reply_at: typeof row.last_reply_at === 'string' ? row.last_reply_at : null,
    reply_participant_ids: Array.isArray(row.reply_participant_ids)
      ? (row.reply_participant_ids as string[])
      : [],
    is_pinned: Boolean(row.is_pinned),
    dlp_flagged: Boolean(row.dlp_flagged),
    edited_at: typeof row.edited_at === 'string' ? row.edited_at : null,
    created_at: String(row.created_at),
    reactions: Array.isArray(row.reactions)
      ? (row.reactions as HubMessageItem['reactions'])
      : [],
    voice_note: (row.voice_note as HubMessageItem['voice_note']) ?? null,
    drive_links: Array.isArray(row.drive_links)
      ? (row.drive_links as HubMessageItem['drive_links'])
      : [],
  };
}

/**
 * Sends a text, Google Drive share, or voice note message to a Hub channel with
 * strict `client_nonce` idempotency, single-level thread enforcement, and quoted-reply validation.
 */
export async function sendHubMessageAction(
  rawInput: unknown
): Promise<HubActionResult<HubMessageItem>> {
  const parsed = sendHubMessageSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid message payload.',
    };
  }

  let actor: ActiveHubActor;
  try {
    actor = await resolveActiveHubActor();
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const {
    workId,
    channelId,
    messageKind,
    body,
    parentMessageId,
    quotedMessageId,
    clientNonce,
    voiceNote,
    driveUrls,
  } = parsed.data;

  const access = await resolveChannelAccess(workId, channelId, actor, 'write');
  if (!access.ok) {
    return access.error;
  }

  if (access.ctx.channel.is_archived) {
    return { success: false, code: 'FORBIDDEN', error: 'Archived channels are read-only.' };
  }

  if (messageKind === 'system_event' || messageKind === 'milestone_card') {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'System and milestone card events are generated exclusively by server workflows.',
    };
  }

  const adminClient = getAdminClient();

  // Idempotent lookup by (channel_id, sender_id, client_nonce) to prevent 4G double-send duplicates.
  const { data: existingNonceRow } = await adminClient
    .from('hub_messages')
    .select('*')
    .eq('channel_id', channelId)
    .eq('sender_id', actor.userId)
    .eq('client_nonce', clientNonce)
    .maybeSingle();

  if (existingNonceRow) {
    return {
      success: true,
      data: hydrateDbMessage(existingNonceRow as Record<string, unknown>),
    };
  }

  // Enforce single-level thread depth (`parent_message_id` must target a root message).
  if (parentMessageId) {
    const { data: parentRow } = await adminClient
      .from('hub_messages')
      .select('id, parent_message_id, deleted_at')
      .eq('id', parentMessageId)
      .eq('channel_id', channelId)
      .eq('work_id', workId)
      .maybeSingle();

    if (!parentRow || parentRow.deleted_at) {
      return { success: false, code: 'NOT_FOUND', error: 'Thread parent message not found.' };
    }
    if (parentRow.parent_message_id !== null) {
      return {
        success: false,
        code: 'VALIDATION_ERROR',
        error: 'Nested thread replies beyond one level are not permitted.',
      };
    }
  }

  if (quotedMessageId) {
    const { data: quotedRow } = await adminClient
      .from('hub_messages')
      .select('id, deleted_at')
      .eq('id', quotedMessageId)
      .eq('channel_id', channelId)
      .eq('work_id', workId)
      .maybeSingle();

    if (!quotedRow || quotedRow.deleted_at) {
      return { success: false, code: 'NOT_FOUND', error: 'Quoted message not found.' };
    }
  }

  // Layer 2 Server-Action DLP scan against project whitelist before persistence.
  const [whitelistRes, dlpProjectRes] = await Promise.all([
    adminClient.from('hub_dlp_whitelist').select('pattern_value').eq('work_id', workId),
    adminClient.from('hub_projects_safe').select('dlp_client_mode').eq('work_id', workId).maybeSingle(),
  ]);
  const whitelistValues = (whitelistRes.data ?? []).map((w) => String(w.pattern_value));
  const dlpScan = scanHubTextForDlp(body, whitelistValues);
  const isClientCaller =
    actor.accountDomain === 'client_hub' || isClientRole(actor.role);
  const dlpClientMode =
    dlpProjectRes.data?.dlp_client_mode === 'flag_and_alert' ? 'flag_and_alert' : 'hard_redact';
  const storedBody =
    dlpScan.flagged && isClientCaller && dlpClientMode === 'hard_redact'
      ? dlpScan.sanitizedBody
      : body.trim();

  const { data: createdMsg, error: insErr } = await adminClient
    .from('hub_messages')
    .insert({
      channel_id: channelId,
      work_id: workId,
      sender_id: actor.userId,
      sender_display_snapshot: access.ctx.displayAlias,
      sender_role_snapshot: access.ctx.senderRoleSnapshot,
      message_kind: messageKind,
      body: storedBody,
      parent_message_id: parentMessageId ?? null,
      quoted_message_id: quotedMessageId ?? null,
      client_nonce: clientNonce,
      dlp_flagged: dlpScan.flagged,
    })
    .select('*')
    .single();

  if (insErr || !createdMsg) {
    // Handle concurrent unique constraint race cleanly by returning the existing nonce row.
    if (insErr?.code === '23505') {
      const { data: raceRow } = await adminClient
        .from('hub_messages')
        .select('*')
        .eq('channel_id', channelId)
        .eq('sender_id', actor.userId)
        .eq('client_nonce', clientNonce)
        .maybeSingle();
      if (raceRow) {
        return { success: true, data: hydrateDbMessage(raceRow as Record<string, unknown>) };
      }
    }
    return {
      success: false,
      code: 'INTERNAL_ERROR',
      error: insErr?.message || 'Failed to send message.',
    };
  }

  const driveLinks: HubMessageItem['drive_links'] = [];
  if (driveUrls && driveUrls.length > 0) {
    const parsedLinks = driveUrls
      .map((u) => parseGoogleDriveUrl(u))
      .filter((item): item is NonNullable<typeof item> => item !== null);

    if (parsedLinks.length > 0) {
      const { data: insertedDrive } = await adminClient
        .from('hub_drive_links')
        .insert(
          parsedLinks.map((item) => ({
            message_id: createdMsg.id,
            work_id: workId,
            drive_file_id: item.drive_file_id,
            resource_type: item.resource_type,
            canonical_url: item.canonical_url,
            preview_embed_url: item.preview_embed_url,
            title: `Google ${item.resource_type.charAt(0).toUpperCase() + item.resource_type.slice(1)}`,
          }))
        )
        .select('*');

      if (Array.isArray(insertedDrive)) {
        for (const d of insertedDrive) {
          driveLinks.push({
            id: String(d.id),
            drive_file_id: String(d.drive_file_id),
            resource_type: d.resource_type,
            canonical_url: String(d.canonical_url),
            preview_embed_url: String(d.preview_embed_url),
            title: String(d.title),
            is_restricted_hint: Boolean(d.is_restricted_hint),
          });
        }
      }
    }
  }

  if (dlpScan.flagged && dlpScan.incidentType) {
    const actionTaken =
      isClientCaller && dlpClientMode === 'hard_redact' ? 'redacted' : 'flagged_only';
    await Promise.all([
      adminClient.from('hub_dlp_incidents').insert({
        work_id: workId,
        channel_id: channelId,
        message_id: createdMsg.id,
        offender_id: actor.userId,
        detection_layer: 'server_action',
        incident_type: dlpScan.incidentType,
        action_taken: actionTaken,
        raw_excerpt: body.trim().slice(0, 1000),
        matched_pattern: dlpScan.matchedPatterns[0]?.slice(0, 120) ?? null,
      }),
      adminClient.from('hub_audit_logs').insert({
        work_id: workId,
        actor_id: actor.userId,
        event_type: 'dlp_incident_detected',
        target_type: 'message',
        target_id: createdMsg.id,
        confidential_scope: 'super_admin_only',
        metadata: {
          incident_type: dlpScan.incidentType,
          action_taken: actionTaken,
        },
      }),
    ]);

    try {
      await adminClient.channel(`hub:project:${workId}`, { config: { private: true } }).send({
        type: 'broadcast',
        event: 'dlp_alert',
        payload: { workId, channelId, messageId: createdMsg.id, incidentType: dlpScan.incidentType },
      });
    } catch (dlpBroadcastErr) {
      console.warn('[HubMessaging] DLP broadcast dispatch failed:', dlpBroadcastErr);
    }
  }

  const hydrated = hydrateDbMessage(createdMsg as Record<string, unknown>);
  hydrated.drive_links = driveLinks;

  if (messageKind === 'voice_note' && voiceNote) {
    const { data: insertedVoice } = await adminClient
      .from('hub_voice_notes')
      .insert({
        message_id: createdMsg.id,
        work_id: workId,
        channel_id: channelId,
        storage_path: voiceNote.storagePath,
        mime_type: voiceNote.mimeType,
        byte_size: voiceNote.byteSize,
        duration_ms: voiceNote.durationMs,
        waveform_peaks: voiceNote.waveformPeaks,
      })
      .select('*')
      .single();

    if (insertedVoice) {
      hydrated.voice_note = {
        id: String(insertedVoice.id),
        storage_path: String(insertedVoice.storage_path),
        mime_type: insertedVoice.mime_type,
        byte_size: Number(insertedVoice.byte_size),
        duration_ms: Number(insertedVoice.duration_ms),
        waveform_peaks: Array.isArray(insertedVoice.waveform_peaks)
          ? (insertedVoice.waveform_peaks as number[])
          : voiceNote.waveformPeaks,
      };
    }
  }

  return { success: true, data: hydrated };
}

/**
 * Edits (within 15-minute window, blocked if `dlp_flagged`) or soft-deletes a Hub message.
 * Previous bodies are preserved automatically in immutable `hub_message_revisions`.
 */
export async function editOrSoftDeleteHubMessageAction(
  rawInput: unknown
): Promise<HubActionResult<HubMessageItem>> {
  const parsed = editOrSoftDeleteHubMessageSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid edit request.',
    };
  }

  let actor: ActiveHubActor;
  try {
    actor = await resolveActiveHubActor();
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const { workId, channelId, messageId, action, body } = parsed.data;
  const access = await resolveChannelAccess(workId, channelId, actor, 'write');
  if (!access.ok) {
    return access.error;
  }

  const adminClient = getAdminClient();
  const { data: msgRow } = await adminClient
    .from('hub_messages')
    .select('*')
    .eq('id', messageId)
    .eq('channel_id', channelId)
    .eq('work_id', workId)
    .maybeSingle();

  if (!msgRow || msgRow.deleted_at) {
    return { success: false, code: 'NOT_FOUND', error: 'Message not found.' };
  }

  const isOwner = msgRow.sender_id === actor.userId;
  if (action === 'edit' && !isOwner) {
    return { success: false, code: 'FORBIDDEN', error: 'Only the message author may edit.' };
  }
  if (action === 'soft_delete' && !isOwner && actor.role !== 'admin') {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Only the author or Super Admin may delete this message.',
    };
  }

  if (msgRow.dlp_flagged) {
    return {
      success: false,
      code: 'DLP_LOCKED',
      error: 'Messages flagged by DLP compliance are permanently locked and cannot be edited or deleted.',
    };
  }

  if (action === 'edit') {
    const ageMs = Date.now() - new Date(String(msgRow.created_at)).getTime();
    if (ageMs > EDIT_WINDOW_MS) {
      return {
        success: false,
        code: 'EDIT_WINDOW_EXPIRED',
        error: 'The 15-minute edit window for this message has expired.',
      };
    }

    const { data: updated, error: updErr } = await adminClient
      .from('hub_messages')
      .update({
        body: body!.trim(),
        edited_at: new Date().toISOString(),
      })
      .eq('id', messageId)
      .eq('work_id', workId)
      .select('*')
      .single();

    if (updErr || !updated) {
      return { success: false, code: 'INTERNAL_ERROR', error: updErr?.message || 'Edit failed.' };
    }
    return { success: true, data: hydrateDbMessage(updated as Record<string, unknown>) };
  }

  const { data: deleted, error: delErr } = await adminClient
    .from('hub_messages')
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: actor.userId,
    })
    .eq('id', messageId)
    .eq('work_id', workId)
    .select('*')
    .single();

  if (delErr || !deleted) {
    return { success: false, code: 'INTERNAL_ERROR', error: delErr?.message || 'Delete failed.' };
  }
  return { success: true, data: hydrateDbMessage(deleted as Record<string, unknown>) };
}

/**
 * Toggles an allowlisted emoji reaction on a Hub message.
 */
export async function toggleReactionAction(
  rawInput: unknown
): Promise<HubActionResult<{ added: boolean }>> {
  const parsed = toggleReactionSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid reaction.',
    };
  }

  let actor: ActiveHubActor;
  try {
    actor = await resolveActiveHubActor();
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const { workId, channelId, messageId, emoji } = parsed.data;
  const access = await resolveChannelAccess(workId, channelId, actor, 'write');
  if (!access.ok) {
    return access.error;
  }

  const adminClient = getAdminClient();
  const { data: msgExists } = await adminClient
    .from('hub_messages')
    .select('id, deleted_at')
    .eq('id', messageId)
    .eq('channel_id', channelId)
    .eq('work_id', workId)
    .maybeSingle();

  if (!msgExists || msgExists.deleted_at) {
    return { success: false, code: 'NOT_FOUND', error: 'Message not found.' };
  }

  const { data: existing } = await adminClient
    .from('hub_message_reactions')
    .select('id')
    .eq('message_id', messageId)
    .eq('user_id', actor.userId)
    .eq('emoji', emoji)
    .maybeSingle();

  if (existing?.id) {
    await adminClient.from('hub_message_reactions').delete().eq('id', existing.id);
    return { success: true, data: { added: false } };
  }

  const { error: insErr } = await adminClient.from('hub_message_reactions').insert({
    message_id: messageId,
    channel_id: channelId,
    work_id: workId,
    user_id: actor.userId,
    emoji,
  });

  if (insErr) {
    return { success: false, code: 'INTERNAL_ERROR', error: insErr.message };
  }

  return { success: true, data: { added: true } };
}

/**
 * Super-Admin-only channel reclassification (`public_project` <-> `team_internal` /
 * `super_admin_client_only`). Emits `channel_reclassified` on `hub:project:{workId}`
 * so unauthorized participants immediately purge their view and route to `#general` (EC #13).
 */
export async function reclassifyChannelAction(
  rawInput: unknown
): Promise<HubActionResult<HubChannelItem>> {
  const parsed = reclassifyChannelSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid channel reclassification payload.',
    };
  }

  let actor: ActiveHubActor;
  try {
    actor = await resolveActiveHubActor();
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  if (actor.role !== 'admin' || actor.accountDomain !== 'internal_crm') {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Only Super Admins may reclassify channel visibility.',
    };
  }

  const { workId, channelId, channelType, name } = parsed.data;
  const adminClient = getAdminClient();

  const { data: existing } = await adminClient
    .from('hub_channels')
    .select('*')
    .eq('id', channelId)
    .eq('work_id', workId)
    .maybeSingle();

  if (!existing) {
    return { success: false, code: 'NOT_FOUND', error: 'Channel not found.' };
  }

  if (existing.slug === 'general' && channelType !== 'public_project') {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: 'The #general channel must remain public_project.',
    };
  }

  const { data: updated, error: updErr } = await adminClient
    .from('hub_channels')
    .update({
      channel_type: channelType,
      ...(name ? { name } : {}),
    })
    .eq('id', channelId)
    .eq('work_id', workId)
    .select('*')
    .single();

  if (updErr || !updated) {
    return { success: false, code: 'INTERNAL_ERROR', error: updErr?.message || 'Update failed.' };
  }

  await adminClient.from('hub_audit_logs').insert({
    work_id: workId,
    actor_id: actor.userId,
    event_type: 'channel_reclassified',
    target_type: 'channel',
    target_id: channelId,
    confidential_scope: 'super_admin_only',
    metadata: {
      previous_type: existing.channel_type,
      next_type: channelType,
    },
  });

  // Emit Private Broadcast event to active project listeners (EC #13).
  try {
    await adminClient.channel(`hub:project:${workId}`, { config: { private: true } }).send({
      type: 'broadcast',
      event: 'channel_reclassified',
      payload: {
        workId,
        channelId,
        channelType,
      },
    });
  } catch (broadcastErr) {
    console.warn('[HubMessaging] Realtime broadcast dispatch skipped or failed:', broadcastErr);
  }

  try {
    revalidatePath('/hub');
  } catch {
    // Safe no-op
  }

  return {
    success: true,
    data: {
      id: String(updated.id),
      work_id: String(updated.work_id),
      slug: String(updated.slug),
      name: String(updated.name),
      description: typeof updated.description === 'string' ? updated.description : null,
      channel_type: updated.channel_type as HubChannelType,
      discipline_tag: updated.discipline_tag ?? null,
      dm_participant_a: updated.dm_participant_a ?? null,
      dm_participant_b: updated.dm_participant_b ?? null,
      is_archived: Boolean(updated.is_archived),
      unread_count: 0,
      last_message_at: updated.last_message_at ?? null,
    },
  };
}

/**
 * Creates or retrieves a project-scoped `direct_monitored` thread between two active
 * squad members on the same `workId`. Strictly rejects cross-project DMs (EC #14).
 */
export async function createMonitoredDirectThreadAction(
  rawInput: unknown
): Promise<HubActionResult<HubChannelItem>> {
  const parsed = createMonitoredDirectThreadSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid direct thread request.',
    };
  }

  let actor: ActiveHubActor;
  try {
    actor = await resolveActiveHubActor();
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const { workId, targetUserId } = parsed.data;
  if (actor.userId === targetUserId) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: 'Cannot open a direct thread with yourself.',
    };
  }

  const adminClient = getAdminClient();
  const [actorMemberRes, targetMemberRes] = await Promise.all([
    adminClient
      .from('work_members')
      .select('user_id, member_role, public_display_alias, can_direct_message_client, status, expires_at')
      .eq('work_id', workId)
      .eq('user_id', actor.userId)
      .eq('status', 'active')
      .maybeSingle(),
    adminClient
      .from('work_members')
      .select('user_id, member_role, public_display_alias, can_direct_message_client, status, expires_at')
      .eq('work_id', workId)
      .eq('user_id', targetUserId)
      .eq('status', 'active')
      .maybeSingle(),
  ]);

  const targetWm = targetMemberRes.data;
  const targetActive = Boolean(
    targetWm && (!targetWm.expires_at || new Date(String(targetWm.expires_at)).getTime() > Date.now())
  );
  if (!targetActive || !targetWm) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Direct threads can only be opened with active members of the same project.',
    };
  }

  const actorWm = actorMemberRes.data;
  const actorActive = Boolean(
    actorWm && (!actorWm.expires_at || new Date(String(actorWm.expires_at)).getTime() > Date.now())
  );
  if (actor.role !== 'admin' && !actorActive) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'You must be an active member of this project to start a direct thread.',
    };
  }

  // If either party is an external client, verify DM permission on the internal staff side.
  const actorIsClient =
    actor.accountDomain === 'client_hub' ||
    isClientRole(actor.role) ||
    actorWm?.member_role === 'client_primary' ||
    actorWm?.member_role === 'client_stakeholder';
  const targetIsClient =
    targetWm.member_role === 'client_primary' || targetWm.member_role === 'client_stakeholder';

  if (actorIsClient && !targetIsClient) {
    const staffCanDm =
      targetWm.member_role === 'manager' || Boolean(targetWm.can_direct_message_client);
    if (!staffCanDm) {
      return {
        success: false,
        code: 'FORBIDDEN',
        error: 'This team member does not have direct client messaging enabled.',
      };
    }
  } else if (!actorIsClient && targetIsClient && actor.role !== 'admin') {
    const actorCanDm =
      actorWm?.member_role === 'manager' || Boolean(actorWm?.can_direct_message_client);
    if (!actorCanDm) {
      return {
        success: false,
        code: 'FORBIDDEN',
        error: 'You do not have direct client messaging enabled on this project.',
      };
    }
  }

  const [dmA, dmB] =
    actor.userId < targetUserId ? [actor.userId, targetUserId] : [targetUserId, actor.userId];

  const { data: existingDm } = await adminClient
    .from('hub_channels')
    .select('*')
    .eq('work_id', workId)
    .eq('channel_type', 'direct_monitored')
    .eq('dm_participant_a', dmA)
    .eq('dm_participant_b', dmB)
    .maybeSingle();

  let row = existingDm;
  if (!row) {
    const { data: inserted, error: insErr } = await adminClient
      .from('hub_channels')
      .insert({
        work_id: workId,
        slug: `dm-${dmA.slice(0, 8)}-${dmB.slice(0, 8)}`,
        name: `Monitored DM · ${targetWm.public_display_alias}`,
        description: 'Monitored by Project Manager · Quality & Audit Protected',
        channel_type: 'direct_monitored',
        dm_participant_a: dmA,
        dm_participant_b: dmB,
        created_by: actor.userId,
      })
      .select('*')
      .single();

    if (insErr?.code === '23505') {
      const { data: retryDm } = await adminClient
        .from('hub_channels')
        .select('*')
        .eq('work_id', workId)
        .eq('channel_type', 'direct_monitored')
        .eq('dm_participant_a', dmA)
        .eq('dm_participant_b', dmB)
        .maybeSingle();
      row = retryDm;
    } else {
      row = inserted;
    }
  }

  if (!row) {
    return {
      success: false,
      code: 'INTERNAL_ERROR',
      error: 'Failed to initialize monitored direct thread.',
    };
  }

  return {
    success: true,
    data: {
      id: String(row.id),
      work_id: String(row.work_id),
      slug: String(row.slug),
      name: String(row.name),
      description: typeof row.description === 'string' ? row.description : null,
      channel_type: 'direct_monitored',
      discipline_tag: null,
      dm_participant_a: dmA,
      dm_participant_b: dmB,
      is_archived: Boolean(row.is_archived),
      unread_count: 0,
      last_message_at: row.last_message_at ?? null,
    },
  };
}

/**
 * Allows an active Project Manager (or Super Admin) to intervene visibly inside a
 * `direct_monitored` thread, emitting a transparent `system_event` banner (EC #18).
 */
export async function interveneAsManagerAction(
  rawInput: unknown
): Promise<HubActionResult<HubMessageItem>> {
  const parsed = interveneAsManagerSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid intervention request.',
    };
  }

  let actor: ActiveHubActor;
  try {
    actor = await resolveActiveHubActor();
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const { workId, channelId, body, clientNonce } = parsed.data;
  const access = await resolveChannelAccess(workId, channelId, actor, 'write');
  if (!access.ok) {
    return access.error;
  }

  if (!access.ctx.isProjectManager) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Only active Project Managers or Super Admins may intervene in monitored threads.',
    };
  }

  if (access.ctx.channel.channel_type !== 'direct_monitored') {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: 'Manager intervention applies exclusively to monitored direct threads.',
    };
  }

  const adminClient = getAdminClient();
  const { data: existingNonce } = await adminClient
    .from('hub_messages')
    .select('*')
    .eq('channel_id', channelId)
    .eq('sender_id', actor.userId)
    .eq('client_nonce', clientNonce)
    .maybeSingle();

  if (existingNonce) {
    return { success: true, data: hydrateDbMessage(existingNonce as Record<string, unknown>) };
  }

  await adminClient.from('hub_messages').insert({
    channel_id: channelId,
    work_id: workId,
    sender_id: null,
    sender_display_snapshot: 'Project Oversight',
    sender_role_snapshot: 'system',
    message_kind: 'system_event',
    body: `${access.ctx.displayAlias} joined this monitored thread for quality oversight.`,
    client_nonce: crypto.randomUUID(),
  });

  const { data: created, error: insErr } = await adminClient
    .from('hub_messages')
    .insert({
      channel_id: channelId,
      work_id: workId,
      sender_id: actor.userId,
      sender_display_snapshot: access.ctx.displayAlias,
      sender_role_snapshot: access.ctx.senderRoleSnapshot,
      message_kind: 'text',
      body: body.trim(),
      client_nonce: clientNonce,
    })
    .select('*')
    .single();

  if (insErr || !created) {
    return {
      success: false,
      code: 'INTERNAL_ERROR',
      error: insErr?.message || 'Failed to post manager intervention.',
    };
  }

  await adminClient.from('hub_audit_logs').insert({
    work_id: workId,
    actor_id: actor.userId,
    event_type: 'pm_dm_intervened',
    target_type: 'channel',
    target_id: channelId,
    confidential_scope: 'standard',
    metadata: { message_id: created.id },
  });

  return { success: true, data: hydrateDbMessage(created as Record<string, unknown>) };
}

/**
 * Loads keyset-paginated (`LIMIT 50`) channel messages or thread replies using `get_hub_channel_feed`.
 */
export async function loadHubChannelFeedAction(rawInput: {
  workId: string;
  channelId: string;
  beforeCreatedAt?: string | null;
  beforeId?: string | null;
  limit?: number;
}): Promise<HubActionResult<HubMessageItem[]>> {
  if (!UUID_PATTERN.test(rawInput.workId) || !UUID_PATTERN.test(rawInput.channelId)) {
    return { success: false, code: 'VALIDATION_ERROR', error: 'Invalid project or channel ID.' };
  }

  let actor: ActiveHubActor;
  try {
    actor = await resolveActiveHubActor();
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const access = await resolveChannelAccess(rawInput.workId, rawInput.channelId, actor);
  if (!access.ok) {
    return access.error;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('get_hub_channel_feed', {
    p_channel_id: rawInput.channelId,
    p_before_created_at: rawInput.beforeCreatedAt ?? null,
    p_before_id: rawInput.beforeId ?? null,
    p_limit: Math.min(Math.max(rawInput.limit ?? 50, 1), 100),
  });

  if (error) {
    return { success: false, code: 'FORBIDDEN', error: error.message };
  }

  const items = Array.isArray(data)
    ? data.map((row) => hydrateDbMessage(row as Record<string, unknown>)).reverse()
    : [];
  return { success: true, data: items };
}

/**
 * Loads all single-level replies for a given root message inside a thread drawer.
 */
export async function loadHubThreadRepliesAction(rawInput: {
  workId: string;
  channelId: string;
  parentMessageId: string;
}): Promise<HubActionResult<HubMessageItem[]>> {
  if (
    !UUID_PATTERN.test(rawInput.workId) ||
    !UUID_PATTERN.test(rawInput.channelId) ||
    !UUID_PATTERN.test(rawInput.parentMessageId)
  ) {
    return { success: false, code: 'VALIDATION_ERROR', error: 'Invalid thread identifiers.' };
  }

  let actor: ActiveHubActor;
  try {
    actor = await resolveActiveHubActor();
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const access = await resolveChannelAccess(rawInput.workId, rawInput.channelId, actor);
  if (!access.ok) {
    return access.error;
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('hub_messages')
    .select('*')
    .eq('channel_id', rawInput.channelId)
    .eq('work_id', rawInput.workId)
    .eq('parent_message_id', rawInput.parentMessageId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(100);

  if (error) {
    return { success: false, code: 'FORBIDDEN', error: error.message };
  }

  return {
    success: true,
    data: (data ?? []).map((row) => hydrateDbMessage(row as Record<string, unknown>)),
  };
}
