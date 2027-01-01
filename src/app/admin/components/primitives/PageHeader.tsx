/**
 * @file PageHeader.tsx
 * @description Editorial Operations Desk primitive: the shared page masthead.
 * Renders exactly one h1 with an optional lede and an optional right-aligned
 * action slot, closed by a hairline rule so every admin surface opens with
 * the same quiet, ledgered rhythm.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import styles from './PageHeader.module.scss';

export interface PageHeaderProps {
  /** The page title. Exactly one h1 per page, so never nest headings in the slots. */
  title: string;
  /** Optional one-line lede in secondary ink stating what the surface does. */
  lede?: string;
  /** Optional right-aligned action cluster (buttons, links, select filters). */
  actions?: React.ReactNode;
}

/**
 * Page masthead primitive.
 *
 * Architectural rationale: the h1 remains the single heading on the page so
 * screen-reader heading navigation lands on one target; the lede is a
 * paragraph, never a second heading. Spacing rides the shell gutter token so
 * the masthead tracks the responsive page margins, and the closing hairline
 * replaces drop shadows per the design law (hairlines over shadows).
 *
 * Edge cases: the actions slot is omitted from the DOM entirely when absent,
 * so pages without actions render no empty flex column and the title keeps
 * the full row width. The component is server-rendered; the actions slot must
 * receive already-interactive nodes because it holds no state.
 */
export function PageHeader({
  title,
  lede,
  actions,
}: PageHeaderProps): React.ReactElement {
  return (
    <header className={styles.pageHeader}>
      <div className={styles.headingBlock}>
        <h1 className={styles.title}>{title}</h1>
        {lede ? <p className={styles.lede}>{lede}</p> : null}
      </div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </header>
  );
}

export default PageHeader;
