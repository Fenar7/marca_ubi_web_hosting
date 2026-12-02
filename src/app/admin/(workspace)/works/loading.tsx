import styles from './works.module.scss';

/** Structured loading skeleton preserving heading, KPI ribbon, toolbar, and table footprint. */
export default function LoadingClientWorks() {
  return (
    <div className={styles.worksWorkspace} role="status" aria-busy="true">
      <div className={styles.header}>
        <div>
          <h1 className={styles.heading}>Client works</h1>
          <p className={styles.subheading}>Loading client projects and delivery stages...</p>
        </div>
      </div>
      <div className={styles.skeletonPage} aria-hidden="true">
        <div className={styles.skeletonRibbon}>
          <div className={styles.skeletonCard} />
          <div className={styles.skeletonCard} />
          <div className={styles.skeletonCard} />
          <div className={styles.skeletonCard} />
        </div>
        <div className={styles.skeletonToolbar} />
        <div className={styles.skeletonTable} />
      </div>
    </div>
  );
}
