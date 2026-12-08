import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

type CallerState = 'signed_out' | 'error' | 'missing' | 'suspended' | 'client';
let callerState: CallerState = 'signed_out';
let reads = 0;
const output = path.join(tmpdir(), `marca-admin-layout-${randomUUID()}.cjs`);
let layout: (props: { children: string }) => Promise<{ type: unknown; props: Record<string, unknown> }>;

before(async () => {
  await build({
    entryPoints: ['src/app/admin/(workspace)/layout.tsx'],
    outfile: output,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    loader: { '.scss': 'empty' },
    plugins: [{
      name: 'isolate-layout-boundaries',
      setup(builder) {
        builder.onResolve({ filter: /^@\/app\/lib\/supabase\/server$/ }, () => ({ path: 'caller', namespace: 'route-test' }));
        builder.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'navigation', namespace: 'route-test' }));
        builder.onResolve({ filter: /AdminWorkspaceShell$/ }, () => ({ path: 'shell', namespace: 'route-test' }));
        builder.onResolve({ filter: /navigationConfig$/ }, () => ({ path: 'config', namespace: 'route-test' }));
        builder.onResolve({ filter: /actions\/admin-notifications$/ }, () => ({ path: 'notifications', namespace: 'route-test' }));
        builder.onLoad({ filter: /.*/, namespace: 'route-test' }, (args) => ({
          contents: args.path === 'caller'
            ? 'export const getCachedCallerProfile = async () => globalThis.__routeLayoutCaller();'
            : args.path === 'navigation'
              ? 'export const redirect = (path) => { throw new Error("redirect:" + path); };'
              : args.path === 'shell'
                ? 'export const AdminWorkspaceShell = () => null;'
                : args.path === 'config'
                  ? 'export const isTabAuthorized = () => false;'
                  : 'export const getAdminHubNotificationsSummaryAction = async () => ({ total: 0 });',
        }));
      },
    }],
  });
  const testGlobal = globalThis as typeof globalThis & { __routeLayoutCaller?: () => unknown };
  testGlobal.__routeLayoutCaller = () => ({
    supabase: { from: () => { reads++; throw new Error('Protected data read unexpectedly'); } },
    user: callerState === 'signed_out' ? null : { id: 'actor', email: 'actor@example.test', app_metadata: { role: 'admin' } },
    profile: callerState === 'missing' || callerState === 'error' || callerState === 'signed_out'
      ? null
      : { role: callerState === 'client' ? 'client' : 'admin', account_domain: callerState === 'client' ? 'client_hub' : 'internal_crm', status: callerState === 'suspended' ? 'suspended' : 'active' },
    error: callerState === 'error' ? { code: 'TEST_PROFILE_ERROR' } : null,
  });
  layout = createRequire(path.join(process.cwd(), 'package.json'))(output).default;
});

after(async () => {
  delete (globalThis as typeof globalThis & { __routeLayoutCaller?: () => unknown }).__routeLayoutCaller;
  await unlink(output).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; });
});

describe('Admin workspace caller boundary', { concurrency: false }, () => {
  it('does not trust an admin claim when the profile is missing or unavailable', async () => {
    for (const state of ['missing', 'error'] as const) {
      callerState = state;
      reads = 0;
      const result = await layout({ children: 'protected content' });
      assert.equal(result.type, 'main');
      assert.equal(result.props.role, 'alert');
      assert.equal(reads, 0);
    }
  });

  it('redirects signed-out, suspended, and client-domain callers before reading workspace data', async () => {
    for (const [state, destination] of [
      ['signed_out', '/admin/login?next=%2Fadmin'],
      ['suspended', '/admin/login?error=account_suspended'],
      ['client', '/hub'],
    ] as const) {
      callerState = state;
      reads = 0;
      await assert.rejects(() => layout({ children: 'protected content' }), (error: Error) => error.message === `redirect:${destination}`);
      assert.equal(reads, 0);
    }
  });
});
