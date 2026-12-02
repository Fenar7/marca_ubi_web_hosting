/**
 * @file loading.tsx
 * @description Structured Editorial Light skeleton for /admin/works/[id].
 */

import React from 'react';
import styles from './WorkDetail.module.scss';

export default function WorkDetailLoading(): React.ReactElement {
  return (
    <div className={styles.pageShell} aria-busy="true" aria-label="Loading project details">
      <div className={styles.skeletonBar} style={{ width: '180px', height: '36px' }} />
      <div className={styles.skeletonHeader} />
      <div className={styles.skeletonSummaryGrid}>
        <div className={styles.skeletonCard} />
        <div className={styles.skeletonCard} />
        <div className={styles.skeletonCard} />
      </div>
      <div className={styles.workspaceGrid}>
        <div className={styles.skeletonPanelLg} />
        <div className={styles.skeletonPanelSm} />
      </div>
    </div>
  );
}
