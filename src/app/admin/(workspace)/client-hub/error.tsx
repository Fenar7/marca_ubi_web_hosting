'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import styles from './ClientHub.module.scss';

export default function ClientHubError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.ReactElement {
  useEffect(() => {
    console.error('[client-hub] Control Center rendering failed', {
      digest: error.digest ?? 'unavailable',
    });
  }, [error]);

  return (
    <div className={styles.workspace}>
      <header className={styles.headerRail}>
        <div>
          <span className={styles.eyebrow}>Enterprise Client Hub</span>
          <h1 className={styles.title}>Client Hub Control Center</h1>
        </div>
      </header>

      <div className={styles.errorBox} role="alert">
        <div>
          <strong>Unable to load the Client Hub Control Center.</strong>
          {error.digest ? <span> Reference: {error.digest}</span> : null}
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button type="button" className={styles.retryBtn} onClick={reset}>
            Try again
          </button>
          <Link href="/admin" className={styles.retryBtn} style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>
            Back to overview
          </Link>
        </div>
      </div>
    </div>
  );
}
