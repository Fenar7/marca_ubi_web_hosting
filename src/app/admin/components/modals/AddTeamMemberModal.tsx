'use client';

/**
 * @file AddTeamMemberModal.tsx
 * @description Centered team member provisioning modal (560px).
 *              Enforces client-side validation, generates 16-character temporary passphrases,
 *              guards against accidental dismissal with unsaved-changes confirmation,
 *              traps Tab focus across enabled controls, and submits to Server Action createTeamUser.
 * @module app/admin/components/modals/AddTeamMemberModal
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useEffect, useRef, useTransition, useCallback } from 'react';
import { createDeliveryStaffUser, createTeamUser } from '@/app/actions/team';
import type { AllProfileRole, CrmTabKey, CrmUserRole } from '@/types/crm';
import { generateHighEntropyPassword, isDrawerDirty } from '@/app/lib/team-utils';
import type { ProvisionedCredentialsPayload } from '@/app/admin/(workspace)/team/components/CredentialRevealModal';
import { useModalAnimation } from './useModalAnimation';
import { PERMISSION_ENCLAVES, getInitialAllowedTabs } from '@/app/lib/team-permissions-config';
import { CountryPhoneInput } from '@/app/components/ui/CountryPhoneInput';
import styles from './AddTeamMemberModal.module.scss';

export interface AddTeamMemberModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUserCreated: (credentials: ProvisionedCredentialsPayload) => void;
}

export function AddTeamMemberModal({
  isOpen,
  onClose,
  onUserCreated,
}: AddTeamMemberModalProps): React.ReactElement | null {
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

  if (!shouldRender) {
    return null;
  }

  return (
    <AddTeamMemberModalInner
      key={openSession}
      isOpen={isOpen}
      isClosing={isClosing}
      handleAnimationEnd={handleAnimationEnd}
      onClose={onClose}
      onUserCreated={onUserCreated}
    />
  );
}

interface AddTeamMemberModalInnerProps extends AddTeamMemberModalProps {
  isClosing: boolean;
  handleAnimationEnd: (e: React.AnimationEvent) => void;
}

function AddTeamMemberModalInner({
  isOpen,
  isClosing,
  handleAnimationEnd,
  onClose,
  onUserCreated,
}: AddTeamMemberModalInnerProps): React.ReactElement {
  const [isPending, startTransition] = useTransition();
  const modalRef = useRef<HTMLDivElement>(null);
  const promptKeepBtnRef = useRef<HTMLButtonElement>(null);
  const promptDiscardBtnRef = useRef<HTMLButtonElement>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AllProfileRole>('sales_executive');
  const [jobTitle, setJobTitle] = useState('');
  const [phone, setPhone] = useState('');
  const [tempPassword, setTempPassword] = useState(() => generateHighEntropyPassword());
  const [showPassword, setShowPassword] = useState(false);
  const [allowedTabs, setAllowedTabs] = useState<CrmTabKey[]>(getInitialAllowedTabs('sales_executive'));

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [showDiscardPrompt, setShowDiscardPrompt] = useState(false);

  const isDeliveryRole = role === 'employee' || role === 'freelancer';

  const handleRoleChange = (newRole: AllProfileRole) => {
    setRole(newRole);
    if (newRole === 'employee' || newRole === 'freelancer') {
      setAllowedTabs([]);
    } else if (newRole !== 'client') {
      setAllowedTabs(getInitialAllowedTabs(newRole as CrmUserRole));
    }
  };

  const handleToggleTab = (tabKey: CrmTabKey) => {
    setAllowedTabs((prev) =>
      prev.includes(tabKey) ? prev.filter((k) => k !== tabKey) : [...prev, tabKey]
    );
  };

  const handleSelectAllTabs = () => {
    setAllowedTabs([
      'command_center',
      'leads',
      'deals',
      'works',
      'tasks',
      'users',
      'analytics',
      'ingestion',
      'settings',
    ]);
  };

  const handleResetToRoleDefaults = () => {
    setAllowedTabs(isDeliveryRole ? [] : getInitialAllowedTabs(role as CrmUserRole));
  };

  const defaultTabs = isDeliveryRole ? [] : getInitialAllowedTabs(role as CrmUserRole);
  const areTabsModified =
    allowedTabs.length !== defaultTabs.length ||
    !allowedTabs.every((t) => defaultTabs.includes(t));

  const isDirty = isDrawerDirty(fullName, email, jobTitle, phone, role) || areTabsModified;

  const requestClose = useCallback(() => {
    if (isPending) return;
    if (isDirty) {
      setShowDiscardPrompt(true);
      setTimeout(() => {
        promptKeepBtnRef.current?.focus();
      }, 50);
    } else {
      onClose();
    }
  }, [isPending, isDirty, onClose]);

  const previousFocusRef = React.useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      const timer = setTimeout(() => {
        const firstInput = modalRef.current?.querySelector<HTMLElement>(
          'input:not([disabled]), select:not([disabled]), button:not([disabled])'
        );
        firstInput?.focus();
      }, 40);
      return () => {
        clearTimeout(timer);
        if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
          previousFocusRef.current.focus();
          previousFocusRef.current = null;
        }
      };
    }
    return undefined;
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen) {
        if (showDiscardPrompt) {
          setShowDiscardPrompt(false);
        } else if (!isPending) {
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

        if (modalRef.current) {
          const focusable = modalRef.current.querySelectorAll<HTMLElement>(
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
  }, [isOpen, isPending, showDiscardPrompt, requestClose]);

  const handleRegeneratePassword = () => {
    setTempPassword(generateHighEntropyPassword());
  };

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormErrors({});
    setGeneralError(null);

    const errors: Record<string, string> = {};
    if (!fullName.trim() || fullName.trim().length < 2) {
      errors.fullName = 'Full name must contain at least 2 characters.';
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = 'A valid work email address is required.';
    }
    if (!jobTitle.trim() || jobTitle.trim().length < 2) {
      errors.jobTitle = 'Job title must contain at least 2 characters.';
    }
    if (!tempPassword || tempPassword.length < 8) {
      errors.tempPassword = 'Temporary password is required.';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    startTransition(async () => {
      try {
        const isDelivery = role === 'employee' || role === 'freelancer';
        const cleanEmail = email.trim().toLowerCase();
        const cleanName = fullName.trim();
        const cleanTitle = jobTitle.trim();
        const cleanPhone = phone.trim() || null;

        const result = isDelivery
          ? await createDeliveryStaffUser({
              fullName: cleanName,
              email: cleanEmail,
              role,
              jobTitle: cleanTitle,
              phone: cleanPhone,
              tempPassword,
            })
          : await createTeamUser({
              fullName: cleanName,
              email: cleanEmail,
              role: role as CrmUserRole,
              jobTitle: cleanTitle,
              phone: cleanPhone,
              tempPassword,
              allowedTabs,
            });

        if (!result.success) {
          if (result.validationErrors) {
            setFormErrors(result.validationErrors);
          }
          setGeneralError(result.error || 'Failed to add team member.');
          return;
        }

        // Broadcast custom event with provisioned UUID for optimistic roster updates
        window.dispatchEvent(
          new CustomEvent('team-member-created', {
            detail: {
              id: result.data?.id,
              credentials: {
                fullName: cleanName,
                email: cleanEmail,
                role,
                jobTitle: cleanTitle,
                allowedTabs: isDelivery ? [] : allowedTabs,
              },
              memberSummary: {
                fullName: cleanName,
                email: cleanEmail,
                role,
                jobTitle: cleanTitle,
                allowedTabs: isDelivery ? [] : allowedTabs,
              },
            },
          })
        );

        onUserCreated({
          fullName: cleanName,
          email: cleanEmail,
          role: role as CrmUserRole,
          jobTitle: cleanTitle,
          tempPassword,
          allowedTabs: isDelivery ? [] : allowedTabs,
        });

        onClose();
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'An unexpected error occurred.';
        setGeneralError(msg);
      }
    });
  };

  return (
    <div
      className={`${styles.modalOverlay} ${isClosing ? styles.overlayClosing : ''}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          requestClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-team-modal-title"
    >
      <div
        ref={modalRef}
        className={`${styles.modalDialog} ${isClosing ? styles.dialogClosing : ''}`}
        onAnimationEnd={handleAnimationEnd}
      >
        <header className={styles.modalHeader}>
          <div className={styles.headerMeta}>
            <span className={styles.eyebrow}>Team Access</span>
            <h2 id="add-team-modal-title" className={styles.modalTitle}>
              Provision Commercial Personnel.
            </h2>
          </div>
          <button
            type="button"
            className={styles.closeButton}
            onClick={requestClose}
            aria-label="Close add team member modal"
            disabled={isPending}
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
        </header>

        <form id="add-team-user-form" className={styles.modalForm} onSubmit={handleFormSubmit} noValidate>
          <div className={styles.modalBody}>
            {generalError && (
              <div className={styles.generalErrorAlert} role="alert" aria-live="assertive">
                {generalError}
              </div>
            )}

            <div className={styles.formGroup}>
              <label htmlFor="team-member-name" className={styles.label}>
                Full Name <span className={styles.requiredIndicator}>*</span>
              </label>
              <input
                id="team-member-name"
                name="fullName"
                type="text"
                className={`${styles.input} ${formErrors.fullName ? styles.inputError : ''}`}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full name"
                disabled={isPending}
                required
              />
              {formErrors.fullName && <span className={styles.fieldError}>{formErrors.fullName}</span>}
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="team-member-email" className={styles.label}>
                Work Email <span className={styles.requiredIndicator}>*</span>
              </label>
              <input
                id="team-member-email"
                name="email"
                type="email"
                className={`${styles.input} ${formErrors.email ? styles.inputError : ''}`}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@marcaubi.com"
                disabled={isPending}
                required
              />
              {formErrors.email && <span className={styles.fieldError}>{formErrors.email}</span>}
            </div>

            <div className={styles.formRow}>
              <div className={styles.formGroup}>
                <label htmlFor="team-member-role" className={styles.label}>
                  Role <span className={styles.requiredIndicator}>*</span>
                </label>
                <select
                  id="team-member-role"
                  name="role"
                  className={styles.select}
                  value={role}
                  onChange={(e) => handleRoleChange(e.target.value as AllProfileRole)}
                  disabled={isPending}
                >
                  <optgroup label="Commercial CRM Staff">
                    <option value="sales_executive">Sales Executive</option>
                    <option value="sales_manager">Sales Manager</option>
                    <option value="admin">Administrator</option>
                    <option value="viewer">Viewer (Read Only)</option>
                  </optgroup>
                  <optgroup label="Delivery Personnel (My Desk Only)">
                    <option value="employee">Delivery Employee</option>
                    <option value="freelancer">Delivery Freelancer</option>
                  </optgroup>
                </select>
              </div>

              <div className={styles.formGroup}>
                <label htmlFor="team-member-title" className={styles.label}>
                  Job Title <span className={styles.requiredIndicator}>*</span>
                </label>
                <input
                  id="team-member-title"
                  name="jobTitle"
                  type="text"
                  className={`${styles.input} ${formErrors.jobTitle ? styles.inputError : ''}`}
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="Role or job title"
                  disabled={isPending}
                  required
                />
                {formErrors.jobTitle && <span className={styles.fieldError}>{formErrors.jobTitle}</span>}
              </div>
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="team-member-phone" className={styles.label}>
                Phone Number (Optional)
              </label>
              <CountryPhoneInput
                id="team-member-phone"
                value={phone}
                onChange={setPhone}
                defaultCountry="IN"
                variant="admin"
                disabled={isPending}
              />
            </div>

            <div className={styles.permissionsSection}>
              <div className={styles.permissionsHeader}>
                <div className={styles.permissionsTitleGroup}>
                  <span className={styles.permissionsTitle}>Workspace Tab Permissions</span>
                  <span className={styles.permissionsSubtitle}>
                    {isDeliveryRole
                      ? 'Delivery Personnel are isolated to /admin/my-desk with zero commercial CRM tab access.'
                      : `Choose which workspace tabs this member can open (${allowedTabs.length}/9 active)`}
                  </span>
                </div>
                {!isDeliveryRole && (
                  <div className={styles.permissionsQuickActions}>
                    <button
                      type="button"
                      className={styles.quickActionBtn}
                      onClick={handleSelectAllTabs}
                      disabled={isPending}
                      title="Grant access to all 9 tabs"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      className={styles.quickActionBtn}
                      onClick={handleResetToRoleDefaults}
                      disabled={isPending}
                      title="Reset to role defaults"
                    >
                      Reset Defaults
                    </button>
                  </div>
                )}
              </div>

              {!isDeliveryRole && (
                <div className={styles.enclavesContainer}>
                {PERMISSION_ENCLAVES.map((enclave) => (
                  <div key={enclave.enclaveTitle} className={styles.enclaveCard}>
                    <div className={styles.enclaveHeader}>
                      <span className={styles.enclaveName}>{enclave.enclaveTitle}</span>
                      <span className={styles.enclaveBadge}>
                        {enclave.tabs.filter((t) => allowedTabs.includes(t.key)).length}/{enclave.tabs.length} enabled
                      </span>
                    </div>

                    <div className={styles.tabsGrid}>
                      {enclave.tabs.map((tab) => {
                        const isChecked = allowedTabs.includes(tab.key);
                        return (
                          <div
                            key={tab.key}
                            className={`${styles.tabCard} ${isChecked ? styles.tabCardActive : ''}`}
                            onClick={() => !isPending && handleToggleTab(tab.key)}
                            onKeyDown={(e) => {
                              if (e.key === ' ' || e.key === 'Enter') {
                                e.preventDefault();
                                if (!isPending) handleToggleTab(tab.key);
                              }
                            }}
                            role="checkbox"
                            aria-checked={isChecked}
                            tabIndex={0}
                            aria-label={`${tab.label} (${tab.route})`}
                          >
                            <div className={styles.customCheckbox} aria-hidden="true">
                              {isChecked && (
                                <svg
                                  className={styles.checkIcon}
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="3"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              )}
                            </div>
                            <div className={styles.tabMeta}>
                              <div className={styles.tabLabel}>
                                <span>{tab.label}</span>
                                <span className={styles.tabRoute}>{tab.route}</span>
                              </div>
                              <span className={styles.tabHint}>{tab.hint}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
                </div>
              )}
            </div>

            <div className={styles.passwordGroup}>
              <label htmlFor="team-member-temp-pwd" className={styles.label}>
                Temporary Passphrase <span className={styles.requiredIndicator}>*</span>
              </label>
              <div className={styles.passwordInputWrapper}>
                <input
                  id="team-member-temp-pwd"
                  name="tempPassword"
                  type={showPassword ? 'text' : 'password'}
                  className={styles.passwordInput}
                  value={tempPassword}
                  readOnly
                  aria-label="Generated temporary passphrase"
                />
                <button
                  type="button"
                  className={styles.passwordActionBtn}
                  onClick={() => setShowPassword((prev) => !prev)}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? 'Hide' : 'Reveal'}
                </button>
                <button
                  type="button"
                  className={styles.passwordActionBtn}
                  onClick={handleRegeneratePassword}
                  title="Generate new 16-character password"
                >
                  Regenerate
                </button>
              </div>
              <p className={styles.passwordHint}>
                16-character secret shown once after creation so you can share it directly.
              </p>
              {formErrors.tempPassword && (
                <span className={styles.fieldError}>{formErrors.tempPassword}</span>
              )}
            </div>
          </div>

          <footer className={styles.modalFooter}>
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
              {isPending && <span className={styles.buttonSpinner} aria-hidden="true" />}
              <span>{isPending ? 'Creating Account...' : 'Add Team Member'}</span>
            </button>
          </footer>
        </form>
      </div>

      {showDiscardPrompt && (
        <div
          className={styles.promptOverlay}
          onClick={() => setShowDiscardPrompt(false)}
        >
          <div
            className={styles.promptModal}
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="discard-title"
            aria-describedby="discard-message"
          >
            <h3 id="discard-title" className={styles.promptTitle}>
              Discard unsaved changes?
            </h3>
            <p id="discard-message" className={styles.promptMessage}>
              You have entered team member details that have not been saved. Closing now will discard them.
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
                Discard &amp; Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
