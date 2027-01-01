'use client';

/**
 * @file SegmentedControl.tsx
 * @description Editorial Operations Desk primitive: the segmented filter
 *              control. Implemented as an ARIA radiogroup with a roving
 *              tabindex: segments refine the same view in place, they do not
 *              swap panel content, so tablist semantics (which promise
 *              Tab-key traversal and aria-controls panel wiring) would be the
 *              wrong contract. Arrow keys move and commit selection, Home and
 *              End jump to the ends, and Space activates the focused segment
 *              through native button behaviour.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useRef } from 'react';
import styles from './SegmentedControl.module.scss';

export interface SegmentedOption {
  /** Stable identity reported by onChange. */
  value: string;
  /** Visible label: keep it to one or two words to protect the 44px targets. */
  label: string;
}

export interface SegmentedControlProps {
  /** Accessible name for the group, required by the radiogroup pattern. */
  label: string;
  /** Segments in reading order. */
  options: SegmentedOption[];
  /** Controlled selected value. */
  value: string;
  /** Called with the newly selected value on click or arrow-key commit. */
  onChange: (value: string) => void;
}

/**
 * Segmented filter control.
 *
 * Emphasis decision: the selected segment uses pure ink emphasis (primary
 * ink on --admin-surface-active plus a weight shift) and NOT the 2px accent
 * underline. The brand red is reserved by the design law for primary CTA,
 * negative delta, SLA breach and destructive actions; most segmented controls
 * are secondary view filters, so a red underline on every strip would dilute
 * the one red signal and read as noise. A page whose segmented control truly
 * is the primary selection may layer its own emphasis on top.
 *
 * Edge cases: a `value` that matches no option leaves the group with nothing
 * selected but still keyboard-reachable (the first segment keeps a fallback
 * tab stop, so the group can never become a tab trap). Arrow navigation
 * follows LTR reading order, matching the LTR-only admin workspace.
 */
export function SegmentedControl({
  label,
  options,
  value,
  onChange,
}: SegmentedControlProps): React.ReactElement {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const hasSelection = options.some((option) => option.value === value);

  const commitAndFocus = (index: number) => {
    const next = options[index];
    if (!next) {
      return;
    }
    onChange(next.value);
    rootRef.current
      ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
      [index]?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = options.findIndex((option) => option.value === value);
    let nextIndex: number;

    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % options.length;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        nextIndex =
          currentIndex < 0
            ? options.length - 1
            : (currentIndex - 1 + options.length) % options.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = options.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    if (nextIndex !== currentIndex) {
      commitAndFocus(nextIndex);
    } else {
      rootRef.current
        ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
        [nextIndex]?.focus();
    }
  };

  return (
    <div
      ref={rootRef}
      role="radiogroup"
      aria-label={label}
      className={styles.segmented}
      onKeyDown={handleKeyDown}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        const focusInitial = selected || (!hasSelection && index === 0);
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={focusInitial ? 0 : -1}
            className={
              selected
                ? `${styles.segment} ${styles.segmentSelected}`
                : styles.segment
            }
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export default SegmentedControl;
