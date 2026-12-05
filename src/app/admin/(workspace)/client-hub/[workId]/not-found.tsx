import React from 'react';
import Link from 'next/link';
import styles from './ClientHubDetail.module.scss';

export default function ClientHubDetailNotFound(): React.ReactElement {
  return (
    <div className={styles.pageShell}>
      <section className={styles.surfaceCard} aria-labelledby="hub-not-found-title">
        <span className={`${styles.statusPill} ${styles.statusPillNeutral}`} role="status">
          404: Client Hub Not Found
        </span>
        <h1 id="hub-not-found-title" className={styles.heroTitle}>
          Project Client Hub unavailable
        </h1>
        <p className={styles.cardDesc}>
          This project Client Hub record could not be found, or you do not have permission to view it.
        </p>
        <div className={styles.actionCluster}>
          <Link href="/admin/client-hub" className={styles.primaryBtn} style={{ textDecoration: 'none' }}>
            Back to Client Hubs
          </Link>
          <Link href="/admin/works" className={styles.secondaryLink}>
            View Client Works
          </Link>
        </div>
      </section>
    </div>
  );
}
