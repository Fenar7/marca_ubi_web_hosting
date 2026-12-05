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

type MonogramTone = 'crimson' | 'emerald' | 'sky' | 'amber' | 'ink';

const MONOGRAM_TONES: readonly MonogramTone[] = ['crimson', 'ink', 'emerald', 'sky', 'amber'];

function getSpaceMonogram(label: string): string {
  const words = label
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'MU';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

function getMonogramTone(seed: string): MonogramTone {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return MONOGRAM_TONES[hash % MONOGRAM_TONES.length];
}

function getMonogramToneClass(tone: MonogramTone): string {
  switch (tone) {
    case 'crimson':
      return styles.monogramCrimson;
    case 'emerald':
      return styles.monogramEmerald;
    case 'sky':
      return styles.monogramSky;
    case 'amber':
      return styles.monogramAmber;
    case 'ink':
    default:
      return styles.monogramInk;
  }
}

function getMeterToneClass(percent: number): string {
  if (percent >= 70) return styles.meterBarEmerald;
  if (percent >= 30) return styles.meterBarCrimson;
  return styles.meterBarAmber;
}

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
              {projects.map((proj) => {
                const displayOrg = proj.company || proj.client_display_name;
                const monogram = getSpaceMonogram(displayOrg || proj.service_scope);
                const monogramClass = getMonogramToneClass(getMonogramTone(proj.project_code));
                const clampedProgress = Math.max(
                  0,
                  Math.min(100, proj.client_progress_percent ?? 0)
                );
                const filledBars = Math.round(clampedProgress / 10);
                const activeBarClass = getMeterToneClass(clampedProgress);
                const stageLabel = proj.delivery_stage.replace(/_/g, ' ');

                return (
                  <Link
                    key={proj.work_id}
                    href={`/hub/${encodeURIComponent(proj.project_code)}`}
                    className={styles.projectCard}
                  >
                    <div className={styles.cardTopRow}>
                      <div className={styles.cardIdentity}>
                        <span className={`${styles.spaceMonogram} ${monogramClass}`} aria-hidden="true">
                          {monogram}
                        </span>
                        <span className={styles.projectCode}>{proj.project_code}</span>
                      </div>
                      <span
                        className={`${styles.livePill} ${
                          proj.hub_enabled ? styles.livePillActive : styles.livePillLocked
                        }`}
                      >
                        {proj.hub_enabled ? 'LIVE' : 'LOCKED'}
                      </span>
                    </div>

                    <div className={styles.cardBody}>
                      <h2 className={styles.projectTitle}>{proj.service_scope}</h2>
                      <p className={styles.projectClient}>{displayOrg}</p>
                    </div>

                    <div className={styles.meterSection}>
                      <div className={styles.meterHeader}>
                        <span className={styles.stagePill}>{stageLabel}</span>
                        <span className={styles.progressValue}>{clampedProgress}% Sign-Off</span>
                      </div>
                      <div
                        className={styles.meterTrack}
                        role="progressbar"
                        aria-valuenow={clampedProgress}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`${clampedProgress}% deliverable sign-off`}
                      >
                        {Array.from({ length: 10 }, (_, idx) => (
                          <span
                            key={idx}
                            className={`${styles.meterBar} ${idx < filledBars ? activeBarClass : ''}`}
                          />
                        ))}
                      </div>
                    </div>

                    <div className={styles.cardFooter}>
                      <span className={styles.openAction}>Open Workspace &rarr;</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
