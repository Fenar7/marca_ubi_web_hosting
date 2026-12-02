/**
 * @file auth.ts
 * @description Secure Server Actions for administrative authentication and session termination.
 *              Enforces Zod schema parsing, brute-force rate limiting with progressive latency throttling,
 *              account status verification, and Open Redirect defense.
 * @module actions/auth
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

'use server';

import { headers } from 'next/headers';
import { z } from 'zod';
import { createClient } from '@/app/lib/supabase/server';
import { sanitizeRedirectUrl, sanitizeScopedRedirectUrl } from '@/app/lib/auth-redirect';
import { isClientRole, isDeliveryStaffRole } from '@/app/lib/team-permissions-config';
import {
  checkRateLimit,
  recordFailedAttempt,
  resetRateLimit,
} from '@/app/lib/auth-rate-limit';
import { getAdminClient } from '@/app/lib/supabase/admin';
import { getEnv } from '@/app/lib/env';
import { ResetPasswordSchema } from '@/app/lib/team-schemas';
import type { LoginActionResult, ResetPasswordResult, SignupActionResult } from '@/types/crm';

/**
 * Validation schema for administrative login credentials.
 */
const LoginSchema = z.object({
  email: z
    .string({ error: 'Work email is required' })
    .email('Invalid corporate email address format')
    .max(255, 'Email exceeds maximum allowable length')
    .transform((val) => val.trim().toLowerCase()),
  password: z
    .string({ error: 'Password is required' })
    .min(1, 'Password cannot be empty')
    .max(128, 'Password exceeds maximum allowable length'),
  next: z.string().optional(),
});

/**
 * Validation schema for new staff registration.
 */
const SignupSchema = z.object({
  fullName: z
    .string({ error: 'Full name is required' })
    .trim()
    .min(2, 'Full name must contain at least 2 characters')
    .max(100, 'Full name exceeds maximum allowable length'),
  email: z
    .string({ error: 'Corporate email is required' })
    .email('Invalid corporate email address format')
    .max(255, 'Email exceeds maximum allowable length')
    .transform((val) => val.trim().toLowerCase()),
  password: z
    .string({ error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password exceeds maximum allowable length'),
  terms: z.string().optional(),
  next: z.string().optional(),
});

/**
 * Resolves the client network identifier (IP address) from Next.js request headers.
 *
 * @returns {Promise<string>} Client IP address or fallback identifier.
 */
async function resolveClientIp(): Promise<string> {
  try {
    const headerList = await headers();
    const forwardedFor = headerList.get('x-forwarded-for');
    if (forwardedFor) {
      return forwardedFor.split(',')[0].trim();
    }
    const realIp = headerList.get('x-real-ip');
    if (realIp) {
      return realIp.trim();
    }
  } catch {
    // Graceful fallback when headers are inaccessible in testing environments
  }
  return '127.0.0.1';
}

/**
 * Persists real login timestamp onto `public.profiles.last_login_at` and appends an
 * immutable `user_login` telemetry entry into `public.team_audit_logs`.
 * Non-blocking so transient telemetry or migration delays never prevent sign-in.
 */
async function recordLoginTelemetry(
  userId: string,
  email: string,
  ipAddress: string,
  userAgent: string | null,
  fallbackClient: Awaited<ReturnType<typeof createClient>>
): Promise<void> {
  try {
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const dbClient =
      serviceRoleKey && serviceRoleKey.trim().length >= 20
        ? getAdminClient()
        : fallbackClient;

    const nowIso = new Date().toISOString();

    await Promise.all([
      dbClient
        .from('profiles')
        .update({ last_login_at: nowIso })
        .eq('id', userId),
      dbClient.from('team_audit_logs').insert({
        actor_id: userId,
        action: 'user_login',
        target_user_email: email,
        details: {
          target_user_id: userId,
          ip_address: ipAddress,
          user_agent: userAgent ? userAgent.slice(0, 240) : null,
          method: 'password',
        },
      }),
    ]);
  } catch (telemetryErr: unknown) {
    const msg = telemetryErr instanceof Error ? telemetryErr.message : String(telemetryErr);
    console.warn('[LOGIN_TELEMETRY_WARNING] Non-blocking login tracking skipped:', msg);
  }
}

/**
 * Executes administrative authentication against Supabase Auth.
 *
 * Security Lifecycle:
 * 1. Validates input schema via Zod; rejects malformed or oversized payloads.
 * 2. Enforces progressive rate limiting by composite client identity (IP + normalized email).
 * 3. Injects artificial latency (1,500ms) on repeated failures to throttle automated attacks.
 * 4. Validates credentials with Supabase Auth; sets HttpOnly chunked session cookies.
 * 5. Rejects suspended accounts and immediately revokes issued session.
 * 6. Sanitizes target destination path to eliminate Open Redirect vulnerabilities (CWE-601).
 *
 * @param {LoginActionResult | null} _prevState Previous action state from useActionState.
 * @param {FormData} formData Form data containing email, password, and optional next URL.
 * @returns {Promise<LoginActionResult>} Action result object indicating success or failure reason.
 */
export async function loginAction(
  _prevState: LoginActionResult | null,
  formData: FormData
): Promise<LoginActionResult> {
  // Correlate server events without using any part of the submitted credentials.
  const attemptId = crypto.randomUUID();
  console.info('[CRM_LOGIN] attempt', { attemptId });
  const rawEmail = formData.get('email');
  const rawPassword = formData.get('password');
  const rawNext = formData.get('next')?.toString();

  const parseResult = LoginSchema.safeParse({
    email: rawEmail,
    password: rawPassword,
    next: rawNext,
  });

  if (!parseResult.success) {
    console.info('[CRM_LOGIN] invalid_input', { attemptId });
    const firstError = parseResult.error.issues[0]?.message || 'Invalid corporate credentials';
    return {
      success: false,
      error: firstError,
    };
  }

  const { email, password, next } = parseResult.data;
  const clientIp = await resolveClientIp();
  const rateLimitKey = `${clientIp}:${email}`;

  // Evaluate brute-force rate limit status
  const rateLimitStatus = checkRateLimit(rateLimitKey);
  if (!rateLimitStatus.allowed) {
    console.info('[CRM_LOGIN] rate_limited', { attemptId });
    return {
      success: false,
      error: `Access temporarily restricted due to consecutive failed attempts. Please retry in ${rateLimitStatus.remainingLockoutSeconds} seconds.`,
      remainingLockoutSeconds: rateLimitStatus.remainingLockoutSeconds,
      isLocked: true,
    };
  }

  // Inject artificial latency if threshold (attempts 4-5) is reached
  if (rateLimitStatus.delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, rateLimitStatus.delayMs));
  }

  try {
    const supabase = await createClient();
    const supabaseHost = new URL(getEnv().NEXT_PUBLIC_SUPABASE_URL).hostname;
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user) {
      const providerCode = error?.code;
      console.warn('[CRM_LOGIN] provider_rejected', {
        attemptId,
        supabaseHost,
        status: error?.status,
        code: providerCode && /^[a-z0-9_]{1,64}$/.test(providerCode) ? providerCode : undefined,
        userReturned: Boolean(data.user),
      });
      const recordResult = recordFailedAttempt(rateLimitKey);

      if (recordResult.isLocked) {
        return {
          success: false,
          error: `Consecutive failed authentication threshold exceeded. System locked for 15 minutes.`,
          remainingLockoutSeconds: recordResult.remainingLockoutSeconds,
          isLocked: true,
        };
      }

      // Generic authentication failure notice defending against user enumeration
      return {
        success: false,
        error: 'Invalid corporate credentials',
      };
    }

    // Inspect account status for perimeter suspension defense
    const accountStatus =
      (data.user.app_metadata?.status as string | undefined) ||
      (data.user.user_metadata?.status as string | undefined);

    if (accountStatus === 'suspended') {
      console.info('[CRM_LOGIN] account_suspended', { attemptId });
      await supabase.auth.signOut();
      return {
        success: false,
        error: 'Corporate account is suspended. Contact agency administration.',
      };
    }

    // Reset rate limiter on successful authentication
    resetRateLimit(rateLimitKey);

    let userAgent: string | null = null;
    try {
      const hdrs = await headers();
      userAgent = hdrs.get('user-agent');
    } catch {
      userAgent = null;
    }

    await recordLoginTelemetry(
      data.user.id,
      data.user.email || email,
      clientIp,
      userAgent,
      supabase
    );

    let syncedRole = (data.user.app_metadata?.role as string | undefined) || '';
    let syncedDomain = (data.user.app_metadata?.account_domain as string | undefined) || '';

    // SEC-03: Synchronize profile role, account_domain, status, and allowed_tabs into app_metadata
    // Ensures Next.js Edge Proxy and Server Components have synchronized, authoritative JWT claims
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('role, account_domain, status, allowed_tabs')
        .eq('id', data.user.id)
        .maybeSingle();

      if (profile) {
        syncedRole = profile.role;
        syncedDomain = profile.account_domain || 'internal_crm';

        if (profile.status === 'suspended') {
          console.info('[CRM_LOGIN] account_suspended', { attemptId });
          await supabase.auth.signOut();
          return {
            success: false,
            error: 'Corporate account is suspended. Contact agency administration.',
          };
        }

        if (syncedDomain === 'client_hub' || isClientRole(syncedRole)) {
          console.info('[CRM_LOGIN] client_hub_blocked_on_crm_login', { attemptId });
          await supabase.auth.signOut();
          return {
            success: false,
            error: 'External Client Hub accounts must sign in at /hub/login.',
            redirectTo: '/hub/login',
          };
        }

        const currentMetadata = data.user.app_metadata || {};
        const isStale =
          !currentMetadata.role ||
          currentMetadata.role !== profile.role ||
          currentMetadata.account_domain !== syncedDomain ||
          currentMetadata.status !== profile.status ||
          !currentMetadata.allowed_tabs ||
          JSON.stringify(currentMetadata.allowed_tabs) !== JSON.stringify(profile.allowed_tabs);

        if (isStale) {
          const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
          if (!serviceRoleKey || serviceRoleKey.trim().length < 20) {
            console.info('[AUTH_SYNC_INFO] SUPABASE_SERVICE_ROLE_KEY not configured in environment; delegating role claims evaluation to Server Components.');
          } else {
            const adminClient = getAdminClient();
            await adminClient.auth.admin.updateUserById(data.user.id, {
              app_metadata: {
                ...currentMetadata,
                role: profile.role,
                account_domain: syncedDomain,
                status: profile.status,
                allowed_tabs: profile.allowed_tabs,
              },
            });

            await supabase.auth.refreshSession();
          }
        }
      }
    } catch (syncError: unknown) {
      const syncErrorMessage = syncError instanceof Error ? syncError.message : String(syncError);
      console.warn('[AUTH_SYNC_WARNING] Non-blocking JWT metadata synchronization failed; delegating to Server Component:', syncErrorMessage);
    }

    if (syncedDomain === 'client_hub' || isClientRole(syncedRole)) {
      await supabase.auth.signOut();
      return {
        success: false,
        error: 'External Client Hub accounts must sign in at /hub/login.',
        redirectTo: '/hub/login',
      };
    }

    // Intercept mandatory first-login password rotation for newly provisioned personnel
    const mustChangePassword =
      data.user.app_metadata?.must_change_password === true ||
      data.user.user_metadata?.must_change_password === true;

    if (mustChangePassword) {
      console.info('[CRM_LOGIN] password_change_required', { attemptId });
      return {
        success: true,
        redirectTo: '/admin/reset-password',
      };
    }

    const defaultCrmHome = isDeliveryStaffRole(syncedRole) ? '/admin/my-desk' : '/admin';
    let safeDestination = sanitizeScopedRedirectUrl(
      next,
      isDeliveryStaffRole(syncedRole) ? ['/admin/my-desk', '/admin/works'] : ['/admin'],
      defaultCrmHome
    );
    if (safeDestination === '/admin/login' || safeDestination.startsWith('/admin/login')) {
      safeDestination = defaultCrmHome;
    }

    console.info('[CRM_LOGIN] authenticated', { attemptId });
    return {
      success: true,
      redirectTo: safeDestination,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown internal error';
    console.error('[AUTH_ACTION_FATAL] Unexpected failure during administrative login:', {
      attemptId,
      configurationError: message.startsWith('[CRITICAL CONFIGURATION ERROR]'),
    });
    return {
      success: false,
      error: 'An internal authentication error occurred. Please try again later.',
    };
  }
}

/**
 * Executes staff account registration against Supabase Auth.
 *
 * Security Lifecycle:
 * 1. Validates input schema via Zod (full name, corporate email, 8+ char password).
 * 2. Checks honeypot field to drop automated bot registrations silently.
 * 3. Enforces progressive rate limiting by client IP and email coordinate to defend against registration floods.
 * 4. Creates user identity in Supabase Auth.
 * 5. Atomically provisions public profile record with 'sales_executive' default role via Admin client.
 * 6. Executes compensating rollback if profile provisioning fails to prevent orphaned Auth identities.
 * 7. Sanitizes redirect destination to eliminate Open Redirect vulnerabilities (CWE-601).
 *
 * @param {SignupActionResult | null} _prevState Previous action state from useActionState.
 * @param {FormData} formData Form data containing fullName, email, password, terms, and optional next URL.
 * @returns {Promise<SignupActionResult>} Action result object indicating success or failure reason.
 */
export async function signupAction(
  _prevState: SignupActionResult | null,
  formData: FormData
): Promise<SignupActionResult> {
  // Honeypot check for anti-bot defense
  const honeypot = formData.get('website')?.toString();
  if (honeypot && honeypot.trim().length > 0) {
    return {
      success: false,
      error: 'Registration request could not be processed.',
    };
  }

  const rawFullName = formData.get('fullName');
  const rawEmail = formData.get('email');
  const rawPassword = formData.get('password');
  const rawTerms = formData.get('terms')?.toString();
  const rawNext = formData.get('next')?.toString();

  const parseResult = SignupSchema.safeParse({
    fullName: rawFullName,
    email: rawEmail,
    password: rawPassword,
    terms: rawTerms,
    next: rawNext,
  });

  if (!parseResult.success) {
    const validationErrors: Record<string, string> = {};
    for (const issue of parseResult.error.issues) {
      const field = issue.path[0]?.toString();
      if (field && !validationErrors[field]) {
        validationErrors[field] = issue.message;
      }
    }
    const firstError = parseResult.error.issues[0]?.message || 'Invalid registration details';
    return {
      success: false,
      error: firstError,
      validationErrors,
    };
  }

  const { fullName, email, password, next } = parseResult.data;
  const clientIp = await resolveClientIp();
  const rateLimitKey = `${clientIp}:signup:${email}`;

  // Evaluate brute-force rate limit status
  const rateLimitStatus = checkRateLimit(rateLimitKey);
  if (!rateLimitStatus.allowed) {
    return {
      success: false,
      error: `Registration temporarily restricted due to consecutive requests. Please retry in ${rateLimitStatus.remainingLockoutSeconds} seconds.`,
      remainingLockoutSeconds: rateLimitStatus.remainingLockoutSeconds,
      isLocked: true,
    };
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
        },
      },
    });

    if (error || !data.user) {
      recordFailedAttempt(rateLimitKey);
      return {
        success: false,
        error: error?.message || 'Unable to complete registration. Please try again.',
      };
    }

    // Provision profile row via Supabase Admin Client to ensure CRM authorization integrity
    try {
      const adminClient = getAdminClient();
      const { data: existingProfile } = await adminClient
        .from('profiles')
        .select('id')
        .eq('id', data.user.id)
        .maybeSingle();

      if (!existingProfile) {
        const { error: profileError } = await adminClient.from('profiles').insert({
          id: data.user.id,
          email,
          full_name: fullName,
          role: 'sales_executive',
          job_title: 'Commercial Executive',
          status: 'active',
          must_change_password: false,
        });

        if (profileError) {
          console.error('[SIGNUP_PROFILE_ERROR] Profile provisioning failed; executing compensating rollback:', profileError.message);
          await adminClient.auth.admin.deleteUser(data.user.id);
          return {
            success: false,
            error: 'Unable to initialize agency profile. Please contact administration.',
          };
        }
      }
    } catch (profileError: unknown) {
      console.warn('[SIGNUP_PROFILE_WARN] Profile provisioning handled by database trigger or existing profile:', profileError);
    }

    // Reset rate limiter on successful registration
    resetRateLimit(rateLimitKey);

    // If confirmation is required (email verification enabled on Supabase project)
    if (!data.session) {
      return {
        success: true,
        requiresEmailConfirmation: true,
      };
    }

    // Sanitize destination to guarantee strictly internal navigation
    let safeDestination = sanitizeRedirectUrl(next, '/admin');
    if (
      safeDestination === '/admin/login' ||
      safeDestination.startsWith('/admin/login') ||
      safeDestination === '/admin/signup' ||
      safeDestination.startsWith('/admin/signup')
    ) {
      safeDestination = '/admin';
    }

    return {
      success: true,
      redirectTo: safeDestination,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown internal error';
    console.error('[SIGNUP_ACTION_FATAL] Unexpected failure during account registration:', message);
    return {
      success: false,
      error: 'An internal error occurred during registration. Please try again later.',
    };
  }
}

/**
 * Executes a mandatory first-login password reset for provisioned team users.
 *
 * Security Lifecycle:
 * 1. Cryptographically validates active caller session with Supabase Auth.
 * 2. Parses and validates input with strict Zod password complexity rules.
 * 3. Rotates password via Supabase Auth client (supabase.auth.updateUser).
 * 4. Resets must_change_password flag to false in both auth metadata and public.profiles.
 * 5. Records an immutable audit log entry in public.team_audit_logs.
 *
 * @param {ResetPasswordResult | null} _prevState Previous action state.
 * @param {FormData} formData Form data containing newPassword and confirmPassword.
 * @returns {Promise<ResetPasswordResult>} Result envelope indicating success or failure.
 */
export async function resetTemporaryPassword(
  _prevState: ResetPasswordResult | null,
  formData: FormData
): Promise<ResetPasswordResult> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        success: false,
        error: 'Authentication required. Please log in before resetting credentials.',
      };
    }

    const rawNewPassword = formData.get('newPassword');
    const rawConfirmPassword = formData.get('confirmPassword');

    const parseResult = ResetPasswordSchema.safeParse({
      newPassword: rawNewPassword,
      confirmPassword: rawConfirmPassword,
    });

    if (!parseResult.success) {
      const validationErrors: Record<string, string> = {};
      parseResult.error.issues.forEach((issue) => {
        const field = issue.path[0] ? String(issue.path[0]) : 'form';
        validationErrors[field] = issue.message;
      });

      return {
        success: false,
        error: parseResult.error.issues[0]?.message || 'Validation failed. Please correct the highlighted errors.',
        validationErrors,
      };
    }

    const { newPassword } = parseResult.data;
    const adminClient = getAdminClient();

    const { data: existingProfile } = await adminClient
      .from('profiles')
      .select('role, account_domain, must_change_password, client_temp_password_expires_at')
      .eq('id', user.id)
      .maybeSingle();

    if (
      existingProfile?.must_change_password &&
      existingProfile.client_temp_password_expires_at &&
      new Date(existingProfile.client_temp_password_expires_at).getTime() < Date.now()
    ) {
      await supabase.auth.signOut();
      return {
        success: false,
        error: 'Your temporary setup password has expired (72-hour limit). Request a fresh reset from your Marca Ubi project lead.',
      };
    }

    // 1. Update Auth identity password and reset user_metadata flag
    const { error: updateAuthError } = await supabase.auth.updateUser({
      password: newPassword,
      data: {
        must_change_password: false,
      },
    });

    if (updateAuthError) {
      return {
        success: false,
        error: `Password update failed: ${updateAuthError.message}`,
      };
    }

    // 2. Clear must_change_password flag in Supabase Auth app_metadata (requires service_role admin privileges)
    const { error: appMetaError } = await adminClient.auth.admin.updateUserById(user.id, {
      app_metadata: {
        ...(user.app_metadata ?? {}),
        must_change_password: false,
      },
    });

    if (appMetaError) {
      console.warn('[PASSWORD_RESET_WARNING] Failed to update app_metadata.must_change_password:', appMetaError.message);
    } else {
      // Refresh session cookie so Edge Proxy reads updated app_metadata.must_change_password === false immediately
      await supabase.auth.refreshSession();
    }

    // 3. Clear must_change_password and 72h TTL in public.profiles
    const { error: profileError } = await adminClient
      .from('profiles')
      .update({
        must_change_password: false,
        client_temp_password_expires_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (profileError) {
      console.warn('[PASSWORD_RESET_WARNING] Failed to update profiles.must_change_password:', profileError.message);
    }

    // 4. Record immutable compliance entry in public.team_audit_logs
    const { error: auditError } = await adminClient.from('team_audit_logs').insert({
      actor_id: user.id,
      action: 'password_reset_completed',
      target_user_email: user.email ?? 'unknown',
      details: {
        target_user_id: user.id,
        reset_type: 'initial_mandatory_rotation',
        completed_at: new Date().toISOString(),
      },
    });

    if (auditError) {
      console.warn('[AUDIT_WARNING] Password reset audit entry failed to record:', auditError.message);
    }

    const isClientAccount =
      existingProfile?.account_domain === 'client_hub' ||
      isClientRole(existingProfile?.role);
    const redirectTo = isClientAccount
      ? '/hub'
      : isDeliveryStaffRole(existingProfile?.role)
        ? '/admin/my-desk'
        : '/admin';

    return {
      success: true,
      redirectTo,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown internal error';
    console.error('[PASSWORD_RESET_FATAL] Unexpected error during password reset:', message);
    return {
      success: false,
      error: 'An internal error occurred during password rotation. Please try again.',
    };
  }
}

export interface LogoutActionResult {
  success: boolean;
  redirectTo: string;
  error?: string;
}

/**
 * Terminates the active administrative session across all Supabase cookies and clears authentication context.
 * Returns structured navigation target to allow the client to execute a hard browser window navigation,
 * completely purging the client-side RSC cache and in-memory heap to prevent state leaks.
 * Defensively catches Supabase connection errors to prevent unhandled Server Action rejections.
 */
export async function logoutAction(): Promise<LogoutActionResult> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signOut();

    if (error) {
      console.warn('[AUTH_LOGOUT_WARN] Supabase signOut reported non-fatal error:', error.message);
      return {
        success: false,
        redirectTo: '/admin/login',
        error: error.message,
      };
    }

    return {
      success: true,
      redirectTo: '/admin/login',
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown internal error';
    console.error('[AUTH_LOGOUT_FATAL] Unexpected error during session logout:', message);
    return {
      success: false,
      redirectTo: '/admin/login',
      error: 'An unexpected error occurred during logout.',
    };
  }
}

/**
 * External Client Hub authentication action (`/hub/login`).
 * Enforces progressive rate limiting, `client_hub` domain isolation, 72-hour temporary password TTL,
 * active Hub seat verification, and mandatory first-login password rotation (`/hub/reset-password`).
 */
export async function hubLoginAction(
  _prevState: LoginActionResult | null,
  formData: FormData
): Promise<LoginActionResult> {
  const attemptId = crypto.randomUUID();
  console.info('[HUB_LOGIN] attempt', { attemptId });

  const parseResult = LoginSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
    next: formData.get('next')?.toString(),
  });

  if (!parseResult.success) {
    return {
      success: false,
      error: parseResult.error.issues[0]?.message || 'Invalid credentials',
    };
  }

  const { email, password, next } = parseResult.data;
  const clientIp = await resolveClientIp();
  const rateLimitKey = `${clientIp}:hub:${email}`;

  const rateLimitStatus = checkRateLimit(rateLimitKey);
  if (!rateLimitStatus.allowed) {
    return {
      success: false,
      error: `Too many failed attempts. Please retry in ${rateLimitStatus.remainingLockoutSeconds} seconds.`,
      remainingLockoutSeconds: rateLimitStatus.remainingLockoutSeconds,
      isLocked: true,
    };
  }

  if (rateLimitStatus.delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, rateLimitStatus.delayMs));
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user) {
      const recordResult = recordFailedAttempt(rateLimitKey);
      if (recordResult.isLocked) {
        return {
          success: false,
          error: 'Consecutive failed login limit reached. Please wait 15 minutes before retrying.',
          remainingLockoutSeconds: recordResult.remainingLockoutSeconds,
          isLocked: true,
        };
      }
      return {
        success: false,
        error: 'Invalid client portal credentials.',
      };
    }

    resetRateLimit(rateLimitKey);

    const adminClient = getAdminClient();
    const { data: profile } = await adminClient
      .from('profiles')
      .select('role, account_domain, status, must_change_password, client_temp_password_expires_at, allowed_tabs')
      .eq('id', data.user.id)
      .maybeSingle();

    if (!profile || profile.status === 'suspended') {
      await supabase.auth.signOut();
      return {
        success: false,
        error: 'This Client Hub account is suspended. Contact your Marca Ubi project lead.',
        redirectTo: '/hub/revoked',
      };
    }

    if (profile.account_domain !== 'client_hub' || !isClientRole(profile.role)) {
      await supabase.auth.signOut();
      return {
        success: false,
        error: 'Internal agency staff must sign in at /admin/login.',
        redirectTo: '/admin/login',
      };
    }

    if (
      profile.must_change_password &&
      profile.client_temp_password_expires_at &&
      new Date(profile.client_temp_password_expires_at).getTime() < Date.now()
    ) {
      await supabase.auth.signOut();
      return {
        success: false,
        error: 'Your 72-hour temporary setup password has expired. Ask your Marca Ubi project lead for a new password reset.',
      };
    }

    const { data: activeMemberships } = await adminClient
      .from('work_members')
      .select('id, status, expires_at, client_works!inner(hub_enabled, archived_at)')
      .eq('user_id', data.user.id);

    const nowMs = Date.now();
    const hasActiveHubProject = (activeMemberships ?? []).some((m) => {
      const cw = Array.isArray(m.client_works) ? m.client_works[0] : m.client_works;
      const notExpired = !m.expires_at || new Date(m.expires_at).getTime() > nowMs;
      return m.status === 'active' && notExpired && cw?.hub_enabled === true && cw?.archived_at === null;
    });

    if (!hasActiveHubProject) {
      const hasOnlyRevoked =
        (activeMemberships ?? []).length > 0 &&
        (activeMemberships ?? []).every((m) => m.status === 'revoked');
      return {
        success: true,
        redirectTo: hasOnlyRevoked ? '/hub/revoked' : '/hub/unavailable',
      };
    }

    const currentHubMeta = data.user.app_metadata || {};
    const hubMetaStale =
      currentHubMeta.role !== profile.role ||
      currentHubMeta.account_domain !== 'client_hub' ||
      currentHubMeta.status !== profile.status ||
      Boolean(currentHubMeta.must_change_password) !== Boolean(profile.must_change_password) ||
      !Array.isArray(currentHubMeta.allowed_tabs) ||
      currentHubMeta.allowed_tabs.length > 0;

    if (hubMetaStale) {
      await adminClient.auth.admin.updateUserById(data.user.id, {
        app_metadata: {
          ...currentHubMeta,
          role: profile.role,
          account_domain: 'client_hub',
          status: profile.status,
          must_change_password: Boolean(profile.must_change_password),
          allowed_tabs: [],
        },
      });
      await supabase.auth.refreshSession();
    }

    if (profile.must_change_password) {
      return {
        success: true,
        redirectTo: '/hub/reset-password',
      };
    }

    const safeDestination = sanitizeScopedRedirectUrl(next, ['/hub'], '/hub');
    return {
      success: true,
      redirectTo:
        safeDestination === '/hub/login' || safeDestination.startsWith('/hub/login')
          ? '/hub'
          : safeDestination,
    };
  } catch (err: unknown) {
    console.error('[HUB_LOGIN_FATAL]', {
      attemptId,
      message: err instanceof Error ? err.message : 'Unknown internal error',
    });
    return {
      success: false,
      error: 'An internal authentication error occurred. Please try again later.',
    };
  }
}

/**
 * Terminates a Client Hub session and returns `/hub/login` for hard browser navigation.
 */
export async function hubLogoutAction(): Promise<LogoutActionResult> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      return { success: false, redirectTo: '/hub/login', error: error.message };
    }
    return { success: true, redirectTo: '/hub/login' };
  } catch {
    return {
      success: false,
      redirectTo: '/hub/login',
      error: 'An unexpected error occurred during logout.',
    };
  }
}
