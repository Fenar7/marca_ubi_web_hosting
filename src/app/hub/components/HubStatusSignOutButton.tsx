'use client';

/**
 * @file HubStatusSignOutButton.tsx
 * @description Clears IndexedDB & localStorage Hub drafts via `purgeHubClientCaches()`, signs out
 *              via `hubLogoutAction()`, and executes a hard redirect to `/hub/login`.
 */

import React, { useTransition } from 'react';
import { hubLogoutAction } from '@/app/actions/auth';
import { purgeHubClientCaches } from '@/app/hub/HubRootClientProvider';
import styles from '@/app/hub/styles/hub-status.module.scss';

export interface HubStatusSignOutButtonProps {
  label?: string;
  pendingLabel?: string;
  redirectTo?: string;
  variant?: 'primary' | 'secondary';
}

export function HubStatusSignOutButton({
  label = 'Sign out & clear local drafts',
  pendingLabel = 'Signing out...',
  redirectTo,
  variant = 'primary',
}: HubStatusSignOutButtonProps): React.ReactElement {
  const [isPending, startTransition] = useTransition();

  const handleSignOut = () => {
    startTransition(async () => {
      await purgeHubClientCaches();
      const result = await hubLogoutAction();
      window.location.href = redirectTo || result.redirectTo || '/hub/login';
    });
  };

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={isPending}
      className={variant === 'secondary' ? styles.secondaryLink : styles.primaryActionBtn}
    >
      {isPending ? pendingLabel : label}
    </button>
  );
}
