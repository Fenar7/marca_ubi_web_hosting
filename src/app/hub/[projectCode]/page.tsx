/**
 * @file page.tsx
 * @description Server page for `/hub/[projectCode]`. Resolves `hub_projects_safe` by
 *              `project_code`, enforces active membership & Hub enablement, and fetches
 *              visible `hub_channels`, `hub_participant_directory`, client-visible `work_tasks`,
 *              and initial `get_hub_channel_feed` (`LIMIT 50`) in parallel via `Promise.all`.
 * @module app/hub/[projectCode]/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { createClient, getCachedCallerProfile } from '@/app/lib/supabase/server';
import { isClientRole } from '@/app/lib/team-permissions-config';
import type { HubSeatRole } from '@/app/hub/components/HubWelcomeBanner';
import type {
  HubChannelItem,
  HubEscalationItem,
  HubMessageItem,
  HubParticipantDirectoryEntry,
  HubProjectSafe,
  WorkTaskItem,
} from '@/types/client-hub';
import { HubWorkspaceClient } from './HubWorkspaceClient';

export const dynamic = 'force-dynamic';

function getRequestTimestampMs(): number {
  return Date.now();
}

interface HubProjectPageProps {
  params: Promise<{ projectCode: string }>;
}

export default async function HubProjectPage({
  params,
}: HubProjectPageProps): Promise<React.ReactElement> {
  const { projectCode } = await params;
  const decodedCode = decodeURIComponent(projectCode).trim();

  const { user, profile } = await getCachedCallerProfile();
  if (!user || !profile) {
    redirect('/hub/login');
  }

  const supabase = await createClient();
  const { data: projectRow } = await supabase
    .from('hub_projects_safe')
    .select('*')
    .eq('project_code', decodedCode)
    .is('archived_at', null)
    .maybeSingle();

  if (!projectRow) {
    if (isClientRole(profile.role) || profile.account_domain === 'client_hub') {
      redirect('/hub/unavailable');
    }
    notFound();
  }

  const project = projectRow as HubProjectSafe;
  const isClientCaller = isClientRole(profile.role) || profile.account_domain === 'client_hub';
  if (isClientCaller && !project.hub_enabled) {
    redirect('/hub/unavailable');
  }

  const [channelsRes, unreadRes, directoryRes, tasksRes, memberRes, escalationsRes] =
    await Promise.all([
      supabase
        .from('hub_channels')
        .select('*')
        .eq('work_id', project.work_id)
        .order('created_at', { ascending: true }),
      supabase.rpc('get_hub_channel_unread_counts', {
        p_user_id: user.id,
        p_work_id: project.work_id,
      }),
      supabase.rpc('hub_participant_directory', { p_work_id: project.work_id }),
      supabase
        .from('work_tasks')
        .select(
          'id, work_id, milestone_id, assignee_id, assignee_alias, title, description, status, is_client_visible, client_summary, deliverable_drive_url, brand_assets_meta, revision_feedback, sort_order, due_date, client_approved_at, completed_at, created_at, updated_at'
        )
        .eq('work_id', project.work_id)
        .eq('is_client_visible', true)
        .order('sort_order', { ascending: true }),
      supabase
        .from('work_members')
        .select('member_role, status, expires_at, can_file_escalations')
        .eq('work_id', project.work_id)
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('hub_escalations')
        .select('*')
        .eq('work_id', project.work_id)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

  const unreadByChannel = new Map<string, number>();
  if (!unreadRes.error && Array.isArray(unreadRes.data)) {
    for (const row of unreadRes.data as Array<Record<string, unknown>>) {
      unreadByChannel.set(String(row.channel_id), Math.max(0, Number(row.unread_count ?? 0) || 0));
    }
  }

  const rawChannels = (channelsRes.data ?? []) as Array<Record<string, unknown>>;
  const channels: HubChannelItem[] = rawChannels.map((c) => {
    const channelId = String(c.id);
    return {
      id: channelId,
      work_id: String(c.work_id),
      slug: String(c.slug),
      name: String(c.name),
      description: typeof c.description === 'string' ? c.description : null,
      channel_type: c.channel_type as HubChannelItem['channel_type'],
      discipline_tag: (c.discipline_tag as HubChannelItem['discipline_tag']) ?? null,
      dm_participant_a: typeof c.dm_participant_a === 'string' ? c.dm_participant_a : null,
      dm_participant_b: typeof c.dm_participant_b === 'string' ? c.dm_participant_b : null,
      is_archived: Boolean(c.is_archived),
      is_private: Boolean(c.is_private),
      unread_count: unreadByChannel.get(channelId) ?? 0,
      last_message_at: typeof c.last_message_at === 'string' ? c.last_message_at : null,
    };
  });

  const defaultChannel = channels.find((c) => c.slug === 'general') ?? channels[0] ?? null;
  let initialMessages: HubMessageItem[] = [];

  if (defaultChannel) {
    const feedRes = await supabase.rpc('get_hub_channel_feed', {
      p_channel_id: defaultChannel.id,
      p_before_created_at: null,
      p_before_id: null,
      p_limit: 50,
    });
    if (Array.isArray(feedRes.data)) {
      initialMessages = (feedRes.data as HubMessageItem[]).slice().reverse();
    }
  }

  const participants = (
    Array.isArray(directoryRes.data) ? directoryRes.data : []
  ) as HubParticipantDirectoryEntry[];
  const tasks = (tasksRes.data ?? []) as WorkTaskItem[];

  const myMember = memberRes.data;
  const isActiveMember = Boolean(
    myMember &&
      myMember.status === 'active' &&
      (!myMember.expires_at ||
        Date.parse(String(myMember.expires_at)) > Date.parse(new Date().toISOString()))
  );
  const isProjectManager =
    profile.role === 'admin' || (isActiveMember && myMember?.member_role === 'manager');
  const canApproveDeliverables = isActiveMember && myMember?.member_role === 'client_primary';
  const canFileEscalations =
    profile.role === 'admin' ||
    (isActiveMember &&
      (myMember?.member_role === 'client_primary' || Boolean(myMember?.can_file_escalations)));
  const seatRole: HubSeatRole = canApproveDeliverables
    ? 'client_primary'
    : isClientCaller
      ? 'client_stakeholder'
      : 'agency_staff';
  const initialEscalations = (escalationsRes.data ?? []) as HubEscalationItem[];
  const renderedAtMs = getRequestTimestampMs();

  return (
    <HubWorkspaceClient
      project={project}
      initialChannels={channels}
      initialParticipants={participants}
      initialTasks={tasks}
      initialEscalations={initialEscalations}
      initialActiveChannelId={defaultChannel?.id ?? null}
      initialMessages={initialMessages}
      currentUserId={user.id}
      currentUserRole={String(profile.role)}
      isProjectManager={isProjectManager}
      canApproveDeliverables={canApproveDeliverables}
      canFileEscalations={canFileEscalations}
      seatRole={seatRole}
      renderedAtMs={renderedAtMs}
    />
  );
}
