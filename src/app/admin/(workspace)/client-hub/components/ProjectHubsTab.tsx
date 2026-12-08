'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import type { HubControlCenterProjectRow } from '@/types/client-hub';
import styles from './ProjectHubsTab.module.scss';

type Filter = 'all' | 'live' | 'locked' | 'attention' | 'delivered';
type View = 'list' | 'cards';

export interface ProjectHubsTabProps {
  projects: HubControlCenterProjectRow[];
  renderedAtMs?: number;
  onJumpToChat?: (workId: string) => void;
}

const filters: ReadonlyArray<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All projects' },
  { id: 'live', label: 'Live' },
  { id: 'locked', label: 'Locked' },
  { id: 'attention', label: 'Needs attention' },
  { id: 'delivered', label: 'Delivered' },
];

function displayStage(stage: string): string {
  return stage
    .split('_')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

/** Uses the server render timestamp when available to keep relative labels hydration-stable. */
function lastActivity(date: string | null | undefined, now: number): string {
  if (!date || !Number.isFinite(Date.parse(date))) return 'No activity yet';
  const days = Math.floor(Math.max(0, now - Date.parse(date)) / 86400000);
  if (days === 0) return 'Active today';
  return `Active ${days} ${days === 1 ? 'day' : 'days'} ago`;
}

function needsAttention(project: HubControlCenterProjectRow): boolean {
  return (
    project.open_escalations_count > 0 ||
    project.unreviewed_dlp_count > 0 ||
    project.unread_client_messages_count > 0 ||
    project.health_status === 'at_risk' ||
    project.health_status === 'blocked'
  );
}

function Progress({ value }: { value: number }): React.ReactElement {
  if (!Number.isFinite(value)) return <span className={styles.progress}>Unavailable</span>;
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  return <span className={styles.progress} aria-label={`Client progress ${percent}%`}>{percent}%</span>;
}

function AccessStatus({ project }: { project: HubControlCenterProjectRow }): React.ReactElement {
  return (
    <span className={`${styles.accessStatus} ${project.hub_enabled ? styles.accessLive : styles.accessLocked}`}>
      <span aria-hidden="true" />
      {project.hub_enabled ? 'Live' : 'Locked'}
    </span>
  );
}

/** Keeps the attention filter aligned with the visible explanation and source-backed counts. */
export function ProjectHubsTab({ projects, renderedAtMs }: ProjectHubsTabProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [view, setView] = useState<View>('list');
  const [fallbackNow] = useState(() => Date.now());
  const now = renderedAtMs ?? fallbackNow;
  const filtered = useMemo(() => {
    const text = query.trim().toLowerCase();
    return projects.filter((project) => {
      if (filter === 'live' && !project.hub_enabled) return false;
      if (filter === 'locked' && project.hub_enabled) return false;
      if (filter === 'attention' && !needsAttention(project)) return false;
      if (filter === 'delivered' && project.delivery_stage !== 'delivered') return false;
      return !text || [project.project_code, project.client_name, project.company ?? ''].some((part) => part.toLowerCase().includes(text));
    });
  }, [projects, query, filter]);

  return (
    <section className={styles.directory} aria-label="Project directory">
      <div className={styles.directoryHeading}>
        <div className={styles.registerTitle}>
          <span className={styles.sectionEyebrow}>PORTFOLIO / PROJECT INDEX</span>
          <h2>Project register</h2>
          <p>Delivery state, client access and recent activity across the portfolio.</p>
        </div>
        <div className={styles.viewSwitch} role="group" aria-label="Project presentation">
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>Register</button>
          <button type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}>Overview</button>
        </div>
      </div>

      <div className={styles.toolbar}>
        <label className={styles.search}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><path d="m16 16 4 4" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a project or client"
            aria-label="Search client portals by code, client, or company"
          />
        </label>
        <div className={styles.filters} role="group" aria-label="Filter projects">
          {filters.map((item) => (
            <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.resultLine} aria-live="polite">
        <span>{filtered.length} {filtered.length === 1 ? 'project' : 'projects'} shown</span>
        {filter === 'attention' && <span>Includes unread messages, open reviews and delivery risk</span>}
      </div>

      {filtered.length === 0 ? (
        <div className={styles.empty}>
          <span className={styles.emptyIndex}>—</span>
          <div>
            <h3>{projects.length === 0 ? 'No projects available' : 'No matching projects'}</h3>
            <p>{projects.length === 0 ? 'Client works appear here when they are available to you.' : 'Change the search or clear the selected filter.'}</p>
          </div>
          {projects.length > 0 && <button type="button" onClick={() => { setFilter('all'); setQuery(''); }}>Clear search and filters</button>}
        </div>
      ) : view === 'list' ? (
        <div className={styles.queue} role="list" aria-label="Client projects">
          <div className={styles.columnHead} aria-hidden="true">
            <span>Project</span><span>Delivery</span><span>Access</span><span>Progress</span><span>Activity</span>
          </div>
          {filtered.map((project, index) => (
            <article className={styles.row} role="listitem" key={project.work_id}>
              <div className={styles.identity}>
                <span className={styles.rowIndex} aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                <div>
                  <span className={styles.projectMeta}>{project.project_code} <span aria-hidden="true">·</span> {project.client_name}</span>
                  <Link href={`/admin/client-hub/${project.work_id}`} className={styles.projectName}>{project.company || project.client_name}</Link>
                </div>
              </div>
              <div className={styles.delivery}>
                <span className={styles.fieldLabel}>Delivery</span>
                <strong>{displayStage(project.delivery_stage)}</strong>
                <span className={project.health_status === 'at_risk' || project.health_status === 'blocked' ? styles.riskText : ''}>
                  {project.health_status === 'at_risk' ? 'At risk' : displayStage(project.health_status)}
                </span>
              </div>
              <div className={styles.access}>
                <span className={styles.fieldLabel}>Client access</span>
                <AccessStatus project={project} />
                <span>{project.active_client_seats} client {project.active_client_seats === 1 ? 'seat' : 'seats'} <span aria-hidden="true">·</span> {project.dlp_client_mode === 'flag_and_alert' ? 'Flag only' : 'Hard redact'}</span>
              </div>
              <div className={styles.progressCell}>
                <span className={styles.fieldLabel}>Progress</span>
                <Progress value={project.client_progress_percent} />
              </div>
              <div className={styles.activity}>
                <span className={styles.fieldLabel}>Recent activity</span>
                <span>{lastActivity(project.last_client_activity_at, now)}</span>
                {needsAttention(project) && (
                  <span className={styles.attention}>
                    {project.unread_client_messages_count} unread · {project.open_escalations_count + project.unreviewed_dlp_count} reviews
                  </span>
                )}
              </div>
              <div className={styles.actions}>
                <Link href={`/admin/client-hub/${project.work_id}`} aria-label={`Open workspace for ${project.company || project.client_name}`}>Open workspace</Link>
                <Link href={`/hub/${project.project_code}`} target="_blank" rel="noopener noreferrer" aria-label={`Open client portal for ${project.company || project.client_name} in a new tab`}>Portal ↗</Link>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className={styles.cards} role="list" aria-label="Client project overviews">
          {filtered.map((project) => (
            <article className={styles.card} role="listitem" key={project.work_id}>
              <div className={styles.cardTop}><span className={styles.cardCode}>{project.project_code}</span><AccessStatus project={project} /></div>
              <h3><Link href={`/admin/client-hub/${project.work_id}`}>{project.company || project.client_name}</Link></h3>
              <p>{project.client_name} · {project.service_scope}</p>
              <dl className={styles.cardLedger}>
                <div><dt>Delivery</dt><dd>{displayStage(project.delivery_stage)}</dd></div>
                <div><dt>Progress</dt><dd><Progress value={project.client_progress_percent} /></dd></div>
                <div><dt>Client seats</dt><dd>{project.active_client_seats}</dd></div>
                <div><dt>Activity</dt><dd>{lastActivity(project.last_client_activity_at, now)}</dd></div>
              </dl>
              {needsAttention(project) && <p className={styles.attention}>{project.unread_client_messages_count} unread · {project.open_escalations_count + project.unreviewed_dlp_count} open reviews</p>}
              <div className={styles.cardActions}>
                <Link href={`/admin/client-hub/${project.work_id}`}>Open workspace</Link>
                <Link href={`/hub/${project.project_code}`} target="_blank" rel="noopener noreferrer">Client portal ↗</Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
