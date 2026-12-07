/**
 * @file client-hub-control-center.ts
 * @description Server Actions for the `/admin/client-hub` Control Center workspace:
 *              parallel project/escalation/DLP/whitelist/assignee hydration, project chat
 *              snapshot loading with unread counts, member provisioning hydration,
 *              DLP whitelist pattern removal, and channel read-cursor persistence.
 * @module actions/client-hub-control-center
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient, getCachedCallerProfile } from '@/app/lib/supabase/server';
import { getAdminClient } from '@/app/lib/supabase/admin';
import {
  markChannelReadSchema,
  removeDlpWhitelistSchema,
} from '@/app/lib/client-hub-schemas';
import { isCrmWriteRole } from '@/app/lib/team-permissions-config';
import { readControlCenterChunks, readControlCenterPages } from '@/app/lib/client-hub-pagination';
import type {
  HubActionResult,
  HubAgencyAssigneeOption,
  HubChannelItem,
  HubChannelType,
  HubControlCenterProjectRow,
  HubDisciplineTag,
  HubDlpActionTaken,
  HubDlpClientMode,
  HubDlpDetectionLayer,
  HubDlpIncidentRow,
  HubDlpIncidentType,
  HubDlpPatternType,
  HubDlpWhitelistItem,
  HubEscalationItem,
  HubMessageItem,
  HubMessageKind,
  HubPlatformRole,
  HubPortfolioUserAvatar,
  ProjectChannelPreviewItem,
  WorkMemberRole,
  WorkMemberStatus,
  WorkTaskStatus,
} from '@/types/client-hub';
import type {
  ClientWorkDeliveryStage,
  ClientWorkHealthStatus,
  ClientWorkMilestone,
} from '@/types/crm';

const workIdUuidSchema = z.string().trim().uuid('Valid Work ID is required.');

interface ControlCenterActor {
  userId: string;
  role: HubPlatformRole;
  accountDomain: string;
  fullName: string;
}

interface ControlCenterTabData {
  projects: HubControlCenterProjectRow[];
  escalations: HubEscalationItem[];
  incidents: HubDlpIncidentRow[];
  whitelist: HubDlpWhitelistItem[];
  assignees: HubAgencyAssigneeOption[];
}

interface ProjectChatSnapshot {
  channels: HubChannelItem[];
  activeChannelId: string | null;
  messages: HubMessageItem[];
}

interface ProvisioningMemberRow {
  id: string;
  work_id: string;
  user_id: string;
  email: string | null;
  full_name: string | null;
  member_role: WorkMemberRole;
  discipline_tag: HubDisciplineTag | null;
  public_display_alias: string;
  status: WorkMemberStatus;
  can_access_financials: boolean;
  can_direct_message_client: boolean;
  can_file_escalations: boolean;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

interface ProjectMembersForProvisioningData {
  project: {
    work_id: string;
    project_code: string;
    hub_enabled: boolean;
    dlp_client_mode: HubDlpClientMode;
    can_see_full_team_names: boolean;
  };
  members: ProvisioningMemberRow[];
}

interface SingleProjectHubProject {
  id: string;
  project_code: string;
  client_name: string;
  company: string | null;
  delivery_stage: ClientWorkDeliveryStage;
  health_status: ClientWorkHealthStatus;
  updated_at: string;
  milestones: ClientWorkMilestone[];
  hub_enabled: boolean;
  hub_enabled_at: string | null;
  dlp_client_mode: HubDlpClientMode;
  can_see_full_team_names: boolean;
  client_progress_percent: number;
}

interface SingleProjectHubTaskRow {
  id: string;
  title: string;
  milestone_id: string;
  status: WorkTaskStatus;
  is_client_visible: boolean;
  deliverable_drive_url: string | null;
  revision_feedback: string | null;
  updated_at: string;
}

interface SingleProjectHubDetailData {
  project: SingleProjectHubProject;
  members: ProvisioningMemberRow[];
  tasks: SingleProjectHubTaskRow[];
  escalations: HubEscalationItem[];
  incidents: HubDlpIncidentRow[];
  whitelist: HubDlpWhitelistItem[];
  assignees: HubAgencyAssigneeOption[];
  channelPreviews: ProjectChannelPreviewItem[];
}

/**
 * Verifies that the caller is an active `internal_crm` user using request-scoped `getCachedCallerProfile()`
 * to deduplicate `auth.getUser()` + `public.profiles` queries across SSR and Server Actions.
 */
async function resolveActiveCaller(): Promise<{
  supabase: Awaited<ReturnType<typeof createClient>>;
  actor: ControlCenterActor;
}> {
  const { supabase, user, profile, error: profErr } = await getCachedCallerProfile();

  if (!user) {
    throw new Error('UNAUTHORIZED: Authentication required.');
  }

  if (profErr || !profile || profile.status !== 'active') {
    throw new Error('FORBIDDEN: Account is inactive or suspended.');
  }

  return {
    supabase,
    actor: {
      userId: String(profile.id),
      role: String(profile.role) as HubPlatformRole,
      accountDomain: String(profile.account_domain || 'internal_crm'),
      fullName: String(profile.full_name || 'Agency Member'),
    },
  };
}

function isControlCenterOperator(actor: ControlCenterActor): boolean {
  return (
    actor.accountDomain === 'internal_crm' &&
    (actor.role === 'admin' || actor.role === 'sales_manager')
  );
}

/**
 * Enforces work-level moderation authority: Super Admins have global access, while
 * `sales_manager` callers must hold an active, unexpired `manager` seat on `workId`.
 */
async function canModerateWork(workId: string, actor: ControlCenterActor): Promise<boolean> {
  if (actor.accountDomain !== 'internal_crm' || !isCrmWriteRole(actor.role)) {
    return false;
  }
  if (actor.role === 'admin') {
    return true;
  }
  if (actor.role !== 'sales_manager') {
    return false;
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
  return !wm.expires_at || new Date(String(wm.expires_at)).getTime() > Date.now();
}

/**
 * Verifies project read access for Control Center chat/provisioning inspection.
 * Super Admins bypass seat checks; `sales_manager` callers require an active seat on `workId`.
 */
async function hasProjectAccess(workId: string, actor: ControlCenterActor): Promise<boolean> {
  if (!isControlCenterOperator(actor)) {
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
    .eq('status', 'active')
    .maybeSingle();

  if (!wm) {
    return false;
  }
  return !wm.expires_at || new Date(String(wm.expires_at)).getTime() > Date.now();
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
 * Hydrates all `/admin/client-hub` Control Center datasets in parallel:
 * projects with seat/escalation/DLP aggregates, RLS-scoped escalations, DLP incidents,
 * brand whitelist patterns, and active internal CRM assignee options.
 */
export async function loadControlCenterTabDataAction(): Promise<
  HubActionResult<ControlCenterTabData>
> {
  let supabase: Awaited<ReturnType<typeof createClient>>;
  let actor: ControlCenterActor;

  try {
    const resolved = await resolveActiveCaller();
    supabase = resolved.supabase;
    actor = resolved.actor;
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  if (!isControlCenterOperator(actor)) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Only Super Admins and Sales Managers may access the Client Hub Control Center.',
    };
  }

  const isSuperAdmin = actor.role === 'admin';
  const adminClient = getAdminClient();
  const nowMs = Date.now();

  let managedWorkIds: string[] | null = null;
  const managerSeatCreatedAtByWork = new Map<string, string>();
  if (!isSuperAdmin) {
    const { data: mySeats, error: seatsErr, count: seatCount } = await readControlCenterPages(adminClient
      .from('work_members')
      .select('work_id, expires_at, created_at', { count: 'exact' })
      .eq('user_id', actor.userId)
      .eq('member_role', 'manager')
      .eq('status', 'active')
      .order('id', { ascending: true }));

    if (seatsErr) {
      console.error('[loadControlCenterTabDataAction] manager seats query failed:', seatsErr.message);
      return { success: false, code: 'INTERNAL_ERROR', error: 'Unable to load Client Hub access. Please try again.' };
    }
    if (seatCount === null || seatCount > (mySeats?.length ?? 0)) {
      console.error('[loadControlCenterTabDataAction] manager seats result incomplete', { seatCount, returned: mySeats?.length ?? 0 });
      return { success: false, code: 'INTERNAL_ERROR', error: 'Client Hub access data is incomplete. Please contact support.' };
    }

    const activeSeats = (mySeats ?? []).filter(
      (s) => !s.expires_at || new Date(String(s.expires_at)).getTime() > nowMs
    );
    for (const s of activeSeats) {
      if (typeof s.created_at === 'string') {
        managerSeatCreatedAtByWork.set(String(s.work_id), s.created_at);
      }
    }
    managedWorkIds = Array.from(new Set(activeSeats.map((s) => String(s.work_id))));

    if (managedWorkIds.length === 0) {
      return {
        success: true,
        data: {
          projects: [],
          escalations: [],
          incidents: [],
          whitelist: [],
          assignees: [],
        },
      };
    }
  }

  let escalationsQuery = supabase
    .from('hub_escalations')
    .select('*', { count: 'exact' })
    .order('sla_due_at', { ascending: true })
    .order('id', { ascending: true });
  if (!isSuperAdmin) {
    escalationsQuery = escalationsQuery.neq('target_scope', 'super_admin_only');
  }

  const worksQuery = () => adminClient
    .from('client_works')
    .select(
      'id, project_code, client_name, company, service_scope, delivery_stage, health_status, client_progress_percent, hub_enabled, dlp_client_mode, hub_enabled_at, updated_at',
      { count: 'exact' }
    )
    .is('archived_at', null)
    .eq('is_sample', false)
    .order('updated_at', { ascending: false })
    .order('id', { ascending: true });

  const safeProjectsQuery = () => adminClient
    .from('hub_projects_safe')
    .select('work_id, can_see_full_team_names, dlp_client_mode, hub_enabled, hub_enabled_at', { count: 'exact' })
    .order('work_id', { ascending: true });

  const membersQuery = () => adminClient
    .from('work_members')
    .select('work_id, user_id, member_role, public_display_alias, status, expires_at', { count: 'exact' })
    .eq('status', 'active')
    .order('id', { ascending: true });

  const channelsQuery = () => {
    const query = adminClient
    .from('hub_channels')
    .select('id, work_id, last_message_at', { count: 'exact' })
    .eq('is_archived', false)
    .order('id', { ascending: true });
    return isSuperAdmin ? query : query.neq('channel_type', 'super_admin_client_only');
  };

  const whitelistQuery = () => adminClient
    .from('hub_dlp_whitelist')
    .select('id, work_id, pattern_type, pattern_value, reason, created_by, created_at', { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('id', { ascending: true });

  const [
    worksRes,
    safeProjectsRes,
    membersRes,
    channelsRes,
    escalationsRes,
    incidentsRes,
    whitelistRes,
    assigneesRes,
  ] = await Promise.all([
    managedWorkIds ? readControlCenterChunks(managedWorkIds, (ids) => worksQuery().in('id', ids)) : readControlCenterPages(worksQuery()),
    managedWorkIds ? readControlCenterChunks(managedWorkIds, (ids) => safeProjectsQuery().in('work_id', ids)) : readControlCenterPages(safeProjectsQuery()),
    managedWorkIds ? readControlCenterChunks(managedWorkIds, (ids) => membersQuery().in('work_id', ids)) : readControlCenterPages(membersQuery()),
    managedWorkIds ? readControlCenterChunks(managedWorkIds, (ids) => channelsQuery().in('work_id', ids)) : readControlCenterPages(channelsQuery()),
    readControlCenterPages(escalationsQuery),
    readControlCenterPages(supabase
      .from('hub_dlp_incidents')
      .select(
        'id, work_id, channel_id, message_id, offender_id, detection_layer, incident_type, action_taken, raw_excerpt, matched_pattern, reviewed_by, reviewed_at, review_notes, created_at',
        { count: 'exact' }
      )
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })),
    managedWorkIds ? readControlCenterChunks(managedWorkIds, (ids) => whitelistQuery().in('work_id', ids)) : readControlCenterPages(whitelistQuery()),
    readControlCenterPages(adminClient
      .from('profiles')
      .select('id, full_name, email, role, avatar_url', { count: 'exact' })
      .eq('account_domain', 'internal_crm')
      .eq('status', 'active')
      .order('full_name', { ascending: true })
      .order('id', { ascending: true })),
  ]);

  // A failed or truncated source must never become a successful zero in portfolio metrics.
  const sources = [
    { name: 'projects', result: worksRes },
    { name: 'project settings', result: safeProjectsRes },
    { name: 'members', result: membersRes },
    { name: 'channels', result: channelsRes },
    { name: 'escalations', result: escalationsRes },
    { name: 'DLP incidents', result: incidentsRes },
    { name: 'DLP whitelist', result: whitelistRes },
    { name: 'assignees', result: assigneesRes },
  ];
  for (const { name, result } of sources) {
    if (result.error) {
      console.error('[loadControlCenterTabDataAction] source query failed', { source: name, message: result.error.message });
      return { success: false, code: 'INTERNAL_ERROR', error: 'Unable to load Client Hub data. Please try again.' };
    }
    if (result.count === null || result.count > (result.data?.length ?? 0)) {
      console.error('[loadControlCenterTabDataAction] source result incomplete', { source: name, total: result.count, returned: result.data?.length ?? 0 });
      return { success: false, code: 'INTERNAL_ERROR', error: 'Client Hub data is incomplete. Please contact support.' };
    }
  }

  const safeMap = new Map<
    string,
    {
      can_see_full_team_names: boolean;
      dlp_client_mode: HubDlpClientMode;
      hub_enabled: boolean;
      hub_enabled_at: string | null;
    }
  >();
  for (const row of safeProjectsRes.data ?? []) {
    safeMap.set(String(row.work_id), {
      can_see_full_team_names: Boolean(row.can_see_full_team_names),
      dlp_client_mode:
        row.dlp_client_mode === 'flag_and_alert' ? 'flag_and_alert' : 'hard_redact',
      hub_enabled: Boolean(row.hub_enabled),
      hub_enabled_at: typeof row.hub_enabled_at === 'string' ? row.hub_enabled_at : null,
    });
  }

  const seatCountsByWork = new Map<string, { clients: number; staff: number }>();
  const rawClientSeatsByWork = new Map<
    string,
    Array<{
      user_id: string;
      public_display_alias: string | null;
      member_role: string;
      status: string;
    }>
  >();
  const clientUserIds: string[] = [];

  for (const row of membersRes.data ?? []) {
    if (row.expires_at && new Date(String(row.expires_at)).getTime() <= nowMs) {
      continue;
    }
    const workId = String(row.work_id);
    const current = seatCountsByWork.get(workId) ?? { clients: 0, staff: 0 };
    const role = String(row.member_role);
    if (role === 'client_primary' || role === 'client_stakeholder') {
      current.clients += 1;
      const userId = String(row.user_id);
      clientUserIds.push(userId);
      const list = rawClientSeatsByWork.get(workId) ?? [];
      list.push({
        user_id: userId,
        public_display_alias:
          typeof row.public_display_alias === 'string' && row.public_display_alias.length > 0
            ? row.public_display_alias
            : null,
        member_role: role,
        status: String(row.status),
      });
      rawClientSeatsByWork.set(workId, list);
    } else {
      current.staff += 1;
    }
    seatCountsByWork.set(workId, current);
  }

  const escalations = (escalationsRes.data ?? []) as HubEscalationItem[];
  const openEscByWork = new Map<string, number>();
  for (const esc of escalations) {
    if (esc.status !== 'resolved') {
      openEscByWork.set(esc.work_id, (openEscByWork.get(esc.work_id) ?? 0) + 1);
    }
  }

  const rawIncidents = incidentsRes.data ?? [];
  const offenderIds = rawIncidents
    .map((inc) => (typeof inc.offender_id === 'string' ? inc.offender_id : null))
    .filter((id): id is string => id !== null);
  const profileIdsToFetch = Array.from(new Set([...offenderIds, ...clientUserIds]));
  const profileNameMap = new Map<string, string | null>();
  if (profileIdsToFetch.length > 0) {
    const { data: resolvedProfiles, error: profileError, count: profileCount } = await readControlCenterChunks(profileIdsToFetch, (ids) => adminClient
      .from('profiles')
      .select('id, full_name', { count: 'exact' })
      .in('id', ids)
      .order('id', { ascending: true }));
    if (profileError || profileCount === null || profileCount > (resolvedProfiles?.length ?? 0)) {
      console.error('[loadControlCenterTabDataAction] profile lookup failed or incomplete', { message: profileError?.message, total: profileCount, returned: resolvedProfiles?.length ?? 0 });
      return { success: false, code: 'INTERNAL_ERROR', error: 'Unable to load Client Hub data. Please try again.' };
    }
    for (const p of resolvedProfiles ?? []) {
      profileNameMap.set(
        String(p.id),
        typeof p.full_name === 'string' && p.full_name.length > 0 ? p.full_name : null
      );
    }
  }

  const clientUsersByWork = new Map<string, HubPortfolioUserAvatar[]>();
  for (const [workId, seats] of rawClientSeatsByWork.entries()) {
    clientUsersByWork.set(
      workId,
      seats.map((seat) => ({
        user_id: seat.user_id,
        full_name: profileNameMap.get(seat.user_id) ?? null,
        public_display_alias: seat.public_display_alias,
        member_role: seat.member_role,
        status: seat.status,
      }))
    );
  }

  const activeChannelsCountByWork = new Map<string, number>();
  const lastClientActivityByWork = new Map<string, string | null>();
  const channelRows = channelsRes.data ?? [];
  for (const ch of channelRows) {
    const workId = String(ch.work_id);
    activeChannelsCountByWork.set(workId, (activeChannelsCountByWork.get(workId) ?? 0) + 1);
    if (typeof ch.last_message_at === 'string' && ch.last_message_at.length > 0) {
      const prev = lastClientActivityByWork.get(workId);
      if (
        !prev ||
        new Date(ch.last_message_at).getTime() > new Date(prev).getTime()
      ) {
        lastClientActivityByWork.set(workId, ch.last_message_at);
      }
    }
  }

  const unreviewedDlpByWork = new Map<string, number>();
  const incidents: HubDlpIncidentRow[] = rawIncidents.map((inc) => {
    const workId = String(inc.work_id);
    if (!inc.reviewed_at) {
      unreviewedDlpByWork.set(workId, (unreviewedDlpByWork.get(workId) ?? 0) + 1);
    }
    const offenderId = typeof inc.offender_id === 'string' ? inc.offender_id : null;
    return {
      id: String(inc.id),
      work_id: workId,
      channel_id: String(inc.channel_id),
      message_id: typeof inc.message_id === 'string' ? inc.message_id : null,
      offender_id: offenderId,
      offender_name: offenderId ? (profileNameMap.get(offenderId) ?? null) : null,
      detection_layer: inc.detection_layer as HubDlpDetectionLayer,
      incident_type: inc.incident_type as HubDlpIncidentType,
      action_taken: inc.action_taken as HubDlpActionTaken,
      raw_excerpt: String(inc.raw_excerpt ?? ''),
      matched_pattern: typeof inc.matched_pattern === 'string' ? inc.matched_pattern : null,
      reviewed_by: typeof inc.reviewed_by === 'string' ? inc.reviewed_by : null,
      reviewed_at: typeof inc.reviewed_at === 'string' ? inc.reviewed_at : null,
      review_notes: typeof inc.review_notes === 'string' ? inc.review_notes : null,
      created_at: String(inc.created_at),
    };
  });

  const workRows = (worksRes.data ?? []).slice().sort((a, b) =>
    String(b.updated_at).localeCompare(String(a.updated_at)) || String(a.id).localeCompare(String(b.id))
  );
  const activeHubWorkIds = workRows
    .filter((cw) => safeMap.get(String(cw.id))?.hub_enabled ?? Boolean(cw.hub_enabled))
    .map((cw) => String(cw.id));

  const unreadClientMessagesByWork = new Map<string, number>();
  if (activeHubWorkIds.length > 0) {
    const activeHubWorkSet = new Set(activeHubWorkIds);
    const [channelMembersRes, clientMessagesRes] = await Promise.all([
      readControlCenterChunks(activeHubWorkIds, (ids) => adminClient
        .from('hub_channel_members')
        .select('channel_id, access_mode, last_read_at', { count: 'exact' })
        .eq('user_id', actor.userId)
        .in('work_id', ids)
        .order('channel_id', { ascending: true })),
      readControlCenterChunks(activeHubWorkIds, (ids) => adminClient
        .from('hub_messages')
        .select('work_id, channel_id, sender_id, created_at', { count: 'exact' })
        .in('work_id', ids)
        .in('sender_role_snapshot', ['client_primary', 'client_stakeholder'])
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })),
    ]);

    for (const { name, result } of [
      { name: 'channel memberships', result: channelMembersRes },
      { name: 'client messages', result: clientMessagesRes },
    ]) {
      if (result.error || result.count === null || result.count > (result.data?.length ?? 0)) {
        console.error('[loadControlCenterTabDataAction] unread source failed or incomplete', { source: name, message: result.error?.message, total: result.count, returned: result.data?.length ?? 0 });
        return { success: false, code: 'INTERNAL_ERROR', error: 'Unable to load complete Client Hub activity. Please try again.' };
      }
    }

    const visibleChannelIds = new Set(
      channelRows
        .filter((c) => activeHubWorkSet.has(String(c.work_id)))
        .map((c) => String(c.id))
    );
    const channelMemberMap = new Map<
      string,
      { access_mode: string | null; last_read_at: string | null }
    >();
    for (const cm of channelMembersRes.data ?? []) {
      channelMemberMap.set(String(cm.channel_id), {
        access_mode: typeof cm.access_mode === 'string' ? cm.access_mode : null,
        last_read_at: typeof cm.last_read_at === 'string' ? cm.last_read_at : null,
      });
    }

    const hubEnabledAtByWork = new Map<string, string | null>();
    for (const cw of workRows) {
      const workId = String(cw.id);
      const safe = safeMap.get(workId);
      hubEnabledAtByWork.set(
        workId,
        safe?.hub_enabled_at ?? (typeof cw.hub_enabled_at === 'string' ? cw.hub_enabled_at : null)
      );
    }

    for (const msg of clientMessagesRes.data ?? []) {
      const channelId = String(msg.channel_id);
      if (!visibleChannelIds.has(channelId)) {
        continue;
      }
      if (typeof msg.sender_id === 'string' && msg.sender_id === actor.userId) {
        continue;
      }
      const cm = channelMemberMap.get(channelId);
      if (cm?.access_mode === 'deny') {
        continue;
      }
      const workId = String(msg.work_id);
      const baseline =
        cm?.last_read_at ??
        (!isSuperAdmin ? (managerSeatCreatedAtByWork.get(workId) ?? null) : null) ??
        hubEnabledAtByWork.get(workId) ??
        null;

      if (!baseline || new Date(String(msg.created_at)).getTime() > new Date(baseline).getTime()) {
        unreadClientMessagesByWork.set(workId, (unreadClientMessagesByWork.get(workId) ?? 0) + 1);
      }
    }
  }

  const projects: HubControlCenterProjectRow[] = workRows.map((cw) => {
    const workId = String(cw.id);
    const safe = safeMap.get(workId);
    const seats = seatCountsByWork.get(workId) ?? { clients: 0, staff: 0 };
    return {
      work_id: workId,
      project_code: String(cw.project_code),
      client_name: String(cw.client_name),
      company: typeof cw.company === 'string' ? cw.company : null,
      service_scope: String(cw.service_scope ?? ''),
      delivery_stage: cw.delivery_stage as ClientWorkDeliveryStage,
      health_status: cw.health_status as ClientWorkHealthStatus,
      client_progress_percent: Number(cw.client_progress_percent ?? 0),
      hub_enabled: safe?.hub_enabled ?? Boolean(cw.hub_enabled),
      dlp_client_mode:
        safe?.dlp_client_mode ??
        (cw.dlp_client_mode === 'flag_and_alert' ? 'flag_and_alert' : 'hard_redact'),
      can_see_full_team_names: safe?.can_see_full_team_names ?? false,
      hub_enabled_at:
        safe?.hub_enabled_at ??
        (typeof cw.hub_enabled_at === 'string' ? cw.hub_enabled_at : null),
      active_client_seats: seats.clients,
      active_staff_members: seats.staff,
      open_escalations_count: openEscByWork.get(workId) ?? 0,
      unreviewed_dlp_count: unreviewedDlpByWork.get(workId) ?? 0,
      unread_client_messages_count: unreadClientMessagesByWork.get(workId) ?? 0,
      updated_at: String(cw.updated_at),
      client_users: clientUsersByWork.get(workId) ?? [],
      active_channels_count: activeChannelsCountByWork.get(workId) ?? 0,
      last_client_activity_at: lastClientActivityByWork.get(workId) ?? null,
    };
  });

  const whitelist: HubDlpWhitelistItem[] = (whitelistRes.data ?? []).slice().sort((a, b) =>
    String(b.created_at).localeCompare(String(a.created_at)) || String(a.id).localeCompare(String(b.id))
  ).map((w) => ({
    id: String(w.id),
    work_id: String(w.work_id),
    pattern_type: w.pattern_type as HubDlpPatternType,
    pattern_value: String(w.pattern_value),
    reason: String(w.reason),
    created_by: typeof w.created_by === 'string' ? w.created_by : null,
    created_at: String(w.created_at),
  }));

  const assignees: HubAgencyAssigneeOption[] = (assigneesRes.data ?? []).map((a) => ({
    user_id: String(a.id),
    full_name: String(a.full_name || 'Agency Member'),
    email: typeof a.email === 'string' ? a.email : null,
    role: String(a.role) as HubPlatformRole,
    avatar_url: typeof a.avatar_url === 'string' ? a.avatar_url : null,
  }));

  return {
    success: true,
    data: {
      projects,
      escalations,
      incidents,
      whitelist,
      assignees,
    },
  };
}

/**
 * Loads channels (filtering out `super_admin_client_only` for non-Super-Admin callers),
 * per-channel unread counts via `get_hub_channel_unread_counts`, and the initial 50-message
 * feed for the default (`#general` or first) channel.
 */
export async function loadProjectChatSnapshotAction(
  rawWorkId: string
): Promise<HubActionResult<ProjectChatSnapshot>> {
  const parsedId = workIdUuidSchema.safeParse(rawWorkId);
  if (!parsedId.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsedId.error.issues[0]?.message || 'Valid Work ID is required.',
    };
  }

  let supabase: Awaited<ReturnType<typeof createClient>>;
  let actor: ControlCenterActor;

  try {
    const resolved = await resolveActiveCaller();
    supabase = resolved.supabase;
    actor = resolved.actor;
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const workId = parsedId.data;
  if (!(await hasProjectAccess(workId, actor))) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'You do not have access to inspect chat channels for this project.',
    };
  }

  let channelsQuery = supabase
    .from('hub_channels')
    .select(
      'id, work_id, slug, name, description, channel_type, discipline_tag, dm_participant_a, dm_participant_b, is_archived, last_message_at'
    )
    .eq('work_id', workId)
    .order('created_at', { ascending: true });

  if (actor.role !== 'admin') {
    channelsQuery = channelsQuery.neq('channel_type', 'super_admin_client_only');
  }

  const [channelsRes, unreadRes] = await Promise.all([
    channelsQuery,
    supabase.rpc('get_hub_channel_unread_counts', {
      p_user_id: actor.userId,
      p_work_id: workId,
    }),
  ]);

  if (channelsRes.error) {
    return { success: false, code: 'INTERNAL_ERROR', error: channelsRes.error.message };
  }

  const unreadByChannel = new Map<string, number>();
  if (Array.isArray(unreadRes.data)) {
    for (const row of unreadRes.data as Array<Record<string, unknown>>) {
      unreadByChannel.set(String(row.channel_id), Number(row.unread_count ?? 0));
    }
  }

  const channels: HubChannelItem[] = (channelsRes.data ?? []).map((c) => {
    const channelId = String(c.id);
    return {
      id: channelId,
      work_id: String(c.work_id),
      slug: String(c.slug),
      name: String(c.name),
      description: typeof c.description === 'string' ? c.description : null,
      channel_type: c.channel_type as HubChannelType,
      discipline_tag: (c.discipline_tag as HubDisciplineTag | null) ?? null,
      dm_participant_a: typeof c.dm_participant_a === 'string' ? c.dm_participant_a : null,
      dm_participant_b: typeof c.dm_participant_b === 'string' ? c.dm_participant_b : null,
      is_archived: Boolean(c.is_archived),
      unread_count: unreadByChannel.get(channelId) ?? 0,
      last_message_at: typeof c.last_message_at === 'string' ? c.last_message_at : null,
    };
  });

  const defaultChannel = channels.find((c) => c.slug === 'general') ?? channels[0] ?? null;
  let messages: HubMessageItem[] = [];

  if (defaultChannel) {
    const feedRes = await supabase.rpc('get_hub_channel_feed', {
      p_channel_id: defaultChannel.id,
      p_before_created_at: null,
      p_before_id: null,
      p_limit: 50,
    });

    if (!feedRes.error && Array.isArray(feedRes.data)) {
      messages = feedRes.data
        .map((row) => hydrateDbMessage(row as Record<string, unknown>))
        .reverse();
    } else {
      const fallbackRes = await supabase
        .from('hub_messages')
        .select('*')
        .eq('channel_id', defaultChannel.id)
        .eq('work_id', workId)
        .is('parent_message_id', null)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(50);

      if (!fallbackRes.error && Array.isArray(fallbackRes.data)) {
        messages = fallbackRes.data
          .map((row) => hydrateDbMessage(row as Record<string, unknown>))
          .reverse();
      }
    }
  }

  return {
    success: true,
    data: {
      channels,
      activeChannelId: defaultChannel?.id ?? null,
      messages,
    },
  };
}

/**
 * Loads project Hub governance settings and enrolled `work_members` joined with
 * profile `email` and `full_name` for seat provisioning and permission management.
 */
export async function loadProjectMembersForProvisioningAction(
  rawWorkId: string
): Promise<HubActionResult<ProjectMembersForProvisioningData>> {
  const parsedId = workIdUuidSchema.safeParse(rawWorkId);
  if (!parsedId.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsedId.error.issues[0]?.message || 'Valid Work ID is required.',
    };
  }

  let actor: ControlCenterActor;
  try {
    const resolved = await resolveActiveCaller();
    actor = resolved.actor;
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const workId = parsedId.data;
  if (!(await hasProjectAccess(workId, actor))) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'You do not have access to inspect provisioning members for this project.',
    };
  }

  const adminClient = getAdminClient();
  const [projectRes, membersRes] = await Promise.all([
    adminClient
      .from('hub_projects_safe')
      .select('work_id, project_code, hub_enabled, dlp_client_mode, can_see_full_team_names')
      .eq('work_id', workId)
      .maybeSingle(),
    adminClient
      .from('work_members')
      .select(
        'id, work_id, user_id, member_role, discipline_tag, public_display_alias, status, can_access_financials, can_direct_message_client, can_file_escalations, expires_at, revoked_at, created_at'
      )
      .eq('work_id', workId)
      .order('created_at', { ascending: true }),
  ]);

  if (projectRes.error || !projectRes.data) {
    return {
      success: false,
      code: 'NOT_FOUND',
      error: 'Project Hub record not found.',
    };
  }

  const rawMembers = membersRes.data ?? [];
  const userIds = Array.from(new Set(rawMembers.map((m) => String(m.user_id))));
  const profileMap = new Map<string, { email: string | null; full_name: string | null }>();

  if (userIds.length > 0) {
    const { data: profilesData } = await adminClient
      .from('profiles')
      .select('id, email, full_name')
      .in('id', userIds);

    for (const p of profilesData ?? []) {
      profileMap.set(String(p.id), {
        email: typeof p.email === 'string' ? p.email : null,
        full_name: typeof p.full_name === 'string' ? p.full_name : null,
      });
    }
  }

  const members: ProvisioningMemberRow[] = rawMembers.map((m) => {
    const userId = String(m.user_id);
    const prof = profileMap.get(userId);
    return {
      id: String(m.id),
      work_id: String(m.work_id),
      user_id: userId,
      email: prof?.email ?? null,
      full_name: prof?.full_name ?? null,
      member_role: m.member_role as WorkMemberRole,
      discipline_tag: (m.discipline_tag as HubDisciplineTag | null) ?? null,
      public_display_alias: String(m.public_display_alias ?? ''),
      status: m.status as WorkMemberStatus,
      can_access_financials: Boolean(m.can_access_financials),
      can_direct_message_client: Boolean(m.can_direct_message_client),
      can_file_escalations: Boolean(m.can_file_escalations),
      expires_at: typeof m.expires_at === 'string' ? m.expires_at : null,
      revoked_at: typeof m.revoked_at === 'string' ? m.revoked_at : null,
      created_at: String(m.created_at),
    };
  });

  return {
    success: true,
    data: {
      project: {
        work_id: String(projectRes.data.work_id),
        project_code: String(projectRes.data.project_code),
        hub_enabled: Boolean(projectRes.data.hub_enabled),
        dlp_client_mode:
          projectRes.data.dlp_client_mode === 'flag_and_alert' ? 'flag_and_alert' : 'hard_redact',
        can_see_full_team_names: Boolean(projectRes.data.can_see_full_team_names),
      },
      members,
    },
  };
}

/**
 * Removes a brand whitelist entry from `hub_dlp_whitelist` and records an immutable
 * `dlp_pattern_removed` audit event. Restricted to Super Admins and active Project Managers.
 */
export async function removeDlpWhitelistPatternAction(
  rawInput: unknown
): Promise<HubActionResult<{ whitelistId: string }>> {
  const parsed = removeDlpWhitelistSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid whitelist removal request.',
    };
  }

  let actor: ControlCenterActor;
  try {
    const resolved = await resolveActiveCaller();
    actor = resolved.actor;
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const { whitelistId, workId } = parsed.data;
  if (!(await canModerateWork(workId, actor))) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Only Super Admins or active Project Managers may remove DLP whitelist patterns.',
    };
  }

  const adminClient = getAdminClient();
  const { data: existing } = await adminClient
    .from('hub_dlp_whitelist')
    .select('id, pattern_type, pattern_value')
    .eq('id', whitelistId)
    .eq('work_id', workId)
    .maybeSingle();

  if (!existing) {
    return {
      success: false,
      code: 'NOT_FOUND',
      error: 'Whitelist pattern entry not found.',
    };
  }

  const { error: delErr } = await adminClient
    .from('hub_dlp_whitelist')
    .delete()
    .eq('id', whitelistId)
    .eq('work_id', workId);

  if (delErr) {
    return { success: false, code: 'INTERNAL_ERROR', error: delErr.message };
  }

  await adminClient.from('hub_audit_logs').insert({
    work_id: workId,
    actor_id: actor.userId,
    event_type: 'dlp_pattern_removed',
    target_type: 'project',
    target_id: workId,
    confidential_scope: 'standard',
    metadata: {
      whitelist_id: whitelistId,
      pattern_type: String(existing.pattern_type),
      pattern_value: String(existing.pattern_value),
    },
  });

  try {
    revalidatePath('/admin/client-hub');
    revalidatePath('/admin/hub-inbox');
  } catch {
    // Safe no-op outside request context
  }

  return { success: true, data: { whitelistId } };
}

/**
 * Persists the caller's `last_read_at` cursor in `hub_channel_members` so unread
 * counters across Control Center and Hub Inbox clear accurately.
 */
export async function markHubChannelReadAction(
  rawInput: unknown
): Promise<HubActionResult<{ channelId: string; lastReadAt: string }>> {
  const parsed = markChannelReadSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid channel read payload.',
    };
  }

  let actor: ControlCenterActor;
  try {
    const resolved = await resolveActiveCaller();
    actor = resolved.actor;
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const { workId, channelId } = parsed.data;
  const adminClient = getAdminClient();

  const { data: channelRow } = await adminClient
    .from('hub_channels')
    .select('id, channel_type')
    .eq('id', channelId)
    .eq('work_id', workId)
    .maybeSingle();

  if (!channelRow) {
    return {
      success: false,
      code: 'NOT_FOUND',
      error: 'Channel not found for this project.',
    };
  }

  if (actor.role !== 'admin' && channelRow.channel_type === 'super_admin_client_only') {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Confidential executive channels may only be accessed by Super Admins.',
    };
  }

  if (actor.role !== 'admin') {
    const { data: wm } = await adminClient
      .from('work_members')
      .select('id, status, expires_at')
      .eq('work_id', workId)
      .eq('user_id', actor.userId)
      .eq('status', 'active')
      .maybeSingle();

    const active = Boolean(
      wm && (!wm.expires_at || new Date(String(wm.expires_at)).getTime() > Date.now())
    );
    if (!active) {
      return {
        success: false,
        code: 'FORBIDDEN',
        error: 'Active project membership is required to mark channels as read.',
      };
    }
  }

  const lastReadAt = new Date().toISOString();
  const { error: upsertErr } = await adminClient.from('hub_channel_members').upsert(
    {
      channel_id: channelId,
      work_id: workId,
      user_id: actor.userId,
      last_read_at: lastReadAt,
    },
    { onConflict: 'channel_id,user_id' }
  );

  if (upsertErr) {
    return { success: false, code: 'INTERNAL_ERROR', error: upsertErr.message };
  }

  return { success: true, data: { channelId, lastReadAt } };
}

/**
 * Hydrates the full per-project Client Hub detail console (`/admin/client-hub/[workId]`)
 * in parallel: project metadata, all `work_members` enriched with profile names/emails,
 * `work_tasks`, RLS-scoped `hub_escalations` & `hub_dlp_incidents` (excluding confidential
 * Super Admin scopes for non-admin callers), `hub_dlp_whitelist`, and active internal assignees.
 */
export async function loadSingleProjectHubDetailAction(
  rawWorkId: string
): Promise<HubActionResult<SingleProjectHubDetailData>> {
  const parsedId = workIdUuidSchema.safeParse(rawWorkId);
  if (!parsedId.success) {
    return {
      success: false,
      code: 'VALIDATION_ERROR',
      error: parsedId.error.issues[0]?.message || 'Valid Work ID is required.',
    };
  }

  let supabase: Awaited<ReturnType<typeof createClient>>;
  let actor: ControlCenterActor;
  try {
    const resolved = await resolveActiveCaller();
    supabase = resolved.supabase;
    actor = resolved.actor;
  } catch (err) {
    return { success: false, code: 'UNAUTHORIZED', error: (err as Error).message };
  }

  const workId = parsedId.data;
  if (!isControlCenterOperator(actor) || !(await canModerateWork(workId, actor))) {
    return {
      success: false,
      code: 'FORBIDDEN',
      error: 'Only Super Admins or active Project Managers may access this project Hub console.',
    };
  }

  const isSuperAdmin = actor.role === 'admin';
  const adminClient = getAdminClient();

  let escalationsQuery = supabase
    .from('hub_escalations')
    .select('*')
    .eq('work_id', workId)
    .order('sla_due_at', { ascending: true })
    .limit(200);
  if (!isSuperAdmin) {
    escalationsQuery = escalationsQuery.neq('target_scope', 'super_admin_only');
  }

  const secretChannelsPromise = isSuperAdmin
    ? Promise.resolve({ data: [] as Array<{ id: string }>, error: null })
    : adminClient
        .from('hub_channels')
        .select('id')
        .eq('work_id', workId)
        .eq('channel_type', 'super_admin_client_only');

  let detailChannelsQuery = adminClient
    .from('hub_channels')
    .select('id, slug, name, channel_type, last_message_at')
    .eq('work_id', workId)
    .eq('is_archived', false)
    .order('created_at', { ascending: true });
  if (!isSuperAdmin) {
    detailChannelsQuery = detailChannelsQuery.neq('channel_type', 'super_admin_client_only');
  }

  const [
    projectRes,
    membersRes,
    tasksRes,
    escalationsRes,
    incidentsRes,
    whitelistRes,
    assigneesRes,
    secretChannelsRes,
    detailChannelsRes,
    unreadCountsRes,
    recentMessagesRes,
  ] = await Promise.all([
    adminClient
      .from('client_works')
      .select(
        'id, project_code, client_name, company, delivery_stage, health_status, updated_at, milestones, hub_enabled, hub_enabled_at, dlp_client_mode, can_see_full_team_names, client_progress_percent'
      )
      .eq('id', workId)
      .maybeSingle(),
    adminClient
      .from('work_members')
      .select(
        'id, work_id, user_id, member_role, discipline_tag, public_display_alias, status, can_access_financials, can_direct_message_client, can_file_escalations, expires_at, revoked_at, created_at'
      )
      .eq('work_id', workId)
      .order('created_at', { ascending: true }),
    adminClient
      .from('work_tasks')
      .select(
        'id, title, milestone_id, status, is_client_visible, deliverable_drive_url, revision_feedback, updated_at'
      )
      .eq('work_id', workId)
      .order('updated_at', { ascending: false })
      .limit(500),
    escalationsQuery,
    supabase
      .from('hub_dlp_incidents')
      .select(
        'id, work_id, channel_id, message_id, offender_id, detection_layer, incident_type, action_taken, raw_excerpt, matched_pattern, reviewed_by, reviewed_at, review_notes, created_at'
      )
      .eq('work_id', workId)
      .order('created_at', { ascending: false })
      .limit(200),
    adminClient
      .from('hub_dlp_whitelist')
      .select('id, work_id, pattern_type, pattern_value, reason, created_by, created_at')
      .eq('work_id', workId)
      .order('created_at', { ascending: false })
      .limit(200),
    adminClient
      .from('profiles')
      .select('id, full_name, email, role, avatar_url')
      .eq('account_domain', 'internal_crm')
      .eq('status', 'active')
      .order('full_name', { ascending: true })
      .limit(2000),
    secretChannelsPromise,
    detailChannelsQuery,
    supabase.rpc('get_hub_channel_unread_counts', {
      p_user_id: actor.userId,
      p_work_id: workId,
    }),
    adminClient
      .from('hub_messages')
      .select('channel_id, body, message_kind, sender_display_snapshot, created_at')
      .eq('work_id', workId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(500),
  ]);

  if (projectRes.error) {
    console.error('[loadSingleProjectHubDetailAction] project query failed', {
      workId,
      code: projectRes.error.code,
      message: projectRes.error.message,
    });
    return {
      success: false,
      code: 'INTERNAL_ERROR',
      error: 'Unable to load the project workspace. Please try again.',
    };
  }

  if (!projectRes.data) {
    return {
      success: false,
      code: 'NOT_FOUND',
      error: 'Client Work project not found.',
    };
  }

  if (membersRes.error) {
    console.error('[loadSingleProjectHubDetailAction] membersRes error:', membersRes.error.message);
  }
  if (tasksRes.error) {
    console.error('[loadSingleProjectHubDetailAction] tasksRes error:', tasksRes.error.message);
  }
  if (escalationsRes.error) {
    console.error('[loadSingleProjectHubDetailAction] escalationsRes error:', escalationsRes.error.message);
  }
  if (incidentsRes.error) {
    console.error('[loadSingleProjectHubDetailAction] incidentsRes error:', incidentsRes.error.message);
  }
  if (whitelistRes.error) {
    console.error('[loadSingleProjectHubDetailAction] whitelistRes error:', whitelistRes.error.message);
  }
  if (assigneesRes.error) {
    console.error('[loadSingleProjectHubDetailAction] assigneesRes error:', assigneesRes.error.message);
  }

  const secretChannelIds = new Set(
    (secretChannelsRes.data ?? []).map((c) => String(c.id))
  );
  const rawMembers = membersRes.data ?? [];
  const rawIncidents = (incidentsRes.data ?? []).filter(
    (inc) => isSuperAdmin || !secretChannelIds.has(String(inc.channel_id))
  );

  const profileIdsToFetch = Array.from(
    new Set([
      ...rawMembers.map((m) => String(m.user_id)),
      ...rawIncidents
        .map((inc) => (typeof inc.offender_id === 'string' ? inc.offender_id : null))
        .filter((id): id is string => id !== null),
    ])
  );

  const profileMap = new Map<string, { full_name: string | null; email: string | null }>();
  if (profileIdsToFetch.length > 0) {
    const { data: profilesData } = await adminClient
      .from('profiles')
      .select('id, full_name, email')
      .in('id', profileIdsToFetch);
    for (const p of profilesData ?? []) {
      profileMap.set(String(p.id), {
        full_name: typeof p.full_name === 'string' ? p.full_name : null,
        email: typeof p.email === 'string' ? p.email : null,
      });
    }
  }

  const members: ProvisioningMemberRow[] = rawMembers.map((m) => {
    const userId = String(m.user_id);
    const prof = profileMap.get(userId);
    return {
      id: String(m.id),
      work_id: String(m.work_id),
      user_id: userId,
      email: prof?.email ?? null,
      full_name: prof?.full_name ?? null,
      member_role: m.member_role as WorkMemberRole,
      discipline_tag: (m.discipline_tag as HubDisciplineTag | null) ?? null,
      public_display_alias: String(m.public_display_alias ?? ''),
      status: m.status as WorkMemberStatus,
      can_access_financials: Boolean(m.can_access_financials),
      can_direct_message_client: Boolean(m.can_direct_message_client),
      can_file_escalations: Boolean(m.can_file_escalations),
      expires_at: typeof m.expires_at === 'string' ? m.expires_at : null,
      revoked_at: typeof m.revoked_at === 'string' ? m.revoked_at : null,
      created_at: String(m.created_at),
    };
  });

  const tasks: SingleProjectHubTaskRow[] = (tasksRes.data ?? []).map((t) => ({
    id: String(t.id),
    title: String(t.title ?? ''),
    milestone_id: String(t.milestone_id ?? ''),
    status: t.status as WorkTaskStatus,
    is_client_visible: Boolean(t.is_client_visible),
    deliverable_drive_url:
      typeof t.deliverable_drive_url === 'string' ? t.deliverable_drive_url : null,
    revision_feedback: typeof t.revision_feedback === 'string' ? t.revision_feedback : null,
    updated_at: String(t.updated_at),
  }));

  const incidents: HubDlpIncidentRow[] = rawIncidents.map((inc) => {
    const offenderId = typeof inc.offender_id === 'string' ? inc.offender_id : null;
    const offenderProf = offenderId ? profileMap.get(offenderId) : undefined;
    return {
      id: String(inc.id),
      work_id: String(inc.work_id),
      channel_id: String(inc.channel_id),
      message_id: typeof inc.message_id === 'string' ? inc.message_id : null,
      offender_id: offenderId,
      offender_name: offenderProf?.full_name ?? null,
      detection_layer: inc.detection_layer as HubDlpDetectionLayer,
      incident_type: inc.incident_type as HubDlpIncidentType,
      action_taken: inc.action_taken as HubDlpActionTaken,
      raw_excerpt: String(inc.raw_excerpt ?? ''),
      matched_pattern: typeof inc.matched_pattern === 'string' ? inc.matched_pattern : null,
      reviewed_by: typeof inc.reviewed_by === 'string' ? inc.reviewed_by : null,
      reviewed_at: typeof inc.reviewed_at === 'string' ? inc.reviewed_at : null,
      review_notes: typeof inc.review_notes === 'string' ? inc.review_notes : null,
      created_at: String(inc.created_at),
    };
  });

  const whitelist: HubDlpWhitelistItem[] = (whitelistRes.data ?? []).map((w) => ({
    id: String(w.id),
    work_id: String(w.work_id),
    pattern_type: w.pattern_type as HubDlpPatternType,
    pattern_value: String(w.pattern_value),
    reason: String(w.reason),
    created_by: typeof w.created_by === 'string' ? w.created_by : null,
    created_at: String(w.created_at),
  }));

  const assignees: HubAgencyAssigneeOption[] = (assigneesRes.data ?? []).map((a) => ({
    user_id: String(a.id),
    full_name: String(a.full_name || 'Agency Member'),
    email: typeof a.email === 'string' ? a.email : null,
    role: String(a.role) as HubPlatformRole,
    avatar_url: typeof a.avatar_url === 'string' ? a.avatar_url : null,
  }));

  const proj = projectRes.data;
  const project: SingleProjectHubProject = {
    id: String(proj.id),
    project_code: String(proj.project_code),
    client_name: String(proj.client_name),
    company: typeof proj.company === 'string' ? proj.company : null,
    delivery_stage: proj.delivery_stage as ClientWorkDeliveryStage,
    health_status: proj.health_status as ClientWorkHealthStatus,
    updated_at: String(proj.updated_at),
    milestones: Array.isArray(proj.milestones)
      ? (proj.milestones as ClientWorkMilestone[])
      : [],
    hub_enabled: Boolean(proj.hub_enabled),
    hub_enabled_at: typeof proj.hub_enabled_at === 'string' ? proj.hub_enabled_at : null,
    dlp_client_mode:
      proj.dlp_client_mode === 'flag_and_alert' ? 'flag_and_alert' : 'hard_redact',
    can_see_full_team_names: Boolean(proj.can_see_full_team_names),
    client_progress_percent: Number(proj.client_progress_percent ?? 0),
  };

  const unreadByChannel = new Map<string, number>();
  if (Array.isArray(unreadCountsRes.data)) {
    for (const row of unreadCountsRes.data as Array<Record<string, unknown>>) {
      unreadByChannel.set(String(row.channel_id), Number(row.unread_count ?? 0));
    }
  }

  const latestMessageByChannel = new Map<
    string,
    {
      preview: string | null;
      sender_alias: string | null;
      created_at: string;
    }
  >();
  for (const msg of recentMessagesRes.data ?? []) {
    const chId = String(msg.channel_id);
    if (latestMessageByChannel.has(chId)) {
      continue;
    }
    const rawBody = typeof msg.body === 'string' ? msg.body.trim() : '';
    let preview: string | null = rawBody.length > 0 ? rawBody.slice(0, 140) : null;
    if (!preview) {
      if (msg.message_kind === 'voice_note') {
        preview = 'Voice note';
      } else if (msg.message_kind === 'drive_share') {
        preview = 'Shared a Drive file';
      }
    }
    latestMessageByChannel.set(chId, {
      preview,
      sender_alias:
        typeof msg.sender_display_snapshot === 'string' && msg.sender_display_snapshot.length > 0
          ? msg.sender_display_snapshot
          : null,
      created_at: String(msg.created_at),
    });
  }

  const channelPreviews: ProjectChannelPreviewItem[] = (detailChannelsRes.data ?? []).map((ch) => {
    const channelId = String(ch.id);
    const latest = latestMessageByChannel.get(channelId);
    return {
      channel_id: channelId,
      slug: String(ch.slug),
      name: String(ch.name),
      channel_type: String(ch.channel_type),
      unread_count: unreadByChannel.get(channelId) ?? 0,
      last_message_at:
        typeof ch.last_message_at === 'string'
          ? ch.last_message_at
          : (latest?.created_at ?? null),
      last_message_preview: latest?.preview ?? null,
      last_sender_alias: latest?.sender_alias ?? null,
    };
  });

  return {
    success: true,
    data: {
      project,
      members,
      tasks,
      escalations: (escalationsRes.data ?? []) as HubEscalationItem[],
      incidents,
      whitelist,
      assignees,
      channelPreviews,
    },
  };
}
