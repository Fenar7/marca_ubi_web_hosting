/**
 * @file page.tsx
 * @description Unified 5-tab `/admin/client-hub` Control Center Server Page (`force-dynamic`).
 *              Enforces `isCrmWriteRole` + `admin` / `sales_manager` access boundaries and
 *              hydrates Control Center datasets and the selected project's audit timeline inside `<Suspense>`.
 * @module app/admin/(workspace)/client-hub/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getHubAuditTimelineAction } from '@/app/actions/client-hub-admin';
import { loadControlCenterTabDataAction } from '@/app/actions/client-hub-control-center';
import { getCachedCallerProfile } from '@/app/lib/supabase/server';
import { isCrmWriteRole } from '@/app/lib/team-permissions-config';
import type { HubAuditLogEntry } from '@/types/client-hub';
import { ClientHubShell, type ClientHubTabId } from './ClientHubShell';
import ClientHubLoading from './loading';
import styles from './ClientHub.module.scss';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Client Hub Control Center | Marca Ubi Enterprise CRM',
  robots: {
    index: false,
    follow: false,
  },
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_TABS: ReadonlySet<ClientHubTabId> = new Set([
  'projects',
  'chat',
  'escalations',
  'dlp',
  'audit',
]);

interface ClientHubPageProps {
  searchParams: Promise<{
    tab?: string | string[];
    workId?: string | string[];
    channelId?: string | string[];
  }>;
}

function pickParam(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

async function ClientHubDataLoader({
  userId,
  userRole,
  initialTab,
  requestedWorkId,
  requestedChannelId,
}: {
  userId: string;
  userRole: string;
  initialTab: ClientHubTabId;
  requestedWorkId: string;
  requestedChannelId: string | null;
}): Promise<React.ReactElement> {
  const validWorkId = UUID_REGEX.test(requestedWorkId) ? requestedWorkId : '';

  const tabRes = await loadControlCenterTabDataAction();

  if (!tabRes.success || !tabRes.data) {
    return (
      <div className={styles.workspace}>
        <div className={styles.errorBox} role="alert">
          <strong>Failed to load Client Hub Control Center data.</strong>
          <span>{tabRes.error ?? 'Unexpected server error.'}</span>
        </div>
      </div>
    );
  }

  const { projects, escalations, incidents, whitelist, assignees } = tabRes.data;
  const effectiveWorkId = projects.some((project) => project.work_id === validWorkId)
    ? validWorkId
    : projects[0]?.work_id || '';
  // The initial audit page must use the same project shown in the audit selector.
  const auditRes = effectiveWorkId
    ? await getHubAuditTimelineAction({ workId: effectiveWorkId, limit: 50, offset: 0 })
    : null;
  const initialAuditEntries: HubAuditLogEntry[] =
    auditRes?.success && auditRes.data ? auditRes.data : [];

  const renderedAtMs = Date.parse(new Date().toISOString());

  return (
    <ClientHubShell
      currentUserId={userId}
      currentUserRole={userRole}
      initialTab={initialTab}
      initialWorkId={effectiveWorkId}
      initialChannelId={requestedChannelId}
      renderedAtMs={renderedAtMs}
      projects={projects}
      escalations={escalations}
      incidents={incidents}
      whitelist={whitelist}
      assignees={assignees}
      initialAuditEntries={initialAuditEntries}
      initialAuditError={auditRes && !auditRes.success ? 'Unable to load the audit trail.' : null}
    />
  );
}

export default async function ClientHubPage({
  searchParams,
}: ClientHubPageProps): Promise<React.ReactElement> {
  const { user, profile } = await getCachedCallerProfile();
  if (!user) {
    redirect('/admin/login?next=%2Fadmin%2Fclient-hub');
  }
  if (!profile || profile.status !== 'active') {
    redirect('/admin/login?error=account_suspended');
  }

  if (
    !isCrmWriteRole(profile.role) ||
    (profile.role !== 'admin' && profile.role !== 'sales_manager')
  ) {
    redirect('/admin');
  }

  const resolvedParams = await searchParams;
  const rawTab = pickParam(resolvedParams.tab) as ClientHubTabId;
  const initialTab: ClientHubTabId = VALID_TABS.has(rawTab) ? rawTab : 'projects';
  const requestedWorkId = pickParam(resolvedParams.workId);
  const rawChannelId = pickParam(resolvedParams.channelId);
  const requestedChannelId = UUID_REGEX.test(rawChannelId) ? rawChannelId : null;

  return (
    <Suspense fallback={<ClientHubLoading />}>
      <ClientHubDataLoader
        userId={profile.id}
        userRole={profile.role}
        initialTab={initialTab}
        requestedWorkId={requestedWorkId}
        requestedChannelId={requestedChannelId}
      />
    </Suspense>
  );
}
