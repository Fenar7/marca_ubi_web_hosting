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
      title="Sign in to your project"
      description="Track milestones, review deliverables and stay aligned with your Marca Ubi team."
      variant="hub"
    >
      <Suspense fallback={null}>
        <HubLoginForm />
      </Suspense>
    </AdminAuthShell>
  );
}
