/**
 * @file admin-notifications.ts
 * @description Role-isolated Server Actions for the Admin / CRM Client Hub Notification Bell:
 *              - `getAdminHubNotificationsSummaryAction`: Lightweight badge counter via `get_admin_hub_notification_counts` RPC.
 *              - `getAdminHubNotificationsFeedAction`: Combined chronological feed of client messages, open SLA escalations,
 *                and (Super-Admin-only) unreviewed DLP incidents, strictly enforcing role & channel/scope isolation.
 * @module actions/admin-notifications
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

'use server';

import { getCachedCallerProfile } from '@/app/lib/supabase/server';
import { isCrmReadRole } from '@/app/lib/team-permissions-config';
import type {
  AdminHubNotificationCounts,
  AdminNotificationItem,
  HubActionResult,
  HubChannelType,
  HubDlpActionTaken,
  HubDlpIncidentType,
  HubMessageKind,
} from '@/types/client-hub';

interface RpcNotificationCountsRow {
  unread_client_messages: number | string | null;
  open_escalations: number | string | null;
  unreviewed_dlp: number | string | null;
}

interface HubMessageFeedRow {
  id: string;
  work_id: string;
  channel_id: string;
  sender_display_snapshot: string;
  message_kind: HubMessageKind;
  body: string;
  created_at: string;
}

interface HubEscalationFeedRow {
  id: string;
  escalation_code: string;
  work_id: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  target_scope: 'manager_and_admin' | 'super_admin_only';
  status: string;
  subject: string;
  description: string;
  created_at: string;
}

interface HubDlpFeedRow {
  id: string;
  work_id: string;
  incident_type: HubDlpIncidentType;
  action_taken: HubDlpActionTaken;
  raw_excerpt: string;
  created_at: string;
}

interface HubChannelLookupRow {
  id: string;
  name: string;
  channel_type: HubChannelType;
  is_archived: boolean;
}

interface HubProjectLookupRow {
  work_id: string;
  project_code: string;
  client_display_name: string;
  archived_at: string | null;
}

function zeroNotificationCounts(): AdminHubNotificationCounts {
  return {
    unread_client_messages: 0,
    open_escalations: 0,
    unreviewed_dlp: 0,
    total: 0,
  };
}

function truncatePreview(value: string, maxLength = 120): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

function formatMessagePreview(row: HubMessageFeedRow): string {
  const trimmed = row.body.trim();
  if (trimmed.length > 0) {
    return truncatePreview(trimmed);
  }
  if (row.message_kind === 'voice_note') {
    return 'Sent a voice note';
  }
  if (row.message_kind === 'drive_share') {
    return 'Shared a Google Drive deliverable';
  }
  return 'New client activity';
}

function normalizeCountsRow(raw: unknown): AdminHubNotificationCounts {
  const candidate = Array.isArray(raw) ? (raw[0] as RpcNotificationCountsRow | undefined) : (raw as RpcNotificationCountsRow | null);
  if (!candidate || typeof candidate !== 'object') {
    return zeroNotificationCounts();
  }

  const unread = Math.max(0, Number(candidate.unread_client_messages ?? 0) || 0);
  const escalations = Math.max(0, Number(candidate.open_escalations ?? 0) || 0);
  const dlp = Math.max(0, Number(candidate.unreviewed_dlp ?? 0) || 0);

  return {
    unread_client_messages: unread,
    open_escalations: escalations,
    unreviewed_dlp: dlp,
    total: unread + escalations + dlp,
  };
}

/**
 * Returns lightweight unread/open badge counts for the CRM header notification bell.
 * Fails closed to zeroed counts for unauthenticated callers, external `client_hub` seats,
 * inactive accounts, and non-CRM roles.
 */
export async function getAdminHubNotificationsSummaryAction(): Promise<AdminHubNotificationCounts> {
  const { supabase, user, profile } = await getCachedCallerProfile();

  if (
    !user ||
    !profile ||
    profile.status !== 'active' ||
    profile.account_domain === 'client_hub' ||
    !isCrmReadRole(profile.role)
  ) {
    return zeroNotificationCounts();
  }

  const { data, error } = await supabase.rpc('get_admin_hub_notification_counts', {
    p_user_id: user.id,
  });

  if (error) {
    console.error('[admin-notifications] Failed to load notification counts:', error.message);
    return zeroNotificationCounts();
  }

  return normalizeCountsRow(data);
}

/**
 * Loads the top 30 chronological Client Hub notifications for the admin notification drawer:
 * - Client-authored messages (excluding `super_admin_client_only` channels unless `role === 'admin'`)
 * - Open SLA escalations (excluding `super_admin_only` scope unless `role === 'admin'`)
 * - Unreviewed DLP incidents (`role === 'admin'` only)
 */
export async function getAdminHubNotificationsFeedAction(): Promise<
  HubActionResult<{ counts: AdminHubNotificationCounts; items: AdminNotificationItem[] }>
> {
  const { supabase, user, profile } = await getCachedCallerProfile();

  if (!user || !profile || profile.status !== 'active') {
    return {
      success: false,
      error: 'Authentication required.',
      code: 'UNAUTHORIZED',
    };
  }

  if (profile.account_domain === 'client_hub' || !isCrmReadRole(profile.role)) {
    return {
      success: false,
      error: 'Insufficient privileges to access Client Hub notifications.',
      code: 'FORBIDDEN',
    };
  }

  const isSuperAdmin = profile.role === 'admin';

  let escalationsQuery = supabase
    .from('hub_escalations')
    .select('id, escalation_code, work_id, severity, target_scope, status, subject, description, created_at')
    .neq('status', 'resolved')
    .order('created_at', { ascending: false })
    .limit(15);

  if (!isSuperAdmin) {
    escalationsQuery = escalationsQuery.neq('target_scope', 'super_admin_only');
  }

  const dlpPromise = isSuperAdmin
    ? supabase
        .from('hub_dlp_incidents')
        .select('id, work_id, incident_type, action_taken, raw_excerpt, created_at')
        .is('reviewed_at', null)
        .order('created_at', { ascending: false })
        .limit(15)
    : Promise.resolve({ data: [] as HubDlpFeedRow[], error: null });

  const [countsResult, messagesResult, escalationsResult, dlpResult] = await Promise.all([
    supabase.rpc('get_admin_hub_notification_counts', { p_user_id: user.id }),
    supabase
      .from('hub_messages')
      .select('id, work_id, channel_id, sender_display_snapshot, message_kind, body, created_at')
      .in('sender_role_snapshot', ['client_primary', 'client_stakeholder'])
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(15),
    escalationsQuery,
    dlpPromise,
  ]);

  if (countsResult.error) {
    console.error('[admin-notifications] Counts RPC fallback in feed:', countsResult.error.message);
  }
  if (messagesResult.error) {
    console.error('[admin-notifications] Failed to load client messages:', messagesResult.error.message);
  }
  if (escalationsResult.error) {
    console.error('[admin-notifications] Failed to load escalations:', escalationsResult.error.message);
  }
  if (dlpResult.error) {
    console.error('[admin-notifications] Failed to load DLP incidents:', dlpResult.error.message);
  }

  const counts = countsResult.error
    ? zeroNotificationCounts()
    : normalizeCountsRow(countsResult.data);

  const messages = (messagesResult.data ?? []) as HubMessageFeedRow[];
  const escalations = ((escalationsResult.data ?? []) as HubEscalationFeedRow[]).filter(
    (row) => isSuperAdmin || row.target_scope !== 'super_admin_only'
  );
  const dlpIncidents = isSuperAdmin ? ((dlpResult.data ?? []) as HubDlpFeedRow[]) : [];

  const channelIds = Array.from(new Set(messages.map((m) => m.channel_id)));
  const workIds = Array.from(
    new Set([
      ...messages.map((m) => m.work_id),
      ...escalations.map((e) => e.work_id),
      ...dlpIncidents.map((d) => d.work_id),
    ])
  );

  const [channelsResult, projectsResult] = await Promise.all([
    channelIds.length > 0
      ? supabase
          .from('hub_channels')
          .select('id, name, channel_type, is_archived')
          .in('id', channelIds)
      : Promise.resolve({ data: [] as HubChannelLookupRow[], error: null }),
    workIds.length > 0
      ? supabase
          .from('hub_projects_safe')
          .select('work_id, project_code, client_display_name, archived_at')
          .in('work_id', workIds)
      : Promise.resolve({ data: [] as HubProjectLookupRow[], error: null }),
  ]);

  const channelMap = new Map<string, HubChannelLookupRow>();
  for (const ch of (channelsResult.data ?? []) as HubChannelLookupRow[]) {
    channelMap.set(ch.id, ch);
  }

  const projectMap = new Map<string, HubProjectLookupRow>();
  for (const proj of (projectsResult.data ?? []) as HubProjectLookupRow[]) {
    projectMap.set(proj.work_id, proj);
  }

  const items: AdminNotificationItem[] = [];

  for (const msg of messages) {
    const channel = channelMap.get(msg.channel_id);
    if (!channel || channel.is_archived) {
      continue;
    }
    if (!isSuperAdmin && channel.channel_type === 'super_admin_client_only') {
      continue;
    }

    const project = projectMap.get(msg.work_id);
    if (!project || project.archived_at !== null) {
      continue;
    }

    items.push({
      id: msg.id,
      kind: 'client_message',
      work_id: msg.work_id,
      channel_id: msg.channel_id,
      project_code: project.project_code,
      title: `${msg.sender_display_snapshot} in #${channel.name}`,
      preview: formatMessagePreview(msg),
      severity: 'info',
      href: `/admin/client-hub?tab=chat&workId=${msg.work_id}&channelId=${msg.channel_id}`,
      created_at: msg.created_at,
    });
  }

  for (const esc of escalations) {
    const project = projectMap.get(esc.work_id);
    if (!project || project.archived_at !== null) {
      continue;
    }

    items.push({
      id: esc.id,
      kind: 'escalation',
      work_id: esc.work_id,
      project_code: project.project_code,
      title: `${esc.escalation_code} · ${esc.subject}`,
      preview: truncatePreview(esc.description),
      severity: esc.severity === 'critical' || esc.severity === 'high' ? 'critical' : 'warning',
      href: `/admin/client-hub?tab=escalations&workId=${esc.work_id}`,
      created_at: esc.created_at,
    });
  }

  if (isSuperAdmin) {
    for (const dlp of dlpIncidents) {
      const project = projectMap.get(dlp.work_id);
      if (!project || project.archived_at !== null) {
        continue;
      }

      const incidentLabel = dlp.incident_type.replace(/_/g, ' ');
      const actionLabel = dlp.action_taken.replace(/_/g, ' ');

      items.push({
        id: dlp.id,
        kind: 'dlp_incident',
        work_id: dlp.work_id,
        project_code: project.project_code,
        title: `DLP ${incidentLabel} (${actionLabel})`,
        preview: truncatePreview(dlp.raw_excerpt),
        severity: dlp.action_taken === 'blocked' ? 'critical' : 'warning',
        href: `/admin/client-hub?tab=dlp&workId=${dlp.work_id}`,
        created_at: dlp.created_at,
      });
    }
  }

  items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return {
    success: true,
    data: {
      counts,
      items: items.slice(0, 30),
    },
  };
}
