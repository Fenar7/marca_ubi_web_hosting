import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const launcher = require('../../scripts/dev-launcher.js') as {
  buildStartupDiagnostics(input: {
    rootDir: string;
    port: number;
    distRel: string;
    revision: string;
    freeBytes: number;
    totalBytes: number;
  }): { lines: string[]; lowMemory: boolean };
  resolveGitRevision(root: string, git: (command: string, args: string[]) => string): string;
};

describe('development launcher diagnostics', () => {
  it('reports the actual startup scope and warns without blocking when memory is low', () => {
    const result = launcher.buildStartupDiagnostics({
      rootDir: 'C:\\workspace', port: 3003, distRel: '.next', revision: 'work/branch',
      freeBytes: 512 * 1024 ** 2, totalBytes: 8 * 1024 ** 3,
    });
    assert.equal(result.lowMemory, true);
    assert.ok(result.lines.some((line) => line.includes('C:\\workspace')));
    assert.ok(result.lines.some((line) => line.includes('work/branch')));
    assert.ok(result.lines.some((line) => line.includes('3003') && line.includes('.next')));
    assert.ok(result.lines.some((line) => line.includes('0.5 GiB of 8.0 GiB')));
  });

  it('does not issue a low-memory warning for healthy or unavailable readings', () => {
    const input = { rootDir: '/workspace', port: 3011, distRel: '.next-e2e', revision: 'unavailable' };
    assert.equal(launcher.buildStartupDiagnostics({ ...input, freeBytes: 2 * 1024 ** 3, totalBytes: 8 * 1024 ** 3 }).lowMemory, false);
    const missing = launcher.buildStartupDiagnostics({ ...input, freeBytes: Number.NaN, totalBytes: 0 });
    assert.equal(missing.lowMemory, false);
    assert.ok(missing.lines.some((line) => line.includes('memory: unavailable')));
  });

  it('handles detached checkouts and missing Git without blocking startup', () => {
    const detached = launcher.resolveGitRevision('/workspace', (_command, args) => {
      if (args.includes('symbolic-ref')) throw new Error('detached');
      return 'abc1234\n';
    });
    assert.equal(detached, 'detached abc1234');
    assert.equal(launcher.resolveGitRevision('/workspace', () => { throw new Error('unavailable'); }), 'unavailable');
    assert.equal(launcher.resolveGitRevision('/workspace', () => 'branch\nname'), 'branch?name');
  });
});
