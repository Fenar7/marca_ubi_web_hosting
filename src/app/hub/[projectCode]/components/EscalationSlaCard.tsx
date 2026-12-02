'use client';

/**
 * @file EscalationSlaCard.tsx
 * @description Displays a single `ESC-1001+` SLA escalation ticket with category, severity,
 *              status badge, SLA deadline, and optional resolution summary.
 * @module hub/components/EscalationSlaCard
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import type { HubEscalationItem } from '@/types/client-hub';
import styles from './EscalationSlaCard.module.scss';

export interface EscalationSlaCardProps {
  escalation: HubEscalationItem;
}

export function EscalationSlaCard({
  escalation,
}: EscalationSlaCardProps): React.ReactElement {
  return (
    <article className={styles.card}>
      <header className={styles.header}>
        <span className={styles.code}>{escalation.escalation_code}</span>
        <span className={styles.badge}>
          {escalation.severity.toUpperCase()} · {escalation.status.replace(/_/g, ' ')}
        </span>
      </header>
      <h3 className={styles.subject}>{escalation.subject}</h3>
      <div className={styles.meta}>
        Category: {escalation.category.replace(/_/g, ' ')} · SLA Due:{' '}
        {escalation.sla_due_at.slice(0, 16).replace('T', ' ')} UTC
        {escalation.target_scope === 'super_admin_only' ? ' · Executive Confidential' : ''}
      </div>
      <p className={styles.desc}>{escalation.description}</p>
      {escalation.resolution_summary && (
        <div className={styles.meta}>
          <strong>Resolution:</strong> {escalation.resolution_summary}
        </div>
      )}
    </article>
  );
}
