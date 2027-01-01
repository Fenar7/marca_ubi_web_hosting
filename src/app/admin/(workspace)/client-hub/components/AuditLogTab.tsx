'use client';

/**
 * @file AuditLogTab.tsx
 * @description Tab 5 of `/admin/client-hub`: Filterable `hub_audit_logs` ledger by project
 *              and event category (`Hub & Kill Switch`, `Seats & Passwords`, `Escalations`,
 *              `DLP & Moderation`, `Client Sign-offs`) with UTC timestamps and Load More paging.
 * @module admin/client-hub/components/AuditLogTab
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useMemo, useRef, useState, useTransition } from 'react';
import { getHubAuditTimelineAction } from '@/app/actions/client-hub-admin';
import type {
  HubAuditEventType,
  HubAuditLogEntry,
  HubControlCenterProjectRow,
} from '@/types/client-hub';
import styles from './AuditLogTab.module.scss';

type AuditCategory =
  | 'all'
  | 'hub_kill_switch'
  | 'seats_passwords'
  | 'escalations'
  | 'dlp_moderation'
  | 'client_signoffs';

const PAGE_LIMIT = 50;

const CATEGORY_EVENTS: Record<Exclude<AuditCategory, 'all'>, ReadonlySet<HubAuditEventType>> = {
  hub_kill_switch: new Set<HubAuditEventType>([
    'hub_enabled',
    'hub_disabled',
    'kill_switch_triggered',
    'channel_created',
    'channel_reclassified',
    'channel_archived',
  ]),
  seats_passwords: new Set<HubAuditEventType>([
    'client_seat_provisioned',
    'seat_permissions_updated',
    'seat_reactivated',
    'member_enrolled',
    'member_updated',
    'member_revoked',
    'password_reset_dispatched',
  ]),
  escalations: new Set<HubAuditEventType>([
    'escalation_created',
    'escalation_updated',
    'escalation_resolved',
  ]),
  dlp_moderation: new Set<HubAuditEventType>([
    'dlp_incident_detected',
    'dlp_redacted',
    'dlp_pattern_whitelisted',
    'dlp_pattern_removed',
    'pm_dm_intervened',
    'super_admin_private_read',
  ]),
  client_signoffs: new Set<HubAuditEventType>([
    'deliverable_approved',
    'revision_requested',
    'task_created',
    'task_updated',
  ]),
};

export interface AuditLogTabProps {
  projects: HubControlCenterProjectRow[];
  initialWorkId: string;
  initialEntries: HubAuditLogEntry[];
  initialError?: string | null;
}

type EventTone = 'emerald' | 'crimson' | 'indigo' | 'amber';

interface MetadataPair {
  key: string;
  value: string;
}

const EMERALD_EVENTS = new Set<HubAuditEventType>([
  'hub_enabled',
  'deliverable_approved',
  'task_created',
  'task_updated',
  'seat_reactivated',
  'escalation_resolved',
]);

const CRIMSON_EVENTS = new Set<HubAuditEventType>([
  'dlp_incident_detected',
  'dlp_redacted',
  'dlp_pattern_removed',
  'kill_switch_triggered',
  'hub_disabled',
  'member_revoked',
  'revision_requested',
]);

const AMBER_EVENTS = new Set<HubAuditEventType>([
  'escalation_created',
  'escalation_updated',
  'pm_dm_intervened',
  'super_admin_private_read',
]);

function getEventTone(eventType: HubAuditEventType): EventTone {
  if (EMERALD_EVENTS.has(eventType)) return 'emerald';
  if (CRIMSON_EVENTS.has(eventType)) return 'crimson';
  if (AMBER_EVENTS.has(eventType)) return 'amber';
  return 'indigo';
}

function extractMetadataPairs(
  metadata: Record<string, string | number | boolean | null>
): MetadataPair[] {
  return Object.entries(metadata)
    .filter(([, val]) => val !== null && val !== undefined && val !== '')
    .slice(0, 4)
    .map(([key, val]) => ({ key, value: String(val) }));
}

export function AuditLogTab({
  projects,
  initialWorkId,
  initialEntries,
  initialError = null,
}: AuditLogTabProps): React.ReactElement {
  const [selectedWorkId, setSelectedWorkId] = useState(initialWorkId);
  const [entries, setEntries] = useState<HubAuditLogEntry[]>(initialEntries);
  const [category, setCategory] = useState<AuditCategory>('all');
  const [hasMore, setHasMore] = useState(initialEntries.length >= PAGE_LIMIT);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError);
  const [isPending, startTransition] = useTransition();
  const requestVersion = useRef(0);

  const filteredEntries = useMemo(() => {
    if (category === 'all') return entries;
    const allowed = CATEGORY_EVENTS[category];
    return entries.filter((entry) => allowed.has(entry.event_type));
  }, [entries, category]);

  function handleChangeProject(nextWorkId: string): void {
    const version = ++requestVersion.current;
    setSelectedWorkId(nextWorkId);
    setErrorMsg(null);
    setEntries([]);
    setHasMore(false);
    if (!nextWorkId) return;

    startTransition(async () => {
      const res = await getHubAuditTimelineAction({
        workId: nextWorkId,
        limit: PAGE_LIMIT,
        offset: 0,
      });
      if (version !== requestVersion.current) return;
      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to load audit timeline for this project.');
        setEntries([]);
        setHasMore(false);
        return;
      }
      setEntries(res.data);
      setHasMore(res.data.length >= PAGE_LIMIT);
    });
  }

  function handleLoadMore(): void {
    if (!selectedWorkId) return;
    const workId = selectedWorkId;
    const version = requestVersion.current;
    const offset = entries.length;
    setErrorMsg(null);

    startTransition(async () => {
      const res = await getHubAuditTimelineAction({
        workId,
        limit: PAGE_LIMIT,
        offset,
      });
      if (version !== requestVersion.current) return;
      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to load more audit entries.');
        return;
      }
      const incoming = res.data;
      setEntries((previous) => [...previous, ...incoming]);
      setHasMore(incoming.length >= PAGE_LIMIT);
    });
  }

  const activeProject = useMemo(
    () => projects.find((p) => p.work_id === selectedWorkId) ?? projects[0] ?? null,
    [projects, selectedWorkId]
  );

  if (projects.length === 0) {
    return (
      <div className={styles.surface}>
        <div className={styles.emptyState}>
          <strong>No projects are available for audit review</strong>
          <p>Audit events are scoped to active client projects. They will appear here when an eligible project is available.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      {errorMsg && (
        <div role="alert" className={styles.bannerError}>
          {errorMsg}
          {selectedWorkId && <button type="button" disabled={isPending} onClick={() => handleChangeProject(selectedWorkId)}>Retry</button>}
        </div>
      )}

      <section className={styles.surface} aria-label="Audit Event Ledger">
        <div className={styles.sectionHeader}>
          <div className={styles.sectionTitleGroup}>
            <div>
              <p className={styles.eyebrow}>PROJECT HISTORY</p>
              <h2 className={styles.sectionHeading}>Audit trail</h2>
              <p className={styles.sectionIntro}>Review recorded changes and security events.</p>
            </div>
            {activeProject && (
              <span className={styles.projectFilterChip}>
                {activeProject.project_code} · {activeProject.company || activeProject.client_name}
              </span>
            )}
          </div>
          {(!errorMsg || entries.length > 0) && <span className={styles.countPill}>
            {filteredEntries.length} loaded {filteredEntries.length === 1 ? 'event' : 'events'}
          </span>}
        </div>

        <div className={styles.toolbar}>
          <select
            aria-label="Filter audit logs by project"
            className={styles.projectSelect}
            value={selectedWorkId}
            onChange={(e) => handleChangeProject(e.target.value)}
          >
            {projects.map((p) => (
              <option key={p.work_id} value={p.work_id}>
                {p.project_code} · {p.company || p.client_name}
              </option>
            ))}
          </select>

          <div className={styles.categoryPills} role="group" aria-label="Filter audit event category">
            {(
              [
                { id: 'all', label: 'All Events' },
                { id: 'hub_kill_switch', label: 'Hub & Kill Switch' },
                { id: 'seats_passwords', label: 'Seats & Passwords' },
                { id: 'escalations', label: 'Escalations' },
                { id: 'dlp_moderation', label: 'DLP & Moderation' },
                { id: 'client_signoffs', label: 'Client Sign-offs' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                className={`${styles.pillBtn} ${
                  category === item.id ? styles.pillBtnActive : ''
                }`}
                aria-pressed={category === item.id}
                onClick={() => setCategory(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && entries.length === 0 ? null : filteredEntries.length === 0 ? (
          <div className={styles.emptyState}>
            {isPending
              ? 'Loading the selected project’s audit history…'
              : hasMore
                ? 'No loaded entries match this category. Load more to continue searching.'
                : entries.length === 0
                  ? 'No audit events have been recorded for this project yet.'
                  : 'No events match this category. Choose another category to review the loaded history.'}
          </div>
        ) : (
          <>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Timestamp (UTC)</th>
                    <th>Actor</th>
                    <th>Event</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEntries.map((entry) => {
                    const tone = getEventTone(entry.event_type);
                    const pairs = extractMetadataPairs(entry.metadata);
                    return (
                      <tr key={entry.id}>
                        <td className={styles.utcCell}>
                          {new Date(entry.created_at).toISOString().replace('T', ' ').slice(0, 19)}{' '}
                          UTC
                        </td>
                        <td className={styles.actorCell}>{entry.actor_name || 'System'}</td>
                        <td>
                          <div className={styles.eventCellGroup}>
                            <span className={`${styles.eventBadge} ${styles[`eventTone_${tone}`]}`}>
                              <span className={styles.eventDot} aria-hidden="true" />
                              {entry.event_type.replace(/_/g, ' ')}
                            </span>
                            {entry.confidential_scope === 'super_admin_only' && (
                              <span className={styles.confidentialBadge}>
                                <span className={styles.eventDot} aria-hidden="true" />
                                EXEC ONLY
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          {pairs.length === 0 ? (
                            <span className={styles.metaEmpty}>No extra metadata</span>
                          ) : (
                            <div className={styles.metaChipList}>
                              {pairs.map((pair) => (
                                <span key={pair.key} className={styles.metaChip}>
                                  <span className={styles.metaKey}>{pair.key}:</span>{' '}
                                  <span className={styles.metaVal}>{pair.value}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className={styles.mobileList}>
              {filteredEntries.map((entry) => {
                const tone = getEventTone(entry.event_type);
                const pairs = extractMetadataPairs(entry.metadata);
                return (
                  <div key={entry.id} className={styles.mobileRow}>
                    <div className={styles.mobileHeader}>
                      <span className={styles.utcCell}>
                        {new Date(entry.created_at).toISOString().replace('T', ' ').slice(0, 19)} UTC
                      </span>
                      <span className={styles.mobileActor}>{entry.actor_name || 'System'}</span>
                    </div>
                    <div className={styles.mobileBadges}>
                      <span className={`${styles.eventBadge} ${styles[`eventTone_${tone}`]}`}>
                        <span className={styles.eventDot} aria-hidden="true" />
                        {entry.event_type.replace(/_/g, ' ')}
                      </span>
                      {entry.confidential_scope === 'super_admin_only' && (
                        <span className={styles.confidentialBadge}>
                          <span className={styles.eventDot} aria-hidden="true" />
                          EXEC ONLY
                        </span>
                      )}
                    </div>
                    {pairs.length === 0 ? (
                      <span className={styles.metaEmpty}>No extra metadata</span>
                    ) : (
                      <div className={styles.metaChipList}>
                        {pairs.map((pair) => (
                          <span key={pair.key} className={styles.metaChip}>
                            <span className={styles.metaKey}>{pair.key}:</span>{' '}
                            <span className={styles.metaVal}>{pair.value}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>


          </>
        )}
        {hasMore && (
          <div className={styles.footerBar}>
            <button type="button" className={styles.loadMoreBtn} disabled={isPending} onClick={handleLoadMore}>
              {isPending ? 'Loading...' : 'Load more'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
