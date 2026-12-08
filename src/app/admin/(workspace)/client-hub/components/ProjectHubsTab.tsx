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
  return stage.split('_').map((part) => part ? part[0].toUpperCase() + part.slice(1) : '').join(' ');
}

function lastActivity(date: string | null | undefined, now: number): string {
  if (!date || !Number.isFinite(Date.parse(date))) return 'No activity yet';
  const days = Math.floor(Math.max(0, now - Date.parse(date)) / 86400000);
  if (days === 0) return 'Active today';
  return `Active ${days} ${days === 1 ? 'day' : 'days'} ago`;
}

function needsAttention(project: HubControlCenterProjectRow): boolean {
  return project.open_escalations_count > 0 || project.unreviewed_dlp_count > 0 ||
    project.unread_client_messages_count > 0 || project.health_status === 'at_risk' || project.health_status === 'blocked';
}

function Progress({ value }: { value: number }): React.ReactElement {
  if (!Number.isFinite(value)) return <span className={styles.progress}>Unavailable</span>;
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  return <span className={styles.progress} aria-label={`Client progress ${percent}%`}>{percent}%</span>;
}

function AccessStatus({ project }: { project: HubControlCenterProjectRow }): React.ReactElement {
  return <span className={`${styles.accessStatus} ${project.hub_enabled ? styles.accessLive : styles.accessLocked}`}>
    <span aria-hidden="true" />{project.hub_enabled ? 'Live' : 'Locked'}
  </span>;
}

/** Keeps the attention filter aligned with its displayed explanation and existing data sources. */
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

  return <section className={styles.directory} aria-label="Project directory">
    <div className={styles.directoryHeading}>
      <div><h2>Projects <span>{projects.length}</span></h2><p>Review access, delivery and client activity.</p></div>
      <div className={styles.viewSwitch} role="group" aria-label="Portfolio view">
        <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button>
        <button type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}>Cards</button>
      </div>
    </div>
    <div className={styles.toolbar}>
      <label className={styles.search}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m16 16 4 4" /></svg><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search project, client or code" aria-label="Search client portals by code, client, or company" /></label>
      <div className={styles.filters} role="group" aria-label="Filter portals">
        {filters.map((item) => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.label}</button>)}
      </div>
    </div>
    <p className={styles.resultCount}>{filtered.length} {filtered.length === 1 ? 'project' : 'projects'}{filter === 'attention' ? ' · includes unread messages, alerts and at-risk projects' : ''}</p>
    {filtered.length === 0 ? <div className={styles.empty}><h3>{projects.length === 0 ? 'No projects available' : 'No projects found'}</h3><p>{projects.length === 0 ? 'Client works appear here when they are available to you.' : 'Try another search or filter.'}</p>{projects.length > 0 && <button type="button" onClick={() => { setFilter('all'); setQuery(''); }}>Clear filters</button>}</div> : view === 'list' ?
      <div className={styles.queue} role="list" aria-label="Client projects">
        {filtered.map((project) => <article className={styles.row} role="listitem" key={project.work_id}>
          <div className={styles.identity}><span className={styles.projectMark} aria-hidden="true">{(project.company || project.client_name).trim().slice(0, 1).toUpperCase()}</span><div><span className={styles.projectMeta}>{project.project_code} <span aria-hidden="true">·</span> {project.client_name}</span><Link href={`/admin/client-hub/${project.work_id}`} className={styles.projectName}>{project.company || project.client_name}</Link></div></div>
          <div className={styles.projectBrief}>
            <div className={styles.delivery}><span className={styles.fieldLabel}>Delivery</span><strong>{displayStage(project.delivery_stage)}</strong><span>{project.health_status === 'at_risk' ? 'At risk' : displayStage(project.health_status)}</span></div>
            <div className={styles.access}><span className={styles.fieldLabel}>Client access</span><AccessStatus project={project} /><span>{project.active_client_seats} client {project.active_client_seats === 1 ? 'seat' : 'seats'} <span aria-hidden="true">·</span> {project.dlp_client_mode === 'flag_and_alert' ? 'Flag only' : 'Hard redact'}</span></div>
            <div className={styles.progressCell}><span className={styles.fieldLabel}>Client progress</span><Progress value={project.client_progress_percent} /></div>
            <div className={styles.activity}><span className={styles.fieldLabel}>Recent activity</span><span>{lastActivity(project.last_client_activity_at, now)}</span>{needsAttention(project) && <span className={styles.attention}>{project.unread_client_messages_count} unread · {project.open_escalations_count + project.unreviewed_dlp_count} open reviews</span>}</div>
          </div>
          <div className={styles.actions}><Link href={`/admin/client-hub/${project.work_id}`} aria-label={`Open Workspace for ${project.company || project.client_name}`}>Open <span aria-hidden="true">→</span></Link><Link href={`/hub/${project.project_code}`} target="_blank" rel="noopener noreferrer" aria-label={`Open client portal for ${project.company || project.client_name} in a new tab`}>Portal ↗</Link></div>
        </article>)}
      </div> :
      <div className={styles.cards} role="list" aria-label="Client portals grid">{filtered.map((project) => <article className={styles.card} role="listitem" key={project.work_id}>
        <div className={styles.cardTop}><span className={styles.cardCode}>{project.project_code}</span><AccessStatus project={project} /></div>
        <h3><Link href={`/admin/client-hub/${project.work_id}`}>{project.company || project.client_name}</Link></h3><p>{project.client_name} · {project.service_scope}</p>
        <div className={styles.cardProgress}><span>Client progress</span><Progress value={project.client_progress_percent} /></div>
        <div className={styles.cardMeta}><span>{displayStage(project.delivery_stage)}</span><span>{project.active_client_seats} client seats</span><span>{project.dlp_client_mode === 'flag_and_alert' ? 'Flag only' : 'Hard redact'}</span><span>{lastActivity(project.last_client_activity_at, now)}</span>{needsAttention(project) && <span className={styles.attention}>{project.unread_client_messages_count} unread · {project.open_escalations_count + project.unreviewed_dlp_count} alerts</span>}</div>
        <div className={styles.cardActions}><Link href={`/admin/client-hub/${project.work_id}`} aria-label={`Open Workspace for ${project.company || project.client_name}`}>Open workspace →</Link><Link href={`/hub/${project.project_code}`} target="_blank" rel="noopener noreferrer">Portal ↗</Link></div>
      </article>)}</div>}
  </section>;
}
