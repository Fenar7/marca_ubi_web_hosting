'use client';

/**
 * @file NewLeadModal.tsx
 * @description Centered prospective lead creation modal component (680px).
 *              Replaces lateral slide-out drawers with a focused Linear-style command dialog.
 *              Enforces instant Zod validation, contact coordinate requirements, live currency
 *              valuation formatting, smooth enter/exit animations, and accidental dismissal protection.
 *              Integrates with Server Action createManualLead.
 * @module app/admin/components/modals/NewLeadModal
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useEffect, useTransition, useCallback, useRef } from 'react';
import { createManualLead, getActiveLeadSourcesAction, getActiveTeamAssignees } from '@/app/actions/leads';
import type { LeadSourceOption } from '@/app/lib/lead-schemas';
import {
  createManualLeadSchema,
  SERVICE_CATEGORIES,
  PREFERRED_CHANNELS,
  LEAD_PRIORITIES,
  BUDGET_TIERS,
  type AssigneeOption,
} from '@/app/lib/lead-schemas';
import { formatDealValuation } from '@/app/lib/team-utils';
import type { CurrentUserSession } from '@/app/admin/components/layout/UserProfileDropdown';
import { dashboardFeature } from '@/app/admin/lib/dashboardContracts';
import type { PreferredChannel, ServiceCategory, LeadPriority } from '@/types/crm';
import { useModalAnimation } from './useModalAnimation';
import { formatBudgetTierLabel } from '@/app/admin/lib/currency';
import { CountryPhoneInput } from '@/app/components/ui/CountryPhoneInput';
import styles from './NewLeadModal.module.scss';

export interface NewLeadInitialDefaults {
  company?: string;
  name?: string;
  notes?: string;
}

export interface NewLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: CurrentUserSession;
  initialDefaults?: NewLeadInitialDefaults;
}

export function NewLeadModal({
  isOpen,
  onClose,
  currentUser,
  initialDefaults,
}: NewLeadModalProps): React.ReactElement | null {
  const { shouldRender, isClosing, handleAnimationEnd } = useModalAnimation({
    isOpen,
    exitDurationMs: 180,
  });

  // Monotonic session counter incremented only on false -> true open transitions so closing preserves key during exit animation
  const [prevIsOpen, setPrevIsOpen] = useState<boolean>(isOpen);
  const [openSession, setOpenSession] = useState<number>(isOpen ? 1 : 0);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setOpenSession((prev) => prev + 1);
    }
  }

  if (!shouldRender) {
    return null;
  }

  return (
    <NewLeadModalInner
      key={openSession}
      isOpen={isOpen}
      isClosing={isClosing}
      handleAnimationEnd={handleAnimationEnd}
      onClose={onClose}
      currentUser={currentUser}
      initialDefaults={initialDefaults}
    />
  );
}

interface NewLeadModalInnerProps extends NewLeadModalProps {
  isClosing: boolean;
  handleAnimationEnd: (e: React.AnimationEvent<HTMLDivElement>) => void;
}

function NewLeadModalInner({
  isOpen,
  isClosing,
  handleAnimationEnd,
  onClose,
  currentUser,
  initialDefaults,
}: NewLeadModalInnerProps): React.ReactElement {
  const [isPending, startTransition] = useTransition();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const modalDialogRef = useRef<HTMLDivElement>(null);
  const promptKeepBtnRef = useRef<HTMLButtonElement>(null);
  const promptDiscardBtnRef = useRef<HTMLButtonElement>(null);
  const promptFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Form Field State (pre-populated when launched via upsell/account deep link)
  const [name, setName] = useState(initialDefaults?.name ?? '');
  const [company, setCompany] = useState(initialDefaults?.company ?? '');
  const [companyWebsite, setCompanyWebsite] = useState('');
  const [industry, setIndustry] = useState('');
  const [leadSourceId, setLeadSourceId] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [preferredChannel, setPreferredChannel] = useState<PreferredChannel>('Phone');
  const [serviceCategory, setServiceCategory] = useState<ServiceCategory>('Web & Digital');
  const [budgetBracket, setBudgetBracket] = useState<string>('₹5L - ₹15L');
  const [expectedValue, setExpectedValue] = useState<number | ''>(500000);
  const [priority, setPriority] = useState<LeadPriority>('Medium');
  const [assignedTo, setAssignedTo] = useState<string>(currentUser.id);
  const [notes, setNotes] = useState(initialDefaults?.notes ?? '');

  // Assignee & source options loaded from database
  const [assigneeOptions, setAssigneeOptions] = useState<AssigneeOption[]>([]);
  const [sourceOptions, setSourceOptions] = useState<LeadSourceOption[]>([]);

  // Validation & Error State
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);

  // Unsaved changes modal state
  const [showDiscardPrompt, setShowDiscardPrompt] = useState(false);

  // Fetch active team assignees & lead sources concurrently when opening modal
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const currentUserFallback: AssigneeOption = {
      id: currentUser.id,
      fullName: currentUser.name || 'Current User',
      role: currentUser.role,
      email: currentUser.email || '',
    };

    Promise.all([getActiveTeamAssignees(), getActiveLeadSourcesAction()])
      .then(([options, sources]) => {
        if (!active) return;
        setAssigneeOptions(options.length > 0 ? options : [currentUserFallback]);
        setSourceOptions(sources);
      })
      .catch((err) => {
        if (!active) return;
        console.error('[ASSIGN_FETCH_ERROR] Failed to load form options:', err);
        setAssigneeOptions([currentUserFallback]);
      });

    const timer = setTimeout(() => {
      nameInputRef.current?.focus();
    }, 100);

    return () => {
      active = false;
      clearTimeout(timer);
      if (promptFocusTimerRef.current) {
        clearTimeout(promptFocusTimerRef.current);
      }
    };
  }, [isOpen, currentUser.id, currentUser.name, currentUser.role, currentUser.email]);

  // Check if form contains modified data
  const isDirty = Boolean(
    name.trim().length > 0 ||
    company.trim().length > 0 ||
    companyWebsite.trim().length > 0 ||
    industry.trim().length > 0 ||
    leadSourceId.trim().length > 0 ||
    email.trim().length > 0 ||
    phone.trim().length > 0 ||
    notes.trim().length > 0 ||
    (typeof expectedValue === 'number' && expectedValue !== 500000) ||
    preferredChannel !== 'Phone' ||
    serviceCategory !== 'Web & Digital' ||
    budgetBracket !== '₹5L - ₹15L' ||
    priority !== 'Medium' ||
    (currentUser.role !== 'sales_executive' && assignedTo !== currentUser.id)
  );

  const requestClose = useCallback(() => {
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
  }, [isDirty, onClose]);

  // Keyboard accessibility: Escape key dismissal and Tab focus trapping loop (WCAG 2.1 AA)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen) {
        if (showDiscardPrompt) {
          setShowDiscardPrompt(false);
        } else {
          requestClose();
        }
        return;
      }

      if (event.key === 'Tab' && isOpen) {
        if (showDiscardPrompt) {
          event.preventDefault();
          if (document.activeElement === promptKeepBtnRef.current) {
            promptDiscardBtnRef.current?.focus();
          } else {
            promptKeepBtnRef.current?.focus();
          }
          return;
        }

        if (modalDialogRef.current) {
          const focusable = modalDialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          );
          if (focusable.length === 0) return;
          const first = focusable[0];
          const last = focusable[focusable.length - 1];

          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, showDiscardPrompt, requestClose]);

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormErrors({});
    setGeneralError(null);

    const rawPayload = {
      name,
      company: company || undefined,
      companyWebsite: companyWebsite || undefined,
      industry: industry || undefined,
      leadSourceId: leadSourceId || undefined,
      email: email || undefined,
      phone: phone || undefined,
      preferredChannel,
      serviceCategory,
      budgetBracket: budgetBracket || undefined,
      expectedValue: expectedValue === '' ? 0 : Number(expectedValue),
      priority,
      assignedTo: currentUser.role === 'sales_executive' ? currentUser.id : (assignedTo || currentUser.id),
      notes: notes || undefined,
    };

    const parsed = createManualLeadSchema.safeParse(rawPayload);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      parsed.error.issues.forEach((issue) => {
        const fieldKey = issue.path[0]?.toString() || 'general';
        if (!fieldErrors[fieldKey]) {
          fieldErrors[fieldKey] = issue.message;
        }
      });
      setFormErrors(fieldErrors);
      return;
    }

    startTransition(async () => {
      try {
        const result = await createManualLead(parsed.data);
        if (!result.success) {
          setGeneralError(result.error || 'Failed to initialize prospective lead record.');
          return;
        }

        // Signal success to the workspace shell and close modal
        window.dispatchEvent(
          new CustomEvent('lead-created', {
            detail: { leadId: result.leadId, id: result.id },
          })
        );
        window.dispatchEvent(
          new CustomEvent('crm-toast', {
            detail: {
              type: 'success',
              title: 'Lead Created',
              description: `Prospective lead "${name}" has been recorded.`,
            },
          })
        );
        onClose();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'An unexpected network error occurred while initializing lead.';
        setGeneralError(msg);
      }
    });
  };

  const isExecutive = currentUser.role === 'sales_executive';
  const canViewFinancials = dashboardFeature(
    currentUser.role,
    currentUser.feature_permissions,
    'can_view_financials'
  );

  return (
    <div
      className={`${styles.modalOverlay} ${isClosing ? styles.overlayClosing : ''}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-lead-modal-title"
    >
      <div
        ref={modalDialogRef}
        className={`${styles.modalDialog} ${isClosing ? styles.dialogClosing : ''}`}
        onAnimationEnd={handleAnimationEnd}
      >
        {/* Modal Header */}
        <div className={styles.modalHeader}>
          <div className={styles.headerMeta}>
            <span className={styles.eyebrow}>Commercial Intake</span>
            <h2 id="new-lead-modal-title" className={styles.modalTitle}>
              New Prospective Commercial Lead
            </h2>
          </div>
          <button
            type="button"
            className={styles.closeButton}
            onClick={requestClose}
            aria-label="Close modal"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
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
            <kbd className={styles.escBadge}>Esc</kbd>
          </button>
        </div>

        {/* Form Scroll Area */}
        <form className={styles.modalBody} onSubmit={handleFormSubmit} noValidate>
          {generalError && (
            <div className={styles.generalErrorAlert} role="alert">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>{generalError}</span>
            </div>
          )}

          {/* Section 1: Contact Coordinates */}
          <div className={styles.formSectionHeader}>Primary Decision Maker</div>

          <div className={styles.formGroup}>
            <label className={styles.label} htmlFor="modal-lead-name">
              <span>
                Client Contact Name
                <span className={styles.requiredStar}>*</span>
              </span>
            </label>
            <input
              ref={nameInputRef}
              id="modal-lead-name"
              type="text"
              className={`${styles.input} ${formErrors.name ? styles.inputError : ''}`}
              placeholder="e.g. Tariq Al-Mansoor"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              disabled={isPending}
            />
            {formErrors.name && (
              <p className={styles.fieldError}>{formErrors.name}</p>
            )}
          </div>

          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.label} htmlFor="modal-lead-company">
                Company / Entity
              </label>
              <input
                id="modal-lead-company"
                type="text"
                className={`${styles.input} ${formErrors.company ? styles.inputError : ''}`}
                placeholder="e.g. Apex Holdings LLC"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                disabled={isPending}
              />
              {formErrors.company && (
                <p className={styles.fieldError}>{formErrors.company}</p>
              )}
            </div>

            <div className={styles.formGroup}>
              <label className={styles.label} htmlFor="modal-lead-industry">
                Industry / Sector
              </label>
              <input
                id="modal-lead-industry"
                type="text"
                className={styles.input}
                placeholder="e.g. FinTech, Real Estate, Luxury Retail"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                disabled={isPending}
              />
            </div>

            <div className={styles.formGroup}>
              <label className={styles.label} htmlFor="modal-lead-website">
                Entity Website
              </label>
              <input
                id="modal-lead-website"
                type="text"
                className={`${styles.input} ${formErrors.companyWebsite ? styles.inputError : ''}`}
                placeholder="https://apexholdings.ae"
                value={companyWebsite}
                onChange={(e) => setCompanyWebsite(e.target.value)}
                disabled={isPending}
              />
              {formErrors.companyWebsite && (
                <p className={styles.fieldError}>{formErrors.companyWebsite}</p>
              )}
            </div>
          </div>

          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.label} htmlFor="modal-lead-email">
                Email Coordinate
              </label>
              <input
                id="modal-lead-email"
                type="email"
                className={`${styles.input} ${formErrors.email ? styles.inputError : ''}`}
                placeholder="tariq@apexholdings.ae"
                value={email}
                onChange={(e) => {
                  const nextEmail = e.target.value;
                  setEmail(nextEmail);
                  setFormErrors((prev) => {
                    if (!prev.email && !prev.phone) return prev;
                    const next = { ...prev };
                    delete next.email;
                    if (nextEmail.trim().length > 0) {
                      delete next.phone;
                    }
                    return next;
                  });
                }}
                disabled={isPending}
              />
              {formErrors.email && (
                <p className={styles.fieldError}>{formErrors.email}</p>
              )}
            </div>

            <div className={styles.formGroup}>
              <label className={styles.label} htmlFor="modal-lead-phone">
                Telephone / WhatsApp
              </label>
              <CountryPhoneInput
                id="modal-lead-phone"
                value={phone}
                onChange={(nextPhone) => {
                  setPhone(nextPhone);
                  setFormErrors((prev) => {
                    if (!prev.phone) return prev;
                    const next = { ...prev };
                    delete next.phone;
                    return next;
                  });
                }}
                defaultCountry="AE"
                variant="admin"
                hasError={Boolean(formErrors.phone)}
                ariaDescribedBy={formErrors.phone ? 'modal-lead-phone-error' : undefined}
                disabled={isPending}
              />
              {formErrors.phone && (
                <p id="modal-lead-phone-error" className={styles.fieldError}>
                  {formErrors.phone}
                </p>
              )}
            </div>
          </div>
          <p className={styles.fieldHint}>
            * Either an email address or telephone number is mandatory to establish reachability.
          </p>

          {/* Section 2: Engagement Scope & Valuation */}
          <div className={styles.formSectionHeader}>Commercial Scope & Valuation</div>

          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.label} htmlFor="modal-lead-service">
                Service Category
              </label>
              <select
                id="modal-lead-service"
                className={styles.select}
                value={serviceCategory}
                onChange={(e) => setServiceCategory(e.target.value as ServiceCategory)}
                disabled={isPending}
              >
                {SERVICE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.formGroup}>
              <label className={styles.label} htmlFor="modal-lead-channel">
                Preferred Channel
              </label>
              <select
                id="modal-lead-channel"
                className={styles.select}
                value={preferredChannel}
                onChange={(e) => setPreferredChannel(e.target.value as PreferredChannel)}
                disabled={isPending}
              >
                {PREFERRED_CHANNELS.map((chan) => (
                  <option key={chan} value={chan}>
                    {chan}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {canViewFinancials && (
            <div className={styles.formRow}>
              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="modal-lead-budget">
                  Budget Bracket
                </label>
                <select
                  id="modal-lead-budget"
                  className={styles.select}
                  value={budgetBracket}
                  onChange={(e) => setBudgetBracket(e.target.value)}
                  disabled={isPending}
                >
                  {BUDGET_TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {formatBudgetTierLabel(tier)}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.formGroup}>
                <label className={styles.label} htmlFor="modal-lead-expected-value">
                  <span>Valuation (₹ INR)</span>
                </label>
                <div className={styles.inputWithBadge}>
                  <input
                    id="modal-lead-expected-value"
                    type="number"
                    min="0"
                    step="50000"
                    className={`${styles.input} ${formErrors.expectedValue ? styles.inputError : ''}`}
                    value={expectedValue}
                    onChange={(e) =>
                      setExpectedValue(e.target.value === '' ? '' : Number(e.target.value))
                    }
                    disabled={isPending}
                  />
                  <span className={styles.valuationBadge}>
                    {formatDealValuation(Number(expectedValue) || 0)}
                  </span>
                </div>
                {formErrors.expectedValue && (
                  <p className={styles.fieldError}>{formErrors.expectedValue}</p>
                )}
              </div>
            </div>
          )}

          <div className={styles.formRow}>
            <div className={styles.formGroup}>
              <label className={styles.label} htmlFor="modal-lead-priority">
                Pipeline Priority
              </label>
              <select
                id="modal-lead-priority"
                className={styles.select}
                value={priority}
                onChange={(e) => setPriority(e.target.value as LeadPriority)}
                disabled={isPending}
              >
                {LEAD_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p} Priority
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.formGroup}>
              <label className={styles.label} htmlFor="modal-lead-assignee">
                <span>Assigned Representative</span>
              </label>
              {isExecutive ? (
                <input
                  id="modal-lead-assignee"
                  type="text"
                  className={styles.input}
                  value={`${currentUser.name} (Self)`}
                  disabled
                  title="Sales Executives are auto-assigned to self per governance rules"
                />
              ) : (
                <select
                  id="modal-lead-assignee"
                  className={styles.select}
                  value={assignedTo}
                  onChange={(e) => setAssignedTo(e.target.value)}
                  disabled={isPending}
                >
                  {assigneeOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.fullName} ({opt.role.replace('_', ' ')})
                    </option>
                  ))}
                  {assigneeOptions.length === 0 && (
                    <option value={currentUser.id}>{currentUser.name} (Self)</option>
                  )}
                </select>
              )}
            </div>
          </div>

          <div className={styles.formGroup}>
            <label className={styles.label} htmlFor="modal-lead-source">
              Acquisition Source
            </label>
            <select
              id="modal-lead-source"
              className={styles.select}
              value={leadSourceId}
              onChange={(e) => setLeadSourceId(e.target.value)}
              disabled={isPending}
            >
              <option value="">Default Source (Auto-Attributed)</option>
              {sourceOptions.map((src) => (
                <option key={src.id} value={src.id}>
                  {src.name}
                </option>
              ))}
            </select>
          </div>

          {/* Section 3: Notes & Engagement Brief */}
          <div className={styles.formGroup}>
            <label className={styles.label} htmlFor="modal-lead-notes">
              Commercial Notes & Context
            </label>
            <textarea
              id="modal-lead-notes"
              className={`${styles.textarea} ${formErrors.notes ? styles.inputError : ''}`}
              placeholder="Key discovery notes, initial scope requests, or referral context..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={isPending}
            />
            {formErrors.notes && (
              <p className={styles.fieldError}>{formErrors.notes}</p>
            )}
          </div>

          {/* Modal Footer */}
          <div className={styles.modalFooter}>
            <button
              type="button"
              className={styles.cancelButton}
              onClick={requestClose}
              disabled={isPending}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={styles.submitButton}
              disabled={isPending}
            >
              {isPending ? (
                <>
                  <span className={styles.buttonSpinner} aria-hidden="true" />
                  <span>Registering...</span>
                </>
              ) : (
                <span>Register Prospect</span>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Accidental Dismissal Confirmation Dialog */}
      {showDiscardPrompt && (
        <div
          className={styles.promptOverlay}
          onClick={() => setShowDiscardPrompt(false)}
        >
          <div
            className={styles.promptModal}
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-labelledby="discard-title"
            aria-describedby="discard-message"
          >
            <h3 id="discard-title" className={styles.promptTitle}>
              Discard Entered Information?
            </h3>
            <p id="discard-message" className={styles.promptMessage}>
              You have unsaved prospective client details. Exiting will permanently discard all entered fields.
            </p>
            <div className={styles.promptActions}>
              <button
                ref={promptKeepBtnRef}
                type="button"
                className={styles.promptKeepBtn}
                onClick={() => setShowDiscardPrompt(false)}
              >
                Keep Editing
              </button>
              <button
                ref={promptDiscardBtnRef}
                type="button"
                className={styles.promptDiscardBtn}
                onClick={() => {
                  setShowDiscardPrompt(false);
                  onClose();
                }}
              >
                Discard & Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
