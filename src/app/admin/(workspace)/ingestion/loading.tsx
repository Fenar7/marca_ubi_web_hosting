import styles from './ingestion.module.scss';

/** Route loading skeleton matching the Inquiries masthead, 4 KPI cards, toolbar, and table footprint. */
export default function LoadingInquiries() {
  return (
    <div
      className={styles.loading}
      role="status"
      aria-label="Loading inquiries"
    >
      <div className={styles.loadingHeader}>
        <div>
          <h1>Inquiries</h1>
          <p>Loading the commercial intake queue...</p>
        </div>
        <div className={styles.buttonSkeleton} aria-hidden="true" />
      </div>

      <div className={styles.kpiGrid} aria-hidden="true">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className={styles.kpiSkeleton}>
            <div className={styles.skeletonLineShort} />
            <div className={styles.skeletonValue} />
            <div className={styles.skeletonLineMed} />
          </div>
        ))}
      </div>

      <div className={styles.surfaceSkeleton} aria-hidden="true">
        <div className={styles.toolbarSkeleton}>
          <div className={styles.skeletonPill} />
          <div className={styles.skeletonSearch} />
        </div>
        <div className={styles.rowsSkeleton}>
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className={styles.rowSkeleton} />
          ))}
        </div>
      </div>
    </div>
  );
}
