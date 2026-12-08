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
  useTransition,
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
  markHubChannelReadAction,
} from "@/app/actions/client-hub-control-center";
import {
  loadHubChannelFeedAction,
  loadHubThreadRepliesAction,
} from "@/app/actions/client-hub-messaging";
import { HubMessageFeed } from "@/app/hub/[projectCode]/components/HubMessageFeed";
import { HubRightDrawer } from "@/app/hub/[projectCode]/components/HubRightDrawer";
import { useHubRealtime } from "@/app/hub/lib/useHubRealtime";
import type {
  HubChannelItem,
  HubChannelType,
  HubControlCenterProjectRow,
  HubMessageItem,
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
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
    errorMsg?.includes("20261208000001_hub_private_channel_management.sql") ?? false;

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
    visibleChannels[0] ??
    null;
  const effectiveChannelId = activeChannel?.id ?? null;

  async function openChannelDialog(
    mode: "create" | "members",
    event?: React.MouseEvent<HTMLButtonElement>,
  ) {
    focusReturnRef.current =
      event?.currentTarget ?? (document.activeElement as HTMLElement);
    setErrorMsg(null);
    setSaving(true);
    try {
      const result = await loadHubChannelMembersAction({
        workId: effectiveWorkId,
        ...(mode === "members" && effectiveChannelId
          ? { channelId: effectiveChannelId }
          : {}),
      });
      if (result.success === false) {
        setErrorMsg(result.error);
        return;
      }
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
      setErrorMsg("Unable to load project members. Retry the request.");
    } finally {
      setSaving(false);
    }
  }

  async function saveChannel() {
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
              memberIds,
            });
      if (!result.success) {
        setErrorMsg(result.error ?? "Could not save channel settings.");
        return;
      }
      setChannelDialog(null);
      hydrateProjectSnapshot(effectiveWorkId, result.data.channelId);
    } catch (error: unknown) {
      console.error("[client-hub-chat] Channel update request failed", {
        workId: effectiveWorkId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      setErrorMsg("Unable to save channel settings. Retry the request.");
    } finally {
      setSaving(false);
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

  const hydrateProjectSnapshot = useCallback(
    (workId: string, preferredChannelId?: string | null) => {
      if (!workId) return;
      setErrorMsg(null);
      startTransition(async () => {
        const res = await loadProjectChatSnapshotAction(workId);
        if (!res.success || !res.data) {
          setErrorMsg(res.error ?? "Failed to load project chat channels.");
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
    [onSelectChannel, selectedChannelId],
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
        setErrorMsg(feedRes.error ?? "Failed to load channel messages.");
        return;
      }

      setMessages(feedRes.data);
      setChannels((prev) =>
        prev.map((c) => (c.id === target.id ? { ...c, unread_count: 0 } : c)),
      );
    });
    return () => {
      cancelled = true;
    };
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
    onProjectUpdated: () =>
      hydrateProjectSnapshot(effectiveWorkId, effectiveChannelId),
    onAccessRevoked: () =>
      hydrateProjectSnapshot(effectiveWorkId, effectiveChannelId),
    onChannelAccessRevoked: (channelId) => {
      setMessages((current) =>
        current.filter((message) => message.channel_id !== channelId),
      );
      setThreadParent(null);
      setThreadReplies([]);
      setChannels((current) =>
        current.filter((channel) => channel.id !== channelId),
      );
      if (effectiveChannelId === channelId) {
        onSelectChannel(null);
        setErrorMsg(
          "Your access to this channel changed. Choose another channel to continue.",
        );
      }
      hydrateProjectSnapshot(effectiveWorkId, null);
    },
    onChannelReclassified: () =>
      hydrateProjectSnapshot(effectiveWorkId, effectiveChannelId),
  });

  function handleSwitchChannel(channel: HubChannelItem): void {
    setErrorMsg(null);
    setThreadParent(null);
    setThreadReplies([]);
    onSelectChannel(channel.id);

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
        setErrorMsg(feedRes.error ?? "Failed to load channel messages.");
        return;
      }

      setMessages(feedRes.data);
      setChannels((prev) =>
        prev.map((c) => (c.id === channel.id ? { ...c, unread_count: 0 } : c)),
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
                  onSelectChannel(null);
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
              disabled={saving || isPending || migrationPending}
              onClick={(event) => void openChannelDialog("create", event)}
            >
              <span aria-hidden="true">+</span> Create channel
            </button>
          )}
        </div>
      </header>

      {errorMsg && (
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
            <p>{errorMsg}</p>
          </div>
          <button
            type="button"
            className={styles.retryButton}
            disabled={isPending}
            onClick={() =>
              hydrateProjectSnapshot(effectiveWorkId, effectiveChannelId)
            }
          >
            {isPending ? "Checking…" : "Retry"}
          </button>
        </div>
      )}

      {!hideChannelRail && (
        <section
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
                    onClick={() => handleSwitchChannel(channel)}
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
            <div className={styles.emptyDirectory}>
              <div className={styles.emptyDirectoryIndex} aria-hidden="true">
                —
              </div>
              <div>
                <h4>
                  {isPending
                    ? "Loading project channels"
                    : migrationPending
                      ? "Channels unavailable until the database update is applied"
                      : "No channels in this project yet"}
                </h4>
                <p>
                  {isPending
                    ? "The project conversation list is being refreshed."
                    : migrationPending
                      ? "The code is ready, but this Supabase project is missing the latest Client Hub schema. Apply the migration, then retry this view."
                      : canManageChannels
                        ? "Create a channel for project-wide updates, internal coordination, or selected members."
                        : "A project manager can create channels for client updates and internal coordination."}
                </p>
              </div>
            </div>
          )}
        </section>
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
                  disabled={saving || isPending || migrationPending}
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
                  setMessages((previous) => [...older, ...previous])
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
        </section>
      ) : !migrationPending && visibleChannels.length > 0 ? (
        <div className={styles.emptyConversation}>
          <strong>No conversation selected</strong>
          <p>Select a channel above to review its messages and reply.</p>
        </div>
      ) : null}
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
                    saving ||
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
