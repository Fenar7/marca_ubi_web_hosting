'use client';

/**
 * @file ClientHubGuidedWizardModal.tsx
 * @description Super-Admin-only 3-step guided setup wizard for activating a project's
 *              Client Hub, configuring DLP enforcement, provisioning an external client
 *              seat with a generated 14-character password, and copying handoff credentials.
 * @module admin/components/client-hub/ClientHubGuidedWizardModal
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useRef, useState, useTransition } from 'react';
import {
  provisionClientHubSeatAction,
  toggleClientHubAction,
} from '@/app/actions/client-hub-admin';
import { HubInviteCard } from '@/app/admin/components/client-hub/HubInviteCard';
import { generateStrongHubPassword } from '@/app/admin/components/client-hub/hub-password-utils';
import unifiedStyles from '@/app/admin/components/modals/UnifiedModal.module.scss';
import type {
  ClientInviteCredentials,
  HubControlCenterProjectRow,
  HubDlpClientMode,
} from '@/types/client-hub';
import styles from './ClientHubGuidedWizardModal.module.scss';

export interface ClientHubGuidedWizardModalProps {
  isOpen: boolean;
  projects: HubControlCenterProjectRow[];
  initialWorkId?: string | null;
  onClose: () => void;
  onCompleted: (workId: string) => void;
}

export function ClientHubGuidedWizardModal({
  isOpen,
  projects,
  initialWorkId,
  onClose,
  onCompleted,
}: ClientHubGuidedWizardModalProps): React.ReactElement | null {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const resolvedInitialWorkId = initialWorkId || projects[0]?.work_id || '';
  const initialProject =
    projects.find((p) => p.work_id === resolvedInitialWorkId) ?? projects[0] ?? null;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedWorkId, setSelectedWorkId] = useState<string>(resolvedInitialWorkId);
  const [dlpMode, setDlpMode] = useState<HubDlpClientMode>(
    initialProject?.dlp_client_mode ?? 'hard_redact'
  );
  const [canSeeFullTeamNames, setCanSeeFullTeamNames] = useState(
    initialProject?.can_see_full_team_names ?? false
  );

  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [publicDisplayAlias, setPublicDisplayAlias] = useState('');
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

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  const [prevInitialWorkId, setPrevInitialWorkId] = useState(initialWorkId);
  const [prevSelectedWorkId, setPrevSelectedWorkId] = useState(selectedWorkId);

  if (isOpen !== prevIsOpen || initialWorkId !== prevInitialWorkId) {
    setPrevIsOpen(isOpen);
    setPrevInitialWorkId(initialWorkId);
    if (isOpen) {
      const nextWorkId = initialWorkId || projects[0]?.work_id || '';
      const nextProject = projects.find((p) => p.work_id === nextWorkId) ?? projects[0] ?? null;
      setStep(1);
      setSelectedWorkId(nextWorkId);
      setPrevSelectedWorkId(nextWorkId);
      setDlpMode(nextProject?.dlp_client_mode ?? 'hard_redact');
      setCanSeeFullTeamNames(nextProject?.can_see_full_team_names ?? false);
      setEmail('');
      setFullName('');
      setPublicDisplayAlias('');
      setMemberRole('client_primary');
      setPassword(generateStrongHubPassword(14));
      setShowPassword(false);
      setCanAccessFinancials(true);
      setCanFileEscalations(true);
      setCredentials(null);
      setErrorMsg(null);
    }
  } else if (isOpen && selectedWorkId !== prevSelectedWorkId) {
    setPrevSelectedWorkId(selectedWorkId);
    const nextProject = projects.find((p) => p.work_id === selectedWorkId) ?? projects[0] ?? null;
    setDlpMode(nextProject?.dlp_client_mode ?? 'hard_redact');
    setCanSeeFullTeamNames(nextProject?.can_see_full_team_names ?? false);
  }

  useEffect(() => {
    if (!isOpen) return;
    closeBtnRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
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
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const activeProject = projects.find((p) => p.work_id === selectedWorkId) ?? projects[0] ?? null;
  const isPrimaryRole = memberRole === 'client_primary';

  function handleActivateHub(): void {
    if (!activeProject) {
      setErrorMsg('Select a project before continuing.');
      return;
    }
    setErrorMsg(null);
    startTransition(async () => {
      const res = await toggleClientHubAction({
        workId: activeProject.work_id,
        enabled: true,
        dlpClientMode: dlpMode,
        canSeeFullTeamNames,
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to enable Client Hub.');
        return;
      }
      setStep(2);
    });
  }

  function handleProvisionSeat(event: React.FormEvent): void {
    event.preventDefault();
    if (!activeProject) return;
    setErrorMsg(null);

    if (password.length < 10) {
      setErrorMsg('Password must be at least 10 characters.');
      return;
    }

    const effectiveFinancials = isPrimaryRole ? true : canAccessFinancials;
    const effectiveEscalations = isPrimaryRole ? true : canFileEscalations;

    startTransition(async () => {
      const res = await provisionClientHubSeatAction({
        workId: activeProject.work_id,
        email: email.trim(),
        fullName: fullName.trim(),
        publicDisplayAlias: publicDisplayAlias.trim() || fullName.trim(),
        memberRole,
        password,
        canAccessFinancials: effectiveFinancials,
        canFileEscalations: effectiveEscalations,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to provision client seat.');
        return;
      }

      setCredentials(res.data.inviteCredentials);
      setStep(3);
      onCompleted(activeProject.work_id);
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
        ref={dialogRef}
        className={unifiedStyles.modalDialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="wizard-modal-title"
      >
        <header className={unifiedStyles.modalHeader}>
          <div className={unifiedStyles.headerMeta}>
            <span className={unifiedStyles.eyebrow}>Super Admin Provisioning</span>
            <h2 id="wizard-modal-title" className={unifiedStyles.modalTitle}>
              Launch Client Hub Wizard
            </h2>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className={unifiedStyles.closeButton}
            onClick={onClose}
            aria-label="Close Guided Wizard"
          >
            &times;
          </button>
        </header>

        <div className={unifiedStyles.modalBody}>
          <div className={styles.wizardSteps} aria-label="Wizard progress">
            <span
              className={`${styles.stepPill} ${
                step === 1 ? styles.stepPillActive : styles.stepPillDone
              }`}
            >
              1. Enable Hub
            </span>
            <span
              className={`${styles.stepPill} ${
                step === 2 ? styles.stepPillActive : step > 2 ? styles.stepPillDone : ''
              }`}
            >
              2. Client Seat
            </span>
            <span className={`${styles.stepPill} ${step === 3 ? styles.stepPillActive : ''}`}>
              3. Handoff
            </span>
          </div>

          {errorMsg && (
            <div role="alert" className={styles.alertError}>
              {errorMsg}
            </div>
          )}

          {step === 1 && (
            <div className={styles.formGrid}>
              <div className={styles.fieldGroup}>
                <label htmlFor="wizard-project" className={styles.label}>
                  Target Project
                </label>
                <select
                  id="wizard-project"
                  className={styles.select}
                  value={selectedWorkId}
                  onChange={(e) => setSelectedWorkId(e.target.value)}
                >
                  {projects.map((p) => (
                    <option key={p.work_id} value={p.work_id}>
                      {p.project_code} · {p.company || p.client_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="wizard-dlp-mode" className={styles.label}>
                  DLP Contact Protection Mode
                </label>
                <select
                  id="wizard-dlp-mode"
                  className={styles.select}
                  value={dlpMode}
                  onChange={(e) => setDlpMode(e.target.value as HubDlpClientMode)}
                >
                  <option value="hard_redact">Hard Redact (Block &amp; Mask Contact Info)</option>
                  <option value="flag_and_alert">Flag &amp; Alert (Log incident for review)</option>
                </select>
              </div>

              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={canSeeFullTeamNames}
                  onChange={(e) => setCanSeeFullTeamNames(e.target.checked)}
                />
                <span>Allow client to see full internal agency team names</span>
              </label>
            </div>
          )}

          {step === 2 && (
            <form id="wizard-seat-form" className={styles.formGrid} onSubmit={handleProvisionSeat}>
              <div className={styles.fieldGroup}>
                <label htmlFor="wizard-client-email" className={styles.label}>
                  Client Work Email
                </label>
                <input
                  id="wizard-client-email"
                  type="email"
                  required
                  className={styles.input}
                  placeholder="partner@clientcompany.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="wizard-client-name" className={styles.label}>
                  Full Name
                </label>
                <input
                  id="wizard-client-name"
                  type="text"
                  required
                  minLength={2}
                  className={styles.input}
                  placeholder="Aarav Mehta"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="wizard-client-alias" className={styles.label}>
                  Public Display Alias
                </label>
                <input
                  id="wizard-client-alias"
                  type="text"
                  className={styles.input}
                  placeholder="Optional (defaults to Full Name)"
                  value={publicDisplayAlias}
                  onChange={(e) => setPublicDisplayAlias(e.target.value)}
                />
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="wizard-client-role" className={styles.label}>
                  Seat Role
                </label>
                <select
                  id="wizard-client-role"
                  className={styles.select}
                  value={memberRole}
                  onChange={(e) => {
                    const nextRole = e.target.value as 'client_primary' | 'client_stakeholder';
                    setMemberRole(nextRole);
                    if (nextRole === 'client_primary') {
                      setCanAccessFinancials(true);
                      setCanFileEscalations(true);
                    }
                  }}
                >
                  <option value="client_primary">Client Primary (Sign-Off Authority)</option>
                  <option value="client_stakeholder">Client Stakeholder (Observer / Reviewer)</option>
                </select>
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="wizard-client-password" className={styles.label}>
                  Initial Portal Password
                </label>
                <div className={styles.passwordRow}>
                  <input
                    id="wizard-client-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={10}
                    maxLength={128}
                    autoComplete="new-password"
                    className={`${styles.input} ${styles.passwordInput}`}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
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
                    onClick={() => {
                      setPassword(generateStrongHubPassword(14));
                      setShowPassword(true);
                    }}
                  >
                    Regenerate
                  </button>
                </div>
              </div>

              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={isPrimaryRole ? true : canAccessFinancials}
                  disabled={isPending || isPrimaryRole}
                  onChange={(e) => setCanAccessFinancials(e.target.checked)}
                />
                <span>
                  Grant access to confidential #financials channel
                  {isPrimaryRole ? ' (locked for Primary)' : ''}
                </span>
              </label>

              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={isPrimaryRole ? true : canFileEscalations}
                  disabled={isPending || isPrimaryRole}
                  onChange={(e) => setCanFileEscalations(e.target.checked)}
                />
                <span>
                  Allow filing SLA escalations
                  {isPrimaryRole ? ' (locked for Primary)' : ''}
                </span>
              </label>
            </form>
          )}

          {step === 3 && credentials && (
            <div className={styles.formGrid}>
              <p style={{ margin: 0, fontSize: '13.5px', color: '#454542' }}>
                Client Hub is active and the seat is provisioned. Copy and share these credentials
                with your client contact.
              </p>
              <HubInviteCard
                credentials={credentials}
                clientName={fullName.trim() || undefined}
              />
            </div>
          )}
        </div>

        <footer className={unifiedStyles.modalFooter}>
          <div className={styles.footerActions}>
            {step === 1 && (
              <>
                <button type="button" className={styles.secondaryBtn} onClick={onClose}>
                  Cancel
                </button>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={isPending || !activeProject}
                  onClick={handleActivateHub}
                >
                  {isPending ? 'Activating...' : 'Enable Hub & Continue'}
                </button>
              </>
            )}

            {step === 2 && (
              <>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setStep(1)}
                  disabled={isPending}
                >
                  Back
                </button>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => {
                      if (activeProject) onCompleted(activeProject.work_id);
                      onClose();
                    }}
                    disabled={isPending}
                  >
                    Skip Seat for Now
                  </button>
                  <button
                    type="submit"
                    form="wizard-seat-form"
                    className={styles.primaryBtn}
                    disabled={isPending}
                  >
                    {isPending ? 'Provisioning...' : 'Provision Seat'}
                  </button>
                </div>
              </>
            )}

            {step === 3 && (
              <button type="button" className={styles.primaryBtn} onClick={onClose}>
                Done
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
