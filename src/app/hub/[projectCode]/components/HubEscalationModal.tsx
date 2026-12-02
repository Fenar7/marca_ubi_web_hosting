'use client';

/**
 * @file HubEscalationModal.tsx
 * @description Modal for filing `ESC-1001+` SLA escalations from `/hub/[projectCode]`.
 *              Explicitly notifies clients when `manager_complaint` or `billing_dispute` is
 *              selected that the ticket is routed strictly to `super_admin_only`.
 * @module hub/components/HubEscalationModal
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useState, useTransition } from 'react';
import unifiedStyles from '@/app/admin/components/modals/UnifiedModal.module.scss';
import { createHubEscalationAction } from '@/app/actions/client-hub-escalations';
import type { HubEscalationCategory, HubEscalationItem } from '@/types/client-hub';
import styles from './HubEscalationModal.module.scss';

export interface HubEscalationModalProps {
  isOpen: boolean;
  workId: string;
  onClose: () => void;
  onEscalationCreated: (item: HubEscalationItem) => void;
}

export function HubEscalationModal({
  isOpen,
  workId,
  onClose,
  onEscalationCreated,
}: HubEscalationModalProps): React.ReactElement | null {
  const [category, setCategory] = useState<HubEscalationCategory>('delivery_delay');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('high');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const isExecutiveOnly = category === 'manager_complaint' || category === 'billing_dispute';

  function handleSubmit(event: React.FormEvent): void {
    event.preventDefault();
    setErrorMsg(null);

    startTransition(async () => {
      const res = await createHubEscalationAction({
        workId,
        category,
        severity,
        subject: subject.trim(),
        description: description.trim(),
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to submit escalation.');
        return;
      }

      setSubject('');
      setDescription('');
      onEscalationCreated(res.data);
      onClose();
    });
  }

  return (
    <div
      className={unifiedStyles.modalOverlay}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={unifiedStyles.modalDialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="escalation-modal-title"
      >
        <header className={unifiedStyles.modalHeader}>
          <div className={unifiedStyles.headerMeta}>
            <span className={unifiedStyles.eyebrow}>SLA Escalation Desk</span>
            <h2 id="escalation-modal-title" className={unifiedStyles.modalTitle}>
              File Project Escalation
            </h2>
          </div>
          <button
            type="button"
            className={unifiedStyles.closeButton}
            onClick={onClose}
            aria-label="Close escalation modal"
          >
            &times;
          </button>
        </header>

        <form className={unifiedStyles.modalForm} onSubmit={handleSubmit}>
          <div className={unifiedStyles.modalBody}>
            <div className={styles.fieldStack}>
              {errorMsg && (
                <div role="alert" className={styles.errorBox}>
                  {errorMsg}
                </div>
              )}

              <div>
                <label htmlFor="esc-category" className={styles.label}>
                  Category
                </label>
                <select
                  id="esc-category"
                  className={styles.select}
                  value={category}
                  onChange={(e) => setCategory(e.target.value as HubEscalationCategory)}
                >
                  <option value="delivery_delay">Delivery Delay</option>
                  <option value="quality_concern">Quality Concern</option>
                  <option value="access_issue">Access Issue</option>
                  <option value="billing_dispute">Billing Dispute (Executive Only)</option>
                  <option value="manager_complaint">Manager Complaint (Executive Only)</option>
                  <option value="other">Other</option>
                </select>
              </div>

              {isExecutiveOnly && (
                <div role="note" className={styles.confidentialCallout}>
                  <strong>Confidential Executive Routing:</strong> This ticket is visible{' '}
                  <strong>only to Marca Ubi Super Admin Leadership</strong>. Project Managers and
                  delivery staff receive zero visibility or email alerts.
                </div>
              )}

              <div>
                <label htmlFor="esc-severity" className={styles.label}>
                  Severity &amp; SLA Target
                </label>
                <select
                  id="esc-severity"
                  className={styles.select}
                  value={severity}
                  onChange={(e) =>
                    setSeverity(e.target.value as 'low' | 'medium' | 'high' | 'critical')
                  }
                >
                  <option value="critical">Critical (+4h SLA)</option>
                  <option value="high">High (+4h SLA)</option>
                  <option value="medium">Medium (+24h SLA)</option>
                  <option value="low">Low (+24h SLA)</option>
                </select>
              </div>

              <div>
                <label htmlFor="esc-subject" className={styles.label}>
                  Subject
                </label>
                <input
                  id="esc-subject"
                  type="text"
                  required
                  minLength={4}
                  maxLength={180}
                  className={styles.input}
                  placeholder="Brief summary of the issue..."
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="esc-desc" className={styles.label}>
                  Details
                </label>
                <textarea
                  id="esc-desc"
                  required
                  minLength={10}
                  maxLength={5000}
                  rows={4}
                  className={styles.textarea}
                  placeholder="Provide concrete context, links, or timeline impact..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
            </div>
          </div>

          <footer className={unifiedStyles.modalFooter}>
            <button
              type="button"
              className={unifiedStyles.cancelButton}
              onClick={onClose}
              disabled={isPending}
            >
              Cancel
            </button>
            <button type="submit" className={unifiedStyles.submitButton} disabled={isPending}>
              {isPending ? 'Submitting...' : 'Submit Escalation'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
