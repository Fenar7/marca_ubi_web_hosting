'use client';

/**
 * @file HubMessageItem.tsx
 * @description Renders a flat Slack-style Hub message row (`text`, `drive_share`, `system_event`,
 *              `milestone_card`) with role-coded monogram avatar, count-filtered emoji reaction
 *              pills, inline thread link, floating hover/focus action toolbar, mobile 44px action
 *              menu, and 15-minute edit / soft-delete controls respecting `dlp_flagged` locks.
 * @module hub/components/HubMessageItem
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useRef, useState, useTransition } from 'react';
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

function getAvatarMonogram(displayName: string): string {
  const tokens = displayName.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 'MU';
  if (tokens.length === 1) return tokens[0].slice(0, 2).toUpperCase();
  return `${tokens[0][0] ?? ''}${tokens[tokens.length - 1][0] ?? ''}`.toUpperCase();
}

function getAvatarToneClass(role: HubMessageRecord['sender_role_snapshot']): string {
  if (role === 'manager') return styles.avatarManager;
  if (role === 'client_primary' || role === 'client_stakeholder') return styles.avatarClient;
  return styles.avatarAgency;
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
  const [reactPickerOpen, setReactPickerOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const rowRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!reactPickerOpen && !mobileMenuOpen) return;

    function handleOutsideClick(event: MouseEvent): void {
      if (rowRef.current && !rowRef.current.contains(event.target as Node)) {
        setReactPickerOpen(false);
        setMobileMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        setReactPickerOpen(false);
        setMobileMenuOpen(false);
      }
    }

    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [reactPickerOpen, mobileMenuOpen]);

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
  const visibleReactions = message.reactions.filter((summary) => summary.count > 0);
  const avatarMonogram = getAvatarMonogram(message.sender_display_snapshot);
  const avatarToneClass = getAvatarToneClass(message.sender_role_snapshot);

  function handleReaction(emoji: HubReactionEmoji): void {
    setErrorMsg(null);
    setReactPickerOpen(false);
    setMobileMenuOpen(false);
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
    setMobileMenuOpen(false);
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
    <article ref={rowRef} className={styles.messageRow}>
      <div className={`${styles.avatar} ${avatarToneClass}`} aria-hidden="true">
        {avatarMonogram}
      </div>

      <div className={styles.contentStack}>
        <header className={styles.header}>
          <div className={styles.authorGroup}>
            <span className={styles.authorName}>{message.sender_display_snapshot}</span>
            <span className={styles.roleBadge}>{message.sender_role_snapshot}</span>
            {message.dlp_flagged && <span className={styles.roleBadge}>DLP Locked</span>}
            <span className={styles.timestamp}>
              {message.created_at.slice(11, 16)}
              {message.edited_at ? ' (edited)' : ''}
            </span>
          </div>

          <div className={styles.mobileMenuWrap}>
            <button
              type="button"
              className={styles.mobileMenuTrigger}
              aria-label="Message actions"
              aria-expanded={mobileMenuOpen}
              aria-haspopup="menu"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              ...
            </button>

            {mobileMenuOpen && (
              <div className={styles.mobileActionMenu} role="menu" aria-label="Message actions">
                <div className={styles.mobileEmojiRow}>
                  {QUICK_REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className={styles.emojiPickBtn}
                      aria-label={`React with ${emoji}`}
                      disabled={isPending}
                      onClick={() => handleReaction(emoji)}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>

                {showThreadButton && onOpenThread && (
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.mobileMenuItem}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenThread(message);
                    }}
                  >
                    Reply in Thread
                  </button>
                )}

                {onQuoteMessage && (
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.mobileMenuItem}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onQuoteMessage(message);
                    }}
                  >
                    Quote
                  </button>
                )}

                {canEdit && !editing && (
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.mobileMenuItem}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setEditBody(message.body);
                      setEditing(true);
                    }}
                  >
                    Edit
                  </button>
                )}

                {canDelete && (
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.mobileMenuItem}
                    disabled={isPending}
                    onClick={handleSoftDelete}
                  >
                    Delete
                  </button>
                )}
              </div>
            )}
          </div>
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
              className={styles.cancelBtn}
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
          <div className={styles.attachmentsWrap}>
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
          <div role="alert" className={styles.errorAlert}>
            {errorMsg}
          </div>
        )}

        {visibleReactions.length > 0 && (
          <div className={styles.reactionsRow}>
            {visibleReactions.map((summary) => (
              <button
                key={summary.emoji}
                type="button"
                className={`${styles.reactionBtn} ${
                  summary.reacted_by_me ? styles.reactionActive : ''
                }`}
                disabled={isPending}
                aria-pressed={summary.reacted_by_me}
                onClick={() => handleReaction(summary.emoji)}
              >
                <span>{summary.emoji}</span>
                <span>{summary.count}</span>
              </button>
            ))}
          </div>
        )}

        {showThreadButton && onOpenThread && message.reply_count > 0 && (
          <div className={styles.threadLinkRow}>
            <button
              type="button"
              className={styles.threadLink}
              onClick={() => onOpenThread(message)}
            >
              {message.reply_count} {message.reply_count === 1 ? 'reply' : 'replies'} · View thread →
            </button>
          </div>
        )}
      </div>

      <div
        className={styles.actionToolbar}
        data-open={reactPickerOpen ? 'true' : 'false'}
        role="toolbar"
        aria-label="Message actions"
      >
        <div className={styles.reactPickerWrap}>
          <button
            type="button"
            className={styles.toolbarBtn}
            aria-expanded={reactPickerOpen}
            aria-haspopup="menu"
            disabled={isPending}
            onClick={() => setReactPickerOpen((prev) => !prev)}
          >
            React
          </button>

          {reactPickerOpen && (
            <div className={styles.reactPopover} role="menu" aria-label="Quick reactions">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  role="menuitem"
                  className={styles.emojiPickBtn}
                  aria-label={`React with ${emoji}`}
                  disabled={isPending}
                  onClick={() => handleReaction(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>

        {showThreadButton && onOpenThread && (
          <button
            type="button"
            className={styles.toolbarBtn}
            onClick={() => onOpenThread(message)}
          >
            Reply in Thread
          </button>
        )}

        {onQuoteMessage && (
          <button
            type="button"
            className={styles.toolbarBtn}
            onClick={() => onQuoteMessage(message)}
          >
            Quote
          </button>
        )}

        {canEdit && !editing && (
          <button
            type="button"
            className={styles.toolbarBtn}
            onClick={() => {
              setEditBody(message.body);
              setEditing(true);
            }}
          >
            Edit
          </button>
        )}

        {canDelete && (
          <button
            type="button"
            className={`${styles.toolbarBtn} ${styles.toolbarDeleteBtn}`}
            disabled={isPending}
            onClick={handleSoftDelete}
          >
            Delete
          </button>
        )}
      </div>
    </article>
  );
}
