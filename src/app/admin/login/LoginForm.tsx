'use client';

/**
 * @file LoginForm.tsx
 * @description Staff sign-in form for the Marca Ubi Commercial Desk.
 *              Renders only the form body inside the shared auth shell, which owns the wordmark,
 *              page heading and subline. Client-side validation gates dispatch to `loginAction`
 *              while server failures, URL error params and progressive lockout state continue to
 *              surface in the form-level alert box.
 */

import React, { useActionState, useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { loginAction } from '@/app/actions/auth';
import { sanitizeRedirectUrl } from '@/app/lib/auth-redirect';
import type { LoginActionResult } from '@/types/crm';
import styles from './login.module.scss';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type LoginField = 'email' | 'password';
type LoginFieldErrors = Partial<Record<LoginField, string>>;

/**
 * Client-side preconditions mirroring the server login schema. The server remains authoritative;
 * these rules exist so users get inline feedback without a round trip and without native browser
 * validation bubbles (the form is rendered with `noValidate`).
 */
function validateLoginFields(email: string, password: string): LoginFieldErrors {
  const errors: LoginFieldErrors = {};
  const trimmedEmail = email.trim();

  if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!password) {
    errors.password = 'Enter your password.';
  }

  return errors;
}

export function LoginForm(): React.ReactElement {
  const searchParams = useSearchParams();
  const rawNext = searchParams.get('next') || searchParams.get('callbackUrl');
  const nextParam = sanitizeRedirectUrl(rawNext, '/admin');
  const urlError = searchParams.get('error');

  const [state, formAction, actionPending] = useActionState<LoginActionResult | null, FormData>(
    loginAction,
    null
  );
  const [transitionPending, startTransition] = useTransition();
  const isPending = actionPending || transitionPending;

  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [rememberMe, setRememberMe] = useState<boolean>(true);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(0);
  const [prevServerLockout, setPrevServerLockout] = useState<number | undefined>(undefined);

  // Synchronize server-provided lockout seconds without cascading effect renders (React 19 pattern)
  if (
    state?.remainingLockoutSeconds &&
    state.remainingLockoutSeconds > 0 &&
    state.remainingLockoutSeconds !== prevServerLockout
  ) {
    setPrevServerLockout(state.remainingLockoutSeconds);
    setLockoutSeconds(state.remainingLockoutSeconds);
  }

  useEffect(() => {
    if (lockoutSeconds <= 0) return;

    const timer = setInterval(() => {
      setLockoutSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(timer);
  }, [lockoutSeconds]);

  // Execute full navigation upon successful authentication to persist cookie session
  useEffect(() => {
    if (state?.success && state?.redirectTo) {
      window.location.href = state.redirectTo as string;
    }
  }, [state?.success, state?.redirectTo]);

  // Determine error message precedence: active action state overrides initial URL error query
  let displayError: string | null = null;
  if (state?.error) {
    displayError = state.error;
  } else if (urlError) {
    switch (urlError) {
      case 'account_suspended':
        displayError = 'Corporate account has been suspended. Contact agency administration.';
        break;
      case 'unauthorized_role_access':
        displayError = 'Your account does not possess the required privileges for that resource.';
        break;
      case 'profile_not_found':
        displayError = 'Corporate profile could not be located. Contact agency administration.';
        break;
      case 'session_expired':
        displayError = 'Administrative session has expired. Please re-authenticate.';
        break;
      case 'missing_auth_code':
        displayError = 'Authentication handshake failed: missing authorization code.';
        break;
      case 'auth_exchange_failed':
        displayError = 'Authentication exchange failed. Please sign in again.';
        break;
      default:
        displayError = 'Authentication failed. Please verify your corporate credentials.';
        break;
    }
  }

  const isLocked = lockoutSeconds > 0 || state?.isLocked;

  /** Clears a single field's inline error as soon as the user edits that field. */
  const clearFieldError = (field: LoginField): void => {
    setFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  /**
   * Validates before dispatching. Building FormData from the live form preserves hidden inputs
   * (e.g. `next`) and the optionally checked `remember` checkbox exactly as native submission would.
   */
  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const nextErrors = validateLoginFields(
      String(formData.get('email') ?? ''),
      String(formData.get('password') ?? '')
    );
    setFieldErrors(nextErrors);

    if (nextErrors.email || nextErrors.password) {
      return;
    }

    startTransition(() => {
      formAction(formData);
    });
  };

  return (
    <div className={styles.cardContainer}>
      {displayError && (
        <div id="login-error" className={styles.alertBox} role="alert" aria-live="assertive">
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
          <div>
            <span>{displayError}</span>
            {lockoutSeconds > 0 && (
              <span className={styles.lockoutCountdown}>
                {' '}(Cooldown remaining: {lockoutSeconds}s)
              </span>
            )}
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        className={styles.form}
        aria-describedby={displayError ? 'login-error' : undefined}
        suppressHydrationWarning
      >
        <input type="hidden" name="next" value={nextParam} />

        <div className={styles.fieldGroup}>
          <label htmlFor="email" className={styles.label}>
            Email
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              disabled={isPending || isLocked}
              className={`${styles.input} ${fieldErrors.email ? styles.inputError : ''}`}
              aria-invalid={fieldErrors.email ? true : undefined}
              aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
              onChange={() => clearFieldError('email')}
              suppressHydrationWarning
            />
          </div>
          {fieldErrors.email && (
            <p id="login-email-error" className={styles.fieldError}>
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
          <label htmlFor="password" className={styles.label}>
            Password
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              disabled={isPending || isLocked}
              className={`${styles.input} ${styles.inputWithToggle} ${
                fieldErrors.password ? styles.inputError : ''
              }`}
              aria-invalid={fieldErrors.password ? true : undefined}
              aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
              onChange={() => clearFieldError('password')}
              suppressHydrationWarning
            />
            <button
              type="button"
              className={styles.togglePasswordBtn}
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              aria-controls="password"
              disabled={isPending || isLocked}
            >
              {showPassword ? (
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
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              ) : (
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
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              )}
            </button>
          </div>
          {fieldErrors.password && (
            <p id="login-password-error" className={styles.fieldError}>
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

        <div className={styles.optionsRow}>
          <label className={styles.checkboxLabel}>
            <input
              type="checkbox"
              name="remember"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className={styles.checkbox}
            />
            <span>Remember me</span>
          </label>

          <Link href="/admin/reset-password" className={styles.forgotLink}>
            Forgot Password?
          </Link>
        </div>

        <button
          type="submit"
          disabled={isPending || isLocked}
          className={styles.submitBtn}
          aria-busy={isPending ? true : undefined}
          aria-live="polite"
        >
          {isPending ? (
            <>
              <span className={styles.btnSpinner} aria-hidden="true" />
              <span>Signing in…</span>
            </>
          ) : isLocked ? (
            <span>Locked ({lockoutSeconds}s)</span>
          ) : (
            <span>Sign In</span>
          )}
        </button>
      </form>

      <p className={styles.switchRow}>
        <span>Don’t have an account? </span>
        <Link href="/admin/signup" className={styles.switchLink}>
          Sign Up
        </Link>
      </p>

      <p className={styles.helpRow}>
        Locked out or forgotten your password? Email{' '}
        <a href="mailto:security@marcaubi.com" className={styles.helpLink}>
          agency security
        </a>
      </p>
    </div>
  );
}
