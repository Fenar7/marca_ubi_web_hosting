/**
 * @file page.tsx
 * @description Staff sign-in entry for the Marca Ubi workspace.
 * @module admin/login/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { LoginForm } from './LoginForm';
import { AdminAuthShell } from '@/app/admin/components/auth/AdminAuthShell';
import styles from './login.module.scss';

export const metadata: Metadata = {
  title: 'Sign in | Marca Ubi',
  description: 'Sign in to the Marca Ubi agency workspace.',
  robots: { index: false, follow: false },
};

export default function AdminLoginPage(): React.ReactElement {
  return (
    <AdminAuthShell
      title="Sign in to Marca Ubi"
      description="Use your Marca Ubi account."
    >
      <Suspense
        fallback={
          <div className={styles.loadingPanel} role="status">
            <span className={styles.btnSpinner} aria-hidden="true" />
            Loading sign-in form
          </div>
        }
      >
        <LoginForm />
      </Suspense>
    </AdminAuthShell>
  );
}
