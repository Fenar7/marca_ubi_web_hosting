/**
 * @file route.ts
 * @description PKCE Authentication Callback Route Handler (`/api/auth/callback`).
 *              Intercepts authorization codes from Supabase Auth during OAuth or Magic Link handshakes,
 *              exchanges the code for a verified access/refresh token pair, persists tokens into chunked
 *              HttpOnly cookies, and redirects safely to the sanitized destination URL.
 * @module api/auth/callback
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { type NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/app/lib/supabase/server';
import { sanitizeScopedRedirectUrl } from '@/app/lib/auth-redirect';
import { isClientRole, isDeliveryStaffRole } from '@/app/lib/team-permissions-config';

/**
 * Handles GET requests to `/api/auth/callback`.
 * Exchanges authorization code for an active session and redirects to a portal-scoped destination.
 *
 * @param {NextRequest} request The incoming Next.js HTTP request.
 * @returns {Promise<NextResponse>} HTTP 307 redirect to sanitized destination or error view.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const rawNext = requestUrl.searchParams.get('next');
  const isHubOrigin = rawNext?.trim().startsWith('/hub') ?? false;
  const errorBase = isHubOrigin ? '/hub/login' : '/admin/login';

  if (!code) {
    return NextResponse.redirect(new URL(`${errorBase}?error=missing_auth_code`, request.url));
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      console.error('[AUTH_CALLBACK_ERROR] Failed to exchange PKCE code for session:', error.message);
      return NextResponse.redirect(new URL(`${errorBase}?error=auth_exchange_failed`, request.url));
    }

    const appMeta = (data.user?.app_metadata ?? {}) as Record<string, unknown>;
    const role = typeof appMeta.role === 'string' ? appMeta.role : '';
    const domain = typeof appMeta.account_domain === 'string' ? appMeta.account_domain : '';
    const mustChange = appMeta.must_change_password === true;

    let destination: string;
    if (domain === 'client_hub' || isClientRole(role)) {
      destination = mustChange
        ? '/hub/reset-password'
        : sanitizeScopedRedirectUrl(rawNext, ['/hub'], '/hub');
    } else if (mustChange) {
      destination = '/admin/reset-password';
    } else if (isDeliveryStaffRole(role)) {
      destination = sanitizeScopedRedirectUrl(rawNext, ['/admin/my-desk', '/admin/works'], '/admin/my-desk');
    } else {
      destination = sanitizeScopedRedirectUrl(rawNext, ['/admin'], '/admin');
    }

    return NextResponse.redirect(new URL(destination, request.url));
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown internal error';
    console.error('[AUTH_CALLBACK_FATAL] Unexpected error during authentication exchange:', message);
    return NextResponse.redirect(new URL(`${errorBase}?error=internal_server_error`, request.url));
  }
}
