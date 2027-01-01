'use client';

/**
 * @file ResetPasswordForm.tsx
 * @description Interactive Client Component for mandatory first-login password rotation.
 *              Renders only the form body inside the shared auth shell. Tracks password
 *              complexity live, shows inline field-level errors (complexity and confirmation
 *              match), and dispatches to `resetTemporaryPassword` only after client validation.
 * @module app/admin/reset-password/ResetPasswordForm
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useTransition } from 'react';
import { resetTemporaryPassword } from '@/app/actions/auth';
import styles from './reset-password.module.scss';

interface PasswordCriteria {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
  passwordsMatch: boolean;
}

/**
 * Returns the client-side inline error for the new password field, mirroring
 * ResetPasswordSchema. Empty values only report after a submit attempt; non-empty invalid
 * values report live so the criteria list and the inline message stay in sync.
 */
function getNewPasswordError(password: string, submitAttempted: boolean): string | undefined {
  if (!password) {
    return submitAttempted ? 'New password is required.' : undefined;
  }
  if (password.length < 12) {
    return 'Password must contain at least 12 characters.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must contain at least one uppercase letter.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must contain at least one lowercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must contain at least one numeric digit.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must contain at least one special character.';
  }
  if (password.length > 128) {
    return 'Password must not exceed 128 characters.';
  }
  return undefined;
}

/** Confirmation error: reports a mismatch live once the field has content. */
function getConfirmPasswordError(
  newPassword: string,
  confirmPassword: string,
  submitAttempted: boolean
): string | undefined {
  if (!confirmPassword) {
    return submitAttempted ? 'Password confirmation is required.' : undefined;
  }
  if (confirmPassword !== newPassword) {
    return 'Passwords do not match.';
  }
  return undefined;
}

export function ResetPasswordForm(): React.ReactElement {
  const [isPending, startTransition] = useTransition();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Dynamic evaluation of password security invariants
  const criteria: PasswordCriteria = {
    minLength: newPassword.length >= 12,
    hasUpper: /[A-Z]/.test(newPassword),
    hasLower: /[a-z]/.test(newPassword),
    hasNumber: /[0-9]/.test(newPassword),
    hasSymbol: /[^A-Za-z0-9]/.test(newPassword),
    passwordsMatch: newPassword.length > 0 && newPassword === confirmPassword,
  };

  const isFormValid =
    criteria.minLength &&
    criteria.hasUpper &&
    criteria.hasLower &&
    criteria.hasNumber &&
    criteria.hasSymbol &&
    criteria.passwordsMatch;

  const newPasswordError = getNewPasswordError(newPassword, submitAttempted);
  const confirmPasswordError = getConfirmPasswordError(
    newPassword,
    confirmPassword,
    submitAttempted
  );

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitAttempted(true);

    if (!isFormValid) {
      setErrorMessage('Please ensure all password complexity requirements are fulfilled.');
      return;
    }

    const formData = new FormData(event.currentTarget);

    startTransition(async () => {
      try {
        const result = await resetTemporaryPassword(null, formData);

        if (!result.success) {
          setErrorMessage(result.error || 'Failed to update credentials. Please try again.');
          return;
        }

        setSuccessMessage('Password successfully updated. Initializing workspace session...');

        setTimeout(() => {
          // Hard navigation to force Edge Middleware and Server Components to consume updated credentials
          window.location.href = result.redirectTo || '/admin';
        }, 1200);
      } catch (err: unknown) {
        console.error('[admin-password-reset] Unexpected failure:', err);
        setErrorMessage('Could not update the password. Please try again.');
      }
    });
  };

  return (
    <div className={styles.cardContainer}>
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {errorMessage && (
          <div className={styles.alertBox} role="alert" aria-live="assertive">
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
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className={styles.successBox} role="status" aria-live="polite">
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
            <span>{successMessage}</span>
          </div>
        )}

        <div className={styles.fieldGroup}>
          <label htmlFor="newPassword" className={styles.label}>
            New Permanent Password
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="newPassword"
              name="newPassword"
              type={showNewPassword ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={`${styles.input} ${newPasswordError ? styles.inputError : ''}`}
              autoComplete="new-password"
              required
              disabled={isPending || Boolean(successMessage)}
              aria-invalid={newPasswordError ? true : undefined}
              aria-describedby={newPasswordError ? 'reset-newpassword-error' : undefined}
            />
            <button
              type="button"
              className={styles.toggleButton}
              onClick={() => setShowNewPassword((prev) => !prev)}
              aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
              aria-pressed={showNewPassword}
              aria-controls="newPassword"
              disabled={isPending || Boolean(successMessage)}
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
                {showNewPassword ? (
                  <>
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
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
          {newPasswordError && (
            <p id="reset-newpassword-error" className={styles.fieldError}>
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
              <span>{newPasswordError}</span>
            </p>
          )}
        </div>

        <div className={styles.criteriaList} aria-label="Password complexity requirements">
          <div className={`${styles.criteriaItem} ${criteria.minLength ? styles.criteriaMet : ''}`}>
            <span
              className={`${styles.criteriaDot} ${criteria.minLength ? styles.criteriaDotMet : ''}`}
            />
            <span>
              At least 12 characters
              <span className={styles.srOnly}>
                {' '}({criteria.minLength ? 'Requirement met' : 'Requirement pending'})
              </span>
            </span>
          </div>

          <div className={`${styles.criteriaItem} ${criteria.hasUpper ? styles.criteriaMet : ''}`}>
            <span
              className={`${styles.criteriaDot} ${criteria.hasUpper ? styles.criteriaDotMet : ''}`}
            />
            <span>
              Uppercase letter (A-Z)
              <span className={styles.srOnly}>
                {' '}({criteria.hasUpper ? 'Requirement met' : 'Requirement pending'})
              </span>
            </span>
          </div>

          <div className={`${styles.criteriaItem} ${criteria.hasLower ? styles.criteriaMet : ''}`}>
            <span
              className={`${styles.criteriaDot} ${criteria.hasLower ? styles.criteriaDotMet : ''}`}
            />
            <span>
              Lowercase letter (a-z)
              <span className={styles.srOnly}>
                {' '}({criteria.hasLower ? 'Requirement met' : 'Requirement pending'})
              </span>
            </span>
          </div>

          <div className={`${styles.criteriaItem} ${criteria.hasNumber ? styles.criteriaMet : ''}`}>
            <span
              className={`${styles.criteriaDot} ${criteria.hasNumber ? styles.criteriaDotMet : ''}`}
            />
            <span>
              Numeric digit (0-9)
              <span className={styles.srOnly}>
                {' '}({criteria.hasNumber ? 'Requirement met' : 'Requirement pending'})
              </span>
            </span>
          </div>

          <div className={`${styles.criteriaItem} ${criteria.hasSymbol ? styles.criteriaMet : ''}`}>
            <span
              className={`${styles.criteriaDot} ${criteria.hasSymbol ? styles.criteriaDotMet : ''}`}
            />
            <span>
              Special symbol (!@#$)
              <span className={styles.srOnly}>
                {' '}({criteria.hasSymbol ? 'Requirement met' : 'Requirement pending'})
              </span>
            </span>
          </div>

          <div
            className={`${styles.criteriaItem} ${criteria.passwordsMatch ? styles.criteriaMet : ''}`}
          >
            <span
              className={`${styles.criteriaDot} ${
                criteria.passwordsMatch ? styles.criteriaDotMet : ''
              }`}
            />
            <span>
              Passwords match
              <span className={styles.srOnly}>
                {' '}({criteria.passwordsMatch ? 'Requirement met' : 'Requirement pending'})
              </span>
            </span>
          </div>
        </div>

        <div className={styles.fieldGroup}>
          <label htmlFor="confirmPassword" className={styles.label}>
            Confirm Permanent Password
          </label>
          <div className={styles.inputWrapper}>
            <input
              id="confirmPassword"
              name="confirmPassword"
              type={showConfirmPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className={`${styles.input} ${confirmPasswordError ? styles.inputError : ''}`}
              autoComplete="new-password"
              required
              disabled={isPending || Boolean(successMessage)}
              aria-invalid={confirmPasswordError ? true : undefined}
              aria-describedby={
                confirmPasswordError ? 'reset-confirmpassword-error' : undefined
              }
            />
            <button
              type="button"
              className={styles.toggleButton}
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
              aria-pressed={showConfirmPassword}
              aria-controls="confirmPassword"
              disabled={isPending || Boolean(successMessage)}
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
                {showConfirmPassword ? (
                  <>
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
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
          {confirmPasswordError && (
            <p id="reset-confirmpassword-error" className={styles.fieldError}>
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
              <span>{confirmPasswordError}</span>
            </p>
          )}
        </div>

        <button
          type="submit"
          className={styles.submitBtn}
          disabled={!isFormValid || isPending || Boolean(successMessage)}
          aria-busy={isPending ? true : undefined}
          aria-live="polite"
        >
          {isPending ? (
            <>
              <span className={styles.btnSpinner} aria-hidden="true" />
              <span>Updating password…</span>
            </>
          ) : (
            <span>Set New Password</span>
          )}
        </button>
      </form>
    </div>
  );
}
