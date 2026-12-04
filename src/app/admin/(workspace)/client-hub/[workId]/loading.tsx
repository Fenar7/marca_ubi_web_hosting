import React from 'react';
import styles from './ClientHubDetail.module.scss';

export default function ClientHubDetailLoading(): React.ReactElement {
  return (
    <div className={styles.pageShell} role="status" aria-busy="true">
      <div className={styles.skeletonBlock} style={{ height: 48 }} aria-hidden="true" />
      <div className={styles.skeletonBlock} style={{ height: 120 }} aria-hidden="true" />
      <div className={styles.skeletonBlock} style={{ height: 44 }} aria-hidden="true" />
      <div className={styles.skeletonBlock} style={{ height: 320 }} aria-hidden="true" />
    </div>
  );
}
