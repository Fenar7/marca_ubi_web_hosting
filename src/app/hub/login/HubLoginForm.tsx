'use client';

/**
 * @file HubLoginForm.tsx
 * @description External Client Hub authentication form (`/hub/login`) bound to `hubLoginAction`.
 *              Renders only the form body inside the shared auth shell. Client-side validation
 *              gates dispatch; progressive lockout countdown, URL error hydration, accessible
 *              password toggle and hard navigation post-login (fresh HttpOnly session cookies)
 *              are preserved. Validates inline without native browser bubbles.
 */

import React, { useActionState, useEffect, useState, useTransition } from 'react';
import { useSearchParams } from 'next/navigation';
import { hubLoginAction } from '@/app/actions/auth';
import { sanitizeScopedRedirectUrl } from '@/app/lib/auth-redirect';
import { purgeHubClientCaches } from '@/app/hub/HubRootClientProvider';
import styles from './hub-login.module.scss';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const URL_ERROR_MAP: Readonly<Record<string, string>> = {
  account_suspended: 'This Client Hub account is suspended. Please contact your Marca Ubi project lead.',
  session_expired: 'Your session has expired. Please sign in again.',
  missing_auth_code: 'Authentication handshake was incomplete. Please sign in with your credentials.',
  auth_exchange_failed: 'Verification failed. Please sign in again.',
  hub_unavailable: 'Your Client Hub workspace is currently paused.',
};

type HubLoginField = 'email' | 'password';
type HubLoginFieldErrors = Partial<Record<HubLoginField, string>>;

/**
 * Client-side preconditions for the hub login form. The server action stays authoritative;
 * these checks give immediate inline feedback and replace native validation bubbles.
 */
function validateHubLoginFields(email: string, password: string): HubLoginFieldErrors {
  const errors: HubLoginFieldErrors = {};
  const trimmedEmail = email.trim();

  if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!password) {
    errors.password = 'Enter your password.';
  }

  return errors;
}

export function HubLoginForm(): React.ReactElement {
  const searchParams = useSearchParams();
  const rawNext = searchParams.get('next');
  const nextUrl = sanitizeScopedRedirectUrl(rawNext, ['/hub'], '/hub');
  const urlErrorCode = searchParams.get('error');

  const [state, formAction, actionPending] = useActionState(hubLoginAction, null);
  const [transitionPending, startTransition] = useTransition();
  const isPending = actionPending || transitionPending;
  const [showPassword, setShowPassword] = useState(false);
  const [elapsedSinceLock, setElapsedSinceLock] = useState(0);
  const [fieldErrors, setFieldErrors] = useState<HubLoginFieldErrors>({});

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

  /** Clears a single field's inline error as soon as the user edits that field. */
  const clearFieldError = (field: HubLoginField): void => {
    setFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  /**
   * Validates before dispatching. FormData is built from the live form so the hidden `next`
   * input travels with the action exactly as native submission would deliver it.
   */
  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const nextErrors = validateHubLoginFields(
      String(formData.get('email') ?? ''),
      String(formData.get('password') ?? '')
    );
    setFieldErrors(nextErrors);

    if (nextErrors.email || nextErrors.password) {
      return;
    }

    // A fresh credential attempt clears any elapsed lockout offset before the server responds.
    setElapsedSinceLock(0);
    startTransition(() => {
      formAction(formData);
    });
  };

  return (
    <div className={styles.cardContainer}>
      {errorBanner ? (
        <div role="alert" aria-live="assertive" className={styles.alertBox}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>
            {errorBanner}
            {lockoutSeconds > 0 ? ` (${lockoutSeconds}s remaining)` : ''}
          </span>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className={styles.form} noValidate>
        <input type="hidden" name="next" value={nextUrl} />

        <div className={styles.fieldGroup}>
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
            className={`${styles.input} ${fieldErrors.email ? styles.inputError : ''}`}
            aria-invalid={fieldErrors.email ? true : undefined}
            aria-describedby={fieldErrors.email ? 'hub-email-error' : undefined}
            onChange={() => clearFieldError('email')}
          />
          {fieldErrors.email && (
            <p id="hub-email-error" className={styles.fieldError}>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>{fieldErrors.email}</span>
            </p>
          )}
        </div>

        <div className={styles.fieldGroup}>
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
              className={`${styles.input} ${styles.inputWithToggle} ${
                fieldErrors.password ? styles.inputError : ''
              }`}
              aria-invalid={fieldErrors.password ? true : undefined}
              aria-describedby={fieldErrors.password ? 'hub-password-error' : undefined}
              onChange={() => clearFieldError('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              aria-controls="hub-password"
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
          {fieldErrors.password && (
            <p id="hub-password-error" className={styles.fieldError}>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>{fieldErrors.password}</span>
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isPending || lockoutSeconds > 0}
          className={styles.submitBtn}
          aria-busy={isPending ? true : undefined}
          aria-live="polite"
        >
          {isPending ? (
            <>
              <span className={styles.btnSpinner} aria-hidden="true" />
              <span>Signing in…</span>
            </>
          ) : lockoutSeconds > 0 ? (
            <span>Locked ({lockoutSeconds}s)</span>
          ) : (
            <span>Sign in to Client Hub</span>
          )}
        </button>
      </form>

      <p className={styles.helperNote}>
        Sign in using the email and password provided by your Marca Ubi administrator. Need a
        password reset? Contact your Marca Ubi project lead.
      </p>
    </div>
  );
}
