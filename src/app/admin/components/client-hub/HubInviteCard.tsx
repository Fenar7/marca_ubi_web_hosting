'use client';

/**
 * @file HubInviteCard.tsx
 * @description Copyable Client Hub credential handoff card displaying the login URL,
 *              client email, and admin-set password with mask/reveal and one-click
 *              copy actions for direct Super Admin onboarding handoff.
 * @module admin/components/client-hub/HubInviteCard
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useRef, useState } from 'react';
import type { ClientInviteCredentials } from '@/types/client-hub';
import styles from './HubInviteCard.module.scss';

export interface HubInviteCardProps {
  credentials: ClientInviteCredentials;
  clientName?: string;
  onDismiss?: () => void;
}

type CopyTarget = 'password' | 'url' | 'bundle' | null;

export function HubInviteCard({
  credentials,
  clientName,
  onDismiss,
}: HubInviteCardProps): React.ReactElement {
  const [showPassword, setShowPassword] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<CopyTarget>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  async function copyText(text: string, target: Exclude<CopyTarget, null>): Promise<void> {
    setCopyError(null);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      setCopiedTarget(target);
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = setTimeout(() => {
        setCopiedTarget(null);
      }, 2200);
    } catch {
      setCopyError('Clipboard access was blocked. Select and copy the credentials manually.');
    }
  }

  function buildInviteBundle(): string {
    const greeting = clientName ? `Hi ${clientName},\n\n` : '';
    return [
      `${greeting}Your Marca Ubi Client Hub access is ready for project ${credentials.projectCode}.`,
      '',
      `Login URL: ${credentials.hubLoginUrl}`,
      `Email: ${credentials.email}`,
      `Password: ${credentials.password}`,
      '',
      'Sign in with the email and password above to open your project workspace.',
    ].join('\n');
  }

  const maskedPassword = '\u2022'.repeat(Math.max(10, credentials.password.length));

  return (
    <section className={styles.card} aria-label="Client Hub Invite Credentials">
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>Ready to share</span>
          <h4 className={styles.title}>
            Client Hub Credentials ({credentials.projectCode})
          </h4>
        </div>
        {onDismiss ? (
          <button
            type="button"
            className={styles.dismissBtn}
            onClick={onDismiss}
            aria-label="Dismiss credentials card"
          >
            &times;
          </button>
        ) : null}
      </header>

      <dl className={styles.credentialList}>
        <div className={styles.credentialRow}>
          <dt className={styles.term}>Login URL</dt>
          <dd className={styles.detail}>
            <span className={styles.monoValue}>{credentials.hubLoginUrl}</span>
          </dd>
        </div>

        <div className={styles.credentialRow}>
          <dt className={styles.term}>Client Email</dt>
          <dd className={styles.detail}>
            <span className={styles.monoValue}>{credentials.email}</span>
          </dd>
        </div>

        <div className={styles.credentialRow}>
          <dt className={styles.term}>Password</dt>
          <dd className={styles.passwordDetail}>
            <span className={styles.monoValue}>
              {showPassword ? credentials.password : maskedPassword}
            </span>
            <button
              type="button"
              className={styles.revealBtn}
              onClick={() => setShowPassword((prev) => !prev)}
              aria-pressed={showPassword}
              aria-label={showPassword ? 'Hide password' : 'Reveal password'}
            >
              {showPassword ? 'Hide' : 'Reveal'}
            </button>
          </dd>
        </div>
      </dl>

      {copyError ? (
        <p role="alert" className={styles.errorText}>
          {copyError}
        </p>
      ) : null}

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.primaryActionBtn}
          onClick={() => void copyText(buildInviteBundle(), 'bundle')}
        >
          {copiedTarget === 'bundle' ? 'Copied Invite Bundle' : 'Copy Invite Bundle'}
        </button>
        <button
          type="button"
          className={styles.secondaryActionBtn}
          onClick={() => void copyText(credentials.password, 'password')}
        >
          {copiedTarget === 'password' ? 'Copied Password' : 'Copy Password'}
        </button>
        <button
          type="button"
          className={styles.secondaryActionBtn}
          onClick={() => void copyText(credentials.hubLoginUrl, 'url')}
        >
          {copiedTarget === 'url' ? 'Copied Login URL' : 'Copy Login URL'}
        </button>
      </div>

      <p className={styles.srStatus} aria-live="polite">
        {copiedTarget === 'bundle'
          ? 'Invite bundle copied to clipboard.'
          : copiedTarget === 'password'
            ? 'Password copied to clipboard.'
            : copiedTarget === 'url'
              ? 'Login URL copied to clipboard.'
              : ''}
      </p>
    </section>
  );
}
