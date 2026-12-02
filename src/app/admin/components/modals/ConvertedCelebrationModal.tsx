'use client';

/**
 * @file ConvertedCelebrationModal.tsx
 * @description Modal component capturing signed contract value, contract date,
 *              and payment terms before converting a deal to Won.
 *              Triggers canvas confetti on conversion and links directly to the
 *              provisioned Client Work record.
 * @module app/admin/components/modals/ConvertedCelebrationModal
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useEffect, useRef, useTransition, useCallback } from 'react';
import Link from 'next/link';
import { transitionToConvertedAction } from '@/app/actions/stageTransitionActions';
import type { GuardedTransitionResultPayload } from '@/app/lib/stage-transition-schemas';
import { useModalAnimation } from './useModalAnimation';
import { formatCrmCurrency } from '@/app/admin/lib/currency';
import styles from './StageModals.module.scss';

export interface ConvertedCelebrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  leadId: string;
  dealIdCode?: string;
  dealName?: string;
  currentExpectedValue?: number;
  onSuccess?: (payload: GuardedTransitionResultPayload) => void;
}

function formatCurrency(amount: number): string {
  return formatCrmCurrency(amount);
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  rotation: number;
  rotationSpeed: number;
}

export function ConvertedCelebrationModal({
  isOpen,
  onClose,
  leadId,
  dealIdCode,
  dealName,
  currentExpectedValue = 500000,
  onSuccess,
}: ConvertedCelebrationModalProps): React.ReactElement | null {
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
    <ConvertedCelebrationModalInner
      key={`${leadId}-${openSession}`}
      isOpen={isOpen}
      isClosing={isClosing}
      handleAnimationEnd={handleAnimationEnd}
      onClose={onClose}
      leadId={leadId}
      dealIdCode={dealIdCode}
      dealName={dealName}
      currentExpectedValue={currentExpectedValue}
      onSuccess={onSuccess}
    />
  );
}

interface ConvertedCelebrationInnerProps extends ConvertedCelebrationModalProps {
  isClosing: boolean;
  handleAnimationEnd: (e: React.AnimationEvent<HTMLDivElement>) => void;
}

function ConvertedCelebrationModalInner({
  isOpen,
  isClosing,
  handleAnimationEnd,
  onClose,
  leadId,
  dealIdCode,
  dealName,
  currentExpectedValue = 500000,
  onSuccess,
}: ConvertedCelebrationInnerProps): React.ReactElement {
  const [isPending, startTransition] = useTransition();
  const [finalRevenue, setFinalRevenue] = useState<number | ''>(
    currentExpectedValue > 0 ? currentExpectedValue : 500000
  );
  const [signedContractDate, setSignedContractDate] = useState<string>(
    () => new Date().toISOString().split('T')[0]
  );
  const [paymentTerms, setPaymentTerms] = useState<string>('50% upfront, 50% upon milestone completion');
  const [notes, setNotes] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isConvertedSuccess, setIsConvertedSuccess] = useState<boolean>(false);
  const [isCelebrationActive, setIsCelebrationActive] = useState<boolean>(false);
  const [spawnedProjectCode, setSpawnedProjectCode] = useState<string | null>(null);
  const [spawnedWorkId, setSpawnedWorkId] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const revenueInputRef = useRef<HTMLInputElement>(null);
  const animationFrameRef = useRef<number | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const focusTimer = setTimeout(() => {
      revenueInputRef.current?.focus();
    }, 50);
    return () => {
      clearTimeout(focusTimer);
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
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

  const triggerConfetti = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;

    const colors = ['#ea002a', '#111111', '#454542', '#d97706', '#065f46'];
    const particles: Particle[] = [];
    const count = 75;

    for (let i = 0; i < count; i++) {
      particles.push({
        x: canvas.width / 2 + (Math.random() * 40 - 20),
        y: canvas.height * 0.45,
        vx: (Math.random() - 0.5) * 8,
        vy: -Math.random() * 8 - 4,
        size: Math.random() * 6 + 4,
        color: colors[Math.floor(Math.random() * colors.length)],
        alpha: 1,
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.2,
      });
    }

    setIsCelebrationActive(true);

    const render = (): void => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let activeCount = 0;

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.22;
        p.rotation += p.rotationSpeed;
        p.alpha -= 0.012;

        if (p.alpha > 0) {
          activeCount++;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
          ctx.restore();
        }
      }

      if (activeCount > 0) {
        animationFrameRef.current = requestAnimationFrame(render);
      } else {
        setIsCelebrationActive(false);
      }
    };

    render();
  }, []);

  useEffect(() => {
    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, []);

  const handleSubmit = useCallback(
    (e: React.FormEvent): void => {
      e.preventDefault();
      setErrorMessage(null);

      const numRevenue = typeof finalRevenue === 'number' ? finalRevenue : parseFloat(finalRevenue);
      if (isNaN(numRevenue) || numRevenue <= 0) {
        setErrorMessage('Final contract value must be greater than zero.');
        return;
      }

      if (!signedContractDate) {
        setErrorMessage('Signed contract date is required.');
        return;
      }

      if (!paymentTerms || paymentTerms.trim().length < 3) {
        setErrorMessage('Payment terms are required (minimum 3 characters).');
        return;
      }

      startTransition(async () => {
        try {
          const result = await transitionToConvertedAction({
            leadId,
            finalRevenue: numRevenue,
            signedContractDate,
            paymentTerms: paymentTerms.trim(),
            notes: notes.trim() || undefined,
          });

          if (!result.success || !result.data) {
            setErrorMessage(result.error || 'Failed to convert deal.');
            return;
          }

          setIsConvertedSuccess(true);
          setSpawnedProjectCode(result.data.projectCode || null);
          setSpawnedWorkId(result.data.workId || null);
          triggerConfetti();

          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('crm-toast', {
                detail: {
                  type: 'success',
                  message: result.data.projectCode
                    ? `Deal Won for ${formatCurrency(numRevenue)}! Project ${result.data.projectCode} created.`
                    : `Deal Won for ${formatCurrency(numRevenue)}!`,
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
                    bucket: 'converted',
                  },
                },
              })
            );
          }

          onSuccess?.(result.data);

          if (closeTimerRef.current) {
            clearTimeout(closeTimerRef.current);
          }
          // Keep celebration overlay briefly so user can jump directly to Client Works if desired
          closeTimerRef.current = setTimeout(() => {
            onClose();
          }, 3200);
        } catch (err) {
          setErrorMessage(
            err instanceof Error ? err.message : 'An unexpected error occurred during conversion.'
          );
        }
      });
    },
    [leadId, finalRevenue, signedContractDate, paymentTerms, notes, triggerConfetti, onSuccess, onClose]
  );

  const numericRev = typeof finalRevenue === 'number' ? finalRevenue : parseFloat(finalRevenue) || 0;

  return (
    <div
      className={`${styles.modalOverlay} ${isClosing ? styles.closing : ''}`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPending && !isCelebrationActive) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="converted-modal-title"
    >
      <div
        ref={containerRef}
        className={`${styles.modalContainer} ${isClosing ? styles.closing : ''}`}
        onAnimationEnd={handleAnimationEnd}
        tabIndex={-1}
      >
        <canvas ref={canvasRef} className={styles.confettiCanvas} />

        <header className={styles.modalHeader}>
          <div className={styles.headerTitleGroup}>
            <div className={styles.badgeRow}>
              {dealIdCode && <span className={styles.dealIdPill}>{dealIdCode}</span>}
              <span className={`${styles.stageBadge} ${styles.converted}`}>
                <span>Deal Won</span>
              </span>
            </div>
            <h2 id="converted-modal-title" className={styles.modalTitle}>
              Convert Deal to Won Client
            </h2>
            {dealName && (
              <p className={styles.modalSubtitle}>
                Finalizing agreement details for <strong>{dealName}</strong>.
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
            <div className={`${styles.infoBanner} ${styles.lockNotice}`}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span>
                <strong>Post-Conversion Lock:</strong> Converting this deal makes commercial terms
                read-only for Sales Executives and Sales Managers. Only Administrators can edit terms
                after conversion.
              </span>
            </div>

            <div className={styles.formGroup}>
              <div className={styles.labelRow}>
                <label htmlFor="final-revenue-input" className={styles.fieldLabel}>
                  Final Contract Value (INR) <span className={styles.required}>*</span>
                </label>
                {numericRev > 0 && (
                  <span className={styles.livePreviewPill}>
                    {formatCurrency(numericRev)}
                  </span>
                )}
              </div>
              <div className={styles.inputWrapper}>
                <span className={styles.inputPrefix}>₹</span>
                <input
                  id="final-revenue-input"
                  ref={revenueInputRef}
                  type="number"
                  min="1"
                  step="1000"
                  value={finalRevenue}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFinalRevenue(val === '' ? '' : Number(val));
                  }}
                  placeholder="500000"
                  className={`${styles.textInput} ${styles.hasPrefix} ${
                    numericRev <= 0 ? styles.hasError : ''
                  }`}
                  disabled={isPending || isConvertedSuccess}
                  required
                />
              </div>
              <span className={styles.fieldHint}>
                Enter the agreed contract amount before tax.
              </span>
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="contract-date-input" className={styles.fieldLabel}>
                Signed Contract Date <span className={styles.required}>*</span>
              </label>
              <input
                id="contract-date-input"
                type="date"
                value={signedContractDate}
                onChange={(e) => setSignedContractDate(e.target.value)}
                className={styles.textInput}
                disabled={isPending || isConvertedSuccess}
                required
              />
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="payment-terms-input" className={styles.fieldLabel}>
                Payment Terms <span className={styles.required}>*</span>
              </label>
              <input
                id="payment-terms-input"
                type="text"
                value={paymentTerms}
                onChange={(e) => setPaymentTerms(e.target.value)}
                placeholder="50% upfront retainer, 50% upon deployment"
                className={styles.textInput}
                disabled={isPending || isConvertedSuccess}
                required
              />
              <span className={styles.fieldHint}>
                Milestone or retainer schedule for billing.
              </span>
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="conversion-notes-textarea" className={styles.fieldLabel}>
                Handover Notes (Optional)
              </label>
              <textarea
                id="conversion-notes-textarea"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contract notes, kickoff milestones, or delivery instructions..."
                className={styles.textareaInput}
                disabled={isPending || isConvertedSuccess}
              />
            </div>

            {isConvertedSuccess && (
              <div className={`${styles.infoBanner} ${styles.lockNotice}`} role="status">
                <span>
                  <strong>Client Work Created{spawnedProjectCode ? ` (${spawnedProjectCode})` : ''}:</strong>{' '}
                  Project board initialized.{' '}
                  <Link
                    href={spawnedWorkId ? `/admin/works/${encodeURIComponent(spawnedWorkId)}` : '/admin/works'}
                    className={styles.celebrationWorksLink}
                  >
                    <span>View Project in Client Works</span>
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                      <line x1="5" y1="12" x2="19" y2="12" />
                      <polyline points="12 5 19 12 12 19" />
                    </svg>
                  </Link>
                </span>
              </div>
            )}

            {errorMessage && (
              <div className={styles.fieldError} role="alert">
                {errorMessage}
              </div>
            )}
          </div>

          <footer className={styles.modalFooter}>
            {isConvertedSuccess ? (
              <button
                type="button"
                onClick={onClose}
                className={`${styles.submitBtn} ${styles.success}`}
              >
                <span>Done</span>
              </button>
            ) : (
              <>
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
                  className={`${styles.submitBtn} ${styles.success}`}
                  disabled={isPending || numericRev <= 0}
                >
                  {isPending && <div className={styles.spinner} aria-hidden="true" />}
                  <span>{isPending ? 'Converting Deal...' : 'Confirm Conversion'}</span>
                </button>
              </>
            )}
          </footer>
        </form>
      </div>
    </div>
  );
}
