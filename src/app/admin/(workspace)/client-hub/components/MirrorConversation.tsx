"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadHubChannelFeedAction, loadHubThreadRepliesAction } from "@/app/actions/client-hub-messaging";
import { markHubChannelReadAction } from "@/app/actions/client-hub-control-center";
import { HubMessageFeed } from "@/app/hub/[projectCode]/components/HubMessageFeed";
import { HubRightDrawer } from "@/app/hub/[projectCode]/components/HubRightDrawer";
import type { HubChannelItem, HubActionResult, HubMessageItem } from "@/types/client-hub";
import { chatRequestQueue, prependChatPage, refreshChatPage } from "./chat-requests";
import styles from "./LiveChatMirrorTab.module.scss";

type Actor = { currentUserId: string; currentUserRole: string; renderedAtMs: number };
type Messages = { status: "ready"; rows: HubMessageItem[] } | { status: "loading" } | { status: "error"; error: string };

/** Ignore responses from retired scopes and discard prior data when a fresh permission check fails. */
function useMessagePage(load: () => Promise<HubActionResult<HubMessageItem[]>>, revision: number, paginated = false) {
  const [page, setPage] = useState<Messages>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const queue = useRef(chatRequestQueue());
  useEffect(() => {
    const requests = queue.current;
    const current = requests.begin();
    void load().then((result) => {
      if (!current()) return;
      const rows = result.data;
      if (!result.success || !rows) {
        setPage({ status: "error", error: result.error || "Messages could not be loaded." });
        return;
      }
      setPage((previous) => ({
        status: "ready",
        rows: paginated && previous.status === "ready" ? refreshChatPage(previous.rows, rows, 50) : rows,
      }));
    }).catch((error: unknown) => {
      if (!current()) return;
      console.error("[client-hub-chat] Message request failed", error instanceof Error ? error.name : "UnknownError");
      setPage({ status: "error", error: "Messages could not be loaded. Try again." });
    });
    return () => requests.invalidate();
  }, [load, revision, attempt, paginated]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const prepend = (older: HubMessageItem[]) => setPage((previous) => previous.status === "ready"
    ? { status: "ready", rows: prependChatPage(previous.rows, older) } : previous);
  return { page, retry, prepend };
}

function MessageStatus({ page, retry }: { page: Exclude<Messages, { status: "ready" }>; retry: () => void }) {
  return page.status === "loading"
    ? <p role="status" className={styles.requestState}>Loading messages…</p>
    : <div role="alert" className={styles.requestState}>{page.error} <button type="button" onClick={retry}>Retry</button></div>;
}

interface ConversationProps extends Actor {
  channel: HubChannelItem;
  isProjectManager: boolean;
  revision: number;
  onRead: (channelId: string) => void;
}

/** The parent keys this boundary by channel so a delayed page or thread cannot reach a different conversation. */
export function MirrorConversation({ channel, revision, isProjectManager, onRead, ...actor }: ConversationProps) {
  const { id: channelId, work_id: workId } = channel;
  const load = useCallback(() => loadHubChannelFeedAction({ workId, channelId, limit: 50 }), [workId, channelId]);
  const { page, retry, prepend } = useMessagePage(load, revision, true);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [readError, setReadError] = useState(false);
  const [readAttempt, setReadAttempt] = useState(0);
  const latestId = page.status === "ready" ? page.rows.at(-1)?.id ?? "" : null;

  useEffect(() => {
    if (latestId === null) return;
    let active = true;
    void markHubChannelReadAction({ workId, channelId }).then((result) => {
      if (!active) return;
      setReadError(!result.success);
      if (result.success) onRead(channelId);
    }).catch((error: unknown) => {
      if (!active) return;
      console.error("[client-hub-chat] Read cursor request failed", error instanceof Error ? error.name : "UnknownError");
      setReadError(true);
    });
    return () => { active = false; };
  }, [workId, channelId, latestId, onRead, readAttempt]);

  if (page.status !== "ready") return <MessageStatus page={page} retry={retry} />;
  const parent = page.rows.find((message) => message.id === threadId);
  return <div className={styles.feedBody}>
    <div className={styles.feedMain}>
      {readError && <div role="alert" className={styles.requestState}>Unread count could not be updated. <button type="button" onClick={() => setReadAttempt((count) => count + 1)}>Retry</button></div>}
      <HubMessageFeed {...actor} workId={workId} channel={channel} messages={page.rows}
        isProjectManager={isProjectManager} onOpenThread={(message) => setThreadId(message.id)}
        onMessagesLoadedOlder={prepend} onRefreshChannel={retry} />
    </div>
    {parent && <MessageThread key={parent.id} {...actor} parent={parent} revision={revision}
      onClose={() => setThreadId(null)} onReply={retry} />}
  </div>;
}

/** Each parent gets a fresh reply composer even when both threads belong to the same channel. */
function MessageThread({ parent, revision, onClose, onReply, ...actor }: Actor & {
  parent: HubMessageItem; revision: number; onClose: () => void; onReply: () => void;
}) {
  const { work_id: workId, channel_id: channelId, id: parentMessageId } = parent;
  const load = useCallback(() => loadHubThreadRepliesAction({ workId, channelId, parentMessageId }),
    [workId, channelId, parentMessageId]);
  const { page, retry } = useMessagePage(load, revision);
  if (page.status !== "ready") return <aside aria-label="Message thread">
    <button type="button" className={styles.retryButton} onClick={onClose}>Close thread</button>
    <MessageStatus page={page} retry={retry} />
  </aside>;
  return <HubRightDrawer {...actor} workId={workId} parentMessage={parent} replies={page.rows}
    onClose={onClose} onReplySent={() => { retry(); onReply(); }} />;
}
