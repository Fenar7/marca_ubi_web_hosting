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

/** Both presentations keep the project UUID internal and reserve the public code for portal links. */
function ProjectLinks({ project }: { project: HubControlCenterProjectRow }): React.ReactElement {
  const name = project.company || project.client_name;
  return (
    <>
      <Link href={`/admin/client-hub/${project.work_id}`} aria-label={`Open workspace for ${name}`}>Open workspace</Link>
      <Link href={`/hub/${project.project_code}`} target="_blank" rel="noopener noreferrer" aria-label={`Open client portal for ${name} in a new tab`}>Portal ↗</Link>
    </>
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

  const stages = useMemo(() => {
    const groups = new Map<string, HubControlCenterProjectRow[]>();
    for (const project of filtered) {
      const stage = project.delivery_stage;
      const existing = groups.get(stage);
      if (existing) existing.push(project);
      else groups.set(stage, [project]);
    }
    return groups;
  }, [filtered]);

  return (
    <section className={styles.directory} aria-label="Project directory">
      <div className={styles.directoryHeading}>
        <div className={styles.registerTitle}>
          <h2>Project register</h2>
        </div>
        <div className={styles.viewSwitch} role="group" aria-label="Project presentation">
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>Register</button>
          <button type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}>By delivery stage</button>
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
          <div>
            <h3>{projects.length === 0 ? 'No projects available' : 'No matching projects'}</h3>
            <p>{projects.length === 0 ? 'Client works appear here when they are available to you.' : 'Change the search or clear the selected filter.'}</p>
          </div>
          {projects.length > 0 && <button type="button" onClick={() => { setFilter('all'); setQuery(''); }}>Clear search and filters</button>}
        </div>
      ) : view === 'list' ? (
        <div className={styles.queue} role="table" aria-label="Project register">
          <div className={styles.columnHead} role="row">
            {['Project and client', 'Delivery', 'Portal access', 'Progress', 'Latest activity', 'Actions'].map((title) => (
              <span role="columnheader" key={title}>{title}</span>
            ))}
          </div>
          {filtered.map((project) => (
            <div className={styles.row} role="row" key={project.work_id}>
              <div className={styles.identity} role="rowheader">
                <span className={styles.projectCode}>{project.project_code}</span>
                <Link className={styles.projectName} href={`/admin/client-hub/${project.work_id}`}>{project.company || project.client_name}</Link>
                <small className={styles.clientName}>{project.client_name}</small>
              </div>
              <div role="cell"><span className={styles.fieldLabel}>Delivery</span><strong>{displayStage(project.delivery_stage)}</strong><small>{displayStage(project.health_status)}</small></div>
              <div role="cell"><span className={styles.fieldLabel}>Client access</span><AccessStatus project={project} /><small>{project.active_client_seats} client seats · {project.dlp_client_mode === 'flag_and_alert' ? 'Flag only' : 'Hard redact'}</small></div>
              <div role="cell"><span className={styles.fieldLabel}>Progress</span><Progress value={project.client_progress_percent} /></div>
              <div role="cell"><span className={styles.fieldLabel}>Activity</span>{lastActivity(project.last_client_activity_at, now)}
                {needsAttention(project) && <small>{project.unread_client_messages_count} unread · {project.open_escalations_count + project.unreviewed_dlp_count} reviews</small>}
              </div>
              <div className={styles.actions} role="cell"><ProjectLinks project={project} /></div>
            </div>
          ))}
        </div>
      ) : (
        <div className={styles.stageBoard} aria-label="Projects by delivery stage">
          {Array.from(stages, ([stage, items]) => (
            <section className={styles.stage} key={stage} aria-label={displayStage(stage)}>
              <header><h3>{displayStage(stage)}</h3><span>{items.length}</span></header>
              <ul>
                {items.map((project) => (
                  <li key={project.work_id}>
                    <div className={styles.stageMeta}><small>{project.project_code}</small><AccessStatus project={project} /></div>
                    <h4><Link href={`/admin/client-hub/${project.work_id}`}>{project.company || project.client_name}</Link></h4>
                    <p>{project.client_name} · {project.service_scope}</p>
                    <dl>
                      <div><dt>Progress</dt><dd><Progress value={project.client_progress_percent} /></dd></div>
                      <div><dt>Seats</dt><dd>{project.active_client_seats}</dd></div>
                      <div><dt>Activity</dt><dd>{lastActivity(project.last_client_activity_at, now)}</dd></div>
                    </dl>
                    {needsAttention(project) && <p>{project.unread_client_messages_count} unread · {project.open_escalations_count + project.unreviewed_dlp_count} reviews</p>}
                    <div className={styles.actions}><ProjectLinks project={project} /></div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
