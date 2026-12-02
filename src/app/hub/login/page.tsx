import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { AdminAuthShell } from '@/app/admin/components/auth/AdminAuthShell';
import { HubLoginForm } from './HubLoginForm';

export const metadata: Metadata = {
  title: 'Sign In | Marca Ubi Client Hub',
  robots: { index: false, follow: false },
};

export default function HubLoginPage(): React.ReactElement {
  return (
    <AdminAuthShell
      eyebrow="Client Workspace"
      headline="Your project room, structured and direct."
      description="Sign in to track milestone progress, review deliverables, and stay aligned with your Marca Ubi team."
    >
      <Suspense fallback={null}>
        <HubLoginForm />
      </Suspense>
    </AdminAuthShell>
  );
}
