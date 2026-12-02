/**
 * @file page.tsx
 * @description Dedicated Personnel Profile & Performance Workspace route (/admin/team/[id]).
 *              Next.js 16 App Router Server Component with dynamic parameter resolution,
 *              session authentication, and commercial performance hydration.
 * @module app/admin/team/[id]/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getCachedCallerProfile } from '@/app/lib/supabase/server';
import { isCrmReadRole } from '@/app/lib/team-permissions-config';
import { getPersonnelProfile } from '@/app/actions/team';
import { PersonnelProfileWorkspaceClient } from './components/PersonnelProfileWorkspaceClient';

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  try {
    const { id } = await props.params;

    if (!id || !/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id)) {
      return {
        title: 'Personnel Profile | Marca Ubi Administration',
      };
    }

    const res = await getPersonnelProfile(id);
    if (!res.success || !res.data) {
      return {
        title: 'Personnel Not Found | Marca Ubi Administration',
      };
    }

    return {
      title: `${res.data.profile.full_name} — Personnel Dossier | Marca Ubi`,
      description: `Performance metrics, commercial velocity scorecards, and administrative security controls for ${res.data.profile.full_name}.`,
    };
  } catch (err: unknown) {
    console.error('[METADATA_FALLBACK] Personnel metadata error:', err instanceof Error ? err.message : err);
    return {
      title: 'Personnel Profile | Marca Ubi Administration',
    };
  }
}

export default async function PersonnelProfilePage(props: PageProps): Promise<React.ReactElement> {
  const { id } = await props.params;

  if (!id || !/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(id)) {
    notFound();
  }

  const { user, profile } = await getCachedCallerProfile();

  if (!user) {
    redirect('/admin/login');
  }

  if (!profile || profile.status !== 'active') {
    redirect('/admin/login?error=account_suspended');
  }

  if (profile.account_domain === 'client_hub') {
    redirect('/hub');
  }

  if (!isCrmReadRole(profile.role)) {
    redirect('/admin/login?error=unauthorized_role_access');
  }

  const res = await getPersonnelProfile(id);

  if (!res.success || !res.data) {
    // If access was rejected due to authorization or inactive status, redirect to admin home with security alert
    if (res.error?.includes('Access Denied') || res.error?.includes('Unauthorized')) {
      redirect('/admin?error=unauthorized_role_access');
    }

    // Target record does not exist in the agency directory
    notFound();
  }

  return (
    <PersonnelProfileWorkspaceClient
      initialPayload={res.data}
      currentUserId={user.id}
    />
  );
}
