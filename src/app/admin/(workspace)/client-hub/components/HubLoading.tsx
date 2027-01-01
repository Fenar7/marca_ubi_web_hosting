import styles from './HubFeedback.module.scss';

/** Keep a stable header, facts and register footprint while the server streams the route. */
export function HubLoading({ project }: { project?: boolean }) {
  return (
    <section className={styles.feedback} aria-busy="true" aria-label={project ? 'Loading project workspace' : 'Loading Client Hub'}>
      <h1>{project ? 'Project workspace' : 'Client Hub'}</h1>
      <div aria-hidden="true" className={styles.placeholder}>
        <div className={project ? styles.brief : styles.portfolio}><i /><i /><i /></div>
        <div className={styles.rows}><i /><i /><i /></div>
      </div>
    </section>
  );
}
