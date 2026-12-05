'use client';

/**
 * @file HubRightDrawer.tsx
 * @description 360px single-level thread drawer for `/hub/[projectCode]`. Switches to a fixed
 *              overlay at `max-width: 1360px`, displays the root message and thread replies, and
 *              provides a unified multi-line composer enforcing `parentMessageId` + `client_nonce`.
 * @module hub/components/HubRightDrawer
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useRef, useState, useTransition } from 'react';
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
  const [showDriveInput, setShowDriveInput] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);

  const isDriveInputVisible = showDriveInput || driveUrl.trim().length > 0;

  useEffect(() => {
    const el = textAreaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [replyBody]);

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

  function submitReply(): void {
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
      setShowDriveInput(false);
      onReplySent();
    });
  }

  function handleSendReply(event: React.FormEvent): void {
    event.preventDefault();
    submitReply();
  }

  function handleComposerKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!isPending) {
        submitReply();
      }
    }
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

        <div className={styles.divider}>
          {replies.length} {replies.length === 1 ? 'Reply' : 'Replies'}
        </div>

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
        <form className={styles.composer} onSubmit={handleSendReply}>
          <div className={styles.composerBox}>
            <div className={styles.composerTopSlot}>
              <HubComposerDlpBanner draftText={replyBody} />

              {isDriveInputVisible && (
                <input
                  type="url"
                  aria-label="Optional Google Drive URL"
                  className={styles.driveInput}
                  placeholder="Paste Google Drive link..."
                  value={driveUrl}
                  onChange={(e) => setDriveUrl(e.target.value)}
                />
              )}
            </div>

            <div className={styles.composerMiddleSlot}>
              <textarea
                ref={textAreaRef}
                rows={1}
                aria-label="Reply in thread"
                className={styles.textArea}
                placeholder="Reply in thread... (Enter to send, Shift+Enter for newline)"
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                onKeyDown={handleComposerKeyDown}
              />
            </div>

            <div className={styles.composerActions}>
              <div className={styles.actionsLeft}>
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

                <VoiceRecorderComposer
                  workId={workId}
                  channelId={parentMessage.channel_id}
                  parentMessageId={parentMessage.id}
                  onVoiceSent={onReplySent}
                />
              </div>

              <button
                type="submit"
                className={styles.sendBtn}
                disabled={isPending || (!replyBody.trim() && !driveUrl.trim())}
              >
                {isPending ? 'Sending...' : 'Reply'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </aside>
  );
}
