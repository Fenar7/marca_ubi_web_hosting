'use client';

/**
 * @file SlaEscalationsTab.tsx
 * @description Tab 3 of `/admin/client-hub`: SLA Escalation Desk with Super-Admin-only
 *              Confidential Executive filter, live `tabular-nums` SLA countdowns,
 *              inline assignee/status/resolution controls, and Jump to Chat handoff.
 * @module admin/client-hub/components/SlaEscalationsTab
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useMemo, useState, useTransition } from 'react';
import { updateEscalationStatusAction } from '@/app/actions/client-hub-escalations';
import type {
  HubAgencyAssigneeOption,
  HubControlCenterProjectRow,
  HubEscalationItem,
  HubEscalationStatus,
} from '@/types/client-hub';
import styles from './SlaEscalationsTab.module.scss';

type ScopeFilter = 'all' | 'super_admin_only' | 'manager_and_admin';

export interface SlaEscalationsTabProps {
  escalations: HubEscalationItem[];
  projects: HubControlCenterProjectRow[];
  assignees: HubAgencyAssigneeOption[];
  isSuperAdmin: boolean;
  initialNowMs: number;
  onJumpToChat: (workId: string, channelId?: string | null) => void;
  onDataMutated: () => void;
}

function formatSlaCountdown(slaDueAt: string, status: HubEscalationStatus, nowMs: number): {
  label: string;
  breached: boolean;
  resolved: boolean;
} {
  if (status === 'resolved') {
    return { label: 'Resolved', breached: false, resolved: true };
  }
  const diffMs = new Date(slaDueAt).getTime() - nowMs;
  if (diffMs <= 0) {
    const overdueMins = Math.abs(Math.floor(diffMs / 60_000));
    const hours = Math.floor(overdueMins / 60);
    const mins = overdueMins % 60;
    return {
      label: hours > 0 ? `Breached ${hours}h ${mins}m ago` : `Breached ${mins}m ago`,
      breached: true,
      resolved: false,
    };
  }
  const totalMins = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return {
    label: `${hours}h ${mins}m left`,
    breached: false,
    resolved: false,
  };
}

type SeverityTone = 'crimson' | 'amber' | 'sky';

function getSeverityTone(severity: string): SeverityTone {
  const normalized = severity.toLowerCase();
  if (normalized === 'critical' || normalized === 'high') return 'crimson';
  if (normalized === 'medium') return 'amber';
  return 'sky';
}

export function SlaEscalationsTab({
  escalations,
  projects,
  assignees,
  isSuperAdmin,
  initialNowMs,
  onJumpToChat,
  onDataMutated,
}: SlaEscalationsTabProps): React.ReactElement {
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const [nowMs, setNowMs] = useState<number>(initialNowMs);
  const [draftStatus, setDraftStatus] = useState<Record<string, HubEscalationStatus>>({});
  const [draftAssignee, setDraftAssignee] = useState<Record<string, string>>({});
  const [draftSummary, setDraftSummary] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  const projectByWork = useMemo(() => {
    const map = new Map<string, HubControlCenterProjectRow>();
    for (const p of projects) {
      map.set(p.work_id, p);
    }
    return map;
  }, [projects]);

  const filteredEscalations = useMemo(() => {
    return escalations.filter((esc) => {
      if (!isSuperAdmin && esc.target_scope === 'super_admin_only') {
        return false;
      }
      if (scopeFilter === 'super_admin_only') {
        return esc.target_scope === 'super_admin_only';
      }
      if (scopeFilter === 'manager_and_admin') {
        return esc.target_scope !== 'super_admin_only';
      }
      return true;
    });
  }, [escalations, isSuperAdmin, scopeFilter]);

  function handleSaveUpdate(esc: HubEscalationItem): void {
    const nextStatus = draftStatus[esc.id] ?? esc.status;
    const nextAssignee =
      draftAssignee[esc.id] !== undefined ? draftAssignee[esc.id] : (esc.assigned_to ?? '');
    const nextSummary =
      draftSummary[esc.id] !== undefined
        ? draftSummary[esc.id]
        : (esc.resolution_summary ?? '');

    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await updateEscalationStatusAction({
        escalationId: esc.id,
        workId: esc.work_id,
        status: nextStatus,
        assignedTo: nextAssignee ? nextAssignee : null,
        resolutionSummary: nextSummary.trim() ? nextSummary.trim() : null,
      });

      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to update escalation.');
        return;
      }

      setSuccessMsg(`Saved SLA update for ${esc.escalation_code}.`);
      onDataMutated();
    });
  }

  return (
    <div className={styles.container}>
      <header className={styles.deskHeader}>
        <div className={styles.titleBlock}><p className={styles.eyebrow}>SERVICE LEVEL REVIEW</p><h2 className={styles.deskTitle}>Escalations</h2><p className={styles.deskSubtitle}>Review deadlines, assign owners and record resolutions.</p></div>
        <div className={styles.deskMetrics} aria-label="Escalation summary">
          <div className={styles.deskCount}><strong>{escalations.filter((item) => item.status !== 'resolved').length}</strong><span>Open</span></div>
          <div className={styles.deskCount}><strong>{escalations.filter((item) => item.status === 'resolved').length}</strong><span>Resolved</span></div>
          <div className={styles.deskCount}><strong>{escalations.length}</strong><span>Total in view</span></div>
        </div>
      </header>
      <div className={styles.toolbar}>
        {isSuperAdmin ? (
          <div className={styles.scopePills} role="group" aria-label="Escalation scope filter">
            <button
              type="button"
              className={`${styles.pillBtn} ${
                scopeFilter === 'all' ? styles.pillBtnActive : ''
              }`}
              aria-pressed={scopeFilter === 'all'}
              onClick={() => setScopeFilter('all')}
            >
              All Scopes ({escalations.length})
            </button>
            <button
              type="button"
              className={`${styles.pillBtn} ${
                scopeFilter === 'super_admin_only' ? styles.pillBtnConfidentialActive : ''
              }`}
              aria-pressed={scopeFilter === 'super_admin_only'}
              onClick={() => setScopeFilter('super_admin_only')}
            >
              Confidential Executive Only (
              {escalations.filter((e) => e.target_scope === 'super_admin_only').length})
            </button>
            <button
              type="button"
              className={`${styles.pillBtn} ${
                scopeFilter === 'manager_and_admin' ? styles.pillBtnActive : ''
              }`}
              aria-pressed={scopeFilter === 'manager_and_admin'}
              onClick={() => setScopeFilter('manager_and_admin')}
            >
              Standard Project SLA (
              {escalations.filter((e) => e.target_scope !== 'super_admin_only').length})
            </button>
          </div>
        ) : (
          <div className={styles.projectBadge}>Standard Project Escalations</div>
        )}
      </div>

      {errorMsg && (
        <div role="alert" className={styles.bannerError}>
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div role="status" className={styles.bannerSuccess}>
          {successMsg}
        </div>
      )}

      <section className={styles.surface} aria-label="SLA Escalations Queue">
        <div className={styles.surfaceHeader}>
          <div className={styles.headerTitleGroup}>
            <h2 className={styles.sectionHeading}>SLA Escalations Queue</h2>
            <span className={styles.scopeLabelChip}>
              {scopeFilter === 'super_admin_only'
                ? 'Confidential Executive Only'
                : scopeFilter === 'manager_and_admin'
                  ? 'Standard Project SLA'
                  : 'All Scopes'}
            </span>
          </div>
          <span className={styles.countPill}>
            {filteredEscalations.length}{' '}
            {filteredEscalations.length === 1 ? 'escalation' : 'escalations'}
          </span>
        </div>

        {filteredEscalations.length === 0 ? (
          <div className={styles.emptyState}>
            <strong>No escalations in this view</strong>
            <p>There are no records for the selected scope. New SLA events will appear here when they are recorded.</p>
          </div>
        ) : (
          filteredEscalations.map((esc) => {
            const proj = projectByWork.get(esc.work_id);
            const sla = formatSlaCountdown(esc.sla_due_at, esc.status, nowMs);
            const isConfidential = esc.target_scope === 'super_admin_only';
            const severityTone = getSeverityTone(esc.severity);
            const selectedStatus = draftStatus[esc.id] ?? esc.status;
            const selectedAssignee =
              draftAssignee[esc.id] !== undefined
                ? draftAssignee[esc.id]
                : (esc.assigned_to ?? '');
            const summaryValue =
              draftSummary[esc.id] !== undefined
                ? draftSummary[esc.id]
                : (esc.resolution_summary ?? '');

            return (
              <article
                key={esc.id}
                className={`${styles.rowItem} ${isConfidential ? styles.rowConfidential : ''}`}
              >
                <div className={styles.rowTop}>
                  <div className={styles.metaCluster}>
                    <span className={styles.codePill}>{esc.escalation_code}</span>
                    <span className={styles.projectBadge}>
                      {proj?.project_code ?? 'PRJ'} · {proj?.company || proj?.client_name || 'Client'}
                    </span>
                    <span className={`${styles.statusPill} ${styles[`pill_${severityTone}`]}`}>
                      <span className={styles.statusDot} aria-hidden="true" />
                      {esc.category.replace(/_/g, ' ')} · {esc.severity.toUpperCase()}
                    </span>
                    {isConfidential && (
                      <span className={`${styles.statusPill} ${styles.pill_crimson}`}>
                        <span className={styles.statusDot} aria-hidden="true" />
                        CONFIDENTIAL EXECUTIVE
                      </span>
                    )}
                  </div>

                  <span
                    className={`${styles.slaBadge} ${
                      sla.breached
                        ? styles.slaBreached
                        : sla.resolved
                          ? styles.slaResolved
                          : styles.slaActive
                    }`}
                  >
                    <span className={styles.statusDot} aria-hidden="true" />
                    {sla.label}
                  </span>
                </div>

                <h3 className={styles.subject}>{esc.subject}</h3>
                <p className={styles.description}>{esc.description}</p>

                <details className={styles.recordActions}>
                  <summary className={styles.recordSummary}>Manage escalation</summary>
                <div className={styles.controlsRow}>
                  <select
                    aria-label={`Assign ${esc.escalation_code}`}
                    className={styles.select}
                    value={selectedAssignee}
                    onChange={(e) =>
                      setDraftAssignee((prev) => ({ ...prev, [esc.id]: e.target.value }))
                    }
                  >
                    <option value="">Unassigned</option>
                    {assignees.map((a) => (
                      <option key={a.user_id} value={a.user_id}>
                        {a.full_name} ({a.role})
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label={`Status for ${esc.escalation_code}`}
                    className={styles.select}
                    value={selectedStatus}
                    onChange={(e) =>
                      setDraftStatus((prev) => ({
                        ...prev,
                        [esc.id]: e.target.value as HubEscalationStatus,
                      }))
                    }
                  >
                    <option value="submitted">Submitted</option>
                    <option value="acknowledged">Acknowledged</option>
                    <option value="in_remediation">In Remediation</option>
                    <option value="pending_verification">Pending Verification</option>
                    <option value="reopened">Reopened</option>
                    {isSuperAdmin && <option value="super_admin_locked">Super Admin Locked</option>}
                    <option value="resolved">Resolved</option>
                  </select>

                  <input
                    type="text"
                    aria-label={`Resolution summary for ${esc.escalation_code}`}
                    className={styles.input}
                    placeholder="Resolution summary or remediation note..."
                    value={summaryValue}
                    onChange={(e) =>
                      setDraftSummary((prev) => ({ ...prev, [esc.id]: e.target.value }))
                    }
                  />

                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={isPending}
                    onClick={() => handleSaveUpdate(esc)}
                  >
                    Save Update
                  </button>

                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => onJumpToChat(esc.work_id, esc.channel_id)}
                  >
                    Jump to Chat
                  </button>
                </div>
                </details>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
