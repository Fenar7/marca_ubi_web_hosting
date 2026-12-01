'use client';

import React, { useEffect, useRef, useState } from 'react';
import type {
  ClientWorkDeliveryStage,
  ClientWorkHealthStatus,
  ClientWorkItem,
  ClientWorkMilestone,
} from '@/types/crm';
import { createClientWorkAction } from '@/app/actions/works';
import { WorksIcon } from './WorksIcons';
import {
  HEALTH_LABELS,
  WORK_STAGES,
  type AvailableLeadOption,
  type WorksStaffMember,
} from './worksModels';
import styles from '../WorksWorkspaceClient.module.scss';

export interface NewProjectModalProps {
  isOpen: boolean;
  canViewFinancials: boolean;
  staffMembers: WorksStaffMember[];
  availableLeads: AvailableLeadOption[];
  onClose: () => void;
  onCreated: (created: ClientWorkItem) => void;
}

const STARTER_MILESTONES: ReadonlyArray<string> = [
  'Executive Kickoff & Requirements Alignment',
  'Strategy & Architecture Blueprint',
  'Design Systems & Prototyping',
  'Production Engineering & QA',
  'Handover & Launch Sign-off',
];

/**
 * Accessible modal dialog for creating a direct project or attaching to an existing lead.
 * Thin wrapper unmounts the inner form when closed so all draft state and errors reset cleanly.
 */
export function NewProjectModal({
  isOpen,
  canViewFinancials,
  staffMembers,
  availableLeads,
  onClose,
  onCreated,
}: NewProjectModalProps): React.ReactElement | null {
  if (!isOpen) return null;

  return (
    <NewProjectModalDialog
      canViewFinancials={canViewFinancials}
      staffMembers={staffMembers}
      availableLeads={availableLeads}
      onClose={onClose}
      onCreated={onCreated}
    />
  );
}

function NewProjectModalDialog({
  canViewFinancials,
  staffMembers,
  availableLeads,
  onClose,
  onCreated,
}: Omit<NewProjectModalProps, 'isOpen'>): React.ReactElement {
  const [selectedLeadId, setSelectedLeadId] = useState('');
  const [clientName, setClientName] = useState('');
  const [company, setCompany] = useState('');
  const [serviceScope, setServiceScope] = useState('');
  const [contractValue, setContractValue] = useState('0');
  const [deliveryStage, setDeliveryStage] = useState<ClientWorkDeliveryStage>('kickoff');
  const [healthStatus, setHealthStatus] = useState<ClientWorkHealthStatus>('on_track');
  const [accountLeadId, setAccountLeadId] = useState('');
  const [creativeLeadId, setCreativeLeadId] = useState('');
  const [techLeadId, setTechLeadId] = useState('');
  const [kickoffDate, setKickoffDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [targetDeliveryDate, setTargetDeliveryDate] = useState('');
  const [deliverablesUrl, setDeliverablesUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [starterMilestones, setStarterMilestones] = useState<string[]>([...STARTER_MILESTONES]);
  const [newMilestoneInput, setNewMilestoneInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const modalRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      modalRef.current?.focus();
    }, 10);

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && modalRef.current) {
        const focusable = Array.from(
          modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === modalRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus?.();
    };
  }, []);

  const handleLeadPick = (leadId: string): void => {
    setSelectedLeadId(leadId);
    if (!leadId) return;
    const match = availableLeads.find((l) => l.id === leadId);
    if (!match) return;
    setClientName(match.name);
    setCompany(match.company ?? '');
    if (match.service_category) setServiceScope(match.service_category);
    if (canViewFinancials && match.expected_value !== null) {
      setContractValue(String(match.expected_value));
    }
    if (match.assigned_to && staffMembers.some((m) => m.id === match.assigned_to)) {
      setAccountLeadId(match.assigned_to);
    }
  };

  const handleAddStarter = (): void => {
    const trimmed = newMilestoneInput.trim();
    if (!trimmed) return;
    setStarterMilestones((prev) => [...prev, trimmed]);
    setNewMilestoneInput('');
  };

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setErrorMsg(null);

    const milestonesPayload: ClientWorkMilestone[] = starterMilestones
      .map((t) => t.trim())
      .filter(Boolean)
      .map((title, idx) => ({
        id: `m${idx + 1}`,
        title,
        status: idx === 0 ? 'completed' : 'pending',
        completed_at: idx === 0 ? new Date().toISOString() : null,
      }));

    const payload: Record<string, unknown> = {
      leadId: selectedLeadId || null,
      clientName,
      company: company || null,
      serviceScope,
      deliveryStage,
      healthStatus,
      accountLeadId: accountLeadId || null,
      creativeLeadId: creativeLeadId || null,
      techLeadId: techLeadId || null,
      kickoffDate: kickoffDate || null,
      targetDeliveryDate: targetDeliveryDate || null,
      deliverablesUrl: deliverablesUrl || null,
      notes: notes || null,
      milestones: milestonesPayload,
    };

    if (canViewFinancials) {
      payload.contractValue = contractValue === '' ? 0 : Number(contractValue);
    }

    const res = await createClientWorkAction(payload);
    setIsSubmitting(false);

    if (!res.success || !res.data) {
      setErrorMsg(res.error || 'Could not create client project.');
      return;
    }

    onCreated(res.data);
    onClose();
  };

  return (
    <div
      className={styles.modalOverlay}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        className={styles.modalDialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-project-modal-title"
        tabIndex={-1}
      >
        <header className={styles.modalHeader}>
          <div>
            <h2 id="new-project-modal-title">New Client Project</h2>
            <p>Launch a direct delivery engagement or link an existing CRM lead.</p>
          </div>
          <button
            type="button"
            className={styles.drawerCloseBtn}
            aria-label="Close new project modal"
            onClick={onClose}
          >
            <WorksIcon name="close" size={18} />
          </button>
        </header>

        <form className={styles.modalForm} onSubmit={handleSubmit}>
          <div className={styles.modalBody}>
            {errorMsg && (
              <div className={styles.drawerAlertError} role="alert">
                {errorMsg}
              </div>
            )}

          {availableLeads.length > 0 && (
            <label className={styles.fieldLabel}>
              <span>Attach to existing lead (optional)</span>
              <select
                value={selectedLeadId}
                onChange={(e) => handleLeadPick(e.target.value)}
              >
                <option value="">Direct project (no linked lead)</option>
                {availableLeads.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.lead_code} - {lead.company || lead.name}
                    {lead.status_name ? ` (${lead.status_name})` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className={styles.twoColGrid}>
            <label className={styles.fieldLabel}>
              <span>Client contact name *</span>
              <input
                type="text"
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Client contact name"
                maxLength={120}
              />
            </label>
            <label className={styles.fieldLabel}>
              <span>Company / Account</span>
              <input
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Company name"
                maxLength={120}
              />
            </label>
          </div>

          <div className={styles.twoColGrid}>
            <label className={styles.fieldLabel}>
              <span>Service scope *</span>
              <input
                type="text"
                required
                value={serviceScope}
                onChange={(e) => setServiceScope(e.target.value)}
                placeholder="e.g. Brand Identity & Web Platform"
                maxLength={200}
              />
            </label>
            <label className={styles.fieldLabel}>
              <span>Contract value (INR)</span>
              {canViewFinancials ? (
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={contractValue}
                  onChange={(e) => setContractValue(e.target.value)}
                />
              ) : (
                <input type="text" readOnly disabled value="Restricted" />
              )}
            </label>
          </div>

          <div className={styles.twoColGrid}>
            <label className={styles.fieldLabel}>
              <span>Initial stage</span>
              <select
                value={deliveryStage}
                onChange={(e) =>
                  setDeliveryStage(e.target.value as ClientWorkDeliveryStage)
                }
              >
                {WORK_STAGES.map((stage) => (
                  <option key={stage.key} value={stage.key}>
                    {stage.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.fieldLabel}>
              <span>Health status</span>
              <select
                value={healthStatus}
                onChange={(e) =>
                  setHealthStatus(e.target.value as ClientWorkHealthStatus)
                }
              >
                {Object.entries(HEALTH_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className={styles.threeColGrid}>
            <label className={styles.fieldLabel}>
              <span>Account Lead</span>
              <select
                value={accountLeadId}
                onChange={(e) => setAccountLeadId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {staffMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.fieldLabel}>
              <span>Creative Lead</span>
              <select
                value={creativeLeadId}
                onChange={(e) => setCreativeLeadId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {staffMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.fieldLabel}>
              <span>Tech Lead</span>
              <select
                value={techLeadId}
                onChange={(e) => setTechLeadId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {staffMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className={styles.twoColGrid}>
            <label className={styles.fieldLabel}>
              <span>Kickoff date</span>
              <input
                type="date"
                value={kickoffDate}
                onChange={(e) => setKickoffDate(e.target.value)}
              />
            </label>
            <label className={styles.fieldLabel}>
              <span>Target delivery date</span>
              <input
                type="date"
                value={targetDeliveryDate}
                onChange={(e) => setTargetDeliveryDate(e.target.value)}
              />
            </label>
          </div>

          <label className={styles.fieldLabel}>
            <span>Deliverables link (optional)</span>
            <input
              type="url"
              value={deliverablesUrl}
              onChange={(e) => setDeliverablesUrl(e.target.value)}
              placeholder="https://..."
            />
          </label>

          <label className={styles.fieldLabel}>
            <span>Project notes (optional)</span>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={4000}
              placeholder="Engagement overview, key deliverables, or handover context"
            />
          </label>

          <div className={styles.starterMilestonesBox}>
            <span className={styles.starterTitle}>Starter milestones ({starterMilestones.length})</span>
            <ul className={styles.starterList}>
              {starterMilestones.map((title, idx) => (
                <li key={`${idx}-${title}`}>
                  <span>{title}</span>
                  <button
                    type="button"
                    aria-label={`Remove starter milestone ${title}`}
                    onClick={() =>
                      setStarterMilestones((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <WorksIcon name="close" size={13} />
                  </button>
                </li>
              ))}
            </ul>
            <div className={styles.addMilestoneBar}>
              <input
                type="text"
                value={newMilestoneInput}
                onChange={(e) => setNewMilestoneInput(e.target.value)}
                placeholder="Add starter milestone"
                maxLength={160}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddStarter();
                  }
                }}
              />
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={handleAddStarter}
              >
                Add
              </button>
            </div>
          </div>
          </div>

          <footer className={styles.modalFooter}>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={isSubmitting}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={styles.primaryCta}
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Creating...' : 'Create Project'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
