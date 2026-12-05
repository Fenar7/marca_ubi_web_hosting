import React from 'react';
import styles from './ClientHubDetail.module.scss';

export default function ClientHubDetailLoading(): React.ReactElement {
  return (
    <div className={styles.consoleShell} role="status" aria-busy="true" aria-label="Loading project Client Hub console">
      <aside className={styles.leftRail}>
        <div className={styles.skeletonBlock} style={{ height: 44 }} aria-hidden="true" />
        <div className={styles.skeletonBlock} style={{ height: 220, borderRadius: 16 }} aria-hidden="true" />
        <div className={styles.skeletonBlock} style={{ height: 280 }} aria-hidden="true" />
      </aside>
      <main className={styles.mainStage}>
        <div className={styles.skeletonBlock} style={{ height: 76 }} aria-hidden="true" />
        <div className={styles.telemetryStrip}>
          <div className={styles.skeletonBlock} style={{ height: 108 }} aria-hidden="true" />
          <div className={styles.skeletonBlock} style={{ height: 108 }} aria-hidden="true" />
          <div className={styles.skeletonBlock} style={{ height: 108 }} aria-hidden="true" />
          <div className={styles.skeletonBlock} style={{ height: 108 }} aria-hidden="true" />
        </div>
        <div className={styles.commandGrid}>
          <div className={styles.skeletonBlock} style={{ height: 340 }} aria-hidden="true" />
          <div className={styles.skeletonBlock} style={{ height: 340 }} aria-hidden="true" />
        </div>
      </main>
    </div>
  );
}
