'use client';

/**
 * @file SquadRosterPanel.tsx
 * @description Displays and manages the `work_members` squad roster for a Client Work project
 *              (managers, employees, freelancers, and client seats) with inline assignment and
 *              instant session-terminating revocation.
 * @module admin/works/components/SquadRosterPanel
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { revokeHubMemberAction } from '@/app/actions/client-hub-admin';
import { assignWorkMemberAction } from '@/app/actions/client-hub-tasks';
import type {
  HubDisciplineTag,
  WorkMemberItem,
  WorkMemberRole,
} from '@/types/client-hub';
import type { AllProfileRole } from '@/types/crm';
import type { WorksStaffMember } from '../../components/worksModels';
import styles from './SquadRosterPanel.module.scss';

export interface SquadRosterPanelProps {
  workId: string;
  userId: string;
  userRole: AllProfileRole;
  staffOptions: WorksStaffMember[];
  initialMembers: WorkMemberItem[];
}

const DISCIPLINES: HubDisciplineTag[] = [
  'general',
  'design',
  'development',
  'qa',
  'strategy',
  'ops',
];

export function SquadRosterPanel({
  workId,
  userId,
  userRole,
  staffOptions,
  initialMembers,
}: SquadRosterPanelProps): React.ReactElement {
  const router = useRouter();
  const [members, setMembers] = useState<WorkMemberItem[]>(initialMembers);
  const [selectedUserId, setSelectedUserId] = useState<string>(staffOptions[0]?.id ?? '');
  const [memberRole, setMemberRole] = useState<WorkMemberRole>('employee');
  const [disciplineTag, setDisciplineTag] = useState<HubDisciplineTag>('general');
  const [publicDisplayAlias, setPublicDisplayAlias] = useState<string>('');
  const [canDirectMessageClient, setCanDirectMessageClient] = useState<boolean>(false);
  const [expiresDate, setExpiresDate] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const isProjectManager = members.some(
    (m) => m.user_id === userId && m.member_role === 'manager' && m.status === 'active'
  );
  const canManageSquad = userRole === 'admin' || isProjectManager;

  function handleAssign(event: React.FormEvent): void {
    event.preventDefault();
    if (!selectedUserId) return;

    const chosenStaff = staffOptions.find((s) => s.id === selectedUserId);
    const alias = publicDisplayAlias.trim() || chosenStaff?.full_name || 'Agency Specialist';

    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await assignWorkMemberAction({
        workId,
        userId: selectedUserId,
        memberRole,
        disciplineTag,
        publicDisplayAlias: alias,
        canAccessFinancials: false,
        canDirectMessageClient,
        expiresAt: expiresDate ? new Date(`${expiresDate}T23:59:59.000Z`).toISOString() : null,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to assign squad member.');
        return;
      }

      const assigned = res.data;
      setMembers((prev) => {
        const exists = prev.some((m) => m.id === assigned.id || m.user_id === assigned.user_id);
        return exists
          ? prev.map((m) => (m.id === assigned.id || m.user_id === assigned.user_id ? assigned : m))
          : [assigned, ...prev];
      });
      setPublicDisplayAlias('');
      setExpiresDate('');
      setSuccessMsg(`Assigned ${assigned.public_display_alias} (${assigned.member_role}).`);
      router.refresh();
    });
  }

  function handleRevoke(member: WorkMemberItem): void {
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await revokeHubMemberAction({
        workId,
        memberId: member.id,
        reason: 'Removed from project squad roster',
      });

      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to revoke squad seat.');
        return;
      }

      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, status: 'revoked' } : m))
      );
      setSuccessMsg(`Revoked seat for ${member.public_display_alias}.`);
      router.refresh();
    });
  }

  return (
    <section className={styles.panel} aria-labelledby="squad-roster-heading">
      <div className={styles.header}>
        <div>
          <h2 id="squad-roster-heading" className={styles.title}>
            Project Squad &amp; Hub Seats
          </h2>
          <p className={styles.subtitle}>
            Active internal contributors, project managers, and client portal seats.
          </p>
        </div>
      </div>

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

      {canManageSquad && staffOptions.length > 0 && (
        <form onSubmit={handleAssign} className={styles.formGrid}>
          <select
            aria-label="Select staff member"
            className={styles.select}
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
          >
            {staffOptions.map((staff) => (
              <option key={staff.id} value={staff.id}>
                {staff.full_name} ({staff.role})
              </option>
            ))}
          </select>

          <select
            aria-label="Squad role"
            className={styles.select}
            value={memberRole}
            onChange={(e) => setMemberRole(e.target.value as WorkMemberRole)}
          >
            {userRole === 'admin' && <option value="manager">Project Manager</option>}
            <option value="employee">Employee</option>
            <option value="freelancer">Freelancer</option>
          </select>

          <select
            aria-label="Discipline tag"
            className={styles.select}
            value={disciplineTag}
            onChange={(e) => setDisciplineTag(e.target.value as HubDisciplineTag)}
          >
            {DISCIPLINES.map((tag) => (
              <option key={tag} value={tag}>
                #{tag}
              </option>
            ))}
          </select>

          <input
            type="text"
            aria-label="Public Hub alias"
            className={styles.input}
            placeholder="Hub display alias (optional)"
            value={publicDisplayAlias}
            onChange={(e) => setPublicDisplayAlias(e.target.value)}
          />

          <input
            type="date"
            aria-label="Optional seat expiry date"
            className={styles.input}
            value={expiresDate}
            onChange={(e) => setExpiresDate(e.target.value)}
          />

          <label className={styles.checkLabel}>
            <input
              type="checkbox"
              checked={canDirectMessageClient}
              onChange={(e) => setCanDirectMessageClient(e.target.checked)}
            />
            <span>Allow Monitored Client DM</span>
          </label>

          <button type="submit" className={styles.submitBtn} disabled={isPending}>
            {isPending ? 'Assigning...' : 'Assign to Squad'}
          </button>
        </form>
      )}

      <div className={styles.rosterList}>
        {members.length === 0 ? (
          <p className={styles.subtitle}>No squad members assigned to this project yet.</p>
        ) : (
          members.map((member) => {
            const isClientSeat =
              member.member_role === 'client_primary' ||
              member.member_role === 'client_stakeholder';
            const canRevokeThis =
              member.status === 'active' &&
              (userRole === 'admin' ||
                (isProjectManager &&
                  (member.member_role === 'employee' || member.member_role === 'freelancer')));

            return (
              <div key={member.id} className={styles.rosterRow}>
                <div>
                  <div className={styles.memberName}>{member.public_display_alias}</div>
                  <div className={styles.memberMeta}>
                    <span className={styles.roleBadge}>{member.member_role}</span>
                    {member.discipline_tag && <span>#{member.discipline_tag}</span>}
                    <span>Status: {member.status}</span>
                    {member.can_direct_message_client && <span>• Monitored DM</span>}
                    {isClientSeat && member.can_access_financials && <span>• #financials</span>}
                    {member.expires_at && <span>• Expires {member.expires_at.slice(0, 10)}</span>}
                  </div>
                </div>

                {canRevokeThis && (
                  <button
                    type="button"
                    className={styles.revokeBtn}
                    disabled={isPending}
                    onClick={() => handleRevoke(member)}
                  >
                    Revoke
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
