'use client';

/**
 * @file HubLoginForm.tsx
 * @description External Client Hub authentication form (`/hub/login`) bound to `hubLoginAction`.
 *              Includes progressive lockout countdown, URL error hydration, accessible password
 *              toggle, and hard navigation post-login to ensure fresh HttpOnly session cookies.
 */

import React, { useActionState, useEffect, useState } from 'react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { hubLoginAction } from '@/app/actions/auth';
import { sanitizeScopedRedirectUrl } from '@/app/lib/auth-redirect';
import { purgeHubClientCaches } from '@/app/hub/HubRootClientProvider';
import styles from './hub-login.module.scss';

const URL_ERROR_MAP: Readonly<Record<string, string>> = {
  account_suspended: 'This Client Hub account is suspended. Please contact your Marca Ubi project lead.',
  session_expired: 'Your session has expired. Please sign in again.',
  missing_auth_code: 'Authentication handshake was incomplete. Please sign in with your credentials.',
  auth_exchange_failed: 'Verification failed. Please sign in again.',
  hub_unavailable: 'Your Client Hub workspace is currently paused.',
};

export function HubLoginForm(): React.ReactElement {
  const searchParams = useSearchParams();
  const rawNext = searchParams.get('next');
  const nextUrl = sanitizeScopedRedirectUrl(rawNext, ['/hub'], '/hub');
  const urlErrorCode = searchParams.get('error');

  const [state, formAction, isPending] = useActionState(hubLoginAction, null);
  const [showPassword, setShowPassword] = useState(false);
  const [elapsedSinceLock, setElapsedSinceLock] = useState(0);

  const rawLockout = state?.isLocked && state.remainingLockoutSeconds ? state.remainingLockoutSeconds : 0;
  const lockoutSeconds = Math.max(0, rawLockout - elapsedSinceLock);

  useEffect(() => {
    if (lockoutSeconds <= 0) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setElapsedSinceLock((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds]);

  const handleFormAction = (formData: FormData) => {
    setElapsedSinceLock(0);
    formAction(formData);
  };

  useEffect(() => {
    if (state?.success && state.redirectTo) {
      const target = state.redirectTo;
      void purgeHubClientCaches().finally(() => {
        window.location.href = target;
      });
    }
  }, [state]);

  const errorBanner =
    state?.error ||
    (urlErrorCode && URL_ERROR_MAP[urlErrorCode] ? URL_ERROR_MAP[urlErrorCode] : null);

  return (
    <div className={styles.cardContainer}>
      <div className={styles.brandLockup}>
        <Image src="/images/marca-ubi-dark.svg" alt="Marca Ubi" width={128} height={24} priority />
      </div>

      <header className={styles.brandHeader}>
        <p className={styles.eyebrow}>Client Hub Access</p>
        <h1 className={styles.brandTitle}>Sign in to your project</h1>
        <p className={styles.brandSubtitle}>
          Review deliverables, approve milestones, and communicate directly with your Marca Ubi squad.
        </p>
      </header>

      {errorBanner ? (
        <div role="alert" className={styles.alertBox}>
          {errorBanner}
          {lockoutSeconds > 0 ? ` (${lockoutSeconds}s remaining)` : ''}
        </div>
      ) : null}

      <form action={handleFormAction} className={styles.form} noValidate>
        <input type="hidden" name="next" value={nextUrl} />

        <div className={styles.inputGroup}>
          <label htmlFor="hub-email" className={styles.label}>
            Work email
          </label>
          <input
            id="hub-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            disabled={isPending || lockoutSeconds > 0}
            placeholder="you@company.com"
            className={styles.input}
          />
        </div>

        <div className={styles.inputGroup}>
          <label htmlFor="hub-password" className={styles.label}>
            Password
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="hub-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              disabled={isPending || lockoutSeconds > 0}
              placeholder="Enter your password"
              className={`${styles.input} ${styles.passwordInput}`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className={styles.toggleButton}
              disabled={isPending}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {showPassword ? (
                  <>
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </>
                ) : (
                  <>
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </>
                )}
              </svg>
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={isPending || lockoutSeconds > 0}
          className={styles.submitBtn}
        >
          {isPending ? 'Signing in...' : lockoutSeconds > 0 ? `Locked (${lockoutSeconds}s)` : 'Sign in to Client Hub'}
        </button>
      </form>

      <p className={styles.helperNote}>
        New client seats receive a 72-hour temporary password from{' '}
        <strong>notifications@hub.marcaubi.com</strong>. Need a password reset? Contact your Marca
        Ubi administrator.
      </p>
    </div>
  );
}
