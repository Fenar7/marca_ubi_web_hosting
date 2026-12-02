/**
 * @file partition_firewall.test.ts
 * @description Sprint 0 Security Verification Suite (PRD EC #11 & EC #12):
 *              - Positive role allowlists (isCrmWriteRole, isCrmReadRole, isDeliveryStaffRole, isClientRole)
 *              - Edge Proxy domain partition firewall (internal_crm vs client_hub vs delivery_staff)
 *              - Fail-closed guards for missing rawRole and explicit empty allowed_tabs = []
 *              - Domain-scoped Open Redirect sanitization (CWE-601)
 *              - Route-scoped security headers in next.config.ts
 *              - Static regression sweep banning negative !== 'viewer' auth guards in refactored modules
 * @module tests/auth/partition_firewall
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import * as dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

// Next.js 16 SSR request storage checks globalThis.AsyncLocalStorage at module load time
if (typeof (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage === 'undefined') {
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
}

import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { NextRequest as NextRequestType } from 'next/server';
import nextConfig from '../../next.config';
import { sanitizeScopedRedirectUrl } from '../../src/app/lib/auth-redirect';
import {
  CRM_COMMERCIAL_ROLES,
  CRM_WRITE_ROLES,
  DELIVERY_STAFF_ROLES,
  hasPersonnelDirectoryAccess,
  isClientRole,
  isCrmReadRole,
  isCrmWriteRole,
  isDeliveryStaffRole,
} from '../../src/app/lib/team-permissions-config';
import {
  dashboardFeature,
  dashboardTab,
} from '../../src/app/admin/lib/dashboardContracts';
import { isTabAuthorized } from '../../src/app/admin/components/layout/navigationConfig';
import type { CurrentUserSession, CrmUserRole } from '../../src/types/crm';

function buildSupabaseAuthCookieName(): string {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://example.supabase.co';
  const ref = new URL(supabaseUrl).hostname.split('.')[0];
  return `sb-${ref}-auth-token`;
}

function buildFakeSessionCookieValue(): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: '00000000-0000-0000-0000-000000000099',
      role: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
    })
  ).toString('base64url');
  const fakeJwt = `${header}.${payload}.signature`;
  const session = {
    access_token: fakeJwt,
    refresh_token: 'mock-refresh-token',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer',
    user: {
      id: '00000000-0000-0000-0000-000000000099',
      aud: 'authenticated',
      role: 'authenticated',
      email: 'partition.test@marcaubi.com',
    },
  };
  return `base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`;
}

let NextRequestCtor: typeof NextRequestType;
let proxyFn: typeof import('../../src/proxy').proxy;

async function runProxyWithMockedUser(
  pathnameAndSearch: string,
  appMetadata: Record<string, unknown>,
  userMetadata: Record<string, unknown> = {}
): Promise<Response> {
  const cookieName = buildSupabaseAuthCookieName();
  const cookieValue = buildFakeSessionCookieValue();
  const req = new NextRequestCtor(`http://localhost:3000${pathnameAndSearch}`, {
    headers: {
      cookie: `${cookieName}=${cookieValue}`,
    },
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.includes('/auth/v1/user')) {
      return new Response(
        JSON.stringify({
          id: '00000000-0000-0000-0000-000000000099',
          aud: 'authenticated',
          role: 'authenticated',
          email: 'partition.test@marcaubi.com',
          app_metadata: appMetadata,
          user_metadata: userMetadata,
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }
      );
    }
    throw new Error(`Unexpected network fetch during partition test: ${urlStr}`);
  };

  try {
    return await proxyFn(req);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

describe('Client Hub Sprint 0: Security Baseline & Edge Partition Firewall', () => {
  before(async () => {
    ({ NextRequest: NextRequestCtor } = await import('next/server'));
    ({ proxy: proxyFn } = await import('../../src/proxy'));
  });
  describe('1. Positive Role Allowlists & TS Helper Hardening', () => {
    it('exports canonical constant tuples matching PRD role partitions', () => {
      assert.deepStrictEqual([...CRM_COMMERCIAL_ROLES], [
        'admin',
        'sales_manager',
        'sales_executive',
        'viewer',
      ]);
      assert.deepStrictEqual([...CRM_WRITE_ROLES], [
        'admin',
        'sales_manager',
        'sales_executive',
      ]);
      assert.deepStrictEqual([...DELIVERY_STAFF_ROLES], ['employee', 'freelancer']);
    });

    it('isCrmWriteRole only permits admin, sales_manager, and sales_executive', () => {
      assert.equal(isCrmWriteRole('admin'), true);
      assert.equal(isCrmWriteRole('sales_manager'), true);
      assert.equal(isCrmWriteRole('sales_executive'), true);

      for (const blocked of ['viewer', 'employee', 'freelancer', 'client', '', 'super_admin', null, undefined]) {
        assert.equal(isCrmWriteRole(blocked), false, `Expected ${String(blocked)} to be rejected`);
      }
    });

    it('isCrmReadRole rejects delivery staff, external clients, and missing values', () => {
      for (const allowed of ['admin', 'sales_manager', 'sales_executive', 'viewer']) {
        assert.equal(isCrmReadRole(allowed), true);
      }
      for (const blocked of ['employee', 'freelancer', 'client', '', null, undefined]) {
        assert.equal(isCrmReadRole(blocked), false);
      }
      assert.equal(isDeliveryStaffRole('employee'), true);
      assert.equal(isDeliveryStaffRole('freelancer'), true);
      assert.equal(isDeliveryStaffRole('client'), false);
      assert.equal(isClientRole('client'), true);
      assert.equal(isClientRole('viewer'), false);
    });

    it('fails closed in UI permission helpers when non-CRM roles supply forged tab arrays', () => {
      for (const forgedRole of ['employee', 'freelancer', 'client'] as unknown as CrmUserRole[]) {
        assert.equal(hasPersonnelDirectoryAccess(forgedRole, ['users', 'leads']), false);
        assert.equal(dashboardTab(forgedRole, ['leads', 'deals'], 'leads'), false);
        assert.equal(
          dashboardFeature(forgedRole, { can_view_financials: true, can_export_data: true }, 'can_view_financials'),
          false
        );

        const forgedSession: CurrentUserSession = {
          id: 'forged-user',
          name: 'Forged',
          email: 'forged@example.com',
          role: forgedRole,
          allowed_tabs: ['command_center', 'leads', 'users'],
        };
        assert.equal(isTabAuthorized('leads', forgedSession), false);
      }
    });
  });

  describe('2. Domain-Scoped Open Redirect Sanitization (CWE-601)', () => {
    it('blocks cross-portal redirect targets while preserving in-domain destinations', () => {
      assert.equal(sanitizeScopedRedirectUrl('/admin/leads', ['/hub'], '/hub'), '/hub');
      assert.equal(sanitizeScopedRedirectUrl('/hub/PRJ-101', ['/admin'], '/admin'), '/admin');
      assert.equal(
        sanitizeScopedRedirectUrl('/hub/PRJ-101?channel=design#thread-1', ['/hub'], '/hub'),
        '/hub/PRJ-101?channel=design#thread-1'
      );
      assert.equal(sanitizeScopedRedirectUrl('//evil.com/hub', ['/hub'], '/hub'), '/hub');
      assert.equal(sanitizeScopedRedirectUrl('/\\evil.com', ['/hub'], '/hub'), '/hub');
      assert.equal(sanitizeScopedRedirectUrl('javascript:alert(1)', ['/hub'], '/hub'), '/hub');
      assert.equal(sanitizeScopedRedirectUrl('/admin/%0d%0aSet-Cookie:x=1', ['/admin'], '/admin'), '/admin');
      assert.equal(sanitizeScopedRedirectUrl('/hub/%00evil', ['/hub'], '/hub'), '/hub');
      assert.equal(sanitizeScopedRedirectUrl('/admin/%252e%252e/hub', ['/admin'], '/admin'), '/admin');
      assert.equal(sanitizeScopedRedirectUrl('/hub/%252e%252e/admin', ['/hub'], '/hub'), '/hub');
      assert.equal(sanitizeScopedRedirectUrl('/admin/%2e%2e/hub', ['/admin'], '/admin'), '/admin');
      assert.equal(sanitizeScopedRedirectUrl('/admin/..%2fhub', ['/admin'], '/admin'), '/admin');
    });
  });

  describe('3. Edge Proxy Unauthenticated & Partition Firewall (src/proxy.ts)', () => {
    it('redirects unauthenticated /hub and /hub/PRJ-101 requests to /hub/login with preserved next', async () => {
      const rootRes = await proxyFn(new NextRequestCtor('http://localhost:3000/hub'));
      assert.equal(rootRes.status, 307);
      assert.ok(rootRes.headers.get('location')?.includes('/hub/login?next=%2Fhub'));

      const projectRes = await proxyFn(new NextRequestCtor('http://localhost:3000/hub/PRJ-204?channel=design'));
      assert.equal(projectRes.status, 307);
      assert.ok(
        projectRes.headers
          .get('location')
          ?.includes('/hub/login?next=%2Fhub%2FPRJ-204%3Fchannel%3Ddesign')
      );
    });

    it('permits unauthenticated /hub/login and /hub/revoked without redirect loop', async () => {
      for (const pubPath of ['/hub/login', '/hub/unavailable', '/hub/revoked']) {
        const res = await proxyFn(new NextRequestCtor(`http://localhost:3000${pubPath}`));
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('location'), null);
      }
    });

    it('redirects client_hub users away from all /admin* routes to /hub (EC #12)', async () => {
      for (const adminPath of ['/admin', '/admin/leads', '/admin/works/123', '/admin/my-desk', '/admin/login']) {
        const res = await runProxyWithMockedUser(adminPath, {
          role: 'client',
          account_domain: 'client_hub',
          status: 'active',
          allowed_tabs: [],
        });
        assert.equal(res.status, 307, `Expected 307 for client on ${adminPath}`);
        assert.equal(res.headers.get('location'), 'http://localhost:3000/hub');
      }
    });

    it('isolates client_hub users with must_change_password strictly to /hub/reset-password', async () => {
      const redirected = await runProxyWithMockedUser('/admin/leads', {
        role: 'client',
        account_domain: 'client_hub',
        status: 'active',
        must_change_password: true,
        allowed_tabs: [],
      });
      assert.equal(redirected.status, 307);
      assert.equal(redirected.headers.get('location'), 'http://localhost:3000/hub/reset-password');

      const allowed = await runProxyWithMockedUser('/hub/reset-password', {
        role: 'client',
        account_domain: 'client_hub',
        status: 'active',
        must_change_password: true,
        allowed_tabs: [],
      });
      assert.equal(allowed.status, 200);
    });

    it('redirects employee and freelancer accounts strictly to /admin/my-desk', async () => {
      for (const deliveryRole of ['employee', 'freelancer']) {
        for (const blockedPath of ['/admin', '/admin/leads', '/admin/deals', '/admin/works', '/hub/PRJ-101']) {
          const res = await runProxyWithMockedUser(blockedPath, {
            role: deliveryRole,
            account_domain: 'internal_crm',
            status: 'active',
            allowed_tabs: [],
          });
          assert.equal(res.status, 307);
          assert.equal(res.headers.get('location'), 'http://localhost:3000/admin/my-desk');
        }

        const deskRes = await runProxyWithMockedUser('/admin/my-desk', {
          role: deliveryRole,
          account_domain: 'internal_crm',
          status: 'active',
          allowed_tabs: [],
        });
        assert.equal(deskRes.status, 200);
      }
    });

    it('fails closed when rawRole is missing instead of defaulting to viewer', async () => {
      const res = await runProxyWithMockedUser('/admin/works', {
        account_domain: 'internal_crm',
        status: 'active',
      });
      assert.equal(res.status, 307);
      assert.equal(
        res.headers.get('location'),
        'http://localhost:3000/admin/login?error=unauthorized_role_access'
      );

      // Visiting /admin/login with missing role must render login instead of bouncing back to /admin
      const loginRes = await runProxyWithMockedUser('/admin/login', {
        account_domain: 'internal_crm',
        status: 'active',
      });
      assert.equal(loginRes.status, 200);
    });

    it('fails closed when explicit allowed_tabs is empty ([]) without falling back to ROLE_DEFAULT_TABS', async () => {
      const res = await runProxyWithMockedUser('/admin/leads', {
        role: 'sales_manager',
        account_domain: 'internal_crm',
        status: 'active',
        allowed_tabs: [],
      });
      assert.equal(res.status, 307);
      assert.equal(
        res.headers.get('location'),
        'http://localhost:3000/admin/login?error=unauthorized_role_access'
      );

      // Exact /admin root must also be checked against command_center tab permission
      const rootRes = await runProxyWithMockedUser('/admin', {
        role: 'sales_manager',
        account_domain: 'internal_crm',
        status: 'active',
        allowed_tabs: ['works'],
      });
      assert.equal(rootRes.status, 307);
      assert.equal(
        rootRes.headers.get('location'),
        'http://localhost:3000/admin/works?error=unauthorized_role_access'
      );
    });

    it('blocks sales_executive and viewer from /hub/* and /admin/hub-inbox while allowing leadership', async () => {
      const viewerHubRes = await runProxyWithMockedUser('/hub/PRJ-101', {
        role: 'viewer',
        account_domain: 'internal_crm',
        status: 'active',
        allowed_tabs: ['command_center', 'works'],
      });
      assert.equal(viewerHubRes.status, 307);
      assert.equal(
        viewerHubRes.headers.get('location'),
        'http://localhost:3000/admin?error=unauthorized_role_access'
      );

      const execInboxRes = await runProxyWithMockedUser('/admin/hub-inbox', {
        role: 'sales_executive',
        account_domain: 'internal_crm',
        status: 'active',
        allowed_tabs: ['command_center', 'leads'],
      });
      assert.equal(execInboxRes.status, 307);
      assert.equal(
        execInboxRes.headers.get('location'),
        'http://localhost:3000/admin?error=unauthorized_role_access'
      );

      const adminHubRes = await runProxyWithMockedUser('/hub/PRJ-101', {
        role: 'admin',
        account_domain: 'internal_crm',
        status: 'active',
      });
      assert.equal(adminHubRes.status, 200);
    });

    it('normalizes trailing slashes so /admin/login/ and /hub/ cannot bypass route rules', async () => {
      const clientOnTrailingLogin = await runProxyWithMockedUser('/admin/login/', {
        role: 'client',
        account_domain: 'client_hub',
        status: 'active',
        allowed_tabs: [],
      });
      assert.equal(clientOnTrailingLogin.status, 307);
      assert.equal(clientOnTrailingLogin.headers.get('location'), 'http://localhost:3000/hub');

      const missingRoleTrailingLogin = await runProxyWithMockedUser('/admin/login/', {
        account_domain: 'internal_crm',
        status: 'active',
      });
      assert.equal(missingRoleTrailingLogin.status, 200);
    });

    it('neutralizes dot-segment, backslash, and double/single encoded path traversal fail-closed', async () => {
      const strict400Payloads = [
        { path: '/admin/my-desk/..%2fleads', role: 'freelancer', domain: 'internal_crm' },
        { path: '/admin/my-desk/%252e%252e/leads', role: 'employee', domain: 'internal_crm' },
        { path: '/admin/works/%252e%252e/hub-inbox', role: 'sales_executive', domain: 'internal_crm' },
        { path: '/hub/..%5cadmin/leads', role: 'client', domain: 'client_hub' },
        { path: '/admin/leads%5c..', role: 'admin', domain: 'internal_crm' },
      ];
      for (const p of strict400Payloads) {
        const res = await runProxyWithMockedUser(p.path, {
          role: p.role,
          account_domain: p.domain,
          status: 'active',
          allowed_tabs: ['works'],
        });
        assert.equal(res.status, 400, `Expected 400 for raw traversal path ${p.path}`);
      }

      // WHATWG URL resolves single-encoded /%2e%2e/ prior to proxy() entry; verify post-resolution partition isolation holds
      const empResolved = await runProxyWithMockedUser('/admin/my-desk/%2e%2e/leads', {
        role: 'employee',
        account_domain: 'internal_crm',
        status: 'active',
      });
      assert.equal(empResolved.status, 307);
      assert.equal(empResolved.headers.get('location'), 'http://localhost:3000/admin/my-desk');

      const execResolved = await runProxyWithMockedUser('/admin/works/%2e%2e/hub-inbox', {
        role: 'sales_executive',
        account_domain: 'internal_crm',
        status: 'active',
        allowed_tabs: ['works'],
      });
      assert.equal(execResolved.status, 307);
      const execLoc = execResolved.headers.get('location') || '';
      assert.equal(execLoc.includes('hub-inbox'), false);
      assert.ok(execLoc.includes('error=unauthorized_role_access'));

      const clientResolved = await runProxyWithMockedUser('/hub/%2e%2e/admin/leads', {
        role: 'client',
        account_domain: 'client_hub',
        status: 'active',
      });
      assert.equal(clientResolved.status, 307);
      assert.equal(clientResolved.headers.get('location'), 'http://localhost:3000/hub');
    });

    it('ignores spoofed user_metadata status and must_change_password claims', async () => {
      const spoofedActive = await runProxyWithMockedUser(
        '/hub/PRJ-101',
        { role: 'client', account_domain: 'client_hub', status: 'active' },
        { status: 'suspended', must_change_password: true }
      );
      assert.equal(spoofedActive.status, 200);
      assert.equal(spoofedActive.headers.get('location'), null);
    });
  });

  describe('4. Route-Scoped Security Headers (next.config.ts)', () => {
    it('appends route-scoped microphone=(self) and Drive frame-src after global /:path*', async () => {
      assert.equal(typeof nextConfig.headers, 'function');
      if (typeof nextConfig.headers !== 'function') return;

      const rules = await nextConfig.headers();
      const globalIndex = rules.findIndex((r) => r.source === '/:path*');
      assert.ok(globalIndex >= 0);

      for (const expectedSource of [
        '/hub',
        '/hub/:path*',
        '/admin/works',
        '/admin/works/:path*',
        '/admin/hub-inbox',
        '/admin/hub-inbox/:path*',
        '/admin/my-desk',
        '/admin/my-desk/:path*',
      ]) {
        const idx = rules.findIndex((r) => r.source === expectedSource);
        assert.ok(idx > globalIndex, `Expected ${expectedSource} rule after /:path*`);

        const headerMap = new Map(rules[idx].headers.map((h) => [h.key, h.value]));
        assert.equal(headerMap.get('X-Frame-Options'), 'DENY');
        assert.equal(
          headerMap.get('Permissions-Policy'),
          'camera=(), microphone=(self), geolocation=()'
        );
        const csp = headerMap.get('Content-Security-Policy') || '';
        assert.ok(csp.includes("frame-src 'self' https://drive.google.com https://docs.google.com"));
        assert.ok(csp.includes('https://*.supabase.co'));
        assert.ok(csp.includes("frame-ancestors 'none'"));
      }
    });
  });

  describe('5. Static Guard Audit (Negative Viewer Checks & Migration 1 Contracts)', () => {
    it('ensures refactored CRM action modules contain zero negative viewer authorization checks', () => {
      const guardedFiles = [
        'src/proxy.ts',
        'src/app/actions/works.ts',
        'src/app/actions/leads.ts',
        'src/app/actions/leadInlineActions.ts',
        'src/app/actions/leadActivityActions.ts',
        'src/app/actions/schedulerActions.ts',
        'src/app/actions/stageTransitionActions.ts',
        'src/app/actions/batchLeads.ts',
        'src/app/actions/inquiries.ts',
        'src/app/api/sales-funnel/kpis/route.ts',
        'src/app/admin/components/layout/AdminWorkspaceShell.tsx',
        'src/app/admin/components/layout/WorkspaceLauncher.tsx',
      ];

      for (const relPath of guardedFiles) {
        const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
        assert.equal(
          /(?:!==|===|!=|==)\s*['"]viewer['"]/.test(content),
          false,
          `Negative/direct 'viewer' role comparison remains in ${relPath}`
        );
        assert.equal(
          /\|\|\s*['"]viewer['"]/.test(content),
          false,
          `Dangerous || 'viewer' fallback remains in ${relPath}`
        );
      }

      // Preserve required symbol contract for existing unit suite
      const worksContent = fs.readFileSync(
        path.resolve(process.cwd(), 'src/app/actions/works.ts'),
        'utf8'
      );
      assert.ok(worksContent.includes('validateNonViewerAssignees'));
    });

    it('verifies Migration 1 SQL defines all required constraints, helpers, and policy hardenings', () => {
      const sql = fs.readFileSync(
        path.resolve(
          process.cwd(),
          'supabase/migrations/20261202000001_client_hub_identity_and_crm_isolation.sql'
        ),
        'utf8'
      );

      for (const token of [
        'chk_profiles_role',
        'chk_profiles_account_domain',
        'chk_profiles_role_domain_consistency',
        'chk_profiles_client_isolation',
        'chk_profiles_delivery_isolation',
        'client_temp_password_expires_at',
        'validate_client_isolation()',
        'is_super_admin()',
        'is_active_crm_staff()',
        'SET search_path = public',
        'crm_team_directory',
        'agency_settings_select_policy',
        'sources_select_all',
        'statuses_select_all',
        'client_hub_provisioned',
        'hub_kill_switch',
        'batch_update_lead_status',
        'client_works_select_policy',
        'work_activities_select_policy',
      ]) {
        assert.ok(sql.includes(token), `Migration 1 missing required contract token: ${token}`);
      }
    });
  });

  describe('6. Refactored Server Actions & API Route Runtime Authorization Enforcement', () => {
    async function withMockedAuthAndProfile<T>(
      profile: { role: string; status: string; account_domain: string; allowed_tabs?: string[]; feature_permissions?: Record<string, boolean> },
      fn: () => Promise<T>
    ): Promise<T> {
      const [{ workAsyncStorage }, { workUnitAsyncStorage }, { RequestCookies }, { RequestCookiesAdapter }] =
        await Promise.all([
          import('next/dist/server/app-render/work-async-storage.external'),
          import('next/dist/server/app-render/work-unit-async-storage.external'),
          import('next/dist/server/web/spec-extension/cookies'),
          import('next/dist/server/web/spec-extension/adapters/request-cookies'),
        ]);
      const originalFetch = globalThis.fetch;
      const cookieName = buildSupabaseAuthCookieName();
      const cookieValue = buildFakeSessionCookieValue();
      const sealedCookies = RequestCookiesAdapter.seal(
        new RequestCookies(new Headers({ cookie: `${cookieName}=${cookieValue}` }))
      );

      globalThis.fetch = async (input: RequestInfo | URL): Promise<Response> => {
        const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (urlStr.includes('/auth/v1/user')) {
          return new Response(
            JSON.stringify({
              id: '00000000-0000-0000-0000-000000000099',
              aud: 'authenticated',
              role: 'authenticated',
              email: 'runtime.guard@marcaubi.com',
              app_metadata: { role: profile.role, account_domain: profile.account_domain, status: profile.status },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        if (urlStr.includes('/rest/v1/profiles')) {
          return new Response(
            JSON.stringify({
              id: '00000000-0000-0000-0000-000000000099',
              full_name: 'Guard Test User',
              role: profile.role,
              status: profile.status,
              account_domain: profile.account_domain,
              allowed_tabs: profile.allowed_tabs ?? [],
              feature_permissions: profile.feature_permissions ?? {},
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        throw new Error(`Unexpected downstream call during mocked denial test: ${urlStr}`);
      };

      try {
        return await workAsyncStorage.run(
          {
            route: '/admin/test-guard',
            page: '/admin/test-guard',
            isStaticGeneration: false,
            forceStatic: false,
            dynamicShouldError: false,
            incrementalCache: undefined,
            buildId: 'test',
            fallbackRouteParams: null,
          } as unknown as Parameters<typeof workAsyncStorage.run>[0],
          () =>
            workUnitAsyncStorage.run(
              {
                type: 'request',
                phase: 'action',
                cookies: sealedCookies,
                userspaceMutableCookies: sealedCookies,
                implicitTags: { tags: [], exp: 0, stale: 0, expire: 0 },
                headers: new Headers(),
                draftMode: { isEnabled: false },
                renderResumeDataCache: null,
                usedDynamic: false,
                prerenderPhase: false,
              } as unknown as Parameters<typeof workUnitAsyncStorage.run>[0],
              fn
            )
        );
      } finally {
        globalThis.fetch = originalFetch;
      }
    }

    it('/api/sales-funnel/kpis returns HTTP 403 for employee, freelancer, and client roles', async () => {
      const { GET: getSalesFunnelKpis } = await import('../../src/app/api/sales-funnel/kpis/route');
      for (const blocked of [
        { role: 'employee', domain: 'internal_crm' },
        { role: 'freelancer', domain: 'internal_crm' },
        { role: 'client', domain: 'client_hub' },
      ]) {
        const res = await withMockedAuthAndProfile(
          { role: blocked.role, account_domain: blocked.domain, status: 'active' },
          () => getSalesFunnelKpis(new NextRequestCtor('http://localhost:3000/api/sales-funnel/kpis'))
        );
        assert.equal(res.status, 403, `Expected 403 on KPI API for role=${blocked.role}`);
      }
    });

    it('refactored Server Actions deny viewer, employee, freelancer, and client roles before DB writes', async () => {
      const [
        { batchUpdateLeadStatusAction },
        { updateLeadStatusInlineAction },
        { logLeadActivityAction },
        { scheduleFollowUpAction },
        { updateClientWorkDetailsAction },
        { transitionToNegotiationAction },
        { findInquiryMatchesAction },
        { getAgencySettingsAction },
        { getActiveLeadSourcesAction },
        { getActiveTeamAssignees },
        { getPersonnelProfile, getPersonnelDeals },
      ] = await Promise.all([
        import('../../src/app/actions/batchLeads'),
        import('../../src/app/actions/leadInlineActions'),
        import('../../src/app/actions/leadActivityActions'),
        import('../../src/app/actions/schedulerActions'),
        import('../../src/app/actions/works'),
        import('../../src/app/actions/stageTransitionActions'),
        import('../../src/app/actions/inquiries'),
        import('../../src/app/actions/settings'),
        import('../../src/app/actions/leads'),
        import('../../src/app/actions/leads'),
        import('../../src/app/actions/team'),
      ]);
      const dummyLeadId = '11111111-1111-4111-8111-111111111111';
      const dummyStatusId = '22222222-2222-4222-8222-222222222222';
      const futureIso = new Date(Date.now() + 86_400_000).toISOString();

      for (const blocked of [
        { role: 'viewer', domain: 'internal_crm' },
        { role: 'employee', domain: 'internal_crm' },
        { role: 'freelancer', domain: 'internal_crm' },
        { role: 'client', domain: 'client_hub' },
      ]) {
        await withMockedAuthAndProfile(
          { role: blocked.role, account_domain: blocked.domain, status: 'active', allowed_tabs: [] },
          async () => {
            const batchRes = await batchUpdateLeadStatusAction({
              leadIds: [dummyLeadId],
              statusId: dummyStatusId,
              note: 'Unauthorized probe',
            });
            assert.equal(batchRes.success, false, `batchUpdateLeadStatusAction must reject ${blocked.role}`);
            assert.match(batchRes.error || '', /Forbidden/i);

            const inlineRes = await updateLeadStatusInlineAction(dummyLeadId, dummyStatusId);
            assert.equal(inlineRes.success, false, `updateLeadStatusInlineAction must reject ${blocked.role}`);
            assert.match(inlineRes.error || '', /Forbidden|Privilege/i);

            const activityRes = await logLeadActivityAction({
              leadId: dummyLeadId,
              activityType: 'note_added',
              description: 'Attempted unauthorized note',
              metadata: {},
            });
            assert.equal(activityRes.success, false, `logLeadActivityAction must reject ${blocked.role}`);
            assert.match(activityRes.error || '', /Forbidden/i);

            const schedRes = await scheduleFollowUpAction({
              leadId: dummyLeadId,
              scheduledFor: futureIso,
              actionType: 'call',
              agenda: 'Unauthorized probe agenda',
              sendCalendarInvite: false,
            });
            assert.equal(schedRes.success, false, `scheduleFollowUpAction must reject ${blocked.role}`);
            assert.equal(schedRes.statusCode, 403);

            const workRes = await updateClientWorkDetailsAction({
              workId: dummyLeadId,
              clientName: 'Tampered Co',
              serviceScope: 'Updated scope probe',
            });
            assert.equal(workRes.success, false, `updateClientWorkDetailsAction must reject ${blocked.role}`);
            assert.match(workRes.error || '', /Forbidden/i);

            const stageRes = await transitionToNegotiationAction({
              leadId: dummyLeadId,
              expectedValue: 10000,
              anticipatedCloseDate: '2026-12-31',
              notes: 'Unauthorized stage jump probe',
            });
            assert.equal(stageRes.success, false, `transitionToNegotiationAction must reject ${blocked.role}`);
            assert.match(stageRes.error || '', /Forbidden/i);

            const inquiryRes = await findInquiryMatchesAction({ email: 'test@example.com' });
            assert.equal(inquiryRes.success, false, `findInquiryMatchesAction must reject ${blocked.role}`);

            if (blocked.role !== 'viewer') {
              const settingsRes = await getAgencySettingsAction();
              assert.equal(settingsRes.success, false, `getAgencySettingsAction must reject ${blocked.role}`);

              const sourcesRes = await getActiveLeadSourcesAction();
              assert.deepStrictEqual(sourcesRes, []);

              const assigneesRes = await getActiveTeamAssignees();
              assert.deepStrictEqual(assigneesRes, []);

              const profileRes = await getPersonnelProfile('00000000-0000-0000-0000-000000000099');
              assert.equal(profileRes.success, false, `getPersonnelProfile (even self) must reject ${blocked.role}`);

              const dealsRes = await getPersonnelDeals('00000000-0000-0000-0000-000000000099');
              assert.equal(dealsRes.success, false, `getPersonnelDeals (even self) must reject ${blocked.role}`);
            }
          }
        );
      }
    });
  });
});
