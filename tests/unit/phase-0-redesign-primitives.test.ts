import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Phase 0 (Editorial Operations Desk foundations) contract tests.
 *
 * These pin the five shared primitives and the viz token ladder they depend
 * on. The primitives are the load-bearing surface of the admin redesign: if a
 * primitive drifts back to hardcoded hex, boxed card grids, invented arrows
 * without data, or tab-trap controls, every page built on it drifts with it.
 * Source-contract assertions (reading the file text) are used deliberately —
 * the same convention as the other phase suites — because the failure modes
 * are styling and markup contracts, not runtime behaviour.
 */

const PRIMITIVES_DIR = 'src/app/admin/components/primitives';

const PRIMITIVE_FILES = [
  'PageHeader',
  'NumbersStrip',
  'DataTable',
  'SegmentedControl',
  'EmptyState',
] as const;

function read(relativePath: string): string {
  return fs.readFileSync(path.resolve(relativePath), 'utf8');
}

describe('Phase 0: Editorial Operations Desk primitives', () => {
  it('ships all five primitives with paired SCSS modules', () => {
    for (const name of PRIMITIVE_FILES) {
      assert.ok(
        fs.existsSync(path.resolve(PRIMITIVES_DIR, `${name}.tsx`)),
        `missing primitive ${name}.tsx`,
      );
      assert.ok(
        fs.existsSync(path.resolve(PRIMITIVES_DIR, `${name}.module.scss`)),
        `missing primitive stylesheet ${name}.module.scss`,
      );
    }
  });

  it('keeps every primitive stylesheet 100% tokenized (zero hardcoded hex)', () => {
    for (const name of PRIMITIVE_FILES) {
      const css = read(`${PRIMITIVES_DIR}/${name}.module.scss`);
      const hexMatches = css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
      assert.equal(
        hexMatches.length,
        0,
        `${name}.module.scss must not hardcode hex values (found ${hexMatches.join(', ')}); colours ride the admin token contract`,
      );
    }
  });

  it('defines the tonal viz ladder the design law depends on', () => {
    const tokens = read('src/app/admin/styles/tokens.scss');
    for (const token of [
      '--admin-viz-tone-1',
      '--admin-viz-tone-2',
      '--admin-viz-tone-3',
      '--admin-viz-tone-4',
      '--admin-viz-tone-5',
      '--admin-viz-negative',
      '--admin-viz-grid',
      '--admin-row-height',
    ]) {
      assert.ok(
        tokens.includes(`${token}:`),
        `tokens.scss must define ${token} — charts and ledger rows resolve their ink/grey language from the ladder`,
      );
    }
  });

  it('PageHeader renders exactly one h1 and omits empty slots from the DOM', () => {
    const source = read(`${PRIMITIVES_DIR}/PageHeader.tsx`);
    assert.equal((source.match(/<h1/g) ?? []).length, 1, 'the page masthead owns the single page heading');
    assert.ok(source.includes('{lede ?'), 'lede must be conditionally rendered, never an empty paragraph');
    assert.ok(source.includes('{actions ?'), 'actions slot must be omitted from the DOM when absent');
  });

  it('NumbersStrip renders a semantic delta with a trend union, never raw arrows', () => {
    const source = read(`${PRIMITIVES_DIR}/NumbersStrip.tsx`);
    assert.ok(source.includes("'improvement'") && source.includes("'decline'") && source.includes("'flat'"), 'delta trend must be a semantic union so falling metrics can render as improvement (e.g. cycle time down)');
    assert.ok(source.includes('caption?'), 'strip cells carry the comparison/measurement caption next to the number');
    assert.ok(
      (read(`${PRIMITIVES_DIR}/NumbersStrip.module.scss`).includes('tabular-nums')),
      'strip numerals must be tabular so ledger columns align',
    );
  });

  it('DataTable right-aligns end columns on tabular numerals', () => {
    const source = read(`${PRIMITIVES_DIR}/DataTable.tsx`);
    assert.ok(source.includes("'start' | 'end'"), 'column alignment union must keep money columns end-aligned');
    const css = read(`${PRIMITIVES_DIR}/DataTable.module.scss`);
    assert.ok(css.includes('tabular-nums'), 'table numerals must be tabular');
  });

  it('SegmentedControl is an ARIA radiogroup with arrow-key roving focus', () => {
    const source = read(`${PRIMITIVES_DIR}/SegmentedControl.tsx`);
    assert.ok(source.includes('radiogroup'), 'segmented filters use the radiogroup contract (refining one view), not tablist');
    assert.ok(source.includes('aria-checked'), 'roving selection must be exposed via aria-checked');
    assert.ok(
      source.includes("'ArrowRight'") && source.includes("'ArrowLeft'"),
      'arrow keys must move and commit selection with a single tab stop (no tab trap)',
    );
    const css = read(`${PRIMITIVES_DIR}/SegmentedControl.module.scss`);
    assert.ok(css.includes('var(--admin-row-height)'), 'segments must meet the 44px row-height token (touch targets)');
  });

  it('EmptyState teaches the next step and never implies data that does not exist', () => {
    const source = read(`${PRIMITIVES_DIR}/EmptyState.tsx`);
    assert.ok(!source.includes('<h2') && !source.includes('<h3'), 'empty-state title is a paragraph so the page heading outline stays with the PageHeader h1');
    assert.ok(source.includes('description'), 'empty states must explain the surface condition in one teaching line');
    assert.ok(source.includes('{action ?'), 'next-step action slot is conditional and server-safe (ReactNode, not onClick)');
  });
});
