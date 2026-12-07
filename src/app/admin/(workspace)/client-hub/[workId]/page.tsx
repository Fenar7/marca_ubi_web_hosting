/**
 * @file page.tsx
 * @description Dedicated Full-Page Project Client Hub Console (`/admin/client-hub/[workId]`).
 *              Enforces `isCrmWriteRole` + `admin` / `sales_manager` access boundaries,
 *              validates UUID `workId`, and hydrates project detail + audit timeline in parallel.
 * @module app/admin/(workspace)/client-hub/[workId]/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getHubAuditTimelineAction } from '@/app/actions/client-hub-admin';
import { loadSingleProjectHubDetailAction } from '@/app/actions/client-hub-control-center';
import { getCachedCallerProfile } from '@/app/lib/supabase/server';
import { isCrmWriteRole } from '@/app/lib/team-permissions-config';
import type { HubAuditLogEntry } from '@/types/client-hub';
import {
  ClientHubDetailClient,
  type ClientHubDetailSection,
} from './ClientHubDetailClient';
import ClientHubDetailLoading from './loading';
import styles from './ClientHubDetail.module.scss';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Project Client Hub | Marca Ubi Enterprise CRM',
  robots: {
    index: false,
    follow: false,
  },
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_SECTIONS: ReadonlySet<ClientHubDetailSection> = new Set([
  'overview',
  'users',
  'chat',
  'milestones',
  'governance',
  'audit',
]);

interface ClientHubDetailPageProps {
  params: Promise<{ workId: string }>;
  searchParams: Promise<{
    section?: string | string[];
    channelId?: string | string[];
  }>;
}

function pickParam(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

async function ClientHubDetailLoader({
  workId,
  userId,
  userRole,
  initialSection,
  initialChannelId,
}: {
  workId: string;
  userId: string;
  userRole: string;
  initialSection: ClientHubDetailSection;
  initialChannelId: string | null;
}): Promise<React.ReactElement> {
  const [detailRes, auditRes] = await Promise.all([
    loadSingleProjectHubDetailAction(workId),
    getHubAuditTimelineAction({
      workId,
      limit: 50,
      offset: 0,
    }),
  ]);

  if (!detailRes.success || !detailRes.data) {
    if (detailRes.code === 'NOT_FOUND') {
      notFound();
    }
    if (detailRes.code === 'FORBIDDEN') {
      redirect('/admin/client-hub');
    }
    return (
      <div className={styles.pageShell}>
        <div className={`${styles.feedbackBanner} ${styles.feedbackError}`} role="alert">
          <span>{detailRes.error ?? 'Failed to load project Client Hub detail.'}</span>
        </div>
      </div>
    );
  }

  const initialAuditEntries: HubAuditLogEntry[] =
    auditRes.success && auditRes.data ? auditRes.data : [];

  const renderedAtMs = Date.parse(new Date().toISOString());

  return (
    <ClientHubDetailClient
      workId={workId}
      currentUserId={userId}
      currentUserRole={userRole}
      initialSection={initialSection}
      initialChannelId={initialChannelId}
      renderedAtMs={renderedAtMs}
      detail={detailRes.data}
      initialAuditEntries={initialAuditEntries}
      initialAuditError={!auditRes.success ? 'Unable to load the audit trail.' : null}
    />
  );
}

export default async function ClientHubDetailPage({
  params,
  searchParams,
}: ClientHubDetailPageProps): Promise<React.ReactElement> {
  const { workId } = await params;
  if (!UUID_REGEX.test(workId)) {
    notFound();
  }

  const { user, profile } = await getCachedCallerProfile();
  if (!user) {
    redirect(`/admin/login?next=${encodeURIComponent(`/admin/client-hub/${workId}`)}`);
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

  const resolvedSearch = await searchParams;
  const rawSection = pickParam(resolvedSearch.section) as ClientHubDetailSection;
  const initialSection: ClientHubDetailSection = VALID_SECTIONS.has(rawSection)
    ? rawSection
    : 'overview';
  const rawChannelId = pickParam(resolvedSearch.channelId);
  const initialChannelId = UUID_REGEX.test(rawChannelId) ? rawChannelId : null;

  return (
    <Suspense fallback={<ClientHubDetailLoading />}>
      <ClientHubDetailLoader
        workId={workId}
        userId={profile.id}
        userRole={profile.role}
        initialSection={initialSection}
        initialChannelId={initialChannelId}
      />
    </Suspense>
  );
}
