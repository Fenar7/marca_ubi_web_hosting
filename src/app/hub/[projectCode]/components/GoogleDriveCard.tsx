'use client';

/**
 * @file GoogleDriveCard.tsx
 * @description Rich Google Drive attachment card rendered inside Hub messages,
 *              exposing an instant modal preview trigger and restricted-access hint.
 * @module hub/components/GoogleDriveCard
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import type { HubDriveLinkMetadata } from '@/types/client-hub';
import styles from './GoogleDriveCard.module.scss';

export interface GoogleDriveCardProps {
  driveLink: HubDriveLinkMetadata;
  onPreview: (link: HubDriveLinkMetadata) => void;
}

export function GoogleDriveCard({
  driveLink,
  onPreview,
}: GoogleDriveCardProps): React.ReactElement {
  return (
    <div className={styles.driveCard}>
      <div className={styles.infoGroup}>
        <span className={styles.typePill}>Google {driveLink.resource_type}</span>
        <span className={styles.title}>{driveLink.title}</span>
        {driveLink.is_restricted_hint && (
          <span className={styles.warnBadge}>
            Private permissions detected — may require Google sign-in
          </span>
        )}
      </div>

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.previewBtn}
          onClick={() => onPreview(driveLink)}
        >
          Preview
        </button>
        <a
          href={driveLink.canonical_url}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.externalLink}
        >
          Open ↗
        </a>
      </div>
    </div>
  );
}
