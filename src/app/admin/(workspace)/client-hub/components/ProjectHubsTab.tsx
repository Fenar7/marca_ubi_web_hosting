'use client';

/**
 * @file ProjectHubsTab.tsx
 * @description Tab 1 of `/admin/client-hub`: v6.0 Xorba + Conceptzilla Portfolio Index.
 *              Supports searchable, filterable List (default) and Card Grid views
 *              with `#F8F9FC` toolbar & table header row, colored 32px Space Monogram
 *              badges, 10-bar discrete progress meters, dot-prefixed soft-tinted
 *              status & DLP pills, client avatar stacks, conditional severity callouts,
 *              and direct links to `/admin/client-hub/[workId]` and `/hub/[projectCode]`.
 * @module admin/client-hub/components/ProjectHubsTab
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import type {
  HubControlCenterProjectRow,
  HubPortfolioUserAvatar,
} from '@/types/client-hub';

type DeliveryStage = HubControlCenterProjectRow['delivery_stage'];
type HealthStatus = HubControlCenterProjectRow['health_status'];
import styles from './ProjectHubsTab.module.scss';

type ProjectFilterMode = 'all' | 'live' | 'locked' | 'attention' | 'delivered';
type PortfolioViewMode = 'list' | 'cards';

export interface ProjectHubsTabProps {
  projects: HubControlCenterProjectRow[];
  renderedAtMs?: number;
  onJumpToChat?: (workId: string) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: ProjectFilterMode; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'live', label: 'Live' },
  { id: 'locked', label: 'Locked' },
  { id: 'attention', label: 'Needs Attention' },
  { id: 'delivered', label: 'Delivered' },
];

const METER_BAR_COUNT = 10;

function SearchLineIcon(): React.ReactElement {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx={11} cy={11} r={7} />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function ListIcon(): React.ReactElement {
  return (
    <svg
      width={15}
      height={15}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
    </svg>
  );
}

function CardsGridIcon(): React.ReactElement {
  return (
    <svg
      width={15}
      height={15}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x={3} y={3} width={7} height={7} rx={1.5} />
      <rect x={14} y={3} width={7} height={7} rx={1.5} />
      <rect x={3} y={14} width={7} height={7} rx={1.5} />
      <rect x={14} y={14} width={7} height={7} rx={1.5} />
    </svg>
  );
}

const SPACE_COLORS: ReadonlyArray<string> = [
  '#111827',
  '#374151',
  '#B91C1C',
  '#0F766E',
  '#B45309',
  '#1D4ED8',
];

function getSpaceChipColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return SPACE_COLORS[hash % SPACE_COLORS.length];
}

function getSpaceMonogram(label: string): string {
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'CH';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

function SpaceMonogramChip({
  projectCode,
  label,
}: {
  projectCode: string;
  label: string;
}): React.ReactElement {
  const bg = getSpaceChipColor(projectCode || label);
  return (
    <span
      className={styles.spaceChip}
      style={{ backgroundColor: bg }}
      aria-hidden="true"
    >
      {getSpaceMonogram(label)}
    </span>
  );
}

function getProgressBarClass(health: HealthStatus): string {
  if (health === 'blocked') return styles.meterBarCrimson;
  if (health === 'at_risk') return styles.meterBarAmber;
  return styles.meterBarEmerald;
}

function formatHealthLabel(health: HealthStatus): {
  label: string;
  className: string;
} {
  if (health === 'blocked') {
    return { label: 'Blocked', className: styles.healthBlocked };
  }
  if (health === 'at_risk') {
    return { label: 'At Risk', className: styles.healthAtRisk };
  }
  return { label: 'On Track', className: styles.healthOnTrack };
}

function formatDeliveryStage(stage: DeliveryStage): string {
  return String(stage)
    .split('_')
    .map((part: string) => (part.length > 0 ? `${part[0].toUpperCase()}${part.slice(1)}` : ''))
    .join(' ');
}

function getAvatarInitials(user: HubPortfolioUserAvatar): string {
  const source = (user.full_name || user.public_display_alias || 'CL').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function getAvatarRoleClass(memberRole: string): string {
  if (memberRole === 'client_primary') return styles.avatarPrimary;
  if (memberRole === 'client_stakeholder') return styles.avatarStakeholder;
  return styles.avatarStaff;
}

function formatRelativeActivity(isoTimestamp: string | null | undefined, nowMs: number): string {
  if (!isoTimestamp) return 'No activity';
  const parsed = Date.parse(isoTimestamp);
  if (Number.isNaN(parsed)) return 'No activity';

  const diffSeconds = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSeconds < 60) return 'Just now';
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  return `${diffMonths}mo ago`;
}

/**
 * Renders a Conceptzilla-style 10-bar discrete progress meter (`3px x 14px` vertical bars)
 * paired with a tabular percentage readout.
 */
function DiscreteProgressMeter({
  percent,
  healthStatus,
}: {
  percent: number;
  healthStatus: HealthStatus;
}): React.ReactElement {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  const filledCount = Math.round((clamped / 100) * METER_BAR_COUNT);
  const activeClass = getProgressBarClass(healthStatus);

  return (
    <div className={styles.progressCol} aria-label={`${clamped}% complete`}>
      <div className={styles.meterBars} aria-hidden="true">
        {Array.from({ length: METER_BAR_COUNT }, (_, idx) => (
          <span
            key={idx}
            className={`${styles.meterBar} ${
              idx < filledCount ? activeClass : styles.meterBarEmpty
            }`}
          />
        ))}
      </div>
      <span className={styles.progressPct}>{clamped}%</span>
    </div>
  );
}

function ClientAvatarStack({
  users,
}: {
  users: HubPortfolioUserAvatar[];
}): React.ReactElement {
  if (users.length === 0) {
    return <span className={styles.noSeatsText}>No client seats</span>;
  }

  const visible = users.slice(0, 3);
  const overflow = users.length - visible.length;

  return (
    <div className={styles.avatarStack} aria-label={`${users.length} client seat(s)`}>
      {visible.map((user) => {
        const displayLabel = user.full_name || user.public_display_alias || 'Client';
        return (
          <span
            key={user.user_id}
            className={`${styles.avatarCircle} ${getAvatarRoleClass(user.member_role)}`}
            title={`${displayLabel} (${user.member_role.replace(/_/g, ' ')})`}
          >
            {getAvatarInitials(user)}
          </span>
        );
      })}
      {overflow > 0 && (
        <span
          className={`${styles.avatarCircle} ${styles.avatarOverflow}`}
          title={`${overflow} more client seat(s)`}
        >
          +{overflow}
        </span>
      )}
    </div>
  );
}

function SeverityCallout({
  openEscalations,
  unreviewedDlp,
}: {
  openEscalations: number;
  unreviewedDlp: number;
}): React.ReactElement | null {
  if (openEscalations === 0 && unreviewedDlp === 0) return null;

  const parts: string[] = [];
  if (openEscalations > 0) parts.push(`${openEscalations} esc`);
  if (unreviewedDlp > 0) parts.push(`${unreviewedDlp} DLP`);

  const isCritical = openEscalations > 0;

  return (
    <span
      className={`${styles.severityCallout} ${
        isCritical ? styles.severityCritical : styles.severityWarning
      }`}
    >
      {parts.join(' · ')}
    </span>
  );
}

function ProjectActions({ project }: { project: HubControlCenterProjectRow }): React.ReactElement {
  return (
    <>
      <Link
        href={`/admin/client-hub/${project.work_id}`}
        className={styles.workspaceBtn}
      >
        <span>Open Workspace</span>
        <span aria-hidden="true">→</span>
      </Link>
      <Link
        href={`/hub/${project.project_code}`}
        target="_blank"
        rel="noopener noreferrer"
        className={styles.portalBtn}
      >
        <span>Portal</span>
        <span aria-hidden="true">↗</span>
      </Link>
    </>
  );
}

export function ProjectHubsTab({
  projects,
  renderedAtMs,
}: ProjectHubsTabProps): React.ReactElement {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<ProjectFilterMode>('all');
  const [viewMode, setViewMode] = useState<PortfolioViewMode>('list');
  const [fallbackNowMs] = useState<number>(() => Date.now());
  const referenceNowMs = renderedAtMs ?? fallbackNowMs;

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (filterMode === 'live' && !p.hub_enabled) return false;
      if (filterMode === 'locked' && p.hub_enabled) return false;
      if (filterMode === 'delivered' && p.delivery_stage !== 'delivered') return false;
      if (filterMode === 'attention') {
        const needsAttention =
          p.open_escalations_count > 0 ||
          p.unreviewed_dlp_count > 0 ||
          p.unread_client_messages_count > 0 ||
          p.health_status === 'at_risk' ||
          p.health_status === 'blocked';
        if (!needsAttention) return false;
      }

      if (!q) return true;
      return (
        p.project_code.toLowerCase().includes(q) ||
        p.client_name.toLowerCase().includes(q) ||
        (p.company ?? '').toLowerCase().includes(q)
      );
    });
  }, [projects, searchQuery, filterMode]);

  return (
    <div className={styles.container}>
      <div className={styles.toolbar}>
        <div className={styles.toolbarLeft}>
          <label className={styles.searchBox}>
            <SearchLineIcon />
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Search PRJ-XXXX, client, company..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search client portals by code, client, or company"
            />
          </label>

          <div className={styles.filterGroup} role="group" aria-label="Filter portals">
            {FILTER_OPTIONS.map((opt) => {
              const isActive = filterMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  className={`${styles.filterBtn} ${isActive ? styles.filterBtnActive : ''}`}
                  aria-pressed={isActive}
                  onClick={() => setFilterMode(opt.id)}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className={styles.viewToggle} role="group" aria-label="Portfolio view mode">
          <button
            type="button"
            className={`${styles.viewToggleBtn} ${
              viewMode === 'list' ? styles.viewToggleBtnActive : ''
            }`}
            aria-pressed={viewMode === 'list'}
            onClick={() => setViewMode('list')}
          >
            <ListIcon />
            <span>List</span>
          </button>
          <button
            type="button"
            className={`${styles.viewToggleBtn} ${
              viewMode === 'cards' ? styles.viewToggleBtnActive : ''
            }`}
            aria-pressed={viewMode === 'cards'}
            onClick={() => setViewMode('cards')}
          >
            <CardsGridIcon />
            <span>Cards</span>
          </button>
        </div>
      </div>

      {filteredProjects.length === 0 ? (
        <div className={styles.emptyState}>
          <h3 className={styles.emptyTitle}>No portals match your filters</h3>
          <p className={styles.emptyDesc}>
            Adjust your search query or filter pills, or provision a new client hub from the
            control center header.
          </p>
        </div>
      ) : viewMode === 'list' ? (
        <div className={styles.listTable} role="table" aria-label="Client portals">
          <div className={styles.listHeaderRow} role="row">
            <span role="columnheader">Project / Client</span>
            <span role="columnheader">Client progress</span>
            <span role="columnheader">Portal &amp; DLP</span>
            <span role="columnheader">Seats &amp; Activity</span>
            <span role="columnheader" className={styles.listHeaderActions}>Actions</span>
          </div>
          {filteredProjects.map((project) => {
            const healthInfo = formatHealthLabel(project.health_status);
            const primaryTitle = project.company || project.client_name;
            const secondaryTitle = project.company
              ? `${project.client_name} · ${project.service_scope}`
              : project.service_scope;
            const channelCount = project.active_channels_count ?? 0;
            const clientUsers = project.client_users ?? [];
            const relativeActivity = formatRelativeActivity(
              project.last_client_activity_at,
              referenceNowMs
            );
            const isFlagOnly = project.dlp_client_mode === 'flag_and_alert';

            return (
              <article key={project.work_id} className={styles.listRow} role="row">
                <div className={styles.identityCol} role="cell">
                  <SpaceMonogramChip
                    projectCode={project.project_code}
                    label={primaryTitle}
                  />
                  <div className={styles.identityTextCol}>
                    <div className={styles.identityTop}>
                      <span className={styles.projectCodeChip}>{project.project_code}</span>
                      <span className={styles.stageBadge}>
                        {formatDeliveryStage(project.delivery_stage)}
                      </span>
                      <span className={`${styles.healthPill} ${healthInfo.className}`}>
                        {healthInfo.label}
                      </span>
                    </div>
                    <h3 className={styles.primaryName}><Link href={`/admin/client-hub/${project.work_id}`} className={styles.projectLink}>{primaryTitle}</Link></h3>
                    {secondaryTitle && <p className={styles.secondaryMeta}>{secondaryTitle}</p>}
                  </div>
                </div>

                <div role="cell"><DiscreteProgressMeter
                  percent={project.client_progress_percent}
                  healthStatus={project.health_status}
                /></div>

                <div className={styles.stateCol} role="cell">
                  <span
                    className={`${styles.statusPill} ${
                      project.hub_enabled ? styles.statusPillLive : styles.statusPillOff
                    }`}
                  >
                    <span
                      className={`${styles.statusDot} ${
                        project.hub_enabled ? styles.statusDotLive : ''
                      }`}
                      aria-hidden="true"
                    />
                    {project.hub_enabled ? 'LIVE' : 'LOCKED'}
                  </span>
                  <span
                    className={`${styles.dlpChip} ${
                      isFlagOnly ? styles.dlpChipAmber : styles.dlpChipCrimson
                    }`}
                  >
                    <span className={styles.dlpDot} aria-hidden="true" />
                    {isFlagOnly ? 'Flag Only' : 'Hard Redact'}
                  </span>
                  <SeverityCallout
                    openEscalations={project.open_escalations_count}
                    unreviewedDlp={project.unreviewed_dlp_count}
                  />
                </div>

                <div className={styles.peopleCol} role="cell">
                  <div className={styles.avatarRow}>
                    <ClientAvatarStack users={clientUsers} />
                    {project.unread_client_messages_count > 0 && (
                      <span className={styles.unreadBadge}>
                        {project.unread_client_messages_count} unread
                      </span>
                    )}
                  </div>
                  <div className={styles.channelMetaRow}>
                    <span>
                      {channelCount} {channelCount === 1 ? 'channel' : 'channels'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{relativeActivity}</span>
                  </div>
                </div>

                <div className={styles.actionsCol} role="cell">
                  <ProjectActions project={project} />
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className={styles.cardGridWrap}>
          <div className={styles.cardGrid} role="list" aria-label="Client portals grid">
            {filteredProjects.map((project) => {
              const healthInfo = formatHealthLabel(project.health_status);
              const primaryTitle = project.company || project.client_name;
              const secondaryTitle = project.company
                ? `${project.client_name} · ${project.service_scope}`
                : project.service_scope;
              const channelCount = project.active_channels_count ?? 0;
              const clientUsers = project.client_users ?? [];
              const relativeActivity = formatRelativeActivity(
                project.last_client_activity_at,
                referenceNowMs
              );
              const isFlagOnly = project.dlp_client_mode === 'flag_and_alert';

              return (
                <article key={project.work_id} className={styles.portalCard} role="listitem">
                  <div className={styles.cardHeader}>
                    <div className={styles.cardIdentityRow}>
                      <SpaceMonogramChip
                        projectCode={project.project_code}
                        label={primaryTitle}
                      />
                      <div className={styles.cardTitleGroup}>
                        <div className={styles.identityTop}>
                          <span className={styles.projectCodeChip}>{project.project_code}</span>
                          <span className={`${styles.healthPill} ${healthInfo.className}`}>
                            {healthInfo.label}
                          </span>
                        </div>
                        <h3 className={styles.primaryName}><Link href={`/admin/client-hub/${project.work_id}`} className={styles.projectLink}>{primaryTitle}</Link></h3>
                        {secondaryTitle && <p className={styles.secondaryMeta}>{secondaryTitle}</p>}
                      </div>
                    </div>

                    <DiscreteProgressMeter
                      percent={project.client_progress_percent}
                      healthStatus={project.health_status}
                    />
                  </div>

                  <div className={styles.stateCol}>
                    <span
                      className={`${styles.statusPill} ${
                        project.hub_enabled ? styles.statusPillLive : styles.statusPillOff
                      }`}
                    >
                      <span
                        className={`${styles.statusDot} ${
                          project.hub_enabled ? styles.statusDotLive : ''
                        }`}
                        aria-hidden="true"
                      />
                      {project.hub_enabled ? 'LIVE' : 'LOCKED'}
                    </span>
                    <span
                      className={`${styles.dlpChip} ${
                        isFlagOnly ? styles.dlpChipAmber : styles.dlpChipCrimson
                      }`}
                    >
                      <span className={styles.dlpDot} aria-hidden="true" />
                      {isFlagOnly ? 'Flag Only' : 'Hard Redact'}
                    </span>
                    <span className={styles.stageBadge}>
                      {formatDeliveryStage(project.delivery_stage)}
                    </span>
                  </div>

                  <div className={styles.cardDivider}>
                    <div className={styles.avatarRow}>
                      <ClientAvatarStack users={clientUsers} />
                      {project.unread_client_messages_count > 0 && (
                        <span className={styles.unreadBadge}>
                          {project.unread_client_messages_count} unread
                        </span>
                      )}
                    </div>

                    <div className={styles.channelMetaRow}>
                      <span>
                        {channelCount} {channelCount === 1 ? 'channel' : 'channels'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{relativeActivity}</span>
                    </div>

                    <SeverityCallout
                      openEscalations={project.open_escalations_count}
                      unreviewedDlp={project.unreviewed_dlp_count}
                    />
                  </div>

                  <div className={styles.cardActions}>
                    <ProjectActions project={project} />
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
