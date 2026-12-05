'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import styles from './ClientHubDetail.module.scss';

export default function ClientHubDetailError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.ReactElement {
  useEffect(() => {
    console.error('[client-hub-detail] Rendering failed', {
      digest: error.digest ?? 'unavailable',
    });
  }, [error]);

  return (
    <div className={styles.pageShell}>
      <section className={styles.surfaceCard} role="alert">
        <h1 className={styles.heroTitle}>Unable to load Project Client Hub</h1>
        <p className={styles.cardDesc}>
          An unexpected error occurred while loading this project console.
          {error.digest ? ` Reference: ${error.digest}` : ''}
        </p>
        <div className={styles.actionCluster}>
          <button type="button" className={styles.primaryBtn} onClick={reset}>
            Try again
          </button>
          <Link href="/admin/client-hub" className={styles.secondaryLink}>
            Back to Client Hubs
          </Link>
        </div>
      </section>
    </div>
  );
}
