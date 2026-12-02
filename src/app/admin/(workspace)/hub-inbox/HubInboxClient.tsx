'use client';

/**
 * @file HubInboxClient.tsx
 * @description Moderation & Escalation SLA Inbox client view (`/admin/hub-inbox`).
 *              Exposes Confidential Executive Escalations (Super Admin only),
 *              Standard Project Escalations, and DLP Incidents with `Redact PII`,
 *              `Whitelist Brand Pattern`, and `Intervene as PM` quick actions.
 * @module admin/hub-inbox/HubInboxClient
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  redactDlpMessageAction,
  updateEscalationStatusAction,
  whitelistDlpPatternAction,
} from '@/app/actions/client-hub-escalations';
import type {
  HubDlpIncidentType,
  HubDlpPatternType,
  HubEscalationItem,
  HubEscalationStatus,
} from '@/types/client-hub';
import styles from './HubInbox.module.scss';

export interface HubDlpIncidentRow {
  id: string;
  work_id: string;
  channel_id: string;
  message_id: string | null;
  detection_layer: string;
  incident_type: HubDlpIncidentType;
  action_taken: string;
  raw_excerpt: string;
  matched_pattern: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  created_at: string;
}

export interface HubInboxProjectSummary {
  work_id: string;
  project_code: string;
  client_display_name: string;
}

export interface HubInboxClientProps {
  isSuperAdmin: boolean;
  initialEscalations: HubEscalationItem[];
  initialIncidents: HubDlpIncidentRow[];
  projects: HubInboxProjectSummary[];
}

export function HubInboxClient({
  isSuperAdmin,
  initialEscalations,
  initialIncidents,
  projects,
}: HubInboxClientProps): React.ReactElement {
  const router = useRouter();
  const [statusByEsc, setStatusByEsc] = useState<Record<string, HubEscalationStatus>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const projectCodeByWork = new Map<string, string>();
  for (const p of projects) {
    projectCodeByWork.set(p.work_id, p.project_code);
  }

  const executiveEscalations = initialEscalations.filter(
    (e) => e.target_scope === 'super_admin_only'
  );
  const standardEscalations = initialEscalations.filter(
    (e) => e.target_scope !== 'super_admin_only'
  );

  function handleUpdateEscalation(esc: HubEscalationItem): void {
    const nextStatus = statusByEsc[esc.id] ?? 'acknowledged';
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await updateEscalationStatusAction({
        escalationId: esc.id,
        workId: esc.work_id,
        status: nextStatus,
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to update escalation status.');
        return;
      }
      setSuccessMsg(`Updated ${esc.escalation_code} to ${nextStatus.replace(/_/g, ' ')}.`);
      router.refresh();
    });
  }

  function handleRedactPii(inc: HubDlpIncidentRow): void {
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await redactDlpMessageAction({
        incidentId: inc.id,
        workId: inc.work_id,
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to redact PII.');
        return;
      }
      setSuccessMsg('PII redacted and DLP incident marked reviewed.');
      router.refresh();
    });
  }

  function handleWhitelist(inc: HubDlpIncidentRow): void {
    const pattern = inc.matched_pattern?.trim();
    if (!pattern) {
      setErrorMsg('No matched pattern available to whitelist.');
      return;
    }

    const patternType: HubDlpPatternType =
      inc.incident_type === 'phone_number'
        ? 'phone_number'
        : inc.incident_type === 'email_address'
          ? 'email_address'
          : 'domain';

    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await whitelistDlpPatternAction({
        workId: inc.work_id,
        incidentId: inc.id,
        patternType,
        patternValue: pattern,
        reason: 'Approved brand-copy exemption via Hub Moderation Inbox',
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to whitelist pattern.');
        return;
      }
      setSuccessMsg(`Whitelisted "${pattern}" for project.`);
      router.refresh();
    });
  }

  function renderEscalationRow(esc: HubEscalationItem): React.ReactElement {
    const code = projectCodeByWork.get(esc.work_id);
    const chosenStatus =
      statusByEsc[esc.id] ??
      (esc.status === 'submitted' ? 'acknowledged' : (esc.status as HubEscalationStatus));

    return (
      <article key={esc.id} className={styles.itemRow}>
        <div className={styles.itemTop}>
          <span className={styles.codePill}>
            {esc.escalation_code} {code ? `· ${code}` : ''}
          </span>
          <span className={styles.badge}>
            {esc.severity.toUpperCase()} · {esc.status.replace(/_/g, ' ')}
          </span>
        </div>
        <strong>{esc.subject}</strong>
        <div className={styles.metaText}>
          Category: {esc.category.replace(/_/g, ' ')} · SLA Due:{' '}
          {esc.sla_due_at.slice(0, 16).replace('T', ' ')} UTC
        </div>
        <p className={styles.metaText}>{esc.description}</p>
        <div className={styles.actionRail}>
          <select
            aria-label={`Status for ${esc.escalation_code}`}
            className={styles.select}
            value={chosenStatus}
            onChange={(e) =>
              setStatusByEsc((prev) => ({
                ...prev,
                [esc.id]: e.target.value as HubEscalationStatus,
              }))
            }
          >
            <option value="acknowledged">Acknowledged</option>
            <option value="in_remediation">In Remediation</option>
            <option value="pending_verification">Pending Verification</option>
            <option value="reopened">Reopened</option>
            <option value="super_admin_locked">Super Admin Locked</option>
            <option value="resolved">Resolved</option>
          </select>

          <button
            type="button"
            className={styles.primaryBtn}
            disabled={isPending}
            onClick={() => handleUpdateEscalation(esc)}
          >
            Update SLA Status
          </button>

          {code && (
            <Link href={`/hub/${encodeURIComponent(code)}`} className={styles.secondaryBtn}>
              Intervene as PM ↗
            </Link>
          )}
        </div>
      </article>
    );
  }

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Client Hub Moderation &amp; SLA Inbox</h1>
          <p className={styles.subtitle}>
            DLP compliance queue, brand-copy whitelisting, and SLA escalation governance.
          </p>
        </div>
      </header>

      {errorMsg && (
        <div role="alert" className={styles.alertError}>
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div role="status" className={styles.alertSuccess}>
          {successMsg}
        </div>
      )}

      {isSuperAdmin && (
        <section className={styles.executiveCard} aria-labelledby="exec-esc-heading">
          <h2 id="exec-esc-heading" className={styles.sectionHeading}>
            Confidential Executive Escalations ({executiveEscalations.length})
          </h2>
          {executiveEscalations.length === 0 ? (
            <p className={styles.metaText}>No confidential executive escalations pending.</p>
          ) : (
            executiveEscalations.map(renderEscalationRow)
          )}
        </section>
      )}

      <section className={styles.sectionCard} aria-labelledby="std-esc-heading">
        <h2 id="std-esc-heading" className={styles.sectionHeading}>
          Project Escalations ({standardEscalations.length})
        </h2>
        {standardEscalations.length === 0 ? (
          <p className={styles.metaText}>No active project escalations.</p>
        ) : (
          standardEscalations.map(renderEscalationRow)
        )}
      </section>

      <section className={styles.sectionCard} aria-labelledby="dlp-queue-heading">
        <h2 id="dlp-queue-heading" className={styles.sectionHeading}>
          DLP Compliance Incidents ({initialIncidents.length})
        </h2>
        {initialIncidents.length === 0 ? (
          <p className={styles.metaText}>Zero unreviewed DLP incidents.</p>
        ) : (
          initialIncidents.map((inc) => {
            const code = projectCodeByWork.get(inc.work_id);
            return (
              <article key={inc.id} className={styles.itemRow}>
                <div className={styles.itemTop}>
                  <span className={styles.codePill}>
                    {inc.incident_type.replace(/_/g, ' ')} {code ? `· ${code}` : ''}
                  </span>
                  <span className={styles.badge}>
                    {inc.action_taken} · {inc.reviewed_at ? 'Reviewed' : 'Needs Review'}
                  </span>
                </div>
                <pre className={styles.excerpt}>{inc.raw_excerpt}</pre>
                <div className={styles.actionRail}>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={isPending}
                    onClick={() => handleRedactPii(inc)}
                  >
                    Redact PII
                  </button>
                  {inc.matched_pattern && (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      disabled={isPending}
                      onClick={() => handleWhitelist(inc)}
                    >
                      Whitelist Brand Pattern ({inc.matched_pattern})
                    </button>
                  )}
                  {code && (
                    <Link
                      href={`/hub/${encodeURIComponent(code)}`}
                      className={styles.secondaryBtn}
                    >
                      Intervene as PM ↗
                    </Link>
                  )}
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
