'use client';

/**
 * @file EditLeadModal.tsx
 * @description Nested centered modal dialog for editing client contact details, company info,
 *              deal valuation, budget tier, and notes from the Client Dossier.
 *              Integrates with Server Action updateLeadDetailsAction.
 * @module app/admin/components/modals/EditLeadModal
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useEffect, useTransition, useRef } from 'react';
import { updateLeadDetailsAction } from '@/app/actions/leads';
import {
  SERVICE_CATEGORIES,
  PREFERRED_CHANNELS,
  LEAD_PRIORITIES,
  BUDGET_TIERS,
} from '@/app/lib/lead-schemas';
import type { LeadDossierData } from '@/app/admin/components/DossierDrawer/ClientDossierDrawer';
import { formatBudgetTierLabel, formatCrmCurrency } from '@/app/admin/lib/currency';
import type { PreferredChannel, ServiceCategory, LeadPriority } from '@/types/crm';
import { useModalAnimation } from './useModalAnimation';
import { CountryPhoneInput } from '@/app/components/ui/CountryPhoneInput';
import styles from './EditLeadModal.module.scss';

export interface EditLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
  lead: LeadDossierData | null;
  canViewFinancials?: boolean;
  onSuccess?: (updated: Partial<LeadDossierData>) => void;
}

function formatCurrencyLive(val: number): string {
  return formatCrmCurrency(val);
}

export function EditLeadModal({
  isOpen,
  onClose,
  lead,
  canViewFinancials = true,
  onSuccess,
}: EditLeadModalProps): React.ReactElement | null {
  const { shouldRender, isClosing, handleAnimationEnd } = useModalAnimation({
    isOpen,
    exitDurationMs: 180,
  });

  if (!shouldRender || !lead) return null;

  return (
    <EditLeadModalInner
      key={lead.id}
      isOpen={isOpen}
      isClosing={isClosing}
      handleAnimationEnd={handleAnimationEnd}
      onClose={onClose}
      lead={lead}
      canViewFinancials={canViewFinancials}
      onSuccess={onSuccess}
    />
  );
}

interface EditLeadModalInnerProps {
  isOpen: boolean;
  isClosing: boolean;
  handleAnimationEnd: (e: React.AnimationEvent) => void;
  onClose: () => void;
  lead: LeadDossierData;
  canViewFinancials: boolean;
  onSuccess?: (updated: Partial<LeadDossierData>) => void;
}

function EditLeadModalInner({
  isOpen,
  isClosing,
  handleAnimationEnd,
  onClose,
  lead,
  canViewFinancials,
  onSuccess,
}: EditLeadModalInnerProps): React.ReactElement {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [isPending, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [name, setName] = useState(lead.name || '');
  const [company, setCompany] = useState(lead.company || '');
  const [companyWebsite, setCompanyWebsite] = useState(lead.company_website || '');
  const [industry, setIndustry] = useState(lead.industry || '');
  const [email, setEmail] = useState(lead.email || '');
  const [phone, setPhone] = useState(lead.phone || '');
  const [preferredChannel, setPreferredChannel] = useState<PreferredChannel>(
    PREFERRED_CHANNELS.includes(lead.preferred_channel as PreferredChannel)
      ? (lead.preferred_channel as PreferredChannel)
      : 'Phone'
  );
  const [serviceCategory, setServiceCategory] = useState<ServiceCategory>(
    SERVICE_CATEGORIES.includes(lead.service_category as ServiceCategory)
      ? (lead.service_category as ServiceCategory)
      : 'Web & Digital'
  );
  const [budgetBracket, setBudgetBracket] = useState<string>(lead.budget_bracket || '₹5L - ₹15L');
  const [expectedValue, setExpectedValue] = useState<number>(Number(lead.expected_value) || 0);
  const [priority, setPriority] = useState<LeadPriority>(
    lead.priority === 'High' || lead.priority === 'Medium' || lead.priority === 'Low'
      ? (lead.priority as LeadPriority)
      : 'Medium'
  );
  const [notes, setNotes] = useState(lead.notes || '');

  // Keyboard accessibility: Escape key dismissal (WCAG 2.1 AA)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPending) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isPending, onClose]);

  // Focus Trapping: Confines keyboard Tab navigation to enabled elements inside dialog
  useEffect(() => {
    if (!isOpen || !dialogRef.current) return;
    const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    if (focusables.length > 0) {
      focusables[0].focus();
    }

    const handleTabKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const elements = dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (elements.length === 0) return;
      const first = elements[0];
      const last = elements[elements.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleTabKey);
    return () => window.removeEventListener('keydown', handleTabKey);
  }, [isOpen]);

  /**
   * Dispatches the atomic lead parameter update through updateLeadDetailsAction.
   * Propagates updated fields optimistically to the parent dossier on success.
   */
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    startTransition(async () => {
      const result = await updateLeadDetailsAction({
        leadId: lead.id,
        name: name.trim(),
        company: company.trim() || null,
        companyWebsite: companyWebsite.trim() || null,
        industry: industry.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        preferredChannel,
        serviceCategory,
        ...(canViewFinancials
          ? {
              budgetBracket: budgetBracket.trim() || null,
              expectedValue,
            }
          : {}),
        priority,
        notes: notes.trim() || null,
      });

      if (!result.success) {
        setErrorMessage(result.error || 'Failed to update lead details.');
        return;
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('crm-toast', {
            detail: {
              type: 'success',
              message: `Lead details updated for ${lead.lead_id}`,
            },
          })
        );
      }

      if (onSuccess) {
        onSuccess({
          name: name.trim(),
          company: company.trim() || null,
          company_website: companyWebsite.trim() || null,
          industry: industry.trim() || null,
          email: email.trim() || null,
          phone: phone.trim() || null,
          preferred_channel: preferredChannel,
          service_category: serviceCategory,
          ...(canViewFinancials
            ? {
                budget_bracket: budgetBracket.trim() || null,
                expected_value: expectedValue,
              }
            : {}),
          priority,
          notes: notes.trim() || null,
        });
      }

      onClose();
    });
  };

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
      aria-labelledby="edit-lead-modal-title"
    >
      <div
        ref={dialogRef}
        className={`${styles.modalDialog} ${isClosing ? styles.closing : ''}`}
        onAnimationEnd={handleAnimationEnd}
      >
        <header className={styles.modalHeader}>
          <div className={styles.headerTitleGroup}>
            <span className={styles.modalEyebrow}>Lead {lead.lead_id}</span>
            <h2 id="edit-lead-modal-title" className={styles.modalTitle}>
              Edit Lead Details
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className={styles.closeButton}
            aria-label="Close dialog"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </header>

        <form onSubmit={handleSubmit} className={styles.modalForm}>
          <div className={styles.modalBody}>
            {errorMessage && (
              <div className={styles.errorBanner} role="alert">
                {errorMessage}
              </div>
            )}

            <div className={styles.sectionHeading}>Contact Details</div>
            <div className={styles.formGrid}>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="edit-name">
                  Contact Name <span className={styles.requiredMark}>*</span>
                </label>
                <input
                  id="edit-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={styles.inputField}
                  placeholder="Contact name"
                  disabled={isPending}
                />
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="edit-email">
                  Email
                </label>
                <input
                  id="edit-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={styles.inputField}
                  placeholder="name@company.com"
                  disabled={isPending}
                />
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="edit-phone">
                  Phone / WhatsApp
                </label>
                <CountryPhoneInput
                  id="edit-phone"
                  value={phone}
                  onChange={setPhone}
                  defaultCountry="IN"
                  variant="admin"
                  disabled={isPending}
                />
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="edit-channel">
                  Preferred Channel
                </label>
                <select
                  id="edit-channel"
                  value={preferredChannel}
                  onChange={(e) => setPreferredChannel(e.target.value as PreferredChannel)}
                  className={styles.selectField}
                  disabled={isPending}
                >
                  {PREFERRED_CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className={styles.sectionHeading}>Company &amp; Market</div>
            <div className={styles.formGrid}>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="edit-company">
                  Company
                </label>
                <input
                  id="edit-company"
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  className={styles.inputField}
                  placeholder="Company name"
                  disabled={isPending}
                />
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="edit-website">
                  Website
                </label>
                <input
                  id="edit-website"
                  type="text"
                  value={companyWebsite}
                  onChange={(e) => setCompanyWebsite(e.target.value)}
                  className={styles.inputField}
                  placeholder="https://company.com"
                  disabled={isPending}
                />
              </div>

              <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
                <label className={styles.fieldLabel} htmlFor="edit-industry">
                  Industry
                </label>
                <input
                  id="edit-industry"
                  type="text"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className={styles.inputField}
                  placeholder="Industry or sector"
                  disabled={isPending}
                />
              </div>
            </div>

            <div className={styles.sectionHeading}>Deal Scope &amp; Terms</div>
            <div className={styles.formGrid}>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="edit-category">
                  Service Category
                </label>
                <select
                  id="edit-category"
                  value={serviceCategory}
                  onChange={(e) => setServiceCategory(e.target.value as ServiceCategory)}
                  className={styles.selectField}
                  disabled={isPending}
                >
                  {SERVICE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel} htmlFor="edit-priority">
                  Priority
                </label>
                <select
                  id="edit-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as LeadPriority)}
                  className={styles.selectField}
                  disabled={isPending}
                >
                  {LEAD_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p} Priority
                    </option>
                  ))}
                </select>
              </div>

              {canViewFinancials && (
                <>
                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel} htmlFor="edit-valuation">
                      Deal Value (INR)
                    </label>
                    <input
                      id="edit-valuation"
                      type="number"
                      min="0"
                      step="10000"
                      value={expectedValue}
                      onChange={(e) => setExpectedValue(Number(e.target.value) || 0)}
                      className={styles.inputField}
                      disabled={isPending}
                    />
                    <span className={styles.valuationPreview}>
                      Formatted: {formatCurrencyLive(expectedValue)}
                    </span>
                  </div>

                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel} htmlFor="edit-budget">
                      Budget Bracket
                    </label>
                    <select
                      id="edit-budget"
                      value={budgetBracket}
                      onChange={(e) => setBudgetBracket(e.target.value)}
                      className={styles.selectField}
                      disabled={isPending}
                    >
                      {BUDGET_TIERS.map((tier) => (
                        <option key={tier} value={tier}>
                          {formatBudgetTierLabel(tier)}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
                <label className={styles.fieldLabel} htmlFor="edit-notes">
                  Notes
                </label>
                <textarea
                  id="edit-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className={styles.textareaField}
                  placeholder="Discovery takeaways, budget flexibility, or timeline requirements..."
                  disabled={isPending}
                />
              </div>
            </div>
          </div>

          <footer className={styles.modalFooter}>
            <button
              type="button"
              onClick={onClose}
              disabled={isPending}
              className={styles.cancelButton}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className={styles.saveButton}
            >
              {isPending && <span className={styles.buttonSpinner} aria-hidden="true" />}
              <span>{isPending ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
