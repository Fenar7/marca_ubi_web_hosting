/**
 * @file DataTable.tsx
 * @description Editorial Operations Desk primitive: the presentational ledger
 *              table. Fixed 44px row rhythm on the touch-target grid,
 *              single-line cells with ellipsis and tooltip, right-aligned
 *              tabular-numeral columns for money and counts, header on the
 *              muted surface, row hover tint, and per-row actions revealed on
 *              hover/focus-within while staying permanently tabbable for
 *              keyboard users. Zero data logic: no fetching, sorting,
 *              pagination or selection. Pages own behaviour; this owns the
 *              ledger look.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import styles from './DataTable.module.scss';

export type DataTableAlign = 'start' | 'end';

export interface DataTableColumn<Row> {
  /** Stable column key; also the default accessor for plain-value cells. */
  key: string;
  /** Header label. */
  label: string;
  /**
   * 'end' right-aligns the cell and pins tabular numerals: money, counts,
   * deltas. Everything else reads left-aligned in the ledger.
   */
  align?: DataTableAlign;
  /** Optional CSS width ('24ch', '18%') honoured by the fixed table layout. */
  width?: string;
  /**
   * Custom cell renderer; when omitted the cell prints String(row[key]).
   * Returning null renders an intentionally empty cell.
   */
  render?: (row: Row) => React.ReactNode;
  /** Plain-text ellipsis tooltip; defaults to the printed value of plain cells. */
  getTitle?: (row: Row) => string;
}

export interface DataTableProps<Row> {
  /** Column definitions in display order. */
  columns: DataTableColumn<Row>[];
  /** Ledger rows in display order; rendering never reorders or filters them. */
  rows: Row[];
  /** Stable React key per row: use entity ids, never the array index. */
  getRowKey: (row: Row) => string;
  /** Screen-reader caption naming the ledger. */
  caption?: string;
  /**
   * Slot rendered instead of the table when rows is empty. Pair with the
   * EmptyState primitive so the surface teaches state plus next step; an
   * absent slot renders an empty ledger frame.
   */
  emptyState?: React.ReactNode;
  /**
   * Optional action cluster per row. The cell stays in the tab order at all
   * times and is revealed on row hover or focus-within, so keyboard users
   * never lose access to the actions mouse users see on hover.
   */
  rowActions?: (row: Row) => React.ReactNode;
}

/**
 * Resolves the plain-text fallback for a column. The cast runs through
 * `unknown` into an index-signature view so the generic stays unconstrained
 * without `any`; nullish values print as an empty cell rather than the
 * string "undefined".
 */
function plainCellText<Row>(row: Row, key: string): string {
  const raw = (row as unknown as Record<string, unknown>)[key];
  return raw === null || raw === undefined ? '' : String(raw);
}

/**
 * Ledger table primitive.
 *
 * Architectural rationale: the fixed table layout gives every column a
 * predictable share so single-line ellipsis cells behave consistently as the
 * viewport narrows; width hints are passed through to the colgroup. Header
 * and hover surfaces are tokens, rows close with hairlines instead of zebra
 * striping or shadows, and end-aligned columns bind tabular numerals so
 * money columns align digit-for-digit down the ledger.
 *
 * Edge cases: an empty rows array swaps the table for the emptyState slot so
 * pages can teach the state instead of shipping an empty grid; a missing
 * rowActions render prop removes the actions column entirely, keeping the
 * fixed column arithmetic intact.
 */
export function DataTable<Row>({
  columns,
  rows,
  getRowKey,
  caption,
  emptyState,
  rowActions,
}: DataTableProps<Row>): React.ReactElement {
  if (rows.length === 0) {
    return <div className={styles.ledger}>{emptyState}</div>;
  }

  return (
    <div className={styles.ledger}>
      <table className={styles.table}>
        {caption ? (
          <caption className={styles.caption}>{caption}</caption>
        ) : null}
        <colgroup>
          {columns.map((column) => (
            <col
              key={column.key}
              style={column.width ? { width: column.width } : undefined}
            />
          ))}
          {rowActions ? <col className={styles.actionsColumn} /> : null}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={
                  column.align === 'end'
                    ? `${styles.headerCell} ${styles.cellEnd}`
                    : styles.headerCell
                }
              >
                {column.label}
              </th>
            ))}
            {rowActions ? (
              <th scope="col" className={styles.actionsHeader}>
                <span className={styles.srOnly}>Actions</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={getRowKey(row)} className={styles.row}>
              {columns.map((column) => {
                const printed = column.render
                  ? column.render(row)
                  : plainCellText(row, column.key);
                const title = column.getTitle
                  ? column.getTitle(row)
                  : column.render
                    ? undefined
                    : plainCellText(row, column.key);
                return (
                  <td
                    key={column.key}
                    title={title}
                    className={
                      column.align === 'end'
                        ? `${styles.cell} ${styles.cellEnd}`
                        : styles.cell
                    }
                  >
                    {printed}
                  </td>
                );
              })}
              {rowActions ? (
                <td className={styles.actionsCell}>{rowActions(row)}</td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default DataTable;
