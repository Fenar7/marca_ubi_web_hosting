/**
 * @file page.tsx
 * @description Entry index for `/hub`. Queries `hub_projects_safe` (RLS-enforced) for the
 *              authenticated caller; auto-redirects directly to `/hub/[projectCode]` when
 *              exactly one active project is assigned, or renders an Editorial Luxury switcher.
 * @module app/hub/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient, getCachedCallerProfile } from '@/app/lib/supabase/server';
import { isClientRole } from '@/app/lib/team-permissions-config';
import { HubStatusSignOutButton } from './components/HubStatusSignOutButton';
import { HubWelcomeBanner, type HubSeatRole } from './components/HubWelcomeBanner';
import type { HubProjectSafe } from '@/types/client-hub';
import styles from './hub-index.module.scss';

export const dynamic = 'force-dynamic';

export default async function HubIndexPage(): Promise<React.ReactElement> {
  const { user, profile } = await getCachedCallerProfile();
  if (!user || !profile) {
    redirect('/hub/login');
  }

  const supabase = await createClient();
  const [{ data: rawProjects }, { data: rawMemberships }] = await Promise.all([
    supabase
      .from('hub_projects_safe')
      .select(
        'work_id, project_code, client_display_name, company, service_scope, delivery_stage, health_status, client_progress_percent, hub_enabled'
      )
      .is('archived_at', null)
      .order('updated_at', { ascending: false }),
    supabase
      .from('work_members')
      .select('member_role, status, expires_at')
      .eq('user_id', user.id)
      .eq('status', 'active'),
  ]);

  const projects = (rawProjects ?? []) as Array<
    Pick<
      HubProjectSafe,
      | 'work_id'
      | 'project_code'
      | 'client_display_name'
      | 'company'
      | 'service_scope'
      | 'delivery_stage'
      | 'health_status'
      | 'client_progress_percent'
      | 'hub_enabled'
    >
  >;

  if (projects.length === 1) {
    redirect(`/hub/${encodeURIComponent(projects[0].project_code)}`);
  }

  const hasPrimarySeat = (rawMemberships ?? []).some(
    (m) =>
      m.member_role === 'client_primary' &&
      (!m.expires_at ||
        Date.parse(String(m.expires_at)) > Date.parse(new Date().toISOString()))
  );

  const seatRole: HubSeatRole = hasPrimarySeat
    ? 'client_primary'
    : isClientRole(profile.role) || profile.account_domain === 'client_hub'
      ? 'client_stakeholder'
      : 'agency_staff';

  return (
    <div className={styles.indexShell}>
      <header className={styles.topBar}>
        <div className={styles.brandRow}>
          <Image src="/images/marca-ubi-dark.svg" alt="Marca Ubi" width={116} height={20} priority />
          <span className={styles.hubBadge}>Client Hub</span>
        </div>
        <HubStatusSignOutButton />
      </header>

      <main className={styles.container}>
        <h1 className={styles.title}>Your Project Workspaces</h1>
        <p className={styles.subtitle}>
          Select an active project portal to view deliverables, milestones, and team channels.
        </p>

        {projects.length === 0 ? (
          <section className={styles.emptyCard}>
            <h2 className={styles.projectTitle}>No Active Hub Workspaces</h2>
            <p className={styles.projectMeta}>
              Your account does not currently have an active Client Hub project enabled. Please
              contact your Marca Ubi project manager to activate your workspace or verify your seat
              assignment.
            </p>
          </section>
        ) : (
          <>
            {projects.length > 1 && <HubWelcomeBanner seatRole={seatRole} />}
            <div className={styles.projectGrid}>
              {projects.map((proj) => (
                <Link
                  key={proj.work_id}
                  href={`/hub/${encodeURIComponent(proj.project_code)}`}
                  className={styles.projectCard}
                >
                  <span className={styles.projectCode}>{proj.project_code}</span>
                  <h2 className={styles.projectTitle}>{proj.service_scope}</h2>
                  <div className={styles.projectMeta}>
                    {proj.company || proj.client_display_name} ·{' '}
                    {proj.delivery_stage.replace(/_/g, ' ')}
                  </div>
                  <div className={styles.progressTrack} aria-hidden="true">
                    <div
                      className={styles.progressFill}
                      style={{ width: `${proj.client_progress_percent}%` }}
                    />
                  </div>
                  <div className={styles.projectMeta}>
                    {proj.client_progress_percent}% Deliverable Sign-Off
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
