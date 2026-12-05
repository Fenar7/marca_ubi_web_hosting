'use client';

/**
 * @file HubProvisioningDrawer.tsx
 * @description Focus-trapped 480px slide-over drawer for Super Admins to govern Client Hub
 *              activation (`hub_enabled`), DLP enforcement (`dlp_client_mode`), team-name
 *              visibility (`can_see_full_team_names`), client seat provisioning with
 *              admin-set passwords, inline permission governance, password rotation,
 *              seat revocation, and seat reactivation.
 * @module admin/works/components/HubProvisioningDrawer
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  issueHubPasswordResetAction,
  provisionClientHubSeatAction,
  reactivateHubMemberAction,
  revokeHubMemberAction,
  toggleClientHubAction,
  updateClientSeatPermissionsAction,
} from '@/app/actions/client-hub-admin';
import { HubInviteCard } from '@/app/admin/components/client-hub/HubInviteCard';
import { generateStrongHubPassword } from '@/app/admin/components/client-hub/hub-password-utils';
import type {
  ClientInviteCredentials,
  HubDlpClientMode,
  WorkMemberItem,
} from '@/types/client-hub';
import styles from './HubProvisioningDrawer.module.scss';

export interface HubProvisioningDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  workId: string;
  projectCode: string;
  initialHubEnabled: boolean;
  initialDlpMode: HubDlpClientMode;
  initialCanSeeFullTeamNames?: boolean;
  clientMembers: WorkMemberItem[];
  onHubStateChanged: (
    nextEnabled: boolean,
    nextDlpMode: HubDlpClientMode,
    nextCanSeeFullTeamNames?: boolean
  ) => void;
  onMembersChanged: () => void;
}

interface SeatPermissionDraft {
  memberRole: 'client_primary' | 'client_stakeholder';
  canAccessFinancials: boolean;
  canFileEscalations: boolean;
}

function buildSeatDrafts(
  clientMembers: WorkMemberItem[]
): Record<string, SeatPermissionDraft> {
  const drafts: Record<string, SeatPermissionDraft> = {};
  for (const member of clientMembers) {
    const role: 'client_primary' | 'client_stakeholder' =
      member.member_role === 'client_primary' ? 'client_primary' : 'client_stakeholder';
    drafts[member.id] = {
      memberRole: role,
      canAccessFinancials: role === 'client_primary' ? true : member.can_access_financials,
      canFileEscalations: role === 'client_primary' ? true : member.can_file_escalations,
    };
  }
  return drafts;
}

function formatRevokedTimestamp(isoString: string | null): string {
  if (!isoString) {
    return 'Revoked';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return 'Revoked';
  }
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function HubProvisioningDrawer({
  isOpen,
  onClose,
  workId,
  projectCode,
  initialHubEnabled,
  initialDlpMode,
  initialCanSeeFullTeamNames = false,
  clientMembers,
  onHubStateChanged,
  onMembersChanged,
}: HubProvisioningDrawerProps): React.ReactElement | null {
  const router = useRouter();
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const [hubEnabled, setHubEnabled] = useState<boolean>(initialHubEnabled);
  const [dlpMode, setDlpMode] = useState<HubDlpClientMode>(initialDlpMode);
  const [canSeeFullTeamNames, setCanSeeFullTeamNames] = useState<boolean>(
    initialCanSeeFullTeamNames
  );
  const [prevInitialPolicy, setPrevInitialPolicy] = useState({
    initialHubEnabled,
    initialDlpMode,
    initialCanSeeFullTeamNames,
  });
  if (
    prevInitialPolicy.initialHubEnabled !== initialHubEnabled ||
    prevInitialPolicy.initialDlpMode !== initialDlpMode ||
    prevInitialPolicy.initialCanSeeFullTeamNames !== initialCanSeeFullTeamNames
  ) {
    setPrevInitialPolicy({
      initialHubEnabled,
      initialDlpMode,
      initialCanSeeFullTeamNames,
    });
    setHubEnabled(initialHubEnabled);
    setDlpMode(initialDlpMode);
    setCanSeeFullTeamNames(initialCanSeeFullTeamNames);
  }

  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [publicDisplayAlias, setPublicDisplayAlias] = useState('');
  const [memberRole, setMemberRole] = useState<'client_primary' | 'client_stakeholder'>(
    'client_primary'
  );
  const [password, setPassword] = useState('');
  const [showProvisionPassword, setShowProvisionPassword] = useState(false);
  const [canAccessFinancials, setCanAccessFinancials] = useState(true);
  const [canFileEscalations, setCanFileEscalations] = useState(true);
  const isProvisionPrimary = memberRole === 'client_primary';

  const [seatDrafts, setSeatDrafts] = useState<Record<string, SeatPermissionDraft>>(() =>
    buildSeatDrafts(clientMembers)
  );
  const [prevClientMembers, setPrevClientMembers] = useState(clientMembers);
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);

  const [latestInviteCredentials, setLatestInviteCredentials] =
    useState<ClientInviteCredentials | null>(null);
  const [latestClientName, setLatestClientName] = useState<string | undefined>(undefined);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (clientMembers !== prevClientMembers) {
    setPrevClientMembers(clientMembers);
    setSeatDrafts(buildSeatDrafts(clientMembers));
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

      if (event.key === 'Tab' && drawerRef.current) {
        const focusable = drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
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

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  function handleSaveHubPolicy(): void {
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await toggleClientHubAction({
        workId,
        enabled: hubEnabled,
        dlpClientMode: dlpMode,
        canSeeFullTeamNames,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to update Client Hub status.');
        return;
      }

      onHubStateChanged(res.data.hubEnabled, dlpMode, canSeeFullTeamNames);
      setSuccessMsg(
        res.data.hubEnabled
          ? 'Client Hub enabled and governance policy saved.'
          : `Client Hub disabled (${res.data.revokedUserCount} client session(s) terminated).`
      );
      router.refresh();
    });
  }

  function handleProvisionClient(event: React.FormEvent): void {
    event.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (password.length < 10) {
      setErrorMsg('Password must be at least 10 characters.');
      return;
    }

    const trimmedName = fullName.trim();
    startTransition(async () => {
      const res = await provisionClientHubSeatAction({
        workId,
        email: email.trim(),
        fullName: trimmedName,
        publicDisplayAlias: publicDisplayAlias.trim() || trimmedName,
        memberRole,
        password,
        canAccessFinancials: isProvisionPrimary ? true : canAccessFinancials,
        canFileEscalations: isProvisionPrimary ? true : canFileEscalations,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to provision client Hub seat.');
        return;
      }

      setLatestInviteCredentials(res.data.inviteCredentials);
      setLatestClientName(trimmedName);
      setEmail('');
      setFullName('');
      setPublicDisplayAlias('');
      setPassword('');
      setShowProvisionPassword(false);
      setSuccessMsg('Client Hub seat provisioned. Share the credentials below with the client.');
      onMembersChanged();
      router.refresh();
    });
  }

  function handleUpdateSeatPermissions(
    member: WorkMemberItem,
    nextDraft: SeatPermissionDraft
  ): void {
    setErrorMsg(null);
    setSuccessMsg(null);

    const normalizedDraft: SeatPermissionDraft =
      nextDraft.memberRole === 'client_primary'
        ? {
            memberRole: 'client_primary',
            canAccessFinancials: true,
            canFileEscalations: true,
          }
        : nextDraft;

    const previousDraft = seatDrafts[member.id];
    setSeatDrafts((prev) => ({ ...prev, [member.id]: normalizedDraft }));

    startTransition(async () => {
      const res = await updateClientSeatPermissionsAction({
        workId,
        memberId: member.id,
        memberRole: normalizedDraft.memberRole,
        canAccessFinancials: normalizedDraft.canAccessFinancials,
        canFileEscalations: normalizedDraft.canFileEscalations,
      });

      if (!res.success) {
        if (previousDraft) {
          setSeatDrafts((prev) => ({ ...prev, [member.id]: previousDraft }));
        }
        setErrorMsg(res.error ?? 'Failed to update client seat permissions.');
        return;
      }

      setSuccessMsg(`Updated permissions for ${member.public_display_alias}.`);
      onMembersChanged();
      router.refresh();
    });
  }

  function handleSetNewPassword(event: React.FormEvent, userId: string, alias: string): void {
    event.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (resetPasswordValue.length < 10) {
      setErrorMsg('New password must be at least 10 characters.');
      return;
    }

    startTransition(async () => {
      const res = await issueHubPasswordResetAction({
        workId,
        userId,
        password: resetPasswordValue,
      });
      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to update client password.');
        return;
      }
      setLatestInviteCredentials(res.data.inviteCredentials);
      setLatestClientName(alias);
      setResettingUserId(null);
      setResetPasswordValue('');
      setShowResetPassword(false);
      setSuccessMsg(`Updated password for ${alias} and signed out active sessions.`);
    });
  }

  function handleRevokeSeat(memberId: string, alias: string): void {
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await revokeHubMemberAction({
        workId,
        memberId,
        reason: 'Revoked via Works Governance Hub Drawer',
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to revoke client seat.');
        return;
      }
      if (resettingUserId) {
        setResettingUserId(null);
        setResetPasswordValue('');
      }
      setSuccessMsg(`Revoked Hub access and killed active sessions for ${alias}.`);
      onMembersChanged();
      router.refresh();
    });
  }

  function handleReactivateSeat(memberId: string, alias: string): void {
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await reactivateHubMemberAction({
        workId,
        memberId,
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to reactivate client seat.');
        return;
      }
      setSuccessMsg(`Reactivated Hub seat for ${alias}.`);
      onMembersChanged();
      router.refresh();
    });
  }

  return (
    <div
      className={styles.backdrop}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={drawerRef}
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-labelledby="hub-drawer-title"
      >
        <header className={styles.drawerHeader}>
          <div>
            <h2 id="hub-drawer-title" className={styles.drawerTitle}>
              Client Hub Controls
            </h2>
            <p className={styles.drawerSubtitle}>
              {projectCode} · Super Admin Governance &amp; Seat Provisioning
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Close Client Hub Controls drawer"
          >
            &times;
          </button>
        </header>

        <div className={styles.drawerBody}>
          {errorMsg ? (
            <div role="alert" className={styles.alertError}>
              {errorMsg}
            </div>
          ) : null}
          {successMsg ? (
            <div role="status" className={styles.alertSuccess}>
              {successMsg}
            </div>
          ) : null}

          {latestInviteCredentials ? (
            <HubInviteCard
              credentials={latestInviteCredentials}
              clientName={latestClientName}
              onDismiss={() => setLatestInviteCredentials(null)}
            />
          ) : null}

          <section className={styles.section}>
            <h3 className={styles.sectionHeading}>Portal Kill Switch &amp; DLP Policy</h3>
            <p className={styles.sectionHint}>
              Disabling the Client Hub immediately locks external client logins and terminates
              existing client refresh tokens for this project.
            </p>
            <label className={styles.checkRow}>
              <input
                type="checkbox"
                checked={hubEnabled}
                onChange={(e) => setHubEnabled(e.target.checked)}
              />
              <span>Enable External Client Hub Portal</span>
            </label>

            <label className={styles.checkRow}>
              <input
                type="checkbox"
                checked={canSeeFullTeamNames}
                onChange={(e) => setCanSeeFullTeamNames(e.target.checked)}
              />
              <span>Expose full internal team names to client seats</span>
            </label>

            <div className={styles.fieldGroup}>
              <label htmlFor="dlp-mode-select" className={styles.label}>
                Client DLP Enforcement Mode
              </label>
              <select
                id="dlp-mode-select"
                className={styles.select}
                value={dlpMode}
                onChange={(e) => setDlpMode(e.target.value as HubDlpClientMode)}
              >
                <option value="hard_redact">Hard Redact (Block &amp; Mask Contact Info)</option>
                <option value="flag_and_alert">Flag &amp; Alert (Silent Admin Alert)</option>
              </select>
            </div>

            <button
              type="button"
              className={styles.primaryBtn}
              disabled={isPending}
              onClick={handleSaveHubPolicy}
            >
              {isPending ? 'Applying...' : 'Apply Hub Policy'}
            </button>
          </section>

          <section className={styles.section}>
            <h3 className={styles.sectionHeading}>Provision External Client Seat</h3>
            <form onSubmit={handleProvisionClient} className={styles.fieldGroup}>
              <label htmlFor="hub-client-name" className={styles.label}>
                Full Name
              </label>
              <input
                id="hub-client-name"
                type="text"
                required
                className={styles.input}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Ananya Sharma"
              />

              <label htmlFor="hub-client-email" className={styles.label}>
                Client Email
              </label>
              <input
                id="hub-client-email"
                type="email"
                required
                className={styles.input}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ananya@clientcorp.com"
              />

              <label htmlFor="hub-client-alias" className={styles.label}>
                Public Hub Display Alias
              </label>
              <input
                id="hub-client-alias"
                type="text"
                className={styles.input}
                value={publicDisplayAlias}
                onChange={(e) => setPublicDisplayAlias(e.target.value)}
                placeholder="Ananya S. (Client Lead)"
              />

              <label htmlFor="hub-client-password" className={styles.label}>
                Password (min 10 characters)
              </label>
              <div className={styles.passwordControlRow}>
                <input
                  id="hub-client-password"
                  type={showProvisionPassword ? 'text' : 'password'}
                  required
                  minLength={10}
                  maxLength={128}
                  autoComplete="new-password"
                  className={`${styles.input} ${styles.passwordInput}`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter or generate password"
                />
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setShowProvisionPassword((prev) => !prev)}
                  aria-pressed={showProvisionPassword}
                >
                  {showProvisionPassword ? 'Hide' : 'Reveal'}
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => {
                    setPassword(generateStrongHubPassword(14));
                    setShowProvisionPassword(true);
                  }}
                >
                  Generate
                </button>
              </div>

              <label htmlFor="hub-client-role" className={styles.label}>
                Seat Role
              </label>
              <select
                id="hub-client-role"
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
                <option value="client_stakeholder">Client Stakeholder</option>
              </select>

              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={isProvisionPrimary ? true : canAccessFinancials}
                  disabled={isPending || isProvisionPrimary}
                  onChange={(e) => setCanAccessFinancials(e.target.checked)}
                />
                <span>
                  Allow access to #financials channel
                  {isProvisionPrimary ? ' (locked for Primary)' : ''}
                </span>
              </label>

              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={isProvisionPrimary ? true : canFileEscalations}
                  disabled={isPending || isProvisionPrimary}
                  onChange={(e) => setCanFileEscalations(e.target.checked)}
                />
                <span>
                  Allow filing SLA escalations
                  {isProvisionPrimary ? ' (locked for Primary)' : ''}
                </span>
              </label>

              <button type="submit" className={styles.primaryBtn} disabled={isPending}>
                {isPending ? 'Provisioning...' : 'Provision Client Seat'}
              </button>
            </form>
          </section>

          <section className={styles.section}>
            <h3 className={styles.sectionHeading}>
              Active &amp; Revoked Client Seats ({clientMembers.length})
            </h3>
            {clientMembers.length === 0 ? (
              <p className={styles.sectionHint}>No external client seats provisioned yet.</p>
            ) : (
              <div className={styles.seatList}>
                {clientMembers.map((member) => {
                  const draft = seatDrafts[member.id] ?? {
                    memberRole:
                      member.member_role === 'client_primary'
                        ? 'client_primary'
                        : 'client_stakeholder',
                    canAccessFinancials: member.can_access_financials,
                    canFileEscalations: member.can_file_escalations,
                  };
                  const isPrimary = draft.memberRole === 'client_primary';
                  const isResetOpen = resettingUserId === member.user_id;

                  return (
                    <div key={member.id} className={styles.seatRow}>
                      <div className={styles.seatHeader}>
                        <span className={styles.seatName}>{member.public_display_alias}</span>
                        <span
                          className={
                            member.status === 'active' ? styles.seatStatusActive : styles.seatStatusRevoked
                          }
                        >
                          {member.status}
                        </span>
                      </div>

                      {member.status === 'active' ? (
                        <>
                          <div className={styles.seatPermissionGrid}>
                            <div className={styles.fieldGroup}>
                              <label htmlFor={`seat-role-${member.id}`} className={styles.label}>
                                Seat Role
                              </label>
                              <select
                                id={`seat-role-${member.id}`}
                                className={styles.select}
                                value={draft.memberRole}
                                disabled={isPending}
                                onChange={(e) =>
                                  handleUpdateSeatPermissions(member, {
                                    ...draft,
                                    memberRole: e.target.value as
                                      | 'client_primary'
                                      | 'client_stakeholder',
                                  })
                                }
                              >
                                <option value="client_primary">Client Primary</option>
                                <option value="client_stakeholder">Client Stakeholder</option>
                              </select>
                            </div>

                            <label className={styles.checkRow}>
                              <input
                                type="checkbox"
                                checked={isPrimary ? true : draft.canAccessFinancials}
                                disabled={isPending || isPrimary}
                                onChange={(e) =>
                                  handleUpdateSeatPermissions(member, {
                                    ...draft,
                                    canAccessFinancials: e.target.checked,
                                  })
                                }
                              />
                              <span>
                                Access #financials channel
                                {isPrimary ? ' (locked for Primary)' : ''}
                              </span>
                            </label>

                            <label className={styles.checkRow}>
                              <input
                                type="checkbox"
                                checked={isPrimary ? true : draft.canFileEscalations}
                                disabled={isPending || isPrimary}
                                onChange={(e) =>
                                  handleUpdateSeatPermissions(member, {
                                    ...draft,
                                    canFileEscalations: e.target.checked,
                                  })
                                }
                              />
                              <span>
                                File SLA escalations
                                {isPrimary ? ' (locked for Primary)' : ''}
                              </span>
                            </label>
                          </div>

                          <div className={styles.seatActions}>
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              disabled={isPending}
                              onClick={() => {
                                if (isResetOpen) {
                                  setResettingUserId(null);
                                  setResetPasswordValue('');
                                  setShowResetPassword(false);
                                } else {
                                  setResettingUserId(member.user_id);
                                  setResetPasswordValue('');
                                  setShowResetPassword(false);
                                }
                              }}
                            >
                              {isResetOpen ? 'Cancel Password' : 'Set New Password'}
                            </button>
                            <button
                              type="button"
                              className={styles.dangerBtn}
                              disabled={isPending}
                              onClick={() =>
                                handleRevokeSeat(member.id, member.public_display_alias)
                              }
                            >
                              Revoke Seat
                            </button>
                          </div>

                          {isResetOpen ? (
                            <form
                              onSubmit={(e) =>
                                handleSetNewPassword(e, member.user_id, member.public_display_alias)
                              }
                              className={styles.resetMiniForm}
                            >
                              <label htmlFor={`reset-pw-${member.id}`} className={styles.label}>
                                New Password for {member.public_display_alias}
                              </label>
                              <div className={styles.passwordControlRow}>
                                <input
                                  id={`reset-pw-${member.id}`}
                                  type={showResetPassword ? 'text' : 'password'}
                                  required
                                  minLength={10}
                                  maxLength={128}
                                  autoComplete="new-password"
                                  className={`${styles.input} ${styles.passwordInput}`}
                                  value={resetPasswordValue}
                                  onChange={(e) => setResetPasswordValue(e.target.value)}
                                  placeholder="Min 10 characters"
                                />
                                <button
                                  type="button"
                                  className={styles.secondaryBtn}
                                  onClick={() => setShowResetPassword((prev) => !prev)}
                                  aria-pressed={showResetPassword}
                                >
                                  {showResetPassword ? 'Hide' : 'Reveal'}
                                </button>
                                <button
                                  type="button"
                                  className={styles.secondaryBtn}
                                  onClick={() => {
                                    setResetPasswordValue(generateStrongHubPassword(14));
                                    setShowResetPassword(true);
                                  }}
                                >
                                  Generate
                                </button>
                              </div>
                              <div className={styles.seatActions}>
                                <button
                                  type="submit"
                                  className={styles.primaryBtn}
                                  disabled={isPending}
                                >
                                  {isPending ? 'Saving...' : 'Save Password'}
                                </button>
                                <button
                                  type="button"
                                  className={styles.secondaryBtn}
                                  disabled={isPending}
                                  onClick={() => {
                                    setResettingUserId(null);
                                    setResetPasswordValue('');
                                    setShowResetPassword(false);
                                  }}
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          ) : null}
                        </>
                      ) : (
                        <div className={styles.revokedRow}>
                          <span className={styles.revokedTimestamp}>
                            Revoked: {formatRevokedTimestamp(member.revoked_at)}
                          </span>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={isPending}
                            onClick={() =>
                              handleReactivateSeat(member.id, member.public_display_alias)
                            }
                          >
                            Reactivate Seat
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
