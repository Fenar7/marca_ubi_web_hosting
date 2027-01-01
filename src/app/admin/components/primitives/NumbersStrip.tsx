/**
 * @file NumbersStrip.tsx
 * @description Editorial Operations Desk primitive: a single-row metrics
 *              strip. Hairline-separated ledger cells (never boxed cards),
 *              each holding a label, a tabular-numeral value, an optional
 *              delta against the previous period and an optional caption.
 *              Purely presentational: it never fetches, derives, rounds or
 *              formats numbers itself; the caller owns the math so the
 *              ledger stays honest and testable.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import styles from './NumbersStrip.module.scss';

export type NumbersStripTrend = 'improvement' | 'decline' | 'flat';

export interface NumbersStripDelta {
  /**
   * Semantic direction versus the previous period. The caller maps raw
   * movement onto improvement or decline because "down" is good for metrics
   * such as SLA breaches; the strip must not infer tone from the sign.
   */
  trend: NumbersStripTrend;
  /** Pre-formatted signed delta text, e.g. "+4.2%" or "-12 min". */
  text: string;
  /** Optional spoken expansion, e.g. "up from 82% last period". */
  detail?: string;
}

export interface NumbersStripItem {
  /**
   * Metric label; doubles as the React key, so labels must be unique per
   * strip or React will collide the cells.
   */
  label: string;
  /** Pre-formatted display value; rendered with tabular numerals. */
  value: string;
  delta?: NumbersStripDelta;
  /** Optional context line (comparison period, measurement basis) in muted ink. */
  caption?: string;
}

export interface NumbersStripProps {
  /** Metric cells in reading order. */
  items: NumbersStripItem[];
}

const TREND_GLYPH: Record<NumbersStripTrend, string> = {
  improvement: '↑',
  decline: '↓',
  flat: '→',
};

const TREND_CLASS: Record<NumbersStripTrend, string> = {
  improvement: styles.deltaImprovement,
  decline: styles.deltaDecline,
  flat: styles.deltaFlat,
};

/**
 * Metrics strip primitive.
 *
 * Architectural rationale: deltas are semantic (improvement, decline, flat),
 * not directional. A falling SLA-breach count is an improvement and must
 * render in secondary ink, while a genuine decline renders through
 * --admin-viz-negative so the single red token stays reserved for harm
 * signals (negative delta, SLA breach, destructive). The directional glyph is
 * aria-hidden because the signed text and the optional spoken detail already
 * carry the meaning for assistive technology.
 *
 * Edge cases: renders null for an empty item list. Callers must use the
 * EmptyState primitive to teach the user why a surface has no numbers, never
 * an empty hairline frame that implies missing data.
 */
export function NumbersStrip({
  items,
}: NumbersStripProps): React.ReactElement | null {
  if (items.length === 0) {
    return null;
  }

  return (
    <dl className={styles.strip}>
      {items.map((item) => (
        <div className={styles.cell} key={item.label}>
          <dt className={styles.label}>{item.label}</dt>
          <dd className={styles.value}>{item.value}</dd>
          {item.delta ? (
            <dd
              className={`${styles.delta} ${TREND_CLASS[item.delta.trend]}`}
              title={item.delta.detail ?? item.delta.text}
            >
              <span className={styles.deltaGlyph} aria-hidden="true">
                {TREND_GLYPH[item.delta.trend]}
              </span>
              <span>{item.delta.text}</span>
              {item.delta.detail ? (
                <span className={styles.srOnly}>{item.delta.detail}</span>
              ) : null}
            </dd>
          ) : null}
          {item.caption ? (
            <dd className={styles.caption}>{item.caption}</dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}

export default NumbersStrip;
