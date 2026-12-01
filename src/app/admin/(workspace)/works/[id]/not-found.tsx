/**
 * @file not-found.tsx
 * @description Scoped 404 recovery boundary for /admin/works/[id] inside AdminWorkspaceShell.
 */

import React from 'react';
import Link from 'next/link';
import styles from './WorkDetail.module.scss';

export default function ClientWorkNotFound(): React.ReactElement {
  return (
    <section
      className={styles.notFoundContainer}
      aria-labelledby="work-not-found-title"
    >
      <div className={styles.notFoundCard}>
        <span className={styles.notFoundBadge} role="status">
          404: Project not found
        </span>
        <h1 id="work-not-found-title" className={styles.notFoundTitle}>
          Project record unavailable
        </h1>
        <p className={styles.notFoundCopy}>
          This client project could not be found, or you do not have access to view it.
        </p>
        <div className={styles.notFoundActions}>
          <Link href="/admin/works" className={styles.primaryAction}>
            Back to Client Works
          </Link>
          <Link href="/admin" className={styles.secondaryButton}>
            Back to Overview
          </Link>
        </div>
      </div>
    </section>
  );
}
