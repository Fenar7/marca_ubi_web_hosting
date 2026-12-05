'use client';

/**
 * @file AddClientUserModal.tsx
 * @description Single-form Super-Admin modal for provisioning an external client seat
 *              (`client_primary` or `client_stakeholder`) on a specific Client Hub project
 *              with admin-set password, permission locks for primary seats, and instant
 *              in-modal transition to `<HubInviteCard>` for credential handoff.
 * @module admin/components/client-hub/AddClientUserModal
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useRef, useState, useTransition } from 'react';
import { provisionClientHubSeatAction } from '@/app/actions/client-hub-admin';
import { HubInviteCard } from '@/app/admin/components/client-hub/HubInviteCard';
import { generateStrongHubPassword } from '@/app/admin/components/client-hub/hub-password-utils';
import unifiedStyles from '@/app/admin/components/modals/UnifiedModal.module.scss';
import type { ClientInviteCredentials } from '@/types/client-hub';
import styles from './AddClientUserModal.module.scss';

export interface AddClientUserModalProps {
  isOpen: boolean;
  workId: string;
  projectCode: string;
  onClose: () => void;
  onProvisioned: () => void;
}

export function AddClientUserModal({
  isOpen,
  workId,
  projectCode,
  onClose,
  onProvisioned,
}: AddClientUserModalProps): React.ReactElement | null {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [publicDisplayAlias, setPublicDisplayAlias] = useState('');
  const [aliasTouched, setAliasTouched] = useState(false);
  const [memberRole, setMemberRole] = useState<'client_primary' | 'client_stakeholder'>(
    'client_primary'
  );
  const [password, setPassword] = useState(() => generateStrongHubPassword(14));
  const [showPassword, setShowPassword] = useState(false);
  const [canAccessFinancials, setCanAccessFinancials] = useState(true);
  const [canFileEscalations, setCanFileEscalations] = useState(true);

  const [credentials, setCredentials] = useState<ClientInviteCredentials | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const isPendingRef = useRef(isPending);

  useEffect(() => {
    isPendingRef.current = isPending;
  }, [isPending]);

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setFullName('');
      setEmail('');
      setPublicDisplayAlias('');
      setAliasTouched(false);
      setMemberRole('client_primary');
      setPassword(generateStrongHubPassword(14));
      setShowPassword(false);
      setCanAccessFinancials(true);
      setCanFileEscalations(true);
      setCredentials(null);
      setErrorMsg(null);
    }
  }

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        if (!isPendingRef.current) {
          event.preventDefault();
          onClose();
        }
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey) {
          if (
            document.activeElement === first ||
            !dialogRef.current.contains(document.activeElement)
          ) {
            ePrevent(event);
            last.focus();
          }
        } else if (
          document.activeElement === last ||
          !dialogRef.current.contains(document.activeElement)
        ) {
          ePrevent(event);
          first.focus();
        }
      }
    }

    function ePrevent(ev: KeyboardEvent): void {
      ev.preventDefault();
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  function handleFullNameChange(nextName: string): void {
    setFullName(nextName);
    if (!aliasTouched) {
      setPublicDisplayAlias(nextName);
    }
  }

  function handleRoleChange(nextRole: 'client_primary' | 'client_stakeholder'): void {
    setMemberRole(nextRole);
    if (nextRole === 'client_primary') {
      setCanAccessFinancials(true);
      setCanFileEscalations(true);
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setErrorMsg(null);

    if (password.length < 10) {
      setErrorMsg('Password must be at least 10 characters.');
      return;
    }

    const effectiveFinancials = memberRole === 'client_primary' ? true : canAccessFinancials;
    const effectiveEscalations = memberRole === 'client_primary' ? true : canFileEscalations;

    startTransition(async () => {
      const res = await provisionClientHubSeatAction({
        workId,
        fullName: fullName.trim(),
        email: email.trim(),
        publicDisplayAlias: (publicDisplayAlias.trim() || fullName.trim()).slice(0, 80),
        memberRole,
        password,
        canAccessFinancials: effectiveFinancials,
        canFileEscalations: effectiveEscalations,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to provision client hub seat.');
        return;
      }

      setCredentials(res.data.inviteCredentials);
      onProvisioned();
    });
  }

  return (
    <div
      className={unifiedStyles.modalOverlay}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPending) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={`${unifiedStyles.modalDialog} ${styles.addUserDialog}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-client-user-title"
        tabIndex={-1}
      >
        <div className={unifiedStyles.modalHeader}>
          <div>
            <span className={styles.projectTag}>Project {projectCode}</span>
            <h2 id="add-client-user-title" className={unifiedStyles.modalTitle}>
              {credentials ? 'Client Seat Provisioned' : 'Add Client User'}
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className={unifiedStyles.modalCloseBtn}
            onClick={onClose}
            disabled={isPending}
            aria-label="Close modal"
          >
            &times;
          </button>
        </div>

        {credentials ? (
          <>
            <div className={unifiedStyles.modalBody}>
              <HubInviteCard
                credentials={credentials}
                clientName={fullName.trim() || undefined}
              />
            </div>
            <div className={unifiedStyles.modalFooter}>
              <div className={styles.footerActions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={onClose}
                >
                  Done
                </button>
              </div>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit} className={unifiedStyles.modalForm}>
            <div className={unifiedStyles.modalBody}>
              <div className={styles.formGrid}>
                <div className={styles.fieldGroup}>
                  <label htmlFor="add-client-full-name" className={styles.label}>
                    Full Name
                  </label>
                  <input
                    id="add-client-full-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    className={styles.input}
                    value={fullName}
                    onChange={(e) => handleFullNameChange(e.target.value)}
                    placeholder="e.g. Aarav Mehta"
                    autoComplete="off"
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <label htmlFor="add-client-email" className={styles.label}>
                    Client Email
                  </label>
                  <input
                    id="add-client-email"
                    type="email"
                    required
                    maxLength={254}
                    className={styles.input}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="client@company.com"
                    autoComplete="off"
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <label htmlFor="add-client-alias" className={styles.label}>
                    Public Hub Display Alias
                  </label>
                  <input
                    id="add-client-alias"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    className={styles.input}
                    value={publicDisplayAlias}
                    onChange={(e) => {
                      setAliasTouched(true);
                      setPublicDisplayAlias(e.target.value);
                    }}
                    placeholder="Shown in channel feeds"
                    autoComplete="off"
                  />
                </div>

                <div className={styles.fieldGroup}>
                  <label htmlFor="add-client-role" className={styles.label}>
                    Seat Role
                  </label>
                  <select
                    id="add-client-role"
                    className={styles.select}
                    value={memberRole}
                    onChange={(e) =>
                      handleRoleChange(
                        e.target.value === 'client_stakeholder'
                          ? 'client_stakeholder'
                          : 'client_primary'
                      )
                    }
                  >
                    <option value="client_primary">Client Primary (Executive Lead)</option>
                    <option value="client_stakeholder">Client Stakeholder</option>
                  </select>
                </div>

                <div className={styles.fieldGroup}>
                  <label htmlFor="add-client-password" className={styles.label}>
                    Password (minimum 10 characters)
                  </label>
                  <div className={styles.passwordRow}>
                    <input
                      id="add-client-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={10}
                      maxLength={128}
                      className={`${styles.input} ${styles.passwordInput}`}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? 'Hide' : 'Reveal'}
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => setPassword(generateStrongHubPassword(14))}
                    >
                      Generate
                    </button>
                  </div>
                </div>

                <div className={styles.checkboxList}>
                  <label
                    className={`${styles.checkboxRow} ${
                      memberRole === 'client_primary' ? styles.checkboxRowDisabled : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={memberRole === 'client_primary' ? true : canAccessFinancials}
                      disabled={memberRole === 'client_primary'}
                      onChange={(e) => setCanAccessFinancials(e.target.checked)}
                    />
                    <span>Access #financials executive channel</span>
                  </label>

                  <label
                    className={`${styles.checkboxRow} ${
                      memberRole === 'client_primary' ? styles.checkboxRowDisabled : ''
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={memberRole === 'client_primary' ? true : canFileEscalations}
                      disabled={memberRole === 'client_primary'}
                      onChange={(e) => setCanFileEscalations(e.target.checked)}
                    />
                    <span>File SLA escalations</span>
                  </label>

                  {memberRole === 'client_primary' ? (
                    <p className={styles.hintText}>
                      Primary client seats always retain #financials and SLA escalation access.
                    </p>
                  ) : null}
                </div>

                {errorMsg ? (
                  <div role="alert" className={styles.errorBox}>
                    {errorMsg}
                  </div>
                ) : null}
              </div>
            </div>

            <div className={unifiedStyles.modalFooter}>
              <div className={styles.footerActions}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={onClose}
                  disabled={isPending}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={styles.primaryBtn}
                  disabled={isPending}
                >
                  {isPending ? 'Provisioning...' : 'Provision Client Seat'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
