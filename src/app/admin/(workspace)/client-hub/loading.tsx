import React from 'react';
import styles from './ClientHub.module.scss';

export default function ClientHubLoading(): React.ReactElement {
  return (
    <div className={styles.workspace} role="status" aria-busy="true">
      <header className={styles.headerRail}>
        <div>
          <span className={styles.eyebrow}>Enterprise Client Hub</span>
          <h1 className={styles.title}>Client Hub Control Center</h1>
          <p className={styles.subtitle}>Loading project hubs, SLA escalations, and audit logs...</p>
        </div>
      </header>
      <div className={styles.skeletonStrip} aria-hidden="true" />
      <div className={styles.skeletonTabs} aria-hidden="true" />
      <div className={styles.skeletonBody} aria-hidden="true" />
    </div>
  );
}
