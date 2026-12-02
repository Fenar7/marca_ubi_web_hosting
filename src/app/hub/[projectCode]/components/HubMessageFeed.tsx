'use client';

/**
 * @file HubMessageFeed.tsx
 * @description Channel message feed with keyset `LIMIT 50` pagination, `client_nonce`
 *              idempotent send, Google Drive link attachment, quoted replies, and transparent
 *              Manager intervention in `direct_monitored` channels.
 * @module hub/components/HubMessageFeed
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useTransition } from 'react';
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

export function HubMessageFeed({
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
  const [quotedMsg, setQuotedMsg] = useState<HubMessageRecord | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    link: HubDriveLinkMetadata;
    message: HubMessageRecord;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(messages.length >= 50);
  const [isPending, startTransition] = useTransition();

  const messageById = new Map<string, HubMessageRecord>();
  for (const m of messages) {
    messageById.set(m.id, m);
  }

  function handleLoadOlder(): void {
    const oldest = messages[0];
    if (!oldest) return;
    setErrorMsg(null);

    startTransition(async () => {
      const res = await loadHubChannelFeedAction({
        workId,
        channelId: channel.id,
        beforeCreatedAt: oldest.created_at,
        beforeId: oldest.id,
        limit: 50,
      });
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

  function handleSend(event: React.FormEvent): void {
    event.preventDefault();
    const trimmedBody = body.trim();
    const trimmedDrive = driveUrl.trim();
    if (!trimmedBody && !trimmedDrive) return;

    setErrorMsg(null);
    const clientNonce = crypto.randomUUID();
    const kind = trimmedDrive ? 'drive_share' : 'text';

    startTransition(async () => {
      const res = await sendHubMessageAction({
        workId,
        channelId: channel.id,
        messageKind: kind,
        body: trimmedBody || `Shared Google Drive link`,
        quotedMessageId: quotedMsg?.id ?? null,
        clientNonce,
        driveUrls: trimmedDrive ? [trimmedDrive] : undefined,
      });

      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to send message.');
        return;
      }

      setBody('');
      setDriveUrl('');
      setQuotedMsg(null);
      onRefreshChannel();
    });
  }

  function handleManagerIntervene(): void {
    const trimmedBody = body.trim();
    if (!trimmedBody) {
      setErrorMsg('Enter an oversight message before intervening.');
      return;
    }
    setErrorMsg(null);

    startTransition(async () => {
      const res = await interveneAsManagerAction({
        workId,
        channelId: channel.id,
        body: trimmedBody,
        clientNonce: crypto.randomUUID(),
      });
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
          {quotedMsg && (
            <div className={styles.quoteBanner}>
              <span>
                Quoting {quotedMsg.sender_display_snapshot}: {quotedMsg.body.slice(0, 80)}
              </span>
              <button type="button" onClick={() => setQuotedMsg(null)}>
                Clear
              </button>
            </div>
          )}

          {errorMsg && (
            <div role="alert" className={styles.errorText}>
              {errorMsg}
            </div>
          )}

          <HubComposerDlpBanner draftText={body} />

          <form className={styles.composerForm} onSubmit={handleSend}>
            <input
              type="text"
              aria-label={`Message #${channel.slug}`}
              className={styles.textInput}
              placeholder={`Message #${channel.slug}...`}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <input
              type="url"
              aria-label="Optional Google Drive URL"
              className={styles.driveInput}
              placeholder="Google Drive link (optional)"
              value={driveUrl}
              onChange={(e) => setDriveUrl(e.target.value)}
            />

            {!isDmNonParticipantManager && (
              <VoiceRecorderComposer
                workId={workId}
                channelId={channel.id}
                onVoiceSent={onRefreshChannel}
              />
            )}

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
