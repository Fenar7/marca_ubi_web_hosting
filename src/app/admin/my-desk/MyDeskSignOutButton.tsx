'use client';

import React, { useTransition } from 'react';
import { logoutAction } from '@/app/actions/auth';
import styles from './MyDesk.module.scss';

export function MyDeskSignOutButton(): React.ReactElement {
  const [isPending, startTransition] = useTransition();

  const handleSignOut = () => {
    startTransition(async () => {
      const res = await logoutAction();
      window.location.href = res.redirectTo || '/admin/login';
    });
  };

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={isPending}
      className={styles.signOutBtn}
    >
      {isPending ? 'Signing out...' : 'Sign out'}
    </button>
  );
}
