'use client';

/**
 * @file LiveChatMirrorTab.tsx
 * @description Tab 2 of `/admin/client-hub`: 30/70 Live Chat & Mirror split-pane reusing
 *              `useHubRealtime`, `HubMessageFeed`, `HubRightDrawer`, and `GoogleDrivePreviewModal`
 *              with `Intervene as Manager` support and `markHubChannelReadAction` cursor sync.
 * @module admin/client-hub/components/LiveChatMirrorTab
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { canManageHubChannelsAction, createHubChannelAction, loadHubChannelMembersAction, setHubChannelMembersAction } from '@/app/actions/client-hub-channels';
import {
  loadProjectChatSnapshotAction,
  markHubChannelReadAction,
} from '@/app/actions/client-hub-control-center';
import {
  loadHubChannelFeedAction,
  loadHubThreadRepliesAction,
} from '@/app/actions/client-hub-messaging';
import { HubMessageFeed } from '@/app/hub/[projectCode]/components/HubMessageFeed';
import { HubRightDrawer } from '@/app/hub/[projectCode]/components/HubRightDrawer';
import { useHubRealtime } from '@/app/hub/lib/useHubRealtime';
import type {
  HubChannelItem,
  HubChannelType,
  HubControlCenterProjectRow,
  HubMessageItem,
} from '@/types/client-hub';
import styles from './LiveChatMirrorTab.module.scss';

export interface LiveChatMirrorTabProps {
  projects: HubControlCenterProjectRow[];
  selectedWorkId: string;
  selectedChannelId: string | null;
  currentUserId: string;
  currentUserRole: string;
  renderedAtMs: number;
  lockedWorkId?: string;
  hideChannelRail?: boolean;
  controlledChannelId?: string | null;
  onSelectProject: (workId: string) => void;
  onSelectChannel: (channelId: string | null) => void;
}

function formatChannelTypeLabel(type: HubChannelType): string {
  switch (type) {
    case 'public_project':
      return 'Client & Team';
    case 'team_internal':
      return 'Internal Only';
    case 'direct_monitored':
      return 'Monitored DM';
    case 'super_admin_client_only':
      return 'Executive Financials';
  }
}

type ChannelTone = 'indigo' | 'amber' | 'sky' | 'violet';

function getChannelTone(type: HubChannelType): ChannelTone {
  switch (type) {
    case 'public_project':
      return 'indigo';
    case 'team_internal':
      return 'amber';
    case 'direct_monitored':
      return 'sky';
    case 'super_admin_client_only':
      return 'violet';
  }
}

export function LiveChatMirrorTab({
  projects,
  selectedWorkId,
  selectedChannelId,
  currentUserId,
  currentUserRole,
  renderedAtMs,
  lockedWorkId,
  hideChannelRail = false,
  controlledChannelId,
  onSelectProject,
  onSelectChannel,
}: LiveChatMirrorTabProps): React.ReactElement {
  const [channels, setChannels] = useState<HubChannelItem[]>([]);
  const [messages, setMessages] = useState<HubMessageItem[]>([]);
  const [threadParent, setThreadParent] = useState<HubMessageItem | null>(null);
  const [threadReplies, setThreadReplies] = useState<HubMessageItem[]>([]);
  const [mobileShowChat, setMobileShowChat] = useState(Boolean(selectedChannelId));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [channelDialog, setChannelDialog] = useState<'create' | 'members' | null>(null);
  const [channelName, setChannelName] = useState('');
  const [audience, setAudience] = useState<'project' | 'internal' | 'private'>('project');
  const [members, setMembers] = useState<Array<{ userId: string; fullName: string; memberRole: string; selected: boolean }>>([]);
  const [saving, setSaving] = useState(false);
  const [projectChannelManager, setProjectChannelManager] = useState(currentUserRole === 'admin');
  const channelDialogRef = useRef<HTMLElement | null>(null);
  const focusReturnRef = useRef<HTMLElement | null>(null);

  const isSuperAdmin = currentUserRole === 'admin';
  const targetWorkId = lockedWorkId ?? selectedWorkId;
  const activeProject =
    projects.find((p) => p.work_id === targetWorkId) ?? projects[0] ?? null;
  const effectiveWorkId = lockedWorkId ?? (activeProject?.work_id ?? '');

  useEffect(() => {
    let isCurrentProject = true;
    if (isSuperAdmin) {
      setProjectChannelManager(true);
      return () => { isCurrentProject = false; };
    }
    setProjectChannelManager(false);
    if (!effectiveWorkId || currentUserRole !== 'sales_manager') {
      return () => { isCurrentProject = false; };
    }
    void canManageHubChannelsAction({ workId: effectiveWorkId })
      .then((result) => {
        if (isCurrentProject) setProjectChannelManager(result.success && result.data.allowed);
      })
      .catch((error: unknown) => {
        console.error('[client-hub-chat] Could not verify project channel manager access', error);
        if (isCurrentProject) setProjectChannelManager(false);
      });
    return () => { isCurrentProject = false; };
  }, [currentUserRole, effectiveWorkId, isSuperAdmin]);

  const canManageChannels = projectChannelManager;

  const visibleChannels = isSuperAdmin
    ? channels
    : channels.filter((c) => c.channel_type !== 'super_admin_client_only');

  const effectiveControlledChannelId =
    controlledChannelId !== undefined ? controlledChannelId : selectedChannelId;

  const activeChannel =
    visibleChannels.find((c) => c.id === effectiveControlledChannelId) ??
    visibleChannels[0] ??
    null;
  const effectiveChannelId = activeChannel?.id ?? null;

  async function openChannelDialog(mode: 'create' | 'members', event?: React.MouseEvent<HTMLButtonElement>) {
    focusReturnRef.current = event?.currentTarget ?? document.activeElement as HTMLElement;
    setErrorMsg(null);
    setSaving(true);
    const result = await loadHubChannelMembersAction({ workId: effectiveWorkId, ...(mode === 'members' && effectiveChannelId ? { channelId: effectiveChannelId } : {}) });
    setSaving(false);
    if (result.success === false) {
      setErrorMsg(result.error);
      return;
    }
    setMembers(result.data.members.map((member) => ({
      ...member,
      selected: member.selected || (mode === 'create' && currentUserRole === 'sales_manager' && member.userId === currentUserId),
    })));
    setChannelName('');
    setAudience('project');
    setChannelDialog(mode);
  }

  async function saveChannel() {
    setSaving(true);
    setErrorMsg(null);
    const memberIds = channelDialog === 'create' && audience !== 'private'
      ? []
      : members.filter((member) => member.selected).map((member) => member.userId);
    const result = channelDialog === 'create'
      ? await createHubChannelAction({ workId: effectiveWorkId, name: channelName, description: '', audience, memberIds })
      : await setHubChannelMembersAction({ workId: effectiveWorkId, channelId: effectiveChannelId ?? '', memberIds });
    setSaving(false);
    if (!result.success) {
      setErrorMsg(result.error ?? 'Could not save channel settings.');
      return;
    }
    setChannelDialog(null);
    hydrateProjectSnapshot(effectiveWorkId, result.data.channelId);
  }

  useEffect(() => {
    if (!channelDialog) {
      focusReturnRef.current?.focus();
      return;
    }
    const dialog = channelDialogRef.current;
    const focusable = (): HTMLElement[] => dialog
      ? Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      : [];
    focusable()[0]?.focus();
    function handleDialogKeys(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !saving) {
        event.preventDefault();
        setChannelDialog(null);
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
        event.preventDefault();
        items[0].focus();
      }
    }
    document.addEventListener('keydown', handleDialogKeys);
    return () => document.removeEventListener('keydown', handleDialogKeys);
  }, [channelDialog, saving]);

  const hydrateProjectSnapshot = useCallback(
    (workId: string, preferredChannelId?: string | null) => {
      if (!workId) return;
      setErrorMsg(null);
      startTransition(async () => {
        const res = await loadProjectChatSnapshotAction(workId);
        if (!res.success || !res.data) {
          setErrorMsg(res.error ?? 'Failed to load project chat channels.');
          setChannels([]);
          setMessages([]);
          return;
        }

        const nextChannels = res.data.channels;
        setChannels(nextChannels);

        const targetChannel =
          nextChannels.find((c) => c.id === preferredChannelId) ??
          nextChannels.find((c) => c.id === res.data?.activeChannelId) ??
          nextChannels[0] ??
          null;

        if (!targetChannel) {
          setMessages([]);
          onSelectChannel(null);
          return;
        }

        if (targetChannel.id !== res.data.activeChannelId) {
          const feedRes = await loadHubChannelFeedAction({
            workId,
            channelId: targetChannel.id,
            limit: 50,
          });
          setMessages(feedRes.success && feedRes.data ? feedRes.data : []);
        } else {
          setMessages(res.data.messages);
        }

        if (targetChannel.id !== selectedChannelId) {
          onSelectChannel(targetChannel.id);
        }
        void markHubChannelReadAction({ workId, channelId: targetChannel.id });
      });
    },
    [onSelectChannel, selectedChannelId]
  );

  useEffect(() => {
    if (effectiveWorkId) {
      setThreadParent(null);
      setThreadReplies([]);
      hydrateProjectSnapshot(effectiveWorkId, effectiveControlledChannelId);
    }
    // Intentionally keyed on project change so channel switches do not re-fetch entire project snapshot
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveWorkId]);

  useEffect(() => {
    if (!effectiveWorkId || !controlledChannelId) return;
    const target = visibleChannels.find((c) => c.id === controlledChannelId);
    if (!target) return;
    let cancelled = false;

    setErrorMsg(null);
    setThreadParent(null);
    setThreadReplies([]);
    setMobileShowChat(true);

    startTransition(async () => {
      const [feedRes] = await Promise.all([
        loadHubChannelFeedAction({
          workId: effectiveWorkId,
          channelId: target.id,
          limit: 50,
        }),
        markHubChannelReadAction({
          workId: effectiveWorkId,
          channelId: target.id,
        }),
      ]);

      if (cancelled) return;
      if (!feedRes.success || !feedRes.data) {
        setErrorMsg(feedRes.error ?? 'Failed to load channel messages.');
        return;
      }

      setMessages(feedRes.data);
      setChannels((prev) =>
        prev.map((c) => (c.id === target.id ? { ...c, unread_count: 0 } : c))
      );
    });
    return () => { cancelled = true; };
    // Channel metadata can change without changing the selected feed; rerun when the list first loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlledChannelId, effectiveWorkId, channels.length]);

  const refreshActiveChannel = useCallback(() => {
    if (!effectiveWorkId || !effectiveChannelId) return;
    startTransition(async () => {
      const feedRes = await loadHubChannelFeedAction({
        workId: effectiveWorkId,
        channelId: effectiveChannelId,
        limit: 50,
      });
      if (feedRes.success && feedRes.data) {
        setMessages(feedRes.data);
      }
      if (threadParent) {
        const repliesRes = await loadHubThreadRepliesAction({
          workId: effectiveWorkId,
          channelId: effectiveChannelId,
          parentMessageId: threadParent.id,
        });
        if (repliesRes.success && repliesRes.data) {
          setThreadReplies(repliesRes.data);
        }
      }
    });
  }, [effectiveWorkId, effectiveChannelId, threadParent]);

  useHubRealtime({
    workId: effectiveWorkId,
    activeChannelId: effectiveChannelId,
    currentUserId,
    onChannelEvent: refreshActiveChannel,
    onProjectUpdated: () => hydrateProjectSnapshot(effectiveWorkId, effectiveChannelId),
    onAccessRevoked: () => hydrateProjectSnapshot(effectiveWorkId, effectiveChannelId),
    onChannelAccessRevoked: (channelId) => {
      setMessages((current) => current.filter((message) => message.channel_id !== channelId));
      setThreadParent(null);
      setThreadReplies([]);
      setChannels((current) => current.filter((channel) => channel.id !== channelId));
      if (effectiveChannelId === channelId) {
        onSelectChannel(null);
        setMobileShowChat(false);
        setErrorMsg('Your access to this channel changed. Choose another channel to continue.');
      }
      hydrateProjectSnapshot(effectiveWorkId, null);
    },
    onChannelReclassified: () => hydrateProjectSnapshot(effectiveWorkId, effectiveChannelId),
  });

  function handleSwitchChannel(channel: HubChannelItem): void {
    setErrorMsg(null);
    setThreadParent(null);
    setThreadReplies([]);
    onSelectChannel(channel.id);
    setMobileShowChat(true);

    // The controlled selection effect owns loading when the URL drives the channel.
    if (controlledChannelId !== undefined) return;

    startTransition(async () => {
      const [feedRes] = await Promise.all([
        loadHubChannelFeedAction({
          workId: effectiveWorkId,
          channelId: channel.id,
          limit: 50,
        }),
        markHubChannelReadAction({
          workId: effectiveWorkId,
          channelId: channel.id,
        }),
      ]);

      if (!feedRes.success || !feedRes.data) {
        setErrorMsg(feedRes.error ?? 'Failed to load channel messages.');
        return;
      }

      setMessages(feedRes.data);
      setChannels((prev) =>
        prev.map((c) => (c.id === channel.id ? { ...c, unread_count: 0 } : c))
      );
    });
  }

  function handleOpenThread(message: HubMessageItem): void {
    setThreadParent(message);
    startTransition(async () => {
      const res = await loadHubThreadRepliesAction({
        workId: effectiveWorkId,
        channelId: message.channel_id,
        parentMessageId: message.id,
      });
      if (res.success && res.data) {
        setThreadReplies(res.data);
      }
    });
  }

  if (projects.length === 0) {
    return (
      <div className={styles.emptyPane}>
        No active projects found. Create a Client Work record to inspect Live Chat channels.
      </div>
    );
  }

  return (
    <div
      className={`${styles.splitShell} ${lockedWorkId ? styles.splitShellLocked : ''} ${
        hideChannelRail ? styles.splitShellSinglePane : ''
      }`}
    >
      {!hideChannelRail && (
        <aside
          className={`${styles.leftPane} ${mobileShowChat ? styles.leftPaneHiddenMobile : ''}`}
          aria-label={lockedWorkId ? 'Project channel selector' : 'Project and channel selector'}
        >
          {lockedWorkId ? (
            <div className={styles.lockedRailHeader}>
              <span className={styles.lockedRailCode}>
                {activeProject?.project_code ?? 'Hub'}
              </span>
              <span className={styles.lockedRailTitle}>Project Channels</span>
            </div>
          ) : (
            <div className={styles.projectPickerBox}>
              <label htmlFor="mirror-project-select" className={styles.pickerLabel}>
                Project Workspace
              </label>
              <select
                id="mirror-project-select"
                className={styles.projectSelect}
                value={effectiveWorkId}
                onChange={(e) => {
                  onSelectProject(e.target.value);
                  onSelectChannel(null);
                  setMobileShowChat(false);
                }}
              >
                {projects.map((p) => (
                  <option key={p.work_id} value={p.work_id}>
                    {p.project_code} · {p.company || p.client_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={styles.channelList} aria-label="Project channels">
            {canManageChannels && <button type="button" className={styles.channelAction} disabled={saving} onClick={(event) => void openChannelDialog('create', event)}>Create channel <span aria-hidden="true">+</span></button>}
            {visibleChannels.length === 0 ? (
              <div className={styles.emptyPane}>
                {isPending ? 'Loading channels...' : 'No channels initialized for this project.'}
              </div>
            ) : (
              visibleChannels.map((ch) => {
                const tone = getChannelTone(ch.channel_type);
                const isActive = ch.id === effectiveChannelId;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    className={`${styles.channelBtn} ${
                      isActive ? styles.channelBtnActive : ''
                    }`}
                    aria-pressed={isActive}
                    onClick={() => handleSwitchChannel(ch)}
                  >
                    <span className={styles.channelRowLeft}>
                      <span
                        className={`${styles.channelIconBadge} ${styles[`tone_${tone}`]}`}
                        aria-hidden="true"
                      >
                        #
                      </span>
                      <span className={styles.channelMeta}>
                        <span className={styles.channelName}>{ch.slug}</span>
                        <span className={styles.channelTypeTag}>
                          {formatChannelTypeLabel(ch.channel_type)}
                        </span>
                      </span>
                    </span>
                    {ch.unread_count > 0 && (
                      <span className={styles.unreadBadge}>{ch.unread_count}</span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </aside>
      )}

      <section
        className={`${styles.rightPane} ${
          !hideChannelRail && !mobileShowChat ? styles.rightPaneHiddenMobile : ''
        }`}
        aria-label="Live channel feed"
      >
        {errorMsg && (
          <div role="alert" className={styles.errorBar}>
            {errorMsg}
          </div>
        )}

        {activeChannel && activeProject ? (
          <>
            <header className={styles.chatHeader}>
              <div className={styles.chatHeaderLeft}>
                {!hideChannelRail && (
                  <button
                    type="button"
                    className={styles.mobileBackBtn}
                    onClick={() => setMobileShowChat(false)}
                  >
                    Back to Projects &amp; Channels
                  </button>
                )}
                <div>
                  <h2 className={styles.activeChannelTitle}>#{activeChannel.slug}</h2>
              <span className={styles.channelTypeTag}>
                {activeProject.project_code} · {activeChannel.is_private ? 'Private · selected members' : formatChannelTypeLabel(activeChannel.channel_type)}
                  </span>
                </div>
              </div>

              <Link
                href={`/hub/${activeProject.project_code}`}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.portalLink}
              >
                Open Full Portal ↗
              </Link>
              {canManageChannels && activeChannel.is_private && <button type="button" className={styles.channelAction} disabled={saving} onClick={(event) => void openChannelDialog('members', event)}>Manage members</button>}
            </header>

            <div className={styles.feedBody}>
              <div className={styles.feedMain}>
                <HubMessageFeed
                  workId={effectiveWorkId}
                  channel={activeChannel}
                  messages={messages}
                  currentUserId={currentUserId}
                  currentUserRole={currentUserRole}
                  isProjectManager
                  renderedAtMs={renderedAtMs}
                  onOpenThread={handleOpenThread}
                  onMessagesLoadedOlder={(older) =>
                    setMessages((prev) => [...older, ...prev])
                  }
                  onRefreshChannel={refreshActiveChannel}
                />
              </div>

              {threadParent && (
                <HubRightDrawer
                  workId={effectiveWorkId}
                  parentMessage={threadParent}
                  replies={threadReplies}
                  currentUserId={currentUserId}
                  currentUserRole={currentUserRole}
                  renderedAtMs={renderedAtMs}
                  onClose={() => {
                    setThreadParent(null);
                    setThreadReplies([]);
                  }}
                  onReplySent={refreshActiveChannel}
                />
              )}
            </div>
          </>
        ) : (
          <div className={styles.emptyPane}>
            <div className={styles.emptyMessage}>
              <strong>{isPending ? 'Loading conversations…' : visibleChannels.length === 0 ? 'No channels yet' : 'Choose a conversation'}</strong>
              <span>{visibleChannels.length === 0 ? 'Create a channel for this project, then choose who can join.' : 'Select a channel from the project list to read and reply.'}</span>
              {visibleChannels.length === 0 && canManageChannels && <button type="button" className={styles.channelAction} disabled={saving} onClick={(event) => void openChannelDialog('create', event)}>Create the first channel</button>}
            </div>
          </div>
        )}
      </section>
      {channelDialog && <div className={styles.dialogBackdrop}>
        <form className={styles.channelDialog} onSubmit={(event) => { event.preventDefault(); void saveChannel(); }}>
          <section ref={channelDialogRef} role="dialog" aria-modal="true" aria-labelledby="channel-dialog-title" aria-describedby="channel-dialog-description" className={styles.dialogContent}>
            <h2 id="channel-dialog-title">{channelDialog === 'create' ? 'Create a project channel' : `Manage #${activeChannel?.slug ?? ''}`}</h2>
            <p id="channel-dialog-description">Channel access is enforced on every read and write. Existing message history follows the membership you set here.</p>
            {channelDialog === 'create' && <>
              <label htmlFor="new-channel-name">Channel name<input id="new-channel-name" value={channelName} onChange={(event) => setChannelName(event.target.value)} minLength={3} maxLength={80} required autoComplete="off" /></label>
              <label htmlFor="new-channel-audience">Who can access this channel?<select id="new-channel-audience" value={audience} onChange={(event) => {
                const nextAudience = event.target.value as typeof audience;
                setAudience(nextAudience);
                if (nextAudience === 'private' && currentUserRole === 'sales_manager') {
                  setMembers((previous) => previous.map((member) => member.userId === currentUserId ? { ...member, selected: true } : member));
                }
              }}><option value="project">Project members</option><option value="internal">Internal team</option><option value="private">Selected people</option></select></label>
            </>}
          {(channelDialog === 'members' || audience === 'private') && <fieldset><legend>People with access</legend>{members.length === 0 ? <p>No active project members are available to grant.</p> : members.map((member) => <label key={member.userId}><input type="checkbox" checked={member.selected} disabled={channelDialog === 'create' && member.userId === currentUserId && currentUserRole === 'sales_manager'} onChange={(event) => setMembers((previous) => previous.map((item) => item.userId === member.userId ? { ...item, selected: event.target.checked } : item))} /> <span>{member.fullName}</span><small>{member.memberRole}{member.userId === currentUserId && currentUserRole === 'sales_manager' ? ' · channel manager' : ''}</small></label>)}</fieldset>}
            {channelDialog === 'create' && audience === 'private' && !members.some((member) => member.selected) && <p className={styles.fieldHint}>Select at least one person to give this private channel access.</p>}
            {errorMsg && <p role="alert" className={styles.dialogError}>{errorMsg}</p>}
            <div className={styles.dialogActions}><button type="button" disabled={saving} onClick={() => setChannelDialog(null)}>Cancel</button><button type="submit" disabled={saving || (channelDialog === 'create' && (!channelName.trim() || (audience === 'private' && !members.some((member) => member.selected))))}>{saving ? 'Saving…' : channelDialog === 'create' ? 'Create channel' : 'Save access'}</button></div>
          </section>
        </form>
      </div>}
    </div>
  );
}
