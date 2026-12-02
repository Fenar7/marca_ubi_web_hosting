'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import styles from './ingestion.module.scss';

/**
 * Route-level editorial error boundary for `/admin/ingestion`.
 * Retains navigation recovery without exposing stack traces or database internals.
 */
export default function InquiriesError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.ReactElement {
  useEffect(() => {
    console.error('[inquiries] Workspace rendering failed', {
      reference: error.digest ?? 'unavailable',
    });
  }, [error]);

  return (
    <section className={styles.errorBanner} role="alert">
      <h1>Inquiries could not be loaded</h1>
      <p>
        Something interrupted loading the inquiry inbox. Try again, or return to
        the overview while navigation remains available.
      </p>
      <div className={styles.errorActions}>
        <button type="button" className={styles.retryButton} onClick={reset}>
          Retry
        </button>
        <Link href="/admin" className={styles.secondaryLink}>
          Back to Overview
        </Link>
      </div>
      {error.digest && (
        <p className={styles.digest}>Reference: {error.digest}</p>
      )}
    </section>
  );
}
