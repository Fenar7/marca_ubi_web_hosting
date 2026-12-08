'use client';

/**
 * @file HubWorkspaceClient.tsx
 * @description 3-pane Editorial Light Workspace `/hub/[projectCode]` portal shell (`240px` Left Rail |
 *              fluid Stage | `360px` Right Thread Drawer). Connects `useHubRealtime` (max 2
 *              Private Broadcast topics/tab), handles instant `access_revoked` &
 *              `channel_reclassified` eviction, monitored DM creation, and Deliverable Sign-Off.
 * @module hub/HubWorkspaceClient
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { markHubChannelReadAction } from '@/app/actions/client-hub-control-center';
import {
  createMonitoredDirectThreadAction,
  loadHubChannelFeedAction,
  loadHubThreadRepliesAction,
  reclassifyChannelAction,
} from '@/app/actions/client-hub-messaging';
import { HubWelcomeBanner, type HubSeatRole } from '@/app/hub/components/HubWelcomeBanner';
import { useHubRealtime } from '@/app/hub/lib/useHubRealtime';
import type {
  HubChannelItem,
  HubEscalationItem,
  HubMessageItem,
  HubParticipantDirectoryEntry,
  HubProjectSafe,
  WorkTaskItem,
} from '@/types/client-hub';
import { EscalationSlaCard } from './components/EscalationSlaCard';
import { HubEscalationModal } from './components/HubEscalationModal';
import { HubLeftRail } from './components/HubLeftRail';
import { HubMessageFeed } from './components/HubMessageFeed';
import { HubMilestonesView } from './components/HubMilestonesView';
import { HubRightDrawer } from './components/HubRightDrawer';
import styles from './HubWorkspace.module.scss';

export interface HubWorkspaceClientProps {
  project: HubProjectSafe;
  initialChannels: HubChannelItem[];
  initialParticipants: HubParticipantDirectoryEntry[];
  initialTasks: WorkTaskItem[];
  initialEscalations: HubEscalationItem[];
  initialActiveChannelId: string | null;
  initialMessages: HubMessageItem[];
  currentUserId: string;
  currentUserRole: string;
  isProjectManager: boolean;
  canApproveDeliverables: boolean;
  canFileEscalations: boolean;
  seatRole: HubSeatRole;
  renderedAtMs: number;
}

export function HubWorkspaceClient({
  project,
  initialChannels,
  initialParticipants,
  initialTasks,
  initialEscalations,
  initialActiveChannelId,
  initialMessages,
  currentUserId,
  currentUserRole,
  isProjectManager,
  canApproveDeliverables,
  canFileEscalations,
  seatRole,
  renderedAtMs,
}: HubWorkspaceClientProps): React.ReactElement {
  const router = useRouter();
  const [channels, setChannels] = useState<HubChannelItem[]>(initialChannels);
  const [escalations, setEscalations] = useState<HubEscalationItem[]>(initialEscalations);
  const [escalationModalOpen, setEscalationModalOpen] = useState(false);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(initialActiveChannelId);
  const selectedChannelRef = useRef<string | null>(initialActiveChannelId);
  const channelSelectionVersion = useRef(0);
  const [activeView, setActiveView] = useState<'chat' | 'milestones' | 'escalations'>('chat');
  const [messages, setMessages] = useState<HubMessageItem[]>(initialMessages);
  const [threadParent, setThreadParent] = useState<HubMessageItem | null>(null);
  const [threadReplies, setThreadReplies] = useState<HubMessageItem[]>([]);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (!mobileRailOpen) return;
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileRailOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileRailOpen]);

  // Sync updated server props on router.refresh() cleanly using React 19 render-time check.
  const [prevProjectProps, setPrevProjectProps] = useState({
    channels: initialChannels,
    messages: initialMessages,
  });
  if (
    prevProjectProps.channels !== initialChannels ||
    prevProjectProps.messages !== initialMessages
  ) {
    setPrevProjectProps({ channels: initialChannels, messages: initialMessages });
    setChannels(initialChannels);
    setEscalations(initialEscalations);
    if (activeChannelId === initialActiveChannelId) {
      setMessages(initialMessages);
    }
  }

  const activeChannel = channels.find((c) => c.id === activeChannelId) ?? null;

  const refreshActiveFeed = useCallback(
    async (targetChannelId: string | null) => {
      if (!targetChannelId) return;
      const selectionVersion = channelSelectionVersion.current;
      const res = await loadHubChannelFeedAction({
        workId: project.work_id,
        channelId: targetChannelId,
        limit: 50,
      });
      if (selectedChannelRef.current !== targetChannelId || channelSelectionVersion.current !== selectionVersion) return;
      if (!res.success && (res.code === 'FORBIDDEN' || res.code === 'NOT_FOUND')) {
        setMessages([]);
        setThreadParent(null);
        setThreadReplies([]);
        setChannels((previous) => previous.filter((channel) => channel.id !== targetChannelId));
        channelSelectionVersion.current += 1;
        selectedChannelRef.current = null;
        setActiveChannelId(null);
        setStatusNotice('You no longer have access to this channel.');
        return;
      }
      if (res.success && res.data) {
        setMessages(res.data);
      }
      if (threadParent && threadParent.channel_id === targetChannelId) {
        const repRes = await loadHubThreadRepliesAction({
          workId: project.work_id,
          channelId: targetChannelId,
          parentMessageId: threadParent.id,
        });
        if (selectedChannelRef.current !== targetChannelId || channelSelectionVersion.current !== selectionVersion) return;
        if (repRes.success && repRes.data) {
          setThreadReplies(repRes.data);
        }
      }
    },
    [project.work_id, threadParent]
  );

  useEffect(() => {
    if (activeView !== 'chat' || !activeChannelId) return;
    void markHubChannelReadAction({ workId: project.work_id, channelId: activeChannelId });
  }, [activeView, activeChannelId, project.work_id]);

  const handleSelectChannel = useCallback(
    (channelId: string) => {
      channelSelectionVersion.current += 1;
      selectedChannelRef.current = channelId;
      setMessages([]);
      setActiveChannelId(channelId);
      setActiveView('chat');
      setThreadParent(null);
      setThreadReplies([]);
      setMobileRailOpen(false);
      setChannels((prev) =>
        prev.map((c) => (c.id === channelId ? { ...c, unread_count: 0 } : c))
      );
      startTransition(async () => {
        await Promise.all([
          refreshActiveFeed(channelId),
          markHubChannelReadAction({ workId: project.work_id, channelId }),
        ]);
      });
    },
    [project.work_id, refreshActiveFeed]
  );

  const handleChannelReclassified = useCallback(
    (reclassifiedId: string) => {
      setStatusNotice('Channel visibility updated by administrator.');
      const general = channels.find((c) => c.slug === 'general') ?? channels[0] ?? null;
      if (activeChannelId === reclassifiedId) {
        setMessages([]);
        setThreadParent(null);
        setThreadReplies([]);
        const fallback = general?.id !== reclassifiedId ? general?.id ?? null : null;
        channelSelectionVersion.current += 1;
        selectedChannelRef.current = fallback;
        setActiveChannelId(fallback);
        if (fallback) void refreshActiveFeed(fallback);
      }
      router.refresh();
    },
    [activeChannelId, channels, refreshActiveFeed, router]
  );

  useHubRealtime({
    workId: project.work_id,
    activeChannelId: activeView === 'chat' ? activeChannelId : null,
    currentUserId,
    onChannelEvent: () => {
      void refreshActiveFeed(activeChannelId);
    },
    onProjectUpdated: () => {
      router.refresh();
    },
    onAccessRevoked: () => {
      router.push('/hub/revoked');
    },
    onChannelAccessRevoked: (channelId) => {
      setChannels((previous) => previous.filter((channel) => channel.id !== channelId));
      if (selectedChannelRef.current === channelId) {
        channelSelectionVersion.current += 1;
        selectedChannelRef.current = null;
        setActiveChannelId(null);
        setMessages([]);
        setThreadParent(null);
        setThreadReplies([]);
        setStatusNotice('You no longer have access to this channel.');
      }
    },
    onChannelReclassified: handleChannelReclassified,
  });

  function handleOpenThread(message: HubMessageItem): void {
    setThreadParent(message);
    startTransition(async () => {
      const res = await loadHubThreadRepliesAction({
        workId: project.work_id,
        channelId: message.channel_id,
        parentMessageId: message.id,
      });
      if (res.success && res.data) {
        setThreadReplies(res.data);
      }
    });
  }

  function handleStartDirectThread(targetUserId: string): void {
    startTransition(async () => {
      const res = await createMonitoredDirectThreadAction({
        workId: project.work_id,
        targetUserId,
      });
      if (!res.success || !res.data) {
        setStatusNotice(res.error ?? 'Could not open monitored thread.');
        return;
      }
      const createdChannel = res.data;
      setChannels((prev) =>
        prev.some((c) => c.id === createdChannel.id) ? prev : [...prev, createdChannel]
      );
      handleSelectChannel(createdChannel.id);
    });
  }

  function handleReclassify(nextType: 'public_project' | 'team_internal' | 'super_admin_client_only'): void {
    if (!activeChannel) return;
    startTransition(async () => {
      const res = await reclassifyChannelAction({
        workId: project.work_id,
        channelId: activeChannel.id,
        channelType: nextType,
      });
      if (!res.success) {
        setStatusNotice(res.error ?? 'Failed to reclassify channel.');
        return;
      }
      setStatusNotice(`Channel #${activeChannel.slug} updated to ${nextType}.`);
      router.refresh();
    });
  }

  return (
    <div
      className={`${styles.workspaceShell} ${
        threadParent ? styles.workspaceWithDrawer : ''
      }`}
    >
      {mobileRailOpen && (
        <div
          className={styles.mobileBackdrop}
          onClick={() => setMobileRailOpen(false)}
          aria-hidden="true"
        />
      )}

      <div
        className={`${styles.leftRailWrapper} ${
          mobileRailOpen ? styles.leftRailOpenMobile : ''
        }`}
      >
        <HubLeftRail
          project={project}
          channels={channels}
          activeChannelId={activeChannelId}
          activeView={activeView}
          escalationsCount={escalations.length}
          participants={initialParticipants}
          currentUserId={currentUserId}
          onSelectChannel={handleSelectChannel}
          onSelectMilestones={() => {
            setActiveView('milestones');
            setThreadParent(null);
            setMobileRailOpen(false);
          }}
          onSelectEscalations={() => {
            setActiveView('escalations');
            setThreadParent(null);
            setMobileRailOpen(false);
          }}
          onStartDirectThread={handleStartDirectThread}
        />
      </div>

      <section className={styles.centerStage} aria-label="Active workspace stage">
        <header className={styles.stageHeader}>
          <div className={styles.stageTitleGroup}>
            <button
              type="button"
              className={styles.mobileMenuBtn}
              aria-label="Toggle channel navigation"
              onClick={() => setMobileRailOpen((prev) => !prev)}
            >
              &#9776;
            </button>
            <div>
              <h1 className={styles.channelHeading}>
                {activeView === 'milestones'
                  ? 'Milestones & Deliverable Sign-Off'
                  : activeView === 'escalations'
                    ? 'Project Escalations'
                    : activeChannel
                      ? `# ${activeChannel.slug}`
                      : project.project_code}
              </h1>
              <p className={styles.channelSub}>
                {activeView === 'milestones'
                  ? `${project.client_progress_percent}% signed off · ${project.delivery_stage.replace(/_/g, ' ')}`
                  : activeView === 'escalations'
                    ? 'SLA-tracked executive and delivery intervention requests'
                    : activeChannel?.description ?? project.service_scope}
              </p>
            </div>
          </div>

          <div className={styles.headerControls}>
            <div className={styles.viewTabs} role="tablist" aria-label="Workspace views">
              <button
                type="button"
                role="tab"
                aria-selected={activeView === 'chat'}
                className={`${styles.modeBtn} ${activeView === 'chat' ? styles.modeBtnActive : ''}`}
                onClick={() => setActiveView('chat')}
              >
                Messages
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeView === 'milestones'}
                className={`${styles.modeBtn} ${
                  activeView === 'milestones' ? styles.modeBtnActive : ''
                }`}
                onClick={() => setActiveView('milestones')}
              >
                Milestones
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeView === 'escalations'}
                className={`${styles.modeBtn} ${
                  activeView === 'escalations' ? styles.modeBtnActive : ''
                }`}
                onClick={() => setActiveView('escalations')}
              >
                Escalations ({escalations.length})
              </button>
            </div>
            {canFileEscalations && (
              <button
                type="button"
                className={styles.actionBtn}
                onClick={() => setEscalationModalOpen(true)}
              >
                File Escalation
              </button>
            )}
            {currentUserRole === 'admin' &&
              activeView === 'chat' &&
              activeChannel &&
              activeChannel.channel_type !== 'direct_monitored' &&
              activeChannel.slug !== 'general' && (
                <select
                  aria-label="Reclassify channel visibility"
                  className={styles.reclassifySelect}
                  value={activeChannel.channel_type}
                  onChange={(e) =>
                    handleReclassify(
                      e.target.value as
                        | 'public_project'
                        | 'team_internal'
                        | 'super_admin_client_only'
                    )
                  }
                >
                  <option value="public_project">Public Project</option>
                  <option value="team_internal">Team Internal</option>
                  <option value="super_admin_client_only">Super Admin + Client Financials</option>
                </select>
              )}
          </div>
        </header>

        <HubWelcomeBanner seatRole={seatRole} compact />

        {activeView === 'chat' && activeChannel?.channel_type === 'direct_monitored' && (
          <div className={styles.monitoredBanner} role="note">
            <span>Monitored by Project Manager · Quality &amp; Audit Protected</span>
          </div>
        )}

        {statusNotice && (
          <div className={styles.monitoredBanner} role="status">
            <span>{statusNotice}</span>
            <button type="button" onClick={() => setStatusNotice(null)}>
              Dismiss
            </button>
          </div>
        )}

        {activeView === 'milestones' ? (
          <HubMilestonesView
            project={project}
            tasks={initialTasks}
            canApproveDeliverables={canApproveDeliverables}
          />
        ) : activeView === 'escalations' ? (
          <div className={styles.escalationsContainer}>
            {escalations.length === 0 ? (
              <p className={styles.channelSub}>
                {canFileEscalations
                  ? 'No active SLA escalations on this project. Use "File Escalation" above if you need executive or delivery intervention.'
                  : 'No active SLA escalations on this project.'}
              </p>
            ) : (
              escalations.map((esc) => <EscalationSlaCard key={esc.id} escalation={esc} />)
            )}
          </div>
        ) : activeChannel ? (
          <HubMessageFeed
            workId={project.work_id}
            channel={activeChannel}
            messages={messages}
            currentUserId={currentUserId}
            currentUserRole={currentUserRole}
            isProjectManager={isProjectManager}
            renderedAtMs={renderedAtMs}
            onOpenThread={handleOpenThread}
            onMessagesLoadedOlder={(older) => setMessages((prev) => [...older, ...prev])}
            onRefreshChannel={() => {
              void refreshActiveFeed(activeChannel.id);
            }}
          />
        ) : null}
      </section>

      {threadParent && (
        <HubRightDrawer
          workId={project.work_id}
          parentMessage={threadParent}
          replies={threadReplies}
          currentUserId={currentUserId}
          currentUserRole={currentUserRole}
          renderedAtMs={renderedAtMs}
          onClose={() => {
            setThreadParent(null);
            setThreadReplies([]);
          }}
          onReplySent={() => {
            void refreshActiveFeed(threadParent.channel_id);
          }}
        />
      )}

      <HubEscalationModal
        isOpen={escalationModalOpen}
        workId={project.work_id}
        onClose={() => setEscalationModalOpen(false)}
        onEscalationCreated={(item) => {
          setEscalations((prev) => [item, ...prev]);
          setActiveView('escalations');
        }}
      />
    </div>
  );
}
