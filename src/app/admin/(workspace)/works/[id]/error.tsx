'use client';

/**
 * @file error.tsx
 * @description Route error boundary for /admin/works/[id] matching Editorial Light recovery tokens.
 */

import React, { useEffect } from 'react';
import Link from 'next/link';
import styles from './WorkDetail.module.scss';

export default function WorkDetailError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.ReactElement {
  useEffect(() => {
    console.error('[ClientWorkDetailError] Route error boundary triggered:', {
      digest: error.digest,
      message: error.message,
    });
  }, [error]);

  return (
    <div className={styles.pageShell}>
      <div className={styles.errorBanner} role="alert">
        <div>
          <strong className={styles.errorTitle}>Could not open client project</strong>
          <p className={styles.errorText}>
            The project record could not be loaded cleanly. Try reloading or return to Client Works.
          </p>
        </div>
        <div className={styles.errorActions}>
          <button type="button" className={styles.secondaryButton} onClick={reset}>
            Retry
          </button>
          <Link href="/admin/works" className={styles.secondaryButton}>
            Back to Client Works
          </Link>
        </div>
      </div>
    </div>
  );
}
