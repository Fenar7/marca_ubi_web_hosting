'use client';

/**
 * @file SignupForm.tsx
 * @description Administrative account registration form for the Marca Ubi Commercial Desk.
 *              Renders only the form body inside the shared auth shell, which owns the wordmark,
 *              page heading and subline. Client-side validation gates dispatch to `signupAction`;
 *              server-returned per-field validation errors are mapped onto the same inline slots,
 *              and global failures or lockout state surface in the form-level alert box.
 */

import React, { useActionState, useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { signupAction } from '@/app/actions/auth';
import { sanitizeRedirectUrl } from '@/app/lib/auth-redirect';
import type { SignupActionResult } from '@/types/crm';
import styles from './signup.module.scss';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

type SignupField = 'fullName' | 'email' | 'password';
type SignupFieldErrors = Partial<Record<SignupField, string>>;

/**
 * Client-side preconditions mirroring the server signup schema (name >= 2 chars after trim,
 * email shape, password >= 8 chars). The server stays authoritative; these checks only spare
 * a round trip and replace native browser validation bubbles (`noValidate` on the form).
 */
function validateSignupFields(fullName: string, email: string, password: string): SignupFieldErrors {
  const errors: SignupFieldErrors = {};
  const trimmedName = fullName.trim();
  const trimmedEmail = email.trim();

  if (!trimmedName) {
    errors.fullName = 'Enter your full name.';
  } else if (trimmedName.length < 2) {
    errors.fullName = 'Full name must contain at least 2 characters.';
  }

  if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!password) {
    errors.password = 'Enter your password.';
  } else if (password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  return errors;
}

export function SignupForm(): React.ReactElement {
  const searchParams = useSearchParams();
  const rawNext = searchParams.get('next') || searchParams.get('callbackUrl');
  const nextParam = sanitizeRedirectUrl(rawNext, '/admin');

  const [state, formAction, actionPending] = useActionState<SignupActionResult | null, FormData>(
    signupAction,
    null
  );
  const [transitionPending, startTransition] = useTransition();
  const isPending = actionPending || transitionPending;

  const [fieldErrors, setFieldErrors] = useState<SignupFieldErrors>({});
  const [clearedServerFields, setClearedServerFields] = useState<Partial<Record<SignupField, boolean>>>({});
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [agreedToTerms, setAgreedToTerms] = useState<boolean>(true);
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

  const isLocked = lockoutSeconds > 0 || state?.isLocked;

  /**
   * Resolves the inline error for a field: client-side errors take precedence, and server-side
   * `validationErrors[key]` stays visible until the user edits that field.
   */
  const getFieldError = (field: SignupField): string | undefined => {
    if (fieldErrors[field]) return fieldErrors[field];
    if (clearedServerFields[field]) return undefined;
    return state?.validationErrors?.[field];
  };

  /** Clears both the client error and any server error for the edited field. */
  const handleFieldEdit = (field: SignupField): void => {
    setFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    setClearedServerFields((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  };

  /**
   * Validates before dispatching. Building FormData from the live form preserves hidden inputs
   * (`next`), the honeypot `website` field and the optionally checked `terms` checkbox exactly
   * as native submission would.
   */
  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const nextErrors = validateSignupFields(
      String(formData.get('fullName') ?? ''),
      String(formData.get('email') ?? ''),
      String(formData.get('password') ?? '')
    );
    setFieldErrors(nextErrors);

    if (nextErrors.fullName || nextErrors.email || nextErrors.password) {
      return;
    }

    // Fresh submission: allow the server's validation errors for every field to show again.
    setClearedServerFields({});
    startTransition(() => {
      formAction(formData);
    });
  };

  const fullNameError = getFieldError('fullName');
  const emailError = getFieldError('email');
  const passwordError = getFieldError('password');

  return (
    <div className={styles.cardContainer}>
      {state?.requiresEmailConfirmation && (
        <div className={styles.successBox} role="status">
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
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          <div>
            <strong>Account registered successfully!</strong>
            <p>Please check your corporate inbox to confirm your email before signing in.</p>
          </div>
        </div>
      )}

      {state?.error && !state.requiresEmailConfirmation && (
        <div id="signup-error" className={styles.alertBox} role="alert" aria-live="assertive">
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
            <span>{state.error}</span>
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
        aria-describedby={state?.error && !state.requiresEmailConfirmation ? 'signup-error' : undefined}
        suppressHydrationWarning
      >
        <input type="hidden" name="next" value={nextParam} />
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          className={styles.honeypot}
          aria-hidden="true"
        />

        <div className={styles.fieldGroup}>
          <label htmlFor="fullName" className={styles.label}>
            Full Name
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="fullName"
              name="fullName"
              type="text"
              autoComplete="name"
              required
              disabled={isPending || isLocked}
              className={`${styles.input} ${fullNameError ? styles.inputError : ''}`}
              aria-invalid={fullNameError ? true : undefined}
              aria-describedby={fullNameError ? 'signup-fullname-error' : undefined}
              onChange={() => handleFieldEdit('fullName')}
              suppressHydrationWarning
            />
          </div>
          {fullNameError && (
            <p id="signup-fullname-error" className={styles.fieldError}>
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
              <span>{fullNameError}</span>
            </p>
          )}
        </div>

        <div className={styles.fieldGroup}>
          <label htmlFor="email" className={styles.label}>
            Work Email
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              disabled={isPending || isLocked}
              className={`${styles.input} ${emailError ? styles.inputError : ''}`}
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? 'signup-email-error' : undefined}
              onChange={() => handleFieldEdit('email')}
              suppressHydrationWarning
            />
          </div>
          {emailError && (
            <p id="signup-email-error" className={styles.fieldError}>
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
              <span>{emailError}</span>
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
              autoComplete="new-password"
              required
              disabled={isPending || isLocked}
              className={`${styles.input} ${styles.inputWithToggle} ${
                passwordError ? styles.inputError : ''
              }`}
              aria-invalid={passwordError ? true : undefined}
              aria-describedby={passwordError ? 'signup-password-error' : undefined}
              onChange={() => handleFieldEdit('password')}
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
          {passwordError && (
            <p id="signup-password-error" className={styles.fieldError}>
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
              <span>{passwordError}</span>
            </p>
          )}
        </div>

        <div className={styles.termsRow}>
          <label className={styles.checkboxLabel}>
            <input
              type="checkbox"
              name="terms"
              checked={agreedToTerms}
              onChange={(e) => setAgreedToTerms(e.target.checked)}
              required
              className={styles.checkbox}
            />
            <span>
              I agree to the{' '}
              <a href="/terms" target="_blank" rel="noopener noreferrer" className={styles.termsLink}>
                Terms of Service
              </a>{' '}
              and{' '}
              <a href="/privacy" target="_blank" rel="noopener noreferrer" className={styles.termsLink}>
                Privacy Policy
              </a>
            </span>
          </label>
        </div>

        <button
          type="submit"
          disabled={isPending || isLocked || !agreedToTerms}
          className={styles.submitBtn}
          aria-busy={isPending ? true : undefined}
          aria-live="polite"
        >
          {isPending ? (
            <>
              <span className={styles.btnSpinner} aria-hidden="true" />
              <span>Creating account…</span>
            </>
          ) : isLocked ? (
            <span>Locked ({lockoutSeconds}s)</span>
          ) : (
            <span>Create Account</span>
          )}
        </button>
      </form>

      <p className={styles.switchRow}>
        <span>Already have an account? </span>
        <Link href="/admin/login" className={styles.switchLink}>
          Sign In
        </Link>
      </p>
    </div>
  );
}
