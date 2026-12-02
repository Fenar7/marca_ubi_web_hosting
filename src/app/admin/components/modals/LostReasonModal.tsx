'use client';

/**
 * @file LostReasonModal.tsx
 * @description Modal component enforcing standardized loss attribution
 *              and explanatory notes before marking a deal as Lost.
 *              Requires at least 10 characters of explanation when selecting 'Other'.
 * @module app/admin/components/modals/LostReasonModal
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useEffect, useRef, useTransition, useCallback } from 'react';
import { transitionToLostAction } from '@/app/actions/stageTransitionActions';
import {
  LOST_REASON_OPTIONS,
  type LostReasonEnum,
  type GuardedTransitionResultPayload,
} from '@/app/lib/stage-transition-schemas';
import { useModalAnimation } from './useModalAnimation';
import styles from './StageModals.module.scss';

export interface LostReasonModalProps {
  isOpen: boolean;
  onClose: () => void;
  leadId: string;
  dealIdCode?: string;
  dealName?: string;
  onSuccess?: (payload: GuardedTransitionResultPayload) => void;
}

export function LostReasonModal({
  isOpen,
  onClose,
  leadId,
  dealIdCode,
  dealName,
  onSuccess,
}: LostReasonModalProps): React.ReactElement | null {
  const { shouldRender, isClosing, handleAnimationEnd } = useModalAnimation({
    isOpen,
    exitDurationMs: 160,
  });

  const [prevIsOpen, setPrevIsOpen] = useState<boolean>(isOpen);
  const [openSession, setOpenSession] = useState<number>(isOpen ? 1 : 0);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setOpenSession((prev) => prev + 1);
    }
  }

  if (!shouldRender) return null;

  return (
    <LostReasonModalInner
      key={`${openSession}-${leadId}`}
      isOpen={isOpen}
      isClosing={isClosing}
      handleAnimationEnd={handleAnimationEnd}
      onClose={onClose}
      leadId={leadId}
      dealIdCode={dealIdCode}
      dealName={dealName}
      onSuccess={onSuccess}
    />
  );
}

interface LostReasonModalInnerProps extends LostReasonModalProps {
  isClosing: boolean;
  handleAnimationEnd: (e: React.AnimationEvent) => void;
}

function LostReasonModalInner({
  isOpen,
  isClosing,
  handleAnimationEnd,
  onClose,
  leadId,
  dealIdCode,
  dealName,
  onSuccess,
}: LostReasonModalInnerProps): React.ReactElement {
  const [isPending, startTransition] = useTransition();
  const [lostReason, setLostReason] = useState<LostReasonEnum>('Budget Incompatible');
  const [lostNotes, setLostNotes] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const focusTimer = setTimeout(() => {
      selectRef.current?.focus();
    }, 50);
    return () => clearTimeout(focusTimer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (!isPending) onClose();
        return;
      }

      if (e.key === 'Tab' && containerRef.current) {
        const focusableElements = containerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusableElements.length === 0) return;

        const first = focusableElements[0];
        const last = focusableElements[focusableElements.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isPending, onClose]);

  const handleSubmit = useCallback(
    (e: React.FormEvent): void => {
      e.preventDefault();
      setErrorMessage(null);

      if (lostReason === 'Other' && lostNotes.trim().length < 10) {
        setErrorMessage('Explanatory notes (minimum 10 characters) are required when selecting "Other".');
        return;
      }

      startTransition(async () => {
        try {
          const result = await transitionToLostAction({
            leadId,
            lostReason,
            lostNotes: lostNotes.trim() || undefined,
          });

          if (!result.success || !result.data) {
            setErrorMessage(result.error || 'Failed to mark deal as Lost.');
            return;
          }

          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('crm-toast', {
                detail: {
                  type: 'warning',
                  message: `Deal closed as Lost: ${result.data.lostReason || lostReason}.`,
                },
              })
            );
            window.dispatchEvent(
              new CustomEvent('lead-updated', {
                detail: {
                  leadId,
                  field: 'status',
                  status: {
                    id: result.data.newStatusId,
                    name: result.data.newStatusName,
                    bucket: 'lost',
                  },
                },
              })
            );
          }

          onSuccess?.(result.data);
          onClose();
        } catch (err) {
          setErrorMessage(
            err instanceof Error ? err.message : 'An unexpected error occurred.'
          );
        }
      });
    },
    [leadId, lostReason, lostNotes, onSuccess, onClose]
  );

  const requiresNotes = lostReason === 'Other';
  const charCountValid = lostNotes.trim().length >= 10;

  return (
    <div
      className={`${styles.modalOverlay} ${isClosing ? styles.closing : ''}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPending) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="lost-modal-title"
    >
      <div
        ref={containerRef}
        className={`${styles.modalContainer} ${isClosing ? styles.closing : ''}`}
        onAnimationEnd={handleAnimationEnd}
        tabIndex={-1}
      >
        <header className={styles.modalHeader}>
          <div className={styles.headerTitleGroup}>
            <div className={styles.badgeRow}>
              {dealIdCode && <span className={styles.dealIdPill}>{dealIdCode}</span>}
              <span className={`${styles.stageBadge} ${styles.lost}`}>
                <span>Closed Lost</span>
              </span>
            </div>
            <h2 id="lost-modal-title" className={styles.modalTitle}>
              Close Deal as Lost.
            </h2>
            {dealName && (
              <p className={styles.modalSubtitle}>
                Recording loss details for <strong>{dealName}</strong>.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className={styles.closeButton}
            aria-label="Close dialog"
            disabled={isPending}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </header>

        <form className={styles.modalForm} onSubmit={handleSubmit}>
          <div className={styles.modalBody}>
            <div className={`${styles.infoBanner} ${styles.danger}`}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>
                Closing a deal as Lost removes it from active pipeline forecasts and logs the selected
                reason to the activity timeline.
              </span>
            </div>

            <div className={styles.formGroup}>
              <div className={styles.labelRow}>
                <label htmlFor="lost-reason-select" className={styles.fieldLabel}>
                  Lost Reason <span className={styles.required}>*</span>
                </label>
              </div>
              <select
                id="lost-reason-select"
                ref={selectRef}
                value={lostReason}
                onChange={(e) => setLostReason(e.target.value as LostReasonEnum)}
                className={styles.selectInput}
                disabled={isPending}
              >
                {LOST_REASON_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.formGroup}>
              <div className={styles.labelRow}>
                <label htmlFor="lost-notes-textarea" className={styles.fieldLabel}>
                  Notes {requiresNotes ? <span className={styles.required}>* (Min 10 characters)</span> : '(Optional)'}
                </label>
                {requiresNotes && (
                  <span
                    className={`${styles.charCounter} ${
                      charCountValid ? styles.charCounterValid : styles.charCounterError
                    }`}
                  >
                    {lostNotes.trim().length}/10 chars
                  </span>
                )}
              </div>
              <textarea
                id="lost-notes-textarea"
                rows={3}
                value={lostNotes}
                onChange={(e) => setLostNotes(e.target.value)}
                placeholder={
                  requiresNotes
                    ? 'Explain why this deal did not close...'
                    : 'Additional feedback or context for future review...'
                }
                className={`${styles.textareaInput} ${
                  requiresNotes && lostNotes.trim().length > 0 && !charCountValid
                    ? styles.hasError
                    : ''
                }`}
                disabled={isPending}
              />
              <span className={styles.fieldHint}>
                {requiresNotes
                  ? 'Selecting "Other" requires at least 10 characters explaining the reason.'
                  : 'Recorded to the lead timeline and notes.'}
              </span>
            </div>

            {errorMessage && (
              <div className={styles.fieldError} role="alert">
                {errorMessage}
              </div>
            )}
          </div>

          <footer className={styles.modalFooter}>
            <button
              type="button"
              onClick={onClose}
              className={styles.cancelBtn}
              disabled={isPending}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`${styles.submitBtn} ${styles.danger}`}
              disabled={isPending || (requiresNotes && !charCountValid)}
            >
              {isPending && <div className={styles.spinner} aria-hidden="true" />}
              <span>{isPending ? 'Closing Deal...' : 'Confirm Deal Lost'}</span>
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
