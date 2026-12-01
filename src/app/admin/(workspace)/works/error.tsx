'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import styles from './works.module.scss';

/** Inline recovery boundary for /admin/works without exposing internal stack traces. */
export default function WorksError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.ReactElement {
  useEffect(() => {
    console.error('[works] Route rendering failed', {
      digest: error.digest ?? 'unavailable',
    });
  }, [error]);

  return (
    <div className={styles.worksWorkspace}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.heading}>Client works</h1>
          <p className={styles.subheading}>
            Manage active client deliverables, milestone progress, and account leadership.
          </p>
        </div>
      </header>
      <div className={styles.dataError} role="alert">
        <div>
          <strong>Client works could not be loaded.</strong>
          {error.digest ? <span> Reference: {error.digest}</span> : null}
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" onClick={reset}>
            Try again
          </button>
          <Link href="/admin">Back to overview</Link>
        </div>
      </div>
    </div>
  );
}
