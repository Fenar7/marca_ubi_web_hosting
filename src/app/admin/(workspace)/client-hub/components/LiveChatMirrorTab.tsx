"use client";

/**
 * @file LiveChatMirrorTab.tsx
 * @description Tab 2 of `/admin/client-hub`: project conversation desk reusing
 *              `useHubRealtime`, `HubMessageFeed`, `HubRightDrawer`, and `GoogleDrivePreviewModal`
 *              with `Intervene as Manager` support and `markHubChannelReadAction` cursor sync.
 * @module admin/client-hub/components/LiveChatMirrorTab
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useLayoutEffect,
} from "react";
import Link from "next/link";
import {
  canManageHubChannelsAction,
  createHubChannelAction,
  loadHubChannelMembersAction,
  setHubChannelMembersAction,
} from "@/app/actions/client-hub-channels";
import {
  loadProjectChatSnapshotAction,
} from "@/app/actions/client-hub-control-center";
import { MirrorConversation } from "./MirrorConversation";
import { chatRequestQueue } from "./chat-requests";
import { useHubRealtime } from "@/app/hub/lib/useHubRealtime";
import type {
  HubChannelItem,
  HubChannelType,
  HubControlCenterProjectRow,
} from "@/types/client-hub";
import styles from "./LiveChatMirrorTab.module.scss";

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
    case "public_project":
      return "Client & Team";
    case "team_internal":
      return "Internal Only";
    case "direct_monitored":
      return "Monitored DM";
    case "super_admin_client_only":
      return "Executive Financials";
  }
}

/** Project and actor changes retire all pending requests and private dialog state together. */
export function LiveChatMirrorTab(props: LiveChatMirrorTabProps): React.ReactElement {
  const requested = props.lockedWorkId ?? props.selectedWorkId;
  const project = props.projects.find((item) => item.work_id === requested) ?? props.projects[0];
  return <ProjectChatDesk key={`${props.lockedWorkId ?? project?.work_id}:${props.currentUserId}:${props.currentUserRole}`} {...props} />;
}

function ProjectChatDesk({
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
  const [directoryState, setDirectoryState] = useState<"loading" | "error" | "ready">("loading");
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [feedRevision, setFeedRevision] = useState(0);
  const [offlineTopics, setOfflineTopics] = useState<string[]>([]);
  const [memberRevision, setMemberRevision] = useState<number | null>(null);
  const directoryRequests = useRef(chatRequestQueue());
  const dialogRequests = useRef(chatRequestQueue());
  const selectAfterLoad = useRef<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const isPending = directoryState === "loading";
  const [channelDialog, setChannelDialog] = useState<
    "create" | "members" | null
  >(null);
  const [channelName, setChannelName] = useState("");
  const [audience, setAudience] = useState<"project" | "internal" | "private">(
    "project",
  );
  const [members, setMembers] = useState<
    Array<{
      userId: string;
      fullName: string;
      memberRole: string;
      selected: boolean;
    }>
  >([]);
  const [saving, setSaving] = useState(false);
  const [projectChannelManager, setProjectChannelManager] = useState(
    currentUserRole === "admin",
  );
  const channelDialogRef = useRef<HTMLElement | null>(null);
  const focusReturnRef = useRef<HTMLElement | null>(null);

  const isSuperAdmin = currentUserRole === "admin";
  const targetWorkId = lockedWorkId ?? selectedWorkId;
  const activeProject =
    projects.find((p) => p.work_id === targetWorkId) ?? projects[0] ?? null;
  const effectiveWorkId = lockedWorkId ?? activeProject?.work_id ?? "";
  const migrationPending =
    directoryError?.includes("20261208000001_hub_private_channel_management.sql") === true ||
    directoryError?.includes("20261209000001_hub_channel_integrity.sql") === true;

  useEffect(() => {
    let isCurrentProject = true;
    if (isSuperAdmin) {
      setProjectChannelManager(true);
      return () => {
        isCurrentProject = false;
      };
    }
    setProjectChannelManager(false);
    if (!effectiveWorkId || currentUserRole !== "sales_manager") {
      return () => {
        isCurrentProject = false;
      };
    }
    void canManageHubChannelsAction({ workId: effectiveWorkId })
      .then((result) => {
        if (isCurrentProject)
          setProjectChannelManager(result.success && result.data.allowed);
      })
      .catch((error: unknown) => {
        console.error(
          "[client-hub-chat] Could not verify project channel manager access",
          error,
        );
        if (isCurrentProject) setProjectChannelManager(false);
      });
    return () => {
      isCurrentProject = false;
    };
  }, [currentUserRole, effectiveWorkId, isSuperAdmin]);

  const canManageChannels = projectChannelManager;

  const visibleChannels = isSuperAdmin
    ? channels
    : channels.filter((c) => c.channel_type !== "super_admin_client_only");

  const effectiveControlledChannelId =
    controlledChannelId !== undefined ? controlledChannelId : selectedChannelId;

  const activeChannel =
    visibleChannels.find((c) => c.id === effectiveControlledChannelId) ??
    visibleChannels.find((channel) => channel.slug === "general") ?? visibleChannels[0] ??
    null;
  const effectiveChannelId = activeChannel?.id ?? null;
  const updatesPaused = offlineTopics.includes(`hub:project:${effectiveWorkId}`)
    || (effectiveChannelId !== null && offlineTopics.includes(`hub:channel:${effectiveChannelId}`));

  /** Editing one directory revision prevents overwriting membership changes made in another session. */
  async function openChannelDialog(
    mode: "create" | "members",
    event?: React.MouseEvent<HTMLButtonElement>,
  ) {
    const current = dialogRequests.current.begin();
    if (event) focusReturnRef.current = event.currentTarget;
    setMemberRevision(null);
    setErrorMsg(null);
    setSaving(true);
    try {
      const result = await loadHubChannelMembersAction({
        workId: effectiveWorkId,
        ...(mode === "members" && effectiveChannelId
          ? { channelId: effectiveChannelId }
          : {}),
      });
      if (!current()) return;
      if (result.success === false) {
        setErrorMsg(result.error);
        return;
      }
      setMemberRevision(result.data.revision);
      setMembers(
        result.data.members.map((member) => ({
          ...member,
          selected:
            member.selected ||
            (mode === "create" &&
              currentUserRole === "sales_manager" &&
              member.userId === currentUserId),
        })),
      );
      setChannelName("");
      setAudience("project");
      setChannelDialog(mode);
    } catch (error: unknown) {
      console.error("[client-hub-chat] Member directory request failed", {
        workId: effectiveWorkId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      if (current()) setErrorMsg("Unable to load project members. Retry the request.");
    } finally {
      if (current()) setSaving(false);
    }
  }

  async function saveChannel() {
    if (!channelDialog || saving || (channelDialog === "members" && memberRevision === null)) return;
    const current = dialogRequests.current.begin();
    setSaving(true);
    setErrorMsg(null);
    const memberIds =
      channelDialog === "create" && audience !== "private"
        ? []
        : members
            .filter((member) => member.selected)
            .map((member) => member.userId);
    try {
      const result =
        channelDialog === "create"
          ? await createHubChannelAction({
              workId: effectiveWorkId,
              name: channelName,
              description: "",
              audience,
              memberIds,
            })
          : await setHubChannelMembersAction({
              workId: effectiveWorkId,
              channelId: effectiveChannelId ?? "",
              expectedRevision: memberRevision!,
              memberIds,
            });
      if (!current()) return;
      if (!result.success) {
        if (result.code === "CONFLICT") setMemberRevision(null);
        setErrorMsg(result.error ?? "Could not save channel settings.");
        return;
      }
      setChannelDialog(null);
      void reloadDirectory(channelDialog === "create" ? result.data.channelId : undefined);
    } catch (error: unknown) {
      console.error("[client-hub-chat] Channel update request failed", {
        workId: effectiveWorkId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      if (current()) setErrorMsg("Unable to save channel settings. Retry the request.");
    } finally {
      if (current()) setSaving(false);
    }
  }

  useEffect(() => {
    if (!channelDialog) {
      focusReturnRef.current?.focus();
      return;
    }
    const dialog = channelDialogRef.current;
    const focusable = (): HTMLElement[] =>
      dialog
        ? Array.from(
            dialog.querySelectorAll<HTMLElement>(
              'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          )
        : [];
    focusable()[0]?.focus();
    function handleDialogKeys(event: KeyboardEvent): void {
      if (event.key === "Escape" && !saving) {
        event.preventDefault();
        setChannelDialog(null);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (
        !event.shiftKey &&
        document.activeElement === items[items.length - 1]
      ) {
        event.preventDefault();
        items[0].focus();
      }
    }
    document.addEventListener("keydown", handleDialogKeys);
    return () => document.removeEventListener("keydown", handleDialogKeys);
  }, [channelDialog, saving]);

  /** Directory reads never initiate a feed request or advance a channel read cursor. */
  const reloadDirectory = useCallback(async (newChannelId?: string) => {
    if (!effectiveWorkId) return;
    const current = directoryRequests.current.begin();
    setDirectoryError(null);
    try {
      const result = await loadProjectChatSnapshotAction(effectiveWorkId);
      if (!current()) return;
      if (!result.success || !result.data) {
        setChannels([]);
        setDirectoryState("error");
        setDirectoryError(result.error || "Project channels could not be loaded.");
        return;
      }
      if (newChannelId) selectAfterLoad.current = newChannelId;
      setChannels(result.data.channels);
      setDirectoryState("ready");
    } catch (error) {
      if (!current()) return;
      setChannels([]);
      setDirectoryState("error");
      console.error("[client-hub-chat] Directory request failed", error instanceof Error ? error.name : "UnknownError");
      setDirectoryError("Project channels could not be loaded. Retry the request.");
    }
  }, [effectiveWorkId]);

  useEffect(() => {
    const requests = directoryRequests.current;
    void reloadDirectory();
    return () => requests.invalidate();
  }, [reloadDirectory]);

  useLayoutEffect(() => {
    const requests = dialogRequests.current;
    setChannelDialog(null);
    setErrorMsg(null);
    setSaving(false);
    return () => requests.invalidate();
  }, [effectiveChannelId]);

  useEffect(() => {
    if (directoryState !== "ready") return;
    const preferred = selectAfterLoad.current;
    const target = channels.some((channel) => channel.id === preferred) ? preferred : effectiveChannelId;
    selectAfterLoad.current = null;
    // When no channel is specified the default is derived, preserving a single history entry per project switch.
    if ((preferred || effectiveControlledChannelId) && target !== effectiveControlledChannelId) onSelectChannel(target);
  }, [channels, directoryState, effectiveChannelId, effectiveControlledChannelId, onSelectChannel]);

  const clearUnread = useCallback((channelId: string) => {
    setChannels((current) => current.map((channel) => channel.id === channelId && channel.unread_count
      ? { ...channel, unread_count: 0 } : channel));
  }, []);

  /** Hide rendered conversations before rechecking a revoked or reclassified permission. */
  function invalidateDirectory() {
    dialogRequests.current.invalidate();
    selectAfterLoad.current = null;
    setChannelDialog(null);
    setSaving(false);
    setErrorMsg(null);
    setDirectoryState("loading");
    setChannels([]);
    void reloadDirectory();
  }

  useHubRealtime({
    workId: effectiveWorkId,
    activeChannelId: effectiveChannelId,
    currentUserId,
    onChannelEvent: () => setFeedRevision((revision) => revision + 1),
    onProjectUpdated: reloadDirectory,
    onAccessRevoked: invalidateDirectory,
    onChannelAccessRevoked: invalidateDirectory,
    onChannelReclassified: invalidateDirectory,
    onConnectionChange: (topic, connected) => {
      setOfflineTopics((previous) => {
        if (connected) return previous.filter((item) => item !== topic);
        return previous.includes(topic) ? previous : [...previous, topic];
      });
      // A successful join also covers the gap between the initial HTTP read and subscription.
      if (connected && topic === `hub:project:${effectiveWorkId}`) void reloadDirectory();
      if (connected && topic === `hub:channel:${effectiveChannelId}`) setFeedRevision((revision) => revision + 1);
    },
  });

  if (projects.length === 0) {
    return (
      <div className={styles.workspace}>
        <div className={styles.noProjects}>
          <span className={styles.eyebrow}>CLIENT CONVERSATIONS</span>
          <h2>No project workspaces yet</h2>
          <p>
            Project channels appear here after a Client Work record is
            available.
          </p>
          <Link href="/admin/works">Open Client Works</Link>
        </div>
      </div>
    );
  }

  return (
    <div
      className={styles.workspace}
      data-locked-project={Boolean(lockedWorkId)}
    >
      <header className={styles.deskHeader}>
        <div className={styles.deskTitleBlock}>
          <span className={styles.eyebrow}>CLIENT CONVERSATIONS</span>
          <div className={styles.titleLine}>
            <h2>Conversation desk</h2>
            {activeProject && (
              <span className={styles.projectCode}>
                {activeProject.project_code}
              </span>
            )}
          </div>
          <p className={styles.projectContext}>
            {activeProject
              ? activeProject.company || activeProject.client_name
              : "Select a project"}
          </p>
        </div>
        <div className={styles.deskControls}>
          {!lockedWorkId && (
            <label
              htmlFor="mirror-project-select"
              className={styles.projectControl}
            >
              <span>Project</span>
              <select
                id="mirror-project-select"
                className={styles.projectSelect}
                value={effectiveWorkId}
                onChange={(event) => {
                  onSelectProject(event.target.value);
                }}
              >
                {projects.map((project) => (
                  <option key={project.work_id} value={project.work_id}>
                    {project.project_code} ·{" "}
                    {project.company || project.client_name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {canManageChannels && (
            <button
              type="button"
              className={styles.createButton}
              disabled={saving || directoryState !== "ready"}
              onClick={(event) => void openChannelDialog("create", event)}
            >
              <span aria-hidden="true">+</span> Create channel
            </button>
          )}
        </div>
      </header>

      {updatesPaused && (
        <div role="status" className={styles.requestState}>
          Live updates are paused.
          <button type="button" onClick={() => { void reloadDirectory(); setFeedRevision((revision) => revision + 1); }}>Refresh messages</button>
        </div>
      )}
      {(directoryError || (errorMsg && !channelDialog)) && (
        <div
          role="alert"
          className={`${styles.errorNotice} ${migrationPending ? styles.migrationNotice : ""}`}
        >
          <div>
            <strong>
              {migrationPending
                ? "Database update required"
                : "Conversation data could not load"}
            </strong>
            <p>{directoryError || errorMsg}</p>
          </div>
          <button
            type="button"
            className={styles.retryButton}
            disabled={isPending}
            onClick={() => {
              setErrorMsg(null);
              setDirectoryState("loading");
              void reloadDirectory();
            }}
          >
            {isPending ? "Checking…" : "Retry"}
          </button>
        </div>
      )}

      <div className={`${styles.chatWorkspace} ${hideChannelRail ? styles.chatWorkspaceSolo : ""}`}>
      {!hideChannelRail && (
        <aside
          className={styles.directory}
          aria-labelledby="project-channels-heading"
        >
          <div className={styles.directoryHeading}>
            <div>
              <span className={styles.directoryEyebrow}>PROJECT CHANNELS</span>
              <h3 id="project-channels-heading">
                Channel directory <span>{visibleChannels.length}</span>
              </h3>
            </div>
            <p>Choose a conversation to review messages and manage access.</p>
          </div>
          {visibleChannels.length > 0 ? (
            <nav
              className={styles.channelDirectory}
              aria-label="Channels in this project"
            >
              {visibleChannels.map((channel) => {
                const isActive = channel.id === effectiveChannelId;
                return (
                  <button
                    key={channel.id}
                    type="button"
                    className={`${styles.channelEntry} ${isActive ? styles.channelEntryActive : ""}`}
                    aria-pressed={isActive}
                    onClick={() => onSelectChannel(channel.id)}
                  >
                    <span className={styles.channelEntryTop}>
                      <span className={styles.channelHash} aria-hidden="true">
                        #
                      </span>
                      <span className={styles.channelSlug}>{channel.slug}</span>
                      {channel.unread_count > 0 && (
                        <span className={styles.unreadCount}>
                          {channel.unread_count} unread
                        </span>
                      )}
                    </span>
                    <span className={styles.channelAudience}>
                      {channel.is_private
                        ? "Private · selected members"
                        : formatChannelTypeLabel(channel.channel_type)}
                    </span>
                  </button>
                );
              })}
            </nav>
          ) : (
            <div className={styles.directoryState} role={directoryState === "error" ? "alert" : "status"}>
              <div className={styles.emptyDirectoryIndex} aria-hidden="true">
                —
              </div>
              <div>
                <h4>
                  {isPending
                    ? "Loading project channels"
                    : directoryState === "error" ? "Channel list unavailable" : "No channels in this project yet"}
                </h4>
                <p>
                  {isPending
                    ? "The project conversation list is being refreshed."
                    : directoryState === "error"
                      ? "The authorized channel list could not be refreshed. Retry before creating or changing access."
                      : canManageChannels
                        ? "Create a channel for project-wide updates, internal coordination, or selected members."
                        : "A project manager can create channels for client updates and internal coordination."}
                </p>
                {directoryState === "error" && (
                  <button type="button" className={styles.directoryRetry} onClick={() => { setDirectoryState("loading"); void reloadDirectory(); }}>
                    Retry channel list
                  </button>
                )}
                {directoryState === "ready" && visibleChannels.length === 0 && canManageChannels && (
                  <button type="button" className={styles.directoryCreate} onClick={(event) => void openChannelDialog("create", event)}>
                    Create the first channel
                  </button>
                )}
              </div>
            </div>
          )}
        </aside>
      )}

      {activeChannel && activeProject ? (
        <section
          className={styles.conversation}
          aria-label={`Conversation in ${activeChannel.slug}`}
        >
          <header className={styles.conversationHeader}>
            <div className={styles.conversationIdentity}>
              <span className={styles.activeHash} aria-hidden="true">
                #
              </span>
              <div>
                <h3>{activeChannel.slug}</h3>
                <p>
                  {activeChannel.is_private
                    ? "Private channel · selected members"
                    : formatChannelTypeLabel(activeChannel.channel_type)}
                </p>
              </div>
            </div>
            <div className={styles.conversationActions}>
              {canManageChannels && activeChannel.is_private && (
                <button
                  type="button"
                  className={styles.manageButton}
                  disabled={saving || directoryState !== "ready"}
                  onClick={(event) => void openChannelDialog("members", event)}
                >
                  Manage access
                </button>
              )}
              <Link
                href={`/hub/${activeProject.project_code}`}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.portalLink}
              >
                Client portal <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </header>
          <MirrorConversation key={activeChannel.id} channel={activeChannel} revision={feedRevision}
            currentUserId={currentUserId} currentUserRole={currentUserRole} renderedAtMs={renderedAtMs}
            isProjectManager={canManageChannels} onRead={clearUnread} />
        </section>
      ) : (
        <section className={`${styles.conversation} ${styles.conversationState}`} aria-labelledby="conversation-state-title">
          {directoryState === "loading" ? (
            <div><span className={styles.stateIndex}>01</span><h3 id="conversation-state-title">Loading conversations</h3><p>Checking this project’s channel access before showing messages.</p></div>
          ) : directoryState === "error" ? (
            <div><span className={styles.stateIndex}>!</span><h3 id="conversation-state-title">Conversation data is unavailable</h3><p>Messages remain hidden until the channel list can be confirmed.</p><button type="button" className={styles.stateAction} onClick={() => { setDirectoryState("loading"); void reloadDirectory(); setFeedRevision((revision) => revision + 1); }}>Retry access check</button></div>
          ) : visibleChannels.length === 0 ? (
            <div><span className={styles.stateIndex}>—</span><h3 id="conversation-state-title">No channels in this project</h3><p>{canManageChannels ? "Create a channel to coordinate with the client or your internal team." : "A project manager can create channels for this workspace."}</p>{canManageChannels && <button type="button" className={styles.stateAction} onClick={(event) => void openChannelDialog("create", event)}>Create channel</button>}</div>
          ) : (
            <div><span className={styles.stateIndex}>↖</span><h3 id="conversation-state-title">Choose a conversation</h3><p>Select a channel from the project directory to review messages, reply, or manage private access.</p></div>
          )}
        </section>
      )}
      </div>
      {channelDialog && (
        <div className={styles.dialogBackdrop}>
          <form
            className={styles.channelDialog}
            onSubmit={(event) => {
              event.preventDefault();
              void saveChannel();
            }}
          >
            <section
              ref={channelDialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="channel-dialog-title"
              aria-describedby="channel-dialog-description"
              className={styles.dialogContent}
            >
              <h2 id="channel-dialog-title">
                {channelDialog === "create"
                  ? "Create a project channel"
                  : `Manage #${activeChannel?.slug ?? ""}`}
              </h2>
              <p id="channel-dialog-description">
                Channel access is enforced on every read and write. Existing
                message history follows the membership you set here.
              </p>
              {channelDialog === "create" && (
                <>
                  <label htmlFor="new-channel-name">
                    Channel name
                    <input
                      id="new-channel-name"
                      value={channelName}
                      onChange={(event) => setChannelName(event.target.value)}
                      minLength={3}
                      maxLength={80}
                      required
                      autoComplete="off"
                    />
                  </label>
                  <label htmlFor="new-channel-audience">
                    Who can access this channel?
                    <select
                      id="new-channel-audience"
                      value={audience}
                      onChange={(event) => {
                        const nextAudience = event.target
                          .value as typeof audience;
                        setAudience(nextAudience);
                        if (
                          nextAudience === "private" &&
                          currentUserRole === "sales_manager"
                        ) {
                          setMembers((previous) =>
                            previous.map((member) =>
                              member.userId === currentUserId
                                ? { ...member, selected: true }
                                : member,
                            ),
                          );
                        }
                      }}
                    >
                      <option value="project">Project members</option>
                      <option value="internal">Internal team</option>
                      <option value="private">Selected people</option>
                    </select>
                  </label>
                </>
              )}
              {(channelDialog === "members" || audience === "private") && (
                <fieldset>
                  <legend>People with access</legend>
                  {members.length === 0 ? (
                    <p>No active project members are available to grant.</p>
                  ) : (
                    members.map((member) => (
                      <label key={member.userId}>
                        <input
                          type="checkbox"
                          checked={member.selected}
                          disabled={
                            channelDialog === "create" &&
                            member.userId === currentUserId &&
                            currentUserRole === "sales_manager"
                          }
                          onChange={(event) =>
                            setMembers((previous) =>
                              previous.map((item) =>
                                item.userId === member.userId
                                  ? { ...item, selected: event.target.checked }
                                  : item,
                              ),
                            )
                          }
                        />{" "}
                        <span>{member.fullName}</span>
                        <small>
                          {member.memberRole}
                          {member.userId === currentUserId &&
                          currentUserRole === "sales_manager"
                            ? " · channel manager"
                            : ""}
                        </small>
                      </label>
                    ))
                  )}
                </fieldset>
              )}
              {channelDialog === "create" &&
                audience === "private" &&
                !members.some((member) => member.selected) && (
                  <p className={styles.fieldHint}>
                    Select at least one person to give this private channel
                    access.
                  </p>
                )}
              {errorMsg && (
                <p role="alert" className={styles.dialogError}>
                  {errorMsg}
                </p>
              )}
              {channelDialog === "members" && memberRevision === null && (
                <button type="button" disabled={saving} className={styles.retryButton} onClick={() => void openChannelDialog("members")}>Reload current access</button>
              )}
              <div className={styles.dialogActions}>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setChannelDialog(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    saving || (channelDialog === "members" && memberRevision === null) ||
                    (channelDialog === "create" &&
                      (!channelName.trim() ||
                        (audience === "private" &&
                          !members.some((member) => member.selected))))
                  }
                >
                  {saving
                    ? "Saving…"
                    : channelDialog === "create"
                      ? "Create channel"
                      : "Save access"}
                </button>
              </div>
            </section>
          </form>
        </div>
      )}
    </div>
  );
}
