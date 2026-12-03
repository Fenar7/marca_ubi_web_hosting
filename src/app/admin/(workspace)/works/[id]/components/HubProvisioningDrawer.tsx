'use client';

/**
 * @file HubProvisioningDrawer.tsx
 * @description Focus-trapped 480px slide-over drawer for Super Admins to govern Client Hub
 *              activation (`hub_enabled`), DLP enforcement (`dlp_client_mode`), client seat
 *              provisioning (`client_primary` / `client_stakeholder`), 72h password resets,
 *              and instant seat revocation.
 * @module admin/works/components/HubProvisioningDrawer
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  issueHubPasswordResetAction,
  provisionClientHubSeatAction,
  revokeHubMemberAction,
  toggleClientHubAction,
} from '@/app/actions/client-hub-admin';
import type { HubDlpClientMode, WorkMemberItem } from '@/types/client-hub';
import styles from './HubProvisioningDrawer.module.scss';

export interface HubProvisioningDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  workId: string;
  projectCode: string;
  initialHubEnabled: boolean;
  initialDlpMode: HubDlpClientMode;
  clientMembers: WorkMemberItem[];
  onHubStateChanged: (nextEnabled: boolean, nextDlpMode: HubDlpClientMode) => void;
  onMembersChanged: () => void;
}

export function HubProvisioningDrawer({
  isOpen,
  onClose,
  workId,
  projectCode,
  initialHubEnabled,
  initialDlpMode,
  clientMembers,
  onHubStateChanged,
  onMembersChanged,
}: HubProvisioningDrawerProps): React.ReactElement | null {
  const router = useRouter();
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const [hubEnabled, setHubEnabled] = useState<boolean>(initialHubEnabled);
  const [dlpMode, setDlpMode] = useState<HubDlpClientMode>(initialDlpMode);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [publicDisplayAlias, setPublicDisplayAlias] = useState('');
  const [memberRole, setMemberRole] = useState<'client_primary' | 'client_stakeholder'>(
    'client_primary'
  );
  const [canAccessFinancials, setCanAccessFinancials] = useState(false);
  const [canFileEscalations, setCanFileEscalations] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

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
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to update Client Hub status.');
        return;
      }

      onHubStateChanged(res.data.hubEnabled, dlpMode);
      setSuccessMsg(
        res.data.hubEnabled
          ? 'Client Hub enabled and DLP policy saved.'
          : `Client Hub disabled (${res.data.revokedUserCount} client session(s) terminated).`
      );
      router.refresh();
    });
  }

  function handleProvisionClient(event: React.FormEvent): void {
    event.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await provisionClientHubSeatAction({
        workId,
        email: email.trim(),
        fullName: fullName.trim(),
        publicDisplayAlias: publicDisplayAlias.trim() || fullName.trim(),
        memberRole,
        canAccessFinancials,
        canFileEscalations,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to provision client Hub seat.');
        return;
      }

      setEmail('');
      setFullName('');
      setPublicDisplayAlias('');
      setSuccessMsg(
        res.data.emailDelivered
          ? 'Client Hub seat provisioned and onboarding credentials emailed (72h TTL).'
          : 'Client Hub seat provisioned; SMTP relay did not deliver email (check logs).'
      );
      onMembersChanged();
      router.refresh();
    });
  }

  function handleResetPassword(userId: string, alias: string): void {
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await issueHubPasswordResetAction({ workId, userId });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to issue password reset.');
        return;
      }
      setSuccessMsg(`Issued 72h temporary password reset for ${alias}.`);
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
      setSuccessMsg(`Revoked Hub access and killed active sessions for ${alias}.`);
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
              {projectCode} — Super Admin Governance &amp; Seat Provisioning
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
          {errorMsg && (
            <div role="alert" className={styles.alertError}>
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div role="status" className={styles.alertSuccess}>
              {successMsg}
            </div>
          )}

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

              <label htmlFor="hub-client-role" className={styles.label}>
                Seat Role
              </label>
              <select
                id="hub-client-role"
                className={styles.select}
                value={memberRole}
                onChange={(e) =>
                  setMemberRole(e.target.value as 'client_primary' | 'client_stakeholder')
                }
              >
                <option value="client_primary">Client Primary (Sign-Off Authority)</option>
                <option value="client_stakeholder">Client Stakeholder</option>
              </select>

              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={canAccessFinancials}
                  onChange={(e) => setCanAccessFinancials(e.target.checked)}
                />
                <span>Allow access to #financials channel</span>
              </label>

              <label className={styles.checkRow}>
                <input
                  type="checkbox"
                  checked={canFileEscalations}
                  onChange={(e) => setCanFileEscalations(e.target.checked)}
                />
                <span>Allow filing SLA escalations</span>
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
              clientMembers.map((member) => (
                <div key={member.id} className={styles.seatRow}>
                  <div className={styles.seatHeader}>
                    <span className={styles.seatName}>{member.public_display_alias}</span>
                    <span className={styles.seatMeta}>
                      {member.member_role} · {member.status}
                    </span>
                  </div>
                  {member.status === 'active' && (
                    <div className={styles.seatActions}>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        disabled={isPending}
                        onClick={() =>
                          handleResetPassword(member.user_id, member.public_display_alias)
                        }
                      >
                        Issue 72h Reset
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
                  )}
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
