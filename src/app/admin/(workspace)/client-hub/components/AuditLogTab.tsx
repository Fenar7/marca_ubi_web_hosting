'use client';

/**
 * @file AuditLogTab.tsx
 * @description Tab 5 of `/admin/client-hub`: Filterable `hub_audit_logs` ledger by project
 *              and event category (`Hub & Kill Switch`, `Seats & Passwords`, `Escalations`,
 *              `DLP & Moderation`, `Client Sign-offs`) with UTC timestamps and Load More paging.
 * @module admin/client-hub/components/AuditLogTab
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useMemo, useState, useTransition } from 'react';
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
}

function formatMetadataSummary(metadata: Record<string, string | number | boolean | null>): string {
  const pairs = Object.entries(metadata)
    .filter(([, val]) => val !== null && val !== undefined && val !== '')
    .slice(0, 4)
    .map(([key, val]) => `${key}: ${String(val)}`);
  return pairs.length > 0 ? pairs.join(' · ') : 'No extra metadata';
}

export function AuditLogTab({
  projects,
  initialWorkId,
  initialEntries,
}: AuditLogTabProps): React.ReactElement {
  const [selectedWorkId, setSelectedWorkId] = useState(initialWorkId);
  const [entries, setEntries] = useState<HubAuditLogEntry[]>(initialEntries);
  const [category, setCategory] = useState<AuditCategory>('all');
  const [hasMore, setHasMore] = useState(initialEntries.length >= PAGE_LIMIT);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const filteredEntries = useMemo(() => {
    if (category === 'all') return entries;
    const allowed = CATEGORY_EVENTS[category];
    return entries.filter((entry) => allowed.has(entry.event_type));
  }, [entries, category]);

  function handleChangeProject(nextWorkId: string): void {
    setSelectedWorkId(nextWorkId);
    setErrorMsg(null);
    if (!nextWorkId) return;

    startTransition(async () => {
      const res = await getHubAuditTimelineAction({
        workId: nextWorkId,
        limit: PAGE_LIMIT,
        offset: 0,
      });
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
    setErrorMsg(null);

    startTransition(async () => {
      const res = await getHubAuditTimelineAction({
        workId: selectedWorkId,
        limit: PAGE_LIMIT,
        offset: entries.length,
      });
      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to load more audit entries.');
        return;
      }
      setEntries((prev) => [...prev, ...res.data!]);
      setHasMore(res.data.length >= PAGE_LIMIT);
    });
  }

  if (projects.length === 0) {
    return (
      <div className={styles.surface}>
        <div className={styles.emptyState}>
          No active projects available for audit log inspection.
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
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
              onClick={() => setCategory(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className={styles.bannerError}>
          {errorMsg}
        </div>
      )}

      <div className={styles.surface}>
        {filteredEntries.length === 0 ? (
          <div className={styles.emptyState}>
            {isPending
              ? 'Loading audit timeline...'
              : 'No audit log entries match this project and category.'}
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
                  {filteredEntries.map((entry) => (
                    <tr key={entry.id}>
                      <td className={styles.utcCell}>
                        {new Date(entry.created_at).toISOString().replace('T', ' ').slice(0, 19)} UTC
                      </td>
                      <td>{entry.actor_name || 'System'}</td>
                      <td>
                        <span className={styles.eventBadge}>
                          {entry.event_type.replace(/_/g, ' ')}
                        </span>
                        {entry.confidential_scope === 'super_admin_only' && (
                          <span className={styles.confidentialBadge}>EXEC ONLY</span>
                        )}
                      </td>
                      <td className={styles.metaText}>{formatMetadataSummary(entry.metadata)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className={styles.mobileList}>
              {filteredEntries.map((entry) => (
                <div key={entry.id} className={styles.mobileRow}>
                  <div className={styles.mobileHeader}>
                    <span className={styles.utcCell}>
                      {new Date(entry.created_at).toISOString().replace('T', ' ').slice(0, 19)} UTC
                    </span>
                    <span className={styles.mobileActor}>{entry.actor_name || 'System'}</span>
                  </div>
                  <div className={styles.mobileBadges}>
                    <span className={styles.eventBadge}>
                      {entry.event_type.replace(/_/g, ' ')}
                    </span>
                    {entry.confidential_scope === 'super_admin_only' && (
                      <span className={styles.confidentialBadge}>EXEC ONLY</span>
                    )}
                  </div>
                  <div className={styles.metaText}>{formatMetadataSummary(entry.metadata)}</div>
                </div>
              ))}
            </div>

            {hasMore && (
              <div className={styles.footerBar}>
                <button
                  type="button"
                  className={styles.loadMoreBtn}
                  disabled={isPending}
                  onClick={handleLoadMore}
                >
                  {isPending ? 'Loading...' : 'Load More'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
