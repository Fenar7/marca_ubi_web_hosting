'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import styles from './HubFeedback.module.scss';

/** Data failures refresh the server payload. Render failures retry their nearest error boundary. */
export function HubRecovery({ project, digest, reset }: { project?: boolean; digest?: string; reset?: () => void }) {
  const router = useRouter();
  return (
    <section className={styles.feedback} role="alert">
      <h1>{project ? 'Project workspace unavailable' : 'Client Hub unavailable'}</h1>
      <p>We couldn’t load {project ? 'this project' : 'your portfolio'}. Try again to request the latest data.</p>
      {digest && <p>Support reference <code>{digest}</code></p>}
      <div className={styles.actions}>
        <button type="button" onClick={reset ?? (() => router.refresh())}>Try again</button>
        <Link href={project ? '/admin/client-hub' : '/admin'}>{project ? 'Client portfolio' : 'Admin overview'}</Link>
      </div>
    </section>
  );
}
