'use client';

/**
 * @file GoogleDrivePreviewModal.tsx
 * @description Google Drive embedded preview modal built on `UnifiedModal.module.scss`.
 *              Intentionally omits `sandbox` on the Google preview `<iframe>` so Google Docs,
 *              Sheets, and Slides interactive viewers function cleanly, and provides a 403 /
 *              Safari third-party cookie fallback callout plus `Open in Google Drive ↗`,
 *              `Copy Link`, and `Discuss in Thread`.
 * @module hub/components/GoogleDrivePreviewModal
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useState } from 'react';
import unifiedStyles from '@/app/admin/components/modals/UnifiedModal.module.scss';
import type { HubDriveLinkMetadata } from '@/types/client-hub';
import styles from './GoogleDrivePreviewModal.module.scss';

export interface GoogleDrivePreviewModalProps {
  driveLink: HubDriveLinkMetadata | null;
  onClose: () => void;
  onDiscussInThread?: () => void;
}

export function GoogleDrivePreviewModal({
  driveLink,
  onClose,
  onDiscussInThread,
}: GoogleDrivePreviewModalProps): React.ReactElement | null {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!driveLink) return;
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [driveLink, onClose]);

  if (!driveLink) {
    return null;
  }

  async function handleCopy(): Promise<void> {
    if (!driveLink) return;
    try {
      await navigator.clipboard.writeText(driveLink.canonical_url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <div
      className={unifiedStyles.modalOverlay}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`${unifiedStyles.modalDialog} ${styles.wideDialog}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="drive-modal-title"
      >
        <header className={unifiedStyles.modalHeader}>
          <div className={unifiedStyles.headerMeta}>
            <span className={unifiedStyles.eyebrow}>Google {driveLink.resource_type}</span>
            <h2 id="drive-modal-title" className={unifiedStyles.modalTitle}>
              {driveLink.title}
            </h2>
          </div>
          <button
            type="button"
            className={unifiedStyles.closeButton}
            onClick={onClose}
            aria-label="Close Google Drive preview"
          >
            &times;
          </button>
        </header>

        <div className={unifiedStyles.modalBody}>
          <div className={styles.frameWrap}>
            <iframe
              src={driveLink.preview_embed_url}
              title={driveLink.title}
              className={styles.iframe}
              allow="autoplay; fullscreen"
            />
          </div>

          <div className={styles.fallbackCallout} role="note">
            <strong>Having trouble viewing this preview (403 or Safari blank frame)?</strong>{' '}
            Restricted Google Drive permissions or Safari cross-site tracking prevention may block
            embedded frames. Use <strong>Open in Google Drive ↗</strong> below to view directly in
            your Google workspace.
          </div>
        </div>

        <footer className={unifiedStyles.modalFooter}>
          <div className={styles.footerLinks}>
            <button
              type="button"
              className={unifiedStyles.cancelButton}
              onClick={() => void handleCopy()}
            >
              {copied ? 'Link Copied' : 'Copy Link'}
            </button>
            {onDiscussInThread && (
              <button
                type="button"
                className={unifiedStyles.cancelButton}
                onClick={() => {
                  onClose();
                  onDiscussInThread();
                }}
              >
                Discuss in Thread
              </button>
            )}
            <a
              href={driveLink.canonical_url}
              target="_blank"
              rel="noopener noreferrer"
              className={unifiedStyles.submitButton}
            >
              Open in Google Drive ↗
            </a>
          </div>
        </footer>
      </div>
    </div>
  );
}
