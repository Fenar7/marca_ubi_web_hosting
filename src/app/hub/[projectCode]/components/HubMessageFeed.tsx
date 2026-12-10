'use client';

/**
 * @file HubMessageFeed.tsx
 * @description Channel message feed with keyset `LIMIT 50` pagination, `client_nonce`
 *              idempotent send, unified Slack-style multi-line composer with collapsible
 *              Google Drive link input, quoted replies, and transparent Manager intervention
 *              in `direct_monitored` channels.
 * @module hub/components/HubMessageFeed
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useRef, useState, useTransition } from 'react';
import {
  interveneAsManagerAction,
  loadHubChannelFeedAction,
  sendHubMessageAction,
} from '@/app/actions/client-hub-messaging';
import type {
  HubChannelItem,
  HubDriveLinkMetadata,
  HubMessageItem as HubMessageRecord,
} from '@/types/client-hub';
import { GoogleDrivePreviewModal } from './GoogleDrivePreviewModal';
import { HubComposerDlpBanner } from './HubComposerDlpBanner';
import { HubMessageItem } from './HubMessageItem';
import { VoiceRecorderComposer } from './VoiceRecorderComposer';
import styles from './HubMessageFeed.module.scss';

export interface HubMessageFeedProps {
  workId: string;
  channel: HubChannelItem;
  messages: HubMessageRecord[];
  currentUserId: string;
  currentUserRole: string;
  isProjectManager: boolean;
  renderedAtMs: number;
  onOpenThread: (message: HubMessageRecord) => void;
  onMessagesLoadedOlder: (older: HubMessageRecord[]) => void;
  onRefreshChannel: () => void;
}

/** Unmount drafts, quotations and previews when either the actor or conversation changes. */
export function HubMessageFeed(props: HubMessageFeedProps): React.ReactElement {
  return <ChannelMessageFeed key={`${props.workId}:${props.channel.id}:${props.currentUserId}`} {...props} />;
}

function ChannelMessageFeed({
  workId,
  channel,
  messages,
  currentUserId,
  currentUserRole,
  isProjectManager,
  renderedAtMs,
  onOpenThread,
  onMessagesLoadedOlder,
  onRefreshChannel,
}: HubMessageFeedProps): React.ReactElement {
  const [body, setBody] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [showDriveInput, setShowDriveInput] = useState(false);
  const [quotedMsg, setQuotedMsg] = useState<HubMessageRecord | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    link: HubDriveLinkMetadata;
    message: HubMessageRecord;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(messages.length >= 50);
  const [isPending, startTransition] = useTransition();
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const isDriveInputVisible = showDriveInput || driveUrl.trim().length > 0;

  useEffect(() => {
    const el = textAreaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [body]);

  const messageById = new Map<string, HubMessageRecord>();
  for (const m of messages) {
    messageById.set(m.id, m);
  }

  /** Transport failures keep the active draft available for a retry. */
  function runFeedAction(action: () => Promise<void>): void {
    startTransition(async () => {
      try {
        await action();
      } catch (error) {
        console.error('[hub-feed] Request failed', error instanceof Error ? error.name : 'UnknownError');
        if (mounted.current) setErrorMsg('The chat request failed. Please try again.');
      }
    });
  }

  function handleLoadOlder(): void {
    const oldest = messages[0];
    if (!oldest) return;
    setErrorMsg(null);

    runFeedAction(async () => {
      const res = await loadHubChannelFeedAction({
        workId,
        channelId: channel.id,
        beforeCreatedAt: oldest.created_at,
        beforeId: oldest.id,
        limit: 50,
      });
      if (!mounted.current) return;
      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to load earlier messages.');
        return;
      }
      if (res.data.length < 50) {
        setHasMoreOlder(false);
      }
      onMessagesLoadedOlder(res.data);
    });
  }

  function submitMessage(): void {
    const trimmedBody = body.trim();
    const trimmedDrive = driveUrl.trim();
    if (!trimmedBody && !trimmedDrive) return;

    setErrorMsg(null);
    const clientNonce = crypto.randomUUID();
    const kind = trimmedDrive ? 'drive_share' : 'text';

    runFeedAction(async () => {
      const res = await sendHubMessageAction({
        workId,
        channelId: channel.id,
        messageKind: kind,
        body: trimmedBody || 'Shared Google Drive link',
        quotedMessageId: quotedMsg?.id ?? null,
        clientNonce,
        driveUrls: trimmedDrive ? [trimmedDrive] : undefined,
      });

      if (!mounted.current) return;
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to send message.');
        return;
      }

      setBody('');
      setDriveUrl('');
      setShowDriveInput(false);
      setQuotedMsg(null);
      onRefreshChannel();
    });
  }

  function handleSend(event: React.FormEvent): void {
    event.preventDefault();
    submitMessage();
  }

  function handleManagerIntervene(): void {
    const trimmedBody = body.trim();
    if (!trimmedBody) {
      setErrorMsg('Enter an oversight message before intervening.');
      return;
    }
    setErrorMsg(null);

    runFeedAction(async () => {
      const res = await interveneAsManagerAction({
        workId,
        channelId: channel.id,
        body: trimmedBody,
        clientNonce: crypto.randomUUID(),
      });
      if (!mounted.current) return;
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to post intervention.');
        return;
      }
      setBody('');
      onRefreshChannel();
    });
  }

  const isDmNonParticipantManager =
    channel.channel_type === 'direct_monitored' &&
    isProjectManager &&
    channel.dm_participant_a !== currentUserId &&
    channel.dm_participant_b !== currentUserId;

  function handleComposerKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (isPending) return;
      if (isDmNonParticipantManager) {
        handleManagerIntervene();
      } else {
        submitMessage();
      }
    }
  }

  return (
    <div className={styles.feedWrapper}>
      <div className={styles.messagesArea}>
        {hasMoreOlder && messages.length > 0 && (
          <button
            type="button"
            className={styles.loadMoreBtn}
            disabled={isPending}
            onClick={handleLoadOlder}
          >
            {isPending ? 'Loading...' : 'Load Earlier Messages'}
          </button>
        )}

        {messages.length === 0 ? (
          <p className={styles.emptyNotice}>
            No messages in #{channel.slug} yet. Start the conversation below.
          </p>
        ) : (
          messages.map((msg) => {
            const quoted = msg.quoted_message_id
              ? messageById.get(msg.quoted_message_id)
              : undefined;
            return (
              <HubMessageItem
                key={msg.id}
                message={msg}
                quotedPreview={quoted ? `${quoted.sender_display_snapshot}: ${quoted.body}` : null}
                currentUserId={currentUserId}
                currentUserRole={currentUserRole}
                renderedAtMs={renderedAtMs}
                onOpenThread={onOpenThread}
                onQuoteMessage={setQuotedMsg}
                onPreviewDrive={(link, parentMsg) => setPreviewTarget({ link, message: parentMsg })}
                onMessageMutated={onRefreshChannel}
              />
            );
          })
        )}
      </div>

      {!channel.is_archived && (
        <div className={styles.composerDock}>
          {errorMsg && (
            <div role="alert" className={styles.errorText}>
              {errorMsg}
            </div>
          )}

          <form className={styles.composerForm} onSubmit={handleSend}>
            <div className={styles.composerBox}>
              <div className={styles.composerTopSlot}>
                {quotedMsg && (
                  <div className={styles.quoteBanner}>
                    <span className={styles.quoteText}>
                      Quoting {quotedMsg.sender_display_snapshot}: {quotedMsg.body.slice(0, 80)}
                    </span>
                    <button
                      type="button"
                      className={styles.quoteClearBtn}
                      onClick={() => setQuotedMsg(null)}
                    >
                      Clear
                    </button>
                  </div>
                )}

                <HubComposerDlpBanner draftText={body} />

                {isDriveInputVisible && (
                  <div className={styles.driveInputRow}>
                    <input
                      type="url"
                      aria-label="Optional Google Drive URL"
                      className={styles.driveInput}
                      placeholder="Paste Google Drive link..."
                      value={driveUrl}
                      onChange={(e) => setDriveUrl(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <div className={styles.composerMiddleSlot}>
                <textarea
                  ref={textAreaRef}
                  rows={1}
                  aria-label={`Message #${channel.slug}`}
                  className={styles.textArea}
                  placeholder={`Message #${channel.slug}... (Enter to send, Shift+Enter for newline)`}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  onKeyDown={handleComposerKeyDown}
                />
              </div>

              <div className={styles.composerBottomBar}>
                <div className={styles.bottomLeftGroup}>
                  <button
                    type="button"
                    className={styles.driveToggleBtn}
                    aria-expanded={isDriveInputVisible}
                    onClick={() => {
                      if (isDriveInputVisible) {
                        setDriveUrl('');
                        setShowDriveInput(false);
                      } else {
                        setShowDriveInput(true);
                      }
                    }}
                  >
                    + Drive Link
                  </button>

                  {!isDmNonParticipantManager && (
                    <VoiceRecorderComposer
                      workId={workId}
                      channelId={channel.id}
                      onVoiceSent={onRefreshChannel}
                    />
                  )}

                  <span className={styles.dlpPill}>DLP Protected</span>
                </div>

                <div className={styles.bottomRightGroup}>
                  {isDmNonParticipantManager ? (
                    <button
                      type="button"
                      className={styles.interveneBtn}
                      disabled={isPending}
                      onClick={handleManagerIntervene}
                    >
                      Intervene as Manager
                    </button>
                  ) : (
                    <button
                      type="submit"
                      className={styles.sendBtn}
                      disabled={isPending || (!body.trim() && !driveUrl.trim())}
                    >
                      {isPending ? 'Sending...' : 'Send'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </form>
        </div>
      )}

      <GoogleDrivePreviewModal
        driveLink={previewTarget?.link ?? null}
        onClose={() => setPreviewTarget(null)}
        onDiscussInThread={
          previewTarget ? () => onOpenThread(previewTarget.message) : undefined
        }
      />
    </div>
  );
}
