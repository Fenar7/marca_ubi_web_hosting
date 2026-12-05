/**
 * @file proxy.ts
 * @description Next.js 16 Edge Proxy perimeter firewall and session synchronization engine.
 *              Intercepts administrative (/admin*) and Client Hub (/hub*) requests,
 *              cryptographically authenticates JWT claims against Supabase Auth,
 *              enforces domain partitioning (internal_crm vs client_hub), eliminates negative
 *              viewer fallbacks (fail closed on missing role or empty allowed_tabs),
 *              prevents circular redirect loops, and propagates mutated session cookies.
 * @module proxy
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { type NextRequest, NextResponse } from 'next/server';
import { updateSession } from '@/app/lib/supabase/middleware';
import { sanitizeScopedRedirectUrl } from '@/app/lib/auth-redirect';
import { isCrmReadRole, isDeliveryStaffRole } from '@/app/lib/team-permissions-config';
import type { CrmTabKey } from '@/types/crm';
import { ROLE_DEFAULT_TABS } from '@/types/crm';

interface RouteTabRule {
  prefix: string;
  tabKey: CrmTabKey;
  exact?: boolean;
}

const ROUTE_TAB_MAP: readonly RouteTabRule[] = [
  { prefix: '/admin/team', tabKey: 'users' },
  { prefix: '/admin/users', tabKey: 'users' },
  { prefix: '/admin/user-management', tabKey: 'users' },
  { prefix: '/admin/analytics', tabKey: 'analytics' },
  { prefix: '/admin/ingestion', tabKey: 'ingestion' },
  { prefix: '/admin/settings', tabKey: 'settings' },
  { prefix: '/admin/leads', tabKey: 'leads' },
  { prefix: '/admin/deals', tabKey: 'deals' },
  { prefix: '/admin/works', tabKey: 'works' },
  { prefix: '/admin/tasks', tabKey: 'tasks' },
  { prefix: '/admin', tabKey: 'command_center', exact: true },
];

const UUID_DOSSIER_ROUTE_REGEX =
  /^\/admin\/team\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * Propagates mutated session cookies from the Supabase session adapter onto a redirection response.
 *
 * Architectural Invariant (Finding M-02 Compliance):
 * When `@supabase/ssr` rotates an access or refresh token during `getUser()`, the updated
 * token cookies reside on `sourceResponse.cookies`. Copying these cookies ensures rotated
 * session shards survive 307 redirects without dropping authentication.
 */
export function createRedirectResponse(redirectUrl: URL, sourceResponse: NextResponse): NextResponse {
  const redirectResponse = NextResponse.redirect(redirectUrl);

  sourceResponse.cookies.getAll().forEach((cookie) => {
    redirectResponse.cookies.set(cookie.name, cookie.value, {
      path: cookie.path ?? '/',
      domain: cookie.domain,
      maxAge: cookie.maxAge,
      expires: cookie.expires,
      sameSite: cookie.sameSite ?? 'lax',
      secure: cookie.secure ?? process.env.NODE_ENV === 'production',
      httpOnly: cookie.httpOnly ?? true,
    });
  });

  return redirectResponse;
}

function purgeSupabaseCookiesOnResponse(request: NextRequest, response: NextResponse): void {
  request.cookies.getAll().forEach((cookie) => {
    if (cookie.name.startsWith('sb-') || cookie.name.includes('-auth-token')) {
      response.cookies.delete(cookie.name);
    }
  });
}

function isTabPermittedForClaims(
  tabKey: CrmTabKey,
  role: string,
  allowedTabs: string[] | undefined
): boolean {
  if (role === 'admin') {
    return true;
  }

  // Explicit empty array [] fails closed and grants zero CRM tabs.
  if (Array.isArray(allowedTabs)) {
    return allowedTabs.includes(tabKey);
  }

  if (!isCrmReadRole(role)) {
    return false;
  }

  return Boolean(ROLE_DEFAULT_TABS[role]?.[tabKey]);
}

function resolveUnauthorizedCrmDestination(
  pathname: string,
  role: string,
  allowedTabs: string[] | undefined
): string {
  if (pathname !== '/admin' && isTabPermittedForClaims('command_center', role, allowedTabs)) {
    return '/admin?error=unauthorized_role_access';
  }

  const firstPermittedRoute = ROUTE_TAB_MAP.find(
    (rule) =>
      rule.prefix !== pathname &&
      !rule.exact &&
      isTabPermittedForClaims(rule.tabKey, role, allowedTabs)
  );

  if (firstPermittedRoute) {
    return `${firstPermittedRoute.prefix}?error=unauthorized_role_access`;
  }

  return '/admin/login?error=unauthorized_role_access';
}

/**
 * Next.js Edge Proxy entry point (Next.js 16 convention).
 * Intercepts `/admin/:path*` and `/hub/:path*` before server rendering.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname: rawPathname, search } = request.nextUrl;

  // Reject encoded/raw dot-segment traversal, backslashes, or double-encoded path delimiters fail-closed
  if (
    /(?:\\|%5c|%2f|%252f|%255c|%2e%2e|%2e\.|\.%2e|%252e)/i.test(rawPathname) ||
    /(?:^|\/)\.\.?(?:$|\/)/.test(rawPathname.replace(/\/+/g, '/'))
  ) {
    return NextResponse.json({ error: 'Invalid request path.' }, { status: 400 });
  }

  const collapsedPathname = rawPathname.replace(/\/+/g, '/');
  const pathname =
    collapsedPathname.length > 1 ? collapsedPathname.replace(/\/+$/, '') : collapsedPathname;

  let supabaseResponse: NextResponse;
  let user: Awaited<
    ReturnType<ReturnType<typeof import('@supabase/ssr').createServerClient>['auth']['getUser']>
  >['data']['user'] = null;

  try {
    const sessionResult = await updateSession(request);
    supabaseResponse = sessionResult.supabaseResponse;
    user = sessionResult.user;
  } catch (proxyError: unknown) {
    const message = proxyError instanceof Error ? proxyError.message : String(proxyError);
    console.error(
      '[EDGE_PROXY_SESSION_RECOVERED] Unhandled error during updateSession; falling back to clean unauthenticated state:',
      message
    );
    supabaseResponse = NextResponse.next({ request });
    user = null;
  }

  const isAdminAuthRoute = pathname === '/admin/login' || pathname === '/admin/signup';
  const isAdminResetRoute = pathname === '/admin/reset-password';
  const isAdminMyDeskRoute =
    pathname === '/admin/my-desk' || pathname.startsWith('/admin/my-desk/');
  const isAdminHubInboxRoute =
    pathname === '/admin/hub-inbox' ||
    pathname.startsWith('/admin/hub-inbox/') ||
    pathname === '/admin/client-hub' ||
    pathname.startsWith('/admin/client-hub/');
  const isAdminRoute =
    (pathname === '/admin' || pathname.startsWith('/admin/')) && !isAdminAuthRoute;

  const isHubPublicRoute =
    pathname === '/hub/login' ||
    pathname === '/hub/unavailable' ||
    pathname === '/hub/revoked';
  const isHubResetRoute = pathname === '/hub/reset-password';
  const isHubRoute = (pathname === '/hub' || pathname.startsWith('/hub/')) && !isHubPublicRoute;

  // Scenario 1: Unauthenticated visitor
  if (!user) {
    if (isAdminRoute) {
      const safeNext = sanitizeScopedRedirectUrl(`${pathname}${search}`, ['/admin'], '/admin');
      const loginUrl = new URL('/admin/login', request.url);
      loginUrl.searchParams.set('next', safeNext);
      return createRedirectResponse(loginUrl, supabaseResponse);
    }

    if (isHubRoute) {
      const safeHubNext = sanitizeScopedRedirectUrl(`${pathname}${search}`, ['/hub'], '/hub');
      const hubLoginUrl = new URL('/hub/login', request.url);
      hubLoginUrl.searchParams.set('next', safeHubNext);
      return createRedirectResponse(hubLoginUrl, supabaseResponse);
    }

    return supabaseResponse;
  }

  // Extract authoritative claims exclusively from non-client-writable app_metadata
  const rawRole =
    typeof user.app_metadata?.role === 'string' ? user.app_metadata.role.trim() : '';
  const rawDomain =
    typeof user.app_metadata?.account_domain === 'string'
      ? user.app_metadata.account_domain.trim()
      : '';
  const userAllowedTabs = Array.isArray(user.app_metadata?.allowed_tabs)
    ? (user.app_metadata.allowed_tabs as string[])
    : undefined;
  const isClientHubAccount = rawDomain === 'client_hub' || rawRole === 'client';

  // Scenario 2: Suspended account perimeter lockout (trust app_metadata exclusively)
  const userStatus =
    typeof user.app_metadata?.status === 'string' ? user.app_metadata.status : undefined;

  if (userStatus === 'suspended') {
    if (isAdminAuthRoute || isHubPublicRoute) {
      purgeSupabaseCookiesOnResponse(request, supabaseResponse);
      return supabaseResponse;
    }

    const suspendedUrl = new URL(
      isClientHubAccount ? '/hub/login' : '/admin/login',
      request.url
    );
    suspendedUrl.searchParams.set('error', 'account_suspended');
    const redirectResponse = createRedirectResponse(suspendedUrl, supabaseResponse);
    purgeSupabaseCookiesOnResponse(request, redirectResponse);
    return redirectResponse;
  }

  const mustChangePassword = user.app_metadata?.must_change_password === true;

  // Scenario 3: External Client Hub domain partition (EC #11, EC #12)
  if (isClientHubAccount) {
    if (mustChangePassword) {
      if (isHubResetRoute || pathname === '/hub/unavailable' || pathname === '/hub/revoked') {
        return supabaseResponse;
      }
      return createRedirectResponse(new URL('/hub/reset-password', request.url), supabaseResponse);
    }

    if (isAdminRoute || isAdminAuthRoute || pathname === '/hub/login' || isHubResetRoute) {
      return createRedirectResponse(new URL('/hub', request.url), supabaseResponse);
    }

    return supabaseResponse;
  }

  // Scenario 4: Fail-closed defense when internal account lacks valid role claim
  if (!rawRole || (!isCrmReadRole(rawRole) && !isDeliveryStaffRole(rawRole))) {
    if (isAdminAuthRoute || pathname === '/hub/unavailable' || pathname === '/hub/revoked') {
      return supabaseResponse;
    }
    const deniedUrl = new URL('/admin/login', request.url);
    deniedUrl.searchParams.set('error', 'unauthorized_role_access');
    return createRedirectResponse(deniedUrl, supabaseResponse);
  }

  // Scenario 5: Delivery-contributor partition ('employee' / 'freelancer' -> /admin/my-desk only)
  if (isDeliveryStaffRole(rawRole)) {
    if (mustChangePassword) {
      if (isAdminResetRoute) {
        return supabaseResponse;
      }
      return createRedirectResponse(new URL('/admin/reset-password', request.url), supabaseResponse);
    }

    if (isAdminMyDeskRoute || pathname === '/hub/unavailable' || pathname === '/hub/revoked') {
      return supabaseResponse;
    }

    return createRedirectResponse(new URL('/admin/my-desk', request.url), supabaseResponse);
  }

  // Scenario 6: Commercial CRM personnel ('admin' | 'sales_manager' | 'sales_executive' | 'viewer')
  if (mustChangePassword) {
    if (isAdminResetRoute) {
      return supabaseResponse;
    }
    return createRedirectResponse(new URL('/admin/reset-password', request.url), supabaseResponse);
  }

  if (isAdminResetRoute || isHubResetRoute) {
    return createRedirectResponse(new URL('/admin', request.url), supabaseResponse);
  }

  if (pathname === '/hub/login') {
    return createRedirectResponse(new URL('/admin', request.url), supabaseResponse);
  }

  if (isAdminAuthRoute) {
    const queryError = request.nextUrl.searchParams.get('error');
    const hasAnyCrmTab =
      rawRole === 'admin' ||
      ROUTE_TAB_MAP.some((rule) => isTabPermittedForClaims(rule.tabKey, rawRole, userAllowedTabs));

    if (
      queryError === 'unauthorized_role_access' ||
      queryError === 'account_suspended' ||
      !hasAnyCrmTab
    ) {
      return supabaseResponse;
    }

    const rawNext = request.nextUrl.searchParams.get('next');
    let safeNext = sanitizeScopedRedirectUrl(rawNext, ['/admin'], '/admin');
    if (
      safeNext === '/admin/login' ||
      safeNext.startsWith('/admin/login') ||
      safeNext === '/admin/signup' ||
      safeNext.startsWith('/admin/signup')
    ) {
      safeNext = '/admin';
    }

    return createRedirectResponse(new URL(safeNext, request.url), supabaseResponse);
  }

  if (isHubRoute) {
    if (rawRole === 'admin' || rawRole === 'sales_manager') {
      return supabaseResponse;
    }
    const deniedHubUrl = new URL(
      resolveUnauthorizedCrmDestination(pathname, rawRole, userAllowedTabs),
      request.url
    );
    return createRedirectResponse(deniedHubUrl, supabaseResponse);
  }

  if (isAdminMyDeskRoute) {
    if (rawRole === 'admin') {
      return supabaseResponse;
    }
    const deniedDeskUrl = new URL(
      resolveUnauthorizedCrmDestination(pathname, rawRole, userAllowedTabs),
      request.url
    );
    return createRedirectResponse(deniedDeskUrl, supabaseResponse);
  }

  if (isAdminHubInboxRoute) {
    if (rawRole === 'admin' || rawRole === 'sales_manager') {
      return supabaseResponse;
    }
    const deniedInboxUrl = new URL(
      resolveUnauthorizedCrmDestination(pathname, rawRole, userAllowedTabs),
      request.url
    );
    return createRedirectResponse(deniedInboxUrl, supabaseResponse);
  }

  if (isAdminRoute) {
    if (rawRole === 'admin') {
      return supabaseResponse;
    }

    if (UUID_DOSSIER_ROUTE_REGEX.test(pathname)) {
      return supabaseResponse;
    }

    const matchingRoute = ROUTE_TAB_MAP.find((rule) =>
      rule.exact
        ? pathname === rule.prefix
        : pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)
    );

    if (matchingRoute && !isTabPermittedForClaims(matchingRoute.tabKey, rawRole, userAllowedTabs)) {
      const destination = resolveUnauthorizedCrmDestination(pathname, rawRole, userAllowedTabs);
      return createRedirectResponse(new URL(destination, request.url), supabaseResponse);
    }
  }

  return supabaseResponse;
}

// Dual-export aliases for Next.js 16 proxy convention and backward compatibility
export const middleware = proxy;
export default proxy;

export const config = {
  matcher: ['/admin', '/admin/:path*', '/hub', '/hub/:path*'],
};
