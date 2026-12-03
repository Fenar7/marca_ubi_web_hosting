'use client';

/**
 * @file HubRightDrawer.tsx
 * @description 380px single-level thread drawer for `/hub/[projectCode]`. Displays the root
 *              message, fetches thread replies, and enforces `parentMessageId` + `client_nonce`.
 * @module hub/components/HubRightDrawer
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useState, useTransition } from 'react';
import { sendHubMessageAction } from '@/app/actions/client-hub-messaging';
import type { HubMessageItem as HubMessageRecord } from '@/types/client-hub';
import { HubComposerDlpBanner } from './HubComposerDlpBanner';
import { HubMessageItem } from './HubMessageItem';
import { VoiceRecorderComposer } from './VoiceRecorderComposer';
import styles from './HubRightDrawer.module.scss';

export interface HubRightDrawerProps {
  workId: string;
  parentMessage: HubMessageRecord;
  replies: HubMessageRecord[];
  currentUserId: string;
  currentUserRole: string;
  renderedAtMs: number;
  onClose: () => void;
  onReplySent: () => void;
}

export function HubRightDrawer({
  workId,
  parentMessage,
  replies,
  currentUserId,
  currentUserRole,
  renderedAtMs,
  onClose,
  onReplySent,
}: HubRightDrawerProps): React.ReactElement {
  const [replyBody, setReplyBody] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  function handleSendReply(event: React.FormEvent): void {
    event.preventDefault();
    const trimmedBody = replyBody.trim();
    const trimmedDrive = driveUrl.trim();
    if (!trimmedBody && !trimmedDrive) return;
    setErrorMsg(null);

    const kind = trimmedDrive ? 'drive_share' : 'text';

    startTransition(async () => {
      const res = await sendHubMessageAction({
        workId,
        channelId: parentMessage.channel_id,
        messageKind: kind,
        body: trimmedBody || 'Shared Google Drive link',
        parentMessageId: parentMessage.id,
        clientNonce: crypto.randomUUID(),
        driveUrls: trimmedDrive ? [trimmedDrive] : undefined,
      });

      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to post thread reply.');
        return;
      }

      setReplyBody('');
      setDriveUrl('');
      onReplySent();
    });
  }

  return (
    <aside className={styles.drawer} aria-label="Message thread drawer">
      <header className={styles.header}>
        <h2 className={styles.title}>Thread</h2>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="Close thread drawer"
        >
          &times;
        </button>
      </header>

      <div className={styles.body}>
        <HubMessageItem
          message={parentMessage}
          currentUserId={currentUserId}
          currentUserRole={currentUserRole}
          renderedAtMs={renderedAtMs}
          showThreadButton={false}
          onMessageMutated={onReplySent}
        />

        <div className={styles.divider}>{replies.length} Replies</div>

        {replies.map((reply) => (
          <HubMessageItem
            key={reply.id}
            message={reply}
            currentUserId={currentUserId}
            currentUserRole={currentUserRole}
            renderedAtMs={renderedAtMs}
            showThreadButton={false}
            onMessageMutated={onReplySent}
          />
        ))}
      </div>

      {errorMsg && (
        <div role="alert" className={styles.errorBox}>
          {errorMsg}
        </div>
      )}

      <div className={styles.composerDock}>
        <HubComposerDlpBanner draftText={replyBody} />

        <form className={styles.composer} onSubmit={handleSendReply}>
          <input
            type="text"
            aria-label="Reply in thread"
            className={styles.input}
            placeholder="Reply in thread..."
            value={replyBody}
            onChange={(e) => setReplyBody(e.target.value)}
          />
          <input
            type="url"
            aria-label="Optional Google Drive URL"
            className={styles.driveInput}
            placeholder="Google Drive link (optional)"
            value={driveUrl}
            onChange={(e) => setDriveUrl(e.target.value)}
          />
          <div className={styles.composerActions}>
            <VoiceRecorderComposer
              workId={workId}
              channelId={parentMessage.channel_id}
              parentMessageId={parentMessage.id}
              onVoiceSent={onReplySent}
            />
            <button
              type="submit"
              className={styles.sendBtn}
              disabled={isPending || (!replyBody.trim() && !driveUrl.trim())}
            >
              {isPending ? 'Sending...' : 'Reply'}
            </button>
          </div>
        </form>
      </div>
    </aside>
  );
}
