/**
 * @file EmptyState.tsx
 * @description Editorial Operations Desk primitive: the teaching empty state.
 * States the fact plainly, explains the surface condition in one line and
 * offers the next-step action. Renders nothing decorative (no skeleton rows,
 * no illustration, no sample data) so an empty surface never implies data the
 * ledger does not have. The title is a paragraph, not a heading, so the page
 * heading outline stays with the PageHeader h1.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import styles from './EmptyState.module.scss';

export interface EmptyStateProps {
  /** The plain fact, e.g. "No leads match this filter". */
  title: string;
  /** One teaching line: why it is empty and what the user can do next. */
  description: string;
  /** Optional next-step action (a button or link node), rendered quiet. */
  action?: React.ReactNode;
}

/**
 * Empty-state primitive.
 *
 * Architectural rationale: the action is a ReactNode slot rather than an
 * onClick prop so the component stays server-safe; pages pass a client
 * button or next/link and this surface never crosses the client boundary for
 * want of state. The slot's stylesheet styles direct button/link descendants
 * as the quiet hairline next step, so callers cannot accidentally render the
 * red CTA treatment in an empty state.
 */
export function EmptyState({
  title,
  description,
  action,
}: EmptyStateProps): React.ReactElement {
  return (
    <section className={styles.emptyState}>
      <p className={styles.title}>{title}</p>
      <p className={styles.description}>{description}</p>
      {action ? <div className={styles.action}>{action}</div> : null}
    </section>
  );
}

export default EmptyState;
