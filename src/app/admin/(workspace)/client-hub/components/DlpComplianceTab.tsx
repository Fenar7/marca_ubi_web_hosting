'use client';

/**
 * @file DlpComplianceTab.tsx
 * @description Tab 4 of `/admin/client-hub`: DLP Incident Triage (`Needs Review`, `Reviewed`, `All`)
 *              with inline `reviewNotes`, `Redact PII`, `Whitelist Brand Pattern`, `Jump to Channel`,
 *              and the Whitelisted Patterns Manager (`+ Add Pattern` & `Remove Pattern`).
 * @module admin/client-hub/components/DlpComplianceTab
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useMemo, useState, useTransition } from 'react';
import { removeDlpWhitelistPatternAction } from '@/app/actions/client-hub-control-center';
import {
  redactDlpMessageAction,
  whitelistDlpPatternAction,
} from '@/app/actions/client-hub-escalations';
import type {
  HubControlCenterProjectRow,
  HubDlpIncidentRow,
  HubDlpPatternType,
  HubDlpWhitelistItem,
} from '@/types/client-hub';
import styles from './DlpComplianceTab.module.scss';

type TriageFilter = 'needs_review' | 'reviewed' | 'all';

export interface DlpComplianceTabProps {
  incidents: HubDlpIncidentRow[];
  whitelist: HubDlpWhitelistItem[];
  projects: HubControlCenterProjectRow[];
  onJumpToChat: (workId: string, channelId?: string | null) => void;
  onDataMutated: () => void;
}

function inferPatternType(incidentType: HubDlpIncidentRow['incident_type']): HubDlpPatternType {
  if (incidentType === 'email_address') return 'email_address';
  if (incidentType === 'phone_number') return 'phone_number';
  return 'domain';
}

export function DlpComplianceTab({
  incidents,
  whitelist,
  projects,
  onJumpToChat,
  onDataMutated,
}: DlpComplianceTabProps): React.ReactElement {
  const [triageFilter, setTriageFilter] = useState<TriageFilter>('needs_review');
  const [reviewNotesById, setReviewNotesById] = useState<Record<string, string>>({});
  const [showAddPattern, setShowAddPattern] = useState(false);
  const [newWorkId, setNewWorkId] = useState(projects[0]?.work_id ?? '');
  const [newPatternType, setNewPatternType] = useState<HubDlpPatternType>('domain');
  const [newPatternValue, setNewPatternValue] = useState('');
  const [newReason, setNewReason] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const projectByWork = useMemo(() => {
    const map = new Map<string, HubControlCenterProjectRow>();
    for (const p of projects) {
      map.set(p.work_id, p);
    }
    return map;
  }, [projects]);

  const filteredIncidents = useMemo(() => {
    return incidents.filter((inc) => {
      if (triageFilter === 'needs_review') return !inc.reviewed_at;
      if (triageFilter === 'reviewed') return Boolean(inc.reviewed_at);
      return true;
    });
  }, [incidents, triageFilter]);

  function handleRedactPii(inc: HubDlpIncidentRow): void {
    setErrorMsg(null);
    setSuccessMsg(null);
    const notes = reviewNotesById[inc.id]?.trim();

    startTransition(async () => {
      const res = await redactDlpMessageAction({
        incidentId: inc.id,
        workId: inc.work_id,
        reviewNotes: notes || undefined,
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to redact PII.');
        return;
      }
      setSuccessMsg('PII redacted and DLP incident marked reviewed.');
      onDataMutated();
    });
  }

  function handleWhitelistIncident(inc: HubDlpIncidentRow): void {
    const pattern = inc.matched_pattern?.trim();
    if (!pattern || pattern.length < 3) {
      setErrorMsg('No valid matched pattern available on this incident.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await whitelistDlpPatternAction({
        workId: inc.work_id,
        incidentId: inc.id,
        patternType: inferPatternType(inc.incident_type),
        patternValue: pattern,
        reason: reviewNotesById[inc.id]?.trim() || 'Approved brand contact pattern via DLP triage',
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to whitelist brand pattern.');
        return;
      }
      setSuccessMsg(`Whitelisted "${pattern}" and marked incident reviewed.`);
      onDataMutated();
    });
  }

  function handleAddWhitelistPattern(event: React.FormEvent): void {
    event.preventDefault();
    if (!newWorkId) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await whitelistDlpPatternAction({
        workId: newWorkId,
        patternType: newPatternType,
        patternValue: newPatternValue.trim(),
        reason: newReason.trim(),
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to add whitelist pattern.');
        return;
      }
      setNewPatternValue('');
      setNewReason('');
      setShowAddPattern(false);
      setSuccessMsg('Added brand pattern to DLP whitelist.');
      onDataMutated();
    });
  }

  function handleRemoveWhitelistPattern(item: HubDlpWhitelistItem): void {
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await removeDlpWhitelistPatternAction({
        whitelistId: item.id,
        workId: item.work_id,
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to remove whitelist pattern.');
        return;
      }
      setSuccessMsg(`Removed whitelist pattern "${item.pattern_value}".`);
      onDataMutated();
    });
  }

  return (
    <div className={styles.container}>
      <header className={styles.deskHeader}>
        <div className={styles.titleBlock}><p className={styles.eyebrow}>MESSAGE SAFETY</p><h2 className={styles.deskTitle}>DLP compliance</h2><p className={styles.deskSubtitle}>Review flagged messages and manage approved contact patterns.</p></div>
        <div className={styles.deskMetrics} aria-label="Incident summary">
          <div className={styles.deskCount}><strong>{incidents.filter((item) => !item.reviewed_at).length}</strong><span>Awaiting review</span></div>
          <div className={styles.deskCount}><strong>{incidents.filter((item) => Boolean(item.reviewed_at)).length}</strong><span>Reviewed</span></div>
          <div className={styles.deskCount}><strong>{whitelist.length}</strong><span>Approved patterns</span></div>
        </div>
      </header>
      <div className={styles.toolbar}>
        <div className={styles.filterPills} role="group" aria-label="DLP incident triage filter">
          <button
            type="button"
            className={`${styles.pillBtn} ${
              triageFilter === 'needs_review' ? styles.pillBtnActive : ''
            }`}
            aria-pressed={triageFilter === 'needs_review'}
            onClick={() => setTriageFilter('needs_review')}
          >
            Needs Review ({incidents.filter((i) => !i.reviewed_at).length})
          </button>
          <button
            type="button"
            className={`${styles.pillBtn} ${
              triageFilter === 'reviewed' ? styles.pillBtnActive : ''
            }`}
            aria-pressed={triageFilter === 'reviewed'}
            onClick={() => setTriageFilter('reviewed')}
          >
            Reviewed ({incidents.filter((i) => Boolean(i.reviewed_at)).length})
          </button>
          <button
            type="button"
            className={`${styles.pillBtn} ${triageFilter === 'all' ? styles.pillBtnActive : ''}`}
            aria-pressed={triageFilter === 'all'}
            onClick={() => setTriageFilter('all')}
          >
            All ({incidents.length})
          </button>
        </div>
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

      <section className={styles.surface} aria-label="DLP Incident Triage">
        <div className={styles.surfaceHeader}>
          <div className={styles.headerTitleGroup}>
            <h2 className={styles.sectionHeading}>DLP Incident Triage</h2>
            <span className={styles.countPill}>
              {filteredIncidents.length} {filteredIncidents.length === 1 ? 'incident' : 'incidents'}
            </span>
          </div>
        </div>

        {filteredIncidents.length === 0 ? (
          <div className={styles.emptyState}>
            <strong>{triageFilter === 'needs_review' ? 'Review queue is clear' : triageFilter === 'reviewed' ? 'No reviewed incidents in this view' : 'No DLP incidents recorded'}</strong>
            <p>{triageFilter === 'needs_review' ? 'New findings will appear here after a message is checked.' : 'Try another review filter or return when a new finding is recorded.'}</p>
          </div>
        ) : (
          filteredIncidents.map((inc) => {
            const proj = projectByWork.get(inc.work_id);
            const isReviewed = Boolean(inc.reviewed_at);
            const notesVal = reviewNotesById[inc.id] ?? inc.review_notes ?? '';

            return (
              <article key={inc.id} className={styles.rowItem}>
                <div className={styles.rowTop}>
                  <div className={styles.metaCluster}>
                    <span className={styles.projectBadge}>
                      {proj?.project_code ?? 'PRJ'} · {inc.offender_name || 'Unknown sender'}
                    </span>
                    <span className={`${styles.statusPill} ${styles.pillCrimson}`}>
                      <span className={styles.statusDot} aria-hidden="true" />
                      {inc.incident_type.replace(/_/g, ' ')}
                    </span>
                    <span className={`${styles.statusPill} ${styles.pillIndigo}`}>
                      <span className={styles.statusDot} aria-hidden="true" />
                      {inc.detection_layer.replace(/_/g, ' ')}
                    </span>
                    <span className={`${styles.statusPill} ${styles.pillAmber}`}>
                      <span className={styles.statusDot} aria-hidden="true" />
                      {inc.action_taken.replace(/_/g, ' ')}
                    </span>
                    <span
                      className={`${styles.statusPill} ${
                        isReviewed ? styles.pillEmerald : styles.pillAmber
                      }`}
                    >
                      <span className={styles.statusDot} aria-hidden="true" />
                      {isReviewed ? 'Reviewed' : 'Needs Review'}
                    </span>
                  </div>
                  <span className={styles.timestamp}>
                    {new Date(inc.created_at).toISOString().replace('T', ' ').slice(0, 19)} UTC
                  </span>
                </div>

                <p className={styles.excerptBox}>
                  {inc.raw_excerpt}
                  {inc.matched_pattern ? ` (Matched: ${inc.matched_pattern})` : ''}
                </p>

                <details className={styles.recordActions}>
                  <summary className={styles.recordSummary}>Review incident</summary>
                <div className={styles.controlsRow}>
                  <input
                    type="text"
                    aria-label="Review notes"
                    className={styles.input}
                    placeholder="Add moderation review notes..."
                    value={notesVal}
                    onChange={(e) =>
                      setReviewNotesById((prev) => ({ ...prev, [inc.id]: e.target.value }))
                    }
                  />

                  <button
                    type="button"
                    className={styles.dangerSoftBtn}
                    disabled={isPending || !inc.message_id}
                    onClick={() => handleRedactPii(inc)}
                  >
                    Redact PII
                  </button>

                  {inc.matched_pattern && (
                    <button
                      type="button"
                      className={styles.softTintBtn}
                      disabled={isPending}
                      onClick={() => handleWhitelistIncident(inc)}
                    >
                      Whitelist Brand Pattern
                    </button>
                  )}

                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => onJumpToChat(inc.work_id, inc.channel_id)}
                  >
                    Jump to Channel
                  </button>
                </div>
                </details>
              </article>
            );
          })
        )}
      </section>

      <section className={styles.surface} aria-label="Whitelisted Patterns Manager">
        <div className={styles.surfaceHeader}>
          <div className={styles.headerTitleGroup}>
            <h2 className={styles.sectionHeading}>Whitelisted Patterns Manager</h2>
            <span className={styles.countPill}>
              {whitelist.length} {whitelist.length === 1 ? 'pattern' : 'patterns'}
            </span>
          </div>
          <button
            type="button"
            className={styles.softTintBtn}
            aria-expanded={showAddPattern}
            onClick={() => setShowAddPattern((prev) => !prev)}
          >
            {showAddPattern ? 'Cancel' : '+ Add Pattern'}
          </button>
        </div>

        {showAddPattern && (
          <form className={styles.addPatternForm} onSubmit={handleAddWhitelistPattern}>
            <select
              aria-label="Project for whitelist pattern"
              className={styles.select}
              value={newWorkId}
              onChange={(e) => setNewWorkId(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.work_id} value={p.work_id}>
                  {p.project_code} · {p.company || p.client_name}
                </option>
              ))}
            </select>

            <select
              aria-label="Pattern type"
              className={styles.select}
              value={newPatternType}
              onChange={(e) => setNewPatternType(e.target.value as HubDlpPatternType)}
            >
              <option value="domain">Domain</option>
              <option value="email_address">Email Address</option>
              <option value="phone_number">Phone Number</option>
            </select>

            <input
              type="text"
              required
              minLength={3}
              aria-label="Pattern value"
              className={styles.input}
              placeholder="e.g. branddomain.com or press@brand.com"
              value={newPatternValue}
              onChange={(e) => setNewPatternValue(e.target.value)}
            />

            <input
              type="text"
              required
              minLength={3}
              aria-label="Reason for whitelisting"
              className={styles.input}
              placeholder="Reason (e.g. Official client press email)"
              value={newReason}
              onChange={(e) => setNewReason(e.target.value)}
            />

            <button type="submit" className={styles.primaryBtn} disabled={isPending}>
              Save Pattern
            </button>
          </form>
        )}

        {whitelist.length === 0 ? (
          <div className={styles.emptyState}>
            No brand patterns whitelisted yet. Use + Add Pattern to allow approved brand domains or
            press emails.
          </div>
        ) : (
          <>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Type</th>
                    <th>Pattern</th>
                    <th>Reason</th>
                    <th>Added (UTC)</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {whitelist.map((item) => {
                    const proj = projectByWork.get(item.work_id);
                    return (
                      <tr key={item.id}>
                        <td>
                          <span className={styles.projectBadge}>{proj?.project_code ?? 'PRJ'}</span>
                        </td>
                        <td>
                          <span className={`${styles.statusPill} ${styles.pillIndigo}`}>
                            <span className={styles.statusDot} aria-hidden="true" />
                            {item.pattern_type.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td>
                          <code className={styles.patternCode}>{item.pattern_value}</code>
                        </td>
                        <td>{item.reason}</td>
                        <td className={styles.timestamp}>
                          {new Date(item.created_at).toISOString().replace('T', ' ').slice(0, 16)}
                        </td>
                        <td>
                          <button
                            type="button"
                            className={styles.dangerSoftBtn}
                            disabled={isPending}
                            onClick={() => handleRemoveWhitelistPattern(item)}
                          >
                            Remove Pattern
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className={styles.mobileList} role="list" aria-label="Whitelisted patterns">
              {whitelist.map((item) => {
                const proj = projectByWork.get(item.work_id);
                return (
                  <article key={item.id} className={styles.mobileRow} role="listitem">
                    <div className={styles.mobileHeader}>
                      <div className={styles.metaCluster}>
                        <span className={styles.projectBadge}>{proj?.project_code ?? 'PRJ'}</span>
                        <span className={`${styles.statusPill} ${styles.pillIndigo}`}>
                          <span className={styles.statusDot} aria-hidden="true" />
                          {item.pattern_type.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <span className={styles.timestamp}>
                        {new Date(item.created_at).toISOString().replace('T', ' ').slice(0, 16)} UTC
                      </span>
                    </div>
                    <p className={styles.excerptBox}>{item.pattern_value}</p>
                    <p className={styles.mobileReason}>{item.reason}</p>
                    <button
                      type="button"
                      className={styles.dangerSoftBtn}
                      disabled={isPending}
                      onClick={() => handleRemoveWhitelistPattern(item)}
                    >
                      Remove Pattern
                    </button>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
