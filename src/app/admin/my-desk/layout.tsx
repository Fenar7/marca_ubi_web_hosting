/**
 * @file layout.tsx
 * @description Standalone isolated layout for `/admin/my-desk` (outside `(workspace)/`).
 *              Renders zero CRM leads/deals/analytics chrome so Delivery Personnel (`employee`
 *              and `freelancer`) only see their assigned Hub deliverables.
 */

import React from 'react';
import type { Metadata } from 'next';
import Image from 'next/image';
import { redirect } from 'next/navigation';
import { getCachedCallerProfile } from '@/app/lib/supabase/server';
import { isClientRole, isCrmReadRole, isDeliveryStaffRole } from '@/app/lib/team-permissions-config';
import { MyDeskSignOutButton } from './MyDeskSignOutButton';
import styles from './MyDesk.module.scss';

export const metadata: Metadata = {
  title: 'My Desk | Marca Ubi Delivery',
  robots: { index: false, follow: false },
};

export default async function MyDeskLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.ReactElement> {
  const { user, profile } = await getCachedCallerProfile();

  if (!user) {
    redirect('/admin/login?next=%2Fadmin%2Fmy-desk');
  }

  if (!profile || profile.status !== 'active') {
    redirect('/admin/login?error=account_suspended');
  }

  if (profile.account_domain === 'client_hub' || isClientRole(profile.role)) {
    redirect('/hub');
  }

  if (!isDeliveryStaffRole(profile.role) && !isCrmReadRole(profile.role)) {
    redirect('/admin/login?error=unauthorized_role_access');
  }

  if (user.app_metadata?.must_change_password === true) {
    redirect('/admin/reset-password');
  }

  return (
    <div className={styles.deskShell}>
      <header className={styles.deskTopBar}>
        <div className={styles.brandGroup}>
          <Image src="/images/marca-ubi-dark.svg" alt="Marca Ubi" width={116} height={20} priority />
          <span className={styles.deskBadge}>My Desk</span>
        </div>
        <div className={styles.topActions}>
          <span className={styles.userLabel}>
            {profile.full_name} · {profile.role}
          </span>
          <MyDeskSignOutButton />
        </div>
      </header>
      <main className={styles.deskContainer}>{children}</main>
    </div>
  );
}
