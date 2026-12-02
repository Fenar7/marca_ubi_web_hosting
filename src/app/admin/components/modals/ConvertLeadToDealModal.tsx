'use client';

/**
 * @file ConvertLeadToDealModal.tsx
 * @description Centered modal dialog for converting inbound leads into qualified pipeline deals.
 *              Allows setting expected deal valuation, target pipeline stage, assignee, priority,
 *              and handover notes with focus trapping and inline unsaved-changes confirmation.
 * @module app/admin/components/modals/ConvertLeadToDealModal
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useTransition, useEffect, useRef, useCallback, useMemo } from 'react';
import { convertInboundLeadToDealAction } from '@/app/actions/leads';
import { useModalAnimation } from './useModalAnimation';
import { formatCrmCurrency } from '@/app/admin/lib/currency';
import type { LeadPriority } from '@/types/crm';
import unifiedStyles from './UnifiedModal.module.scss';
import styles from './ConvertLeadToDealModal.module.scss';

export interface LeadForConversion {
  id: string;
  lead_id: string;
  name: string;
  company?: string | null;
  service_category?: string;
  expected_value?: number;
  assigned_to?: string | null;
  priority?: string;
}

export interface ConvertLeadToDealModalProps {
  isOpen: boolean;
  onClose: () => void;
  lead: LeadForConversion | null;
  availableAssignees?: Array<{ id: string; label: string }>;
  availableStatuses?: Array<{ id: string; name: string; bucket: string }>;
  onSuccess?: (leadId: string) => void;
}

function formatCurrencyLive(val: number): string {
  return formatCrmCurrency(val);
}

export function ConvertLeadToDealModal({
  isOpen,
  onClose,
  lead,
  availableAssignees = [],
  availableStatuses = [],
  onSuccess,
}: ConvertLeadToDealModalProps): React.ReactElement | null {
  const { shouldRender, isClosing, handleAnimationEnd } = useModalAnimation({
    isOpen,
    exitDurationMs: 180,
  });

  const [prevIsOpen, setPrevIsOpen] = useState<boolean>(isOpen);
  const [openSession, setOpenSession] = useState<number>(isOpen ? 1 : 0);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setOpenSession((prev) => prev + 1);
    }
  }

  if (!shouldRender || !lead) return null;

  return (
    <ConvertLeadToDealModalInner
      key={`${openSession}-${lead.id}`}
      isOpen={isOpen}
      isClosing={isClosing}
      handleAnimationEnd={handleAnimationEnd}
      onClose={onClose}
      lead={lead}
      availableAssignees={availableAssignees}
      availableStatuses={availableStatuses}
      onSuccess={onSuccess}
    />
  );
}

interface ConvertLeadToDealModalInnerProps extends Omit<ConvertLeadToDealModalProps, 'lead'> {
  lead: NonNullable<ConvertLeadToDealModalProps['lead']>;
  isClosing: boolean;
  handleAnimationEnd: (e: React.AnimationEvent) => void;
}

function ConvertLeadToDealModalInner({
  isOpen,
  isClosing,
  handleAnimationEnd,
  onClose,
  lead,
  availableAssignees = [],
  availableStatuses = [],
  onSuccess,
}: ConvertLeadToDealModalInnerProps): React.ReactElement {
  const [isPending, startTransition] = useTransition();
  const valueInputRef = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const promptKeepBtnRef = useRef<HTMLButtonElement>(null);
  const promptDiscardBtnRef = useRef<HTMLButtonElement>(null);
  const promptFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const defaultTargetStatusId = useMemo(() => {
    const firstPotential = availableStatuses.find((s) => s.bucket === 'potential');
    return firstPotential?.id || availableStatuses[0]?.id || '';
  }, [availableStatuses]);

  const [expectedValue, setExpectedValue] = useState<number>(lead.expected_value || 500000);
  const [targetStatusId, setTargetStatusId] = useState<string>(defaultTargetStatusId);
  const [assignedTo, setAssignedTo] = useState<string>(lead.assigned_to || '');
  const [priority, setPriority] = useState<LeadPriority>((lead.priority as LeadPriority) || 'High');
  const [notes, setNotes] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showDiscardPrompt, setShowDiscardPrompt] = useState<boolean>(false);

  const isDirty =
    notes.trim().length > 0 ||
    expectedValue !== (lead.expected_value || 500000) ||
    assignedTo !== (lead.assigned_to || '') ||
    priority !== ((lead.priority as LeadPriority) || 'High') ||
    (targetStatusId !== '' && targetStatusId !== defaultTargetStatusId);

  const handleSafeClose = useCallback((): void => {
    if (isPending) return;
    if (isDirty) {
      setShowDiscardPrompt(true);
      if (promptFocusTimerRef.current) {
        clearTimeout(promptFocusTimerRef.current);
      }
      promptFocusTimerRef.current = setTimeout(() => {
        promptKeepBtnRef.current?.focus();
      }, 50);
    } else {
      onClose();
    }
  }, [isPending, isDirty, onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const focusTimer = setTimeout(() => {
      valueInputRef.current?.focus();
    }, 50);
    return () => {
      clearTimeout(focusTimer);
      if (promptFocusTimerRef.current) {
        clearTimeout(promptFocusTimerRef.current);
      }
    };
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (showDiscardPrompt) {
          setShowDiscardPrompt(false);
        } else {
          handleSafeClose();
        }
        return;
      }

      if (e.key === 'Tab') {
        if (showDiscardPrompt) {
          e.preventDefault();
          if (document.activeElement === promptKeepBtnRef.current) {
            promptDiscardBtnRef.current?.focus();
          } else {
            promptKeepBtnRef.current?.focus();
          }
          return;
        }

        if (modalRef.current) {
          const focusableElements = modalRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          );
          if (focusableElements.length === 0) return;

          const firstElement = focusableElements[0];
          const lastElement = focusableElements[focusableElements.length - 1];

          if (e.shiftKey) {
            if (document.activeElement === firstElement) {
              e.preventDefault();
              lastElement.focus();
            }
          } else {
            if (document.activeElement === lastElement) {
              e.preventDefault();
              firstElement.focus();
            }
          }
        }
      }
    };

    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, showDiscardPrompt, handleSafeClose]);

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    setErrorMsg(null);

    startTransition(async () => {
      try {
        const res = await convertInboundLeadToDealAction({
          leadId: lead.id,
          targetStatusId: targetStatusId || undefined,
          expectedValue,
          assignedTo: assignedTo || null,
          priority,
          notes: notes.trim() || null,
        });

        if (!res.success) {
          setErrorMsg(res.error || 'Failed to convert lead to deal.');
        } else {
          if (onSuccess) {
            onSuccess(lead.id);
          }
          onClose();
        }
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'An unexpected error occurred while converting lead.');
      }
    });
  };

  return (
    <div
      className={`${styles.backdrop} ${isClosing ? styles.backdropClosing : ''}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPending) {
          handleSafeClose();
        }
      }}
      onAnimationEnd={handleAnimationEnd}
    >
      <div
        ref={modalRef}
        className={`${styles.modalSurface} ${isClosing ? styles.modalSurfaceClosing : ''}`}
        role="dialog"
        aria-labelledby="convert-deal-heading"
        aria-modal="true"
      >
        <header className={styles.modalHeader}>
          <div className={styles.titleArea}>
            <span className={styles.eyebrow}>Pipeline Conversion</span>
            <h2 id="convert-deal-heading" className={styles.modalHeading}>
              Convert Lead to Deal.
            </h2>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={handleSafeClose}
            disabled={isPending}
            aria-label="Close modal"
          >
            <svg
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </header>

        <form className={styles.modalForm} onSubmit={handleSubmit}>
          <div className={styles.modalBody}>
            {errorMsg && (
              <div className={styles.generalErrorBanner} role="alert">
                {errorMsg}
              </div>
            )}

            <div className={styles.leadInfoCard}>
              <div className={styles.leadDetails}>
                <span className={styles.leadCode}>{lead.lead_id}</span>
                <span className={styles.leadClient}>{lead.company || lead.name}</span>
                <span className={styles.leadScope}>
                  Scope: {lead.service_category || 'Client Inquiry'}
                </span>
              </div>
              <div className={styles.leadLiveEstimate}>
                <span className={styles.estimateLabel}>Initial Value</span>
                <span className={styles.estimateAmount}>
                  {formatCurrencyLive(expectedValue)}
                </span>
              </div>
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="deal-expected-value" className={styles.fieldLabel}>
                Deal Value (INR) <span className={styles.requiredMark}>*</span>
              </label>
              <div className={styles.inputWrapper}>
                <span className={styles.currencyPrefix}>₹</span>
                <input
                  ref={valueInputRef}
                  id="deal-expected-value"
                  type="number"
                  min="0"
                  step="10000"
                  className={styles.currencyInput}
                  value={expectedValue}
                  onChange={(e) => setExpectedValue(Math.max(0, Number(e.target.value) || 0))}
                  disabled={isPending}
                  required
                />
              </div>
              <span className={styles.fieldHelper}>
                Formatted: {formatCurrencyLive(expectedValue)}
              </span>
            </div>

            <div className={styles.formRowTwoCol}>
              <div className={styles.formGroup}>
                <label htmlFor="deal-target-stage" className={styles.fieldLabel}>
                  Target Stage <span className={styles.requiredMark}>*</span>
                </label>
                <select
                  id="deal-target-stage"
                  className={styles.selectInput}
                  value={targetStatusId}
                  onChange={(e) => setTargetStatusId(e.target.value)}
                  disabled={isPending}
                  required
                >
                  {availableStatuses.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} ({st.bucket})
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.formGroup}>
                <label htmlFor="deal-assigned-rep" className={styles.fieldLabel}>
                  Assigned To
                </label>
                <select
                  id="deal-assigned-rep"
                  className={styles.selectInput}
                  value={assignedTo}
                  onChange={(e) => setAssignedTo(e.target.value)}
                  disabled={isPending}
                >
                  <option value="">Unassigned</option>
                  {availableAssignees.map((rep) => (
                    <option key={rep.id} value={rep.id}>
                      {rep.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="deal-priority" className={styles.fieldLabel}>
                Priority
              </label>
              <select
                id="deal-priority"
                className={styles.selectInput}
                value={priority}
                onChange={(e) => setPriority(e.target.value as LeadPriority)}
                disabled={isPending}
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="deal-notes" className={styles.fieldLabel}>
                Handover Notes
              </label>
              <textarea
                id="deal-notes"
                className={styles.textareaInput}
                placeholder="Key requirements, client expectations, or proposal timeline..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={isPending}
                rows={3}
              />
            </div>
          </div>

          <footer className={styles.modalFooter}>
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={handleSafeClose}
              disabled={isPending}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={styles.submitBtn}
              disabled={isPending || expectedValue < 0}
            >
              {isPending && <span className={styles.buttonSpinner} aria-hidden="true" />}
              <span>{isPending ? 'Converting...' : 'Convert to Deal'}</span>
            </button>
          </footer>
        </form>
      </div>

      {showDiscardPrompt && (
        <div
          className={unifiedStyles.promptOverlay}
          onClick={() => setShowDiscardPrompt(false)}
        >
          <div
            className={unifiedStyles.promptModal}
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="convert-discard-title"
            aria-describedby="convert-discard-message"
          >
            <h3 id="convert-discard-title" className={unifiedStyles.promptTitle}>
              Discard unsaved changes?
            </h3>
            <p id="convert-discard-message" className={unifiedStyles.promptMessage}>
              You have unsaved deal conversion details. Closing now will discard all entered fields.
            </p>
            <div className={unifiedStyles.promptActions}>
              <button
                ref={promptKeepBtnRef}
                type="button"
                className={unifiedStyles.promptKeepBtn}
                onClick={() => setShowDiscardPrompt(false)}
              >
                Keep Editing
              </button>
              <button
                ref={promptDiscardBtnRef}
                type="button"
                className={unifiedStyles.promptDiscardBtn}
                onClick={() => {
                  setShowDiscardPrompt(false);
                  onClose();
                }}
              >
                Discard &amp; Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
