'use client';

/**
 * @file HubComposerDlpBanner.tsx
 * @description Layer 1 client-side DLP advisory banner rendered above the message composer
 *              whenever `scanHubTextForDlp()` detects phone numbers, personal emails,
 *              WhatsApp/Telegram links, or obfuscated contact handles.
 * @module hub/components/HubComposerDlpBanner
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import { scanHubTextForDlp } from '@/app/lib/client-hub-schemas';
import styles from './HubComposerDlpBanner.module.scss';

export interface HubComposerDlpBannerProps {
  draftText: string;
}

export function HubComposerDlpBanner({
  draftText,
}: HubComposerDlpBannerProps): React.ReactElement | null {
  if (!draftText.trim()) {
    return null;
  }

  const scan = scanHubTextForDlp(draftText);
  if (!scan.flagged) {
    return null;
  }

  return (
    <div role="status" className={styles.banner}>
      <strong>Communication Policy Notice:</strong> External contact details (
      {scan.incidentType?.replace(/_/g, ' ')}) may be redacted or flagged for audit. Please keep
      all project communication inside Marca Ubi Hub.
    </div>
  );
}
