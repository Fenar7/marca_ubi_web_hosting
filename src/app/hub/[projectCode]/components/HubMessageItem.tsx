'use client';

/**
 * @file HubMessageItem.tsx
 * @description Renders a single Hub message card (`text`, `drive_share`, `system_event`,
 *              `milestone_card`), emoji reaction pills, quote-reply & thread-drawer triggers,
 *              and 15-minute edit / soft-delete actions respecting `dlp_flagged` locks.
 * @module hub/components/HubMessageItem
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useTransition } from 'react';
import {
  editOrSoftDeleteHubMessageAction,
  toggleReactionAction,
} from '@/app/actions/client-hub-messaging';
import type {
  HubDriveLinkMetadata,
  HubMessageItem as HubMessageRecord,
  HubReactionEmoji,
} from '@/types/client-hub';
import { GoogleDriveCard } from './GoogleDriveCard';
import { VoiceWaveformPlayer } from './VoiceWaveformPlayer';
import styles from './HubMessageItem.module.scss';

const QUICK_REACTIONS: ReadonlyArray<HubReactionEmoji> = ['👍', '✅', '🔥', '👀'];
const EDIT_WINDOW_MS = 15 * 60 * 1000;

export interface HubMessageItemProps {
  message: HubMessageRecord;
  quotedPreview?: string | null;
  currentUserId: string;
  currentUserRole: string;
  renderedAtMs: number;
  showThreadButton?: boolean;
  onOpenThread?: (message: HubMessageRecord) => void;
  onQuoteMessage?: (message: HubMessageRecord) => void;
  onPreviewDrive?: (link: HubDriveLinkMetadata, message: HubMessageRecord) => void;
  onMessageMutated: () => void;
}

export function HubMessageItem({
  message,
  quotedPreview,
  currentUserId,
  currentUserRole,
  renderedAtMs,
  showThreadButton = true,
  onOpenThread,
  onQuoteMessage,
  onPreviewDrive,
  onMessageMutated,
}: HubMessageItemProps): React.ReactElement {
  const [editing, setEditing] = useState(false);
  const [editBody, setEditBody] = useState(message.body);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (message.message_kind === 'system_event') {
    return (
      <div className={styles.systemBanner} role="status">
        {message.body}
      </div>
    );
  }

  if (message.message_kind === 'milestone_card') {
    return (
      <div className={styles.milestoneBanner} role="status">
        <strong>Milestone Event:</strong> {message.body}
      </div>
    );
  }

  const isOwner = message.sender_id === currentUserId;
  const ageMs = renderedAtMs - new Date(message.created_at).getTime();
  const canEdit = isOwner && !message.dlp_flagged && ageMs <= EDIT_WINDOW_MS;
  const canDelete = (isOwner || currentUserRole === 'admin') && !message.dlp_flagged;

  function handleReaction(emoji: HubReactionEmoji): void {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await toggleReactionAction({
        workId: message.work_id,
        channelId: message.channel_id,
        messageId: message.id,
        emoji,
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to toggle reaction.');
        return;
      }
      onMessageMutated();
    });
  }

  function handleSaveEdit(event: React.FormEvent): void {
    event.preventDefault();
    if (!editBody.trim()) return;
    setErrorMsg(null);

    startTransition(async () => {
      const res = await editOrSoftDeleteHubMessageAction({
        workId: message.work_id,
        channelId: message.channel_id,
        messageId: message.id,
        action: 'edit',
        body: editBody.trim(),
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to edit message.');
        return;
      }
      setEditing(false);
      onMessageMutated();
    });
  }

  function handleSoftDelete(): void {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await editOrSoftDeleteHubMessageAction({
        workId: message.work_id,
        channelId: message.channel_id,
        messageId: message.id,
        action: 'soft_delete',
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to delete message.');
        return;
      }
      onMessageMutated();
    });
  }

  return (
    <article className={styles.card}>
      <header className={styles.header}>
        <div className={styles.authorGroup}>
          <span className={styles.authorName}>{message.sender_display_snapshot}</span>
          <span className={styles.roleBadge}>{message.sender_role_snapshot}</span>
          {message.dlp_flagged && <span className={styles.roleBadge}>DLP Locked</span>}
        </div>
        <span className={styles.timestamp}>
          {message.created_at.slice(11, 16)}
          {message.edited_at ? ' (edited)' : ''}
        </span>
      </header>

      {quotedPreview && <div className={styles.quoteBox}>Replying to: {quotedPreview}</div>}

      {editing ? (
        <form className={styles.editForm} onSubmit={handleSaveEdit}>
          <input
            type="text"
            aria-label="Edit message"
            className={styles.editInput}
            value={editBody}
            onChange={(e) => setEditBody(e.target.value)}
          />
          <button type="submit" className={styles.saveBtn} disabled={isPending}>
            Save
          </button>
          <button
            type="button"
            className={styles.actionBtn}
            onClick={() => setEditing(false)}
          >
            Cancel
          </button>
        </form>
      ) : (
        <p className={styles.body}>{message.body}</p>
      )}

      {message.voice_note && (
        <VoiceWaveformPlayer
          workId={message.work_id}
          channelId={message.channel_id}
          voiceNote={message.voice_note}
        />
      )}

      {message.drive_links.length > 0 && (
        <div>
          {message.drive_links.map((link) => (
            <GoogleDriveCard
              key={link.id}
              driveLink={link}
              onPreview={(selected) => {
                if (onPreviewDrive) {
                  onPreviewDrive(selected, message);
                } else {
                  window.open(selected.canonical_url, '_blank', 'noopener,noreferrer');
                }
              }}
            />
          ))}
        </div>
      )}

      {errorMsg && (
        <div role="alert" className={styles.timestamp}>
          {errorMsg}
        </div>
      )}

      <footer className={styles.footerRow}>
        {QUICK_REACTIONS.map((emoji) => {
          const summary = message.reactions.find((r) => r.emoji === emoji);
          return (
            <button
              key={emoji}
              type="button"
              className={`${styles.reactionBtn} ${
                summary?.reacted_by_me ? styles.reactionActive : ''
              }`}
              disabled={isPending}
              onClick={() => handleReaction(emoji)}
            >
              {emoji}
              {summary && summary.count > 0 ? ` ${summary.count}` : ''}
            </button>
          );
        })}

        {showThreadButton && onOpenThread && (
          <button
            type="button"
            className={styles.actionBtn}
            onClick={() => onOpenThread(message)}
          >
            {message.reply_count > 0 ? `Thread (${message.reply_count})` : 'Reply in Thread'}
          </button>
        )}

        {onQuoteMessage && (
          <button
            type="button"
            className={styles.actionBtn}
            onClick={() => onQuoteMessage(message)}
          >
            Quote
          </button>
        )}

        {canEdit && !editing && (
          <button type="button" className={styles.actionBtn} onClick={() => setEditing(true)}>
            Edit
          </button>
        )}

        {canDelete && (
          <button
            type="button"
            className={styles.actionBtn}
            disabled={isPending}
            onClick={handleSoftDelete}
          >
            Delete
          </button>
        )}
      </footer>
    </article>
  );
}
