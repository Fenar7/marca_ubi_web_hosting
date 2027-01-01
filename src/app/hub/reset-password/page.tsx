/**
 * @file page.tsx
 * @description Mandatory first-login password rotation for Client Hub external seats (`/hub/reset-password`).
 */

import React from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { AdminAuthShell } from '@/app/admin/components/auth/AdminAuthShell';
import { ResetPasswordForm } from '@/app/admin/reset-password/ResetPasswordForm';

export const metadata: Metadata = {
  title: 'Set Your Password | Marca Ubi Client Hub',
  robots: { index: false, follow: false },
};

export default async function HubResetPasswordPage(): Promise<React.ReactElement> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/hub/login?next=%2Fhub%2Freset-password');
  }

  const mustChangePassword =
    user.app_metadata?.must_change_password === true ||
    user.user_metadata?.must_change_password === true;

  if (!mustChangePassword) {
    redirect('/hub');
  }

  return (
    <AdminAuthShell
      title="Set a permanent password"
      description="Your 72-hour temporary password must be replaced before entering your project workspace."
      variant="hub"
    >
      <ResetPasswordForm />
    </AdminAuthShell>
  );
}
