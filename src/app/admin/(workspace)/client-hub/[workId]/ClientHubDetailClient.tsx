'use client';

/**
 * @file ClientHubDetailClient.tsx
 * @description Dedicated full-page per-project Client Hub console (`/admin/client-hub/[workId]`)
 *              with 5 Swiss Editorial underline sub-tabs (`overview`, `users`, `chat`, `milestones`,
 *              `governance`), Kill Switch confirmation modal, Client Seat Roster management,
 *              live channel mirroring, milestone/deliverable sign-off inspection, and
 *              project-scoped SLA, DLP, and Audit trails.
 * @module admin/client-hub/[workId]/ClientHubDetailClient
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  issueHubPasswordResetAction,
  reactivateHubMemberAction,
  revokeHubMemberAction,
  toggleClientHubAction,
  updateClientSeatPermissionsAction,
} from '@/app/actions/client-hub-admin';
import { HubInviteCard } from '@/app/admin/components/client-hub/HubInviteCard';
import { generateStrongHubPassword } from '@/app/admin/components/client-hub/hub-password-utils';
import type {
  ClientInviteCredentials,
  HubAgencyAssigneeOption,
  HubAuditLogEntry,
  HubControlCenterProjectRow,
  HubDisciplineTag,
  HubDlpClientMode,
  HubDlpIncidentRow,
  HubDlpWhitelistItem,
  HubEscalationItem,
  WorkMemberRole,
  WorkMemberStatus,
  WorkTaskStatus,
} from '@/types/client-hub';
import type { ClientWorkDeliveryStage, ClientWorkMilestone } from '@/types/crm';
import styles from './ClientHubDetail.module.scss';

export type ClientHubDetailSection =
  | 'overview'
  | 'users'
  | 'chat'
  | 'milestones'
  | 'governance';

export interface SingleProjectHubMemberRow {
  id: string;
  work_id: string;
  user_id: string;
  email: string | null;
  full_name: string | null;
  member_role: WorkMemberRole;
  discipline_tag: HubDisciplineTag | null;
  public_display_alias: string;
  status: WorkMemberStatus;
  can_access_financials: boolean;
  can_direct_message_client: boolean;
  can_file_escalations: boolean;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface SingleProjectHubTaskItem {
  id: string;
  title: string;
  milestone_id: string;
  status: WorkTaskStatus;
  is_client_visible: boolean;
  deliverable_drive_url: string | null;
  revision_feedback: string | null;
  updated_at: string;
}

export interface SingleProjectHubDetailPayload {
  project: {
    id: string;
    project_code: string;
    client_name: string;
    company: string | null;
    delivery_stage: ClientWorkDeliveryStage;
    milestones: ClientWorkMilestone[];
    hub_enabled: boolean;
    hub_enabled_at: string | null;
    dlp_client_mode: HubDlpClientMode;
    can_see_full_team_names: boolean;
    client_progress_percent: number;
  };
  members: SingleProjectHubMemberRow[];
  tasks: SingleProjectHubTaskItem[];
  escalations: HubEscalationItem[];
  incidents: HubDlpIncidentRow[];
  whitelist: HubDlpWhitelistItem[];
  assignees: HubAgencyAssigneeOption[];
}

export interface ClientHubDetailClientProps {
  workId: string;
  currentUserId: string;
  currentUserRole: string;
  initialSection: ClientHubDetailSection;
  initialChannelId: string | null;
  renderedAtMs: number;
  detail: SingleProjectHubDetailPayload;
  initialAuditEntries: HubAuditLogEntry[];
}

interface SeatDraft {
  memberRole: 'client_primary' | 'client_stakeholder';
  canAccessFinancials: boolean;
  canFileEscalations: boolean;
}

const SECTION_TABS: ReadonlyArray<{ id: ClientHubDetailSection; label: string }> = [
  { id: 'overview', label: 'Overview & Governance' },
  { id: 'users', label: 'Client Users & Passwords' },
  { id: 'chat', label: 'Live Channels & Chat' },
  { id: 'milestones', label: 'Milestones & Deliverables' },
  { id: 'governance', label: 'Escalations, DLP & Audit Trail' },
];

function SectionSkeleton(): React.ReactElement {
  return <div className={styles.skeletonBlock} aria-busy="true" aria-label="Loading section" />;
}

const AddClientUserModal = dynamic(
  () =>
    import('@/app/admin/components/client-hub/AddClientUserModal').then(
      (mod) => mod.AddClientUserModal
    ),
  { ssr: false }
);

const LiveChatMirrorTab = dynamic(
  () => import('../components/LiveChatMirrorTab').then((mod) => mod.LiveChatMirrorTab),
  { ssr: false, loading: () => <SectionSkeleton /> }
);

const SlaEscalationsTab = dynamic(
  () => import('../components/SlaEscalationsTab').then((mod) => mod.SlaEscalationsTab),
  { ssr: false, loading: () => <SectionSkeleton /> }
);

const DlpComplianceTab = dynamic(
  () => import('../components/DlpComplianceTab').then((mod) => mod.DlpComplianceTab),
  { ssr: false, loading: () => <SectionSkeleton /> }
);

const AuditLogTab = dynamic(
  () => import('../components/AuditLogTab').then((mod) => mod.AuditLogTab),
  { ssr: false, loading: () => <SectionSkeleton /> }
);

function formatStageLabel(stage: ClientWorkDeliveryStage): string {
  return stage
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatTaskStatusLabel(status: WorkTaskStatus): string {
  switch (status) {
    case 'client_approval':
      return 'Awaiting Client Approval';
    case 'revision_requested':
      return 'Revision Requested';
    case 'client_approved':
      return 'Client Approved';
    case 'in_progress':
      return 'In Progress';
    case 'in_review':
      return 'Internal Review';
    case 'completed':
      return 'Completed';
    case 'todo':
      return 'To Do';
  }
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Not recorded';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Not recorded';
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildSeatDrafts(members: SingleProjectHubMemberRow[]): Record<string, SeatDraft> {
  const next: Record<string, SeatDraft> = {};
  for (const m of members) {
    if (m.member_role !== 'client_primary' && m.member_role !== 'client_stakeholder') {
      continue;
    }
    const role = m.member_role;
    next[m.id] = {
      memberRole: role,
      canAccessFinancials: role === 'client_primary' ? true : m.can_access_financials,
      canFileEscalations: role === 'client_primary' ? true : m.can_file_escalations,
    };
  }
  return next;
}

export function ClientHubDetailClient({
  workId,
  currentUserId,
  currentUserRole,
  initialSection,
  initialChannelId,
  renderedAtMs,
  detail,
  initialAuditEntries,
}: ClientHubDetailClientProps): React.ReactElement {
  const router = useRouter();
  const isSuperAdmin = currentUserRole === 'admin';
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const killSwitchDialogRef = useRef<HTMLDivElement | null>(null);
  const passwordModalRef = useRef<HTMLDivElement | null>(null);

  const [activeSection, setActiveSection] = useState<ClientHubDetailSection>(initialSection);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(initialChannelId);
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [showKillSwitchModal, setShowKillSwitchModal] = useState(false);
  const [passwordTarget, setPasswordTarget] = useState<SingleProjectHubMemberRow | null>(null);
  const [newPassword, setNewPassword] = useState(() => generateStrongHubPassword(14));
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [latestCredentials, setLatestCredentials] = useState<ClientInviteCredentials | null>(null);
  const [latestCredName, setLatestCredName] = useState<string | undefined>(undefined);
  const [portalUrlCopied, setPortalUrlCopied] = useState(false);

  const [hubEnabled, setHubEnabled] = useState(detail.project.hub_enabled);
  const [dlpMode, setDlpMode] = useState<HubDlpClientMode>(detail.project.dlp_client_mode);
  const [canSeeFullTeamNames, setCanSeeFullTeamNames] = useState(
    detail.project.can_see_full_team_names
  );
  const [seatDrafts, setSeatDrafts] = useState<Record<string, SeatDraft>>(() =>
    buildSeatDrafts(detail.members)
  );

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setHubEnabled(detail.project.hub_enabled);
    setDlpMode(detail.project.dlp_client_mode);
    setCanSeeFullTeamNames(detail.project.can_see_full_team_names);
    setSeatDrafts(buildSeatDrafts(detail.members));
  }, [detail]);

  useEffect(() => {
    const label = `${detail.project.project_code} · ${detail.project.company || detail.project.client_name}`;
    window.dispatchEvent(
      new CustomEvent('admin-breadcrumb-label-update', {
        detail: {
          path: `/admin/client-hub/${workId}`,
          label,
        },
      })
    );
  }, [workId, detail.project.project_code, detail.project.company, detail.project.client_name]);

  useEffect(() => {
    if (!showKillSwitchModal && !passwordTarget) return;

    function handleKeyDown(e: KeyboardEvent): void {
      if (e.key === 'Escape' && !isPending) {
        e.preventDefault();
        setShowKillSwitchModal(false);
        setPasswordTarget(null);
        return;
      }
      const container = showKillSwitchModal ? killSwitchDialogRef.current : passwordModalRef.current;
      if (e.key === 'Tab' && container) {
        const focusable = Array.from(
          container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showKillSwitchModal, passwordTarget, isPending]);

  const syncSectionUrl = useCallback(
    (section: ClientHubDetailSection, channelId?: string | null) => {
      if (typeof window === 'undefined') return;
      const url = new URL(window.location.href);
      url.searchParams.set('section', section);
      if (channelId) {
        url.searchParams.set('channelId', channelId);
      } else if (section !== 'chat') {
        url.searchParams.delete('channelId');
      }
      window.history.replaceState(null, '', url.toString());
    },
    []
  );

  function handleSelectSection(section: ClientHubDetailSection): void {
    setActiveSection(section);
    syncSectionUrl(section, section === 'chat' ? selectedChannelId : null);
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, idx: number): void {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (idx + 1) % SECTION_TABS.length;
    else if (event.key === 'ArrowLeft')
      nextIndex = (idx - 1 + SECTION_TABS.length) % SECTION_TABS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = SECTION_TABS.length - 1;

    if (nextIndex !== null) {
      event.preventDefault();
      const targetTab = SECTION_TABS[nextIndex];
      handleSelectSection(targetTab.id);
      tabRefs.current[nextIndex]?.focus();
    }
  }

  const clientSeats = useMemo(
    () =>
      detail.members.filter(
        (m) => m.member_role === 'client_primary' || m.member_role === 'client_stakeholder'
      ),
    [detail.members]
  );

  const activeClientCount = useMemo(
    () => clientSeats.filter((m) => m.status === 'active').length,
    [clientSeats]
  );

  const activeStaffCount = useMemo(
    () =>
      detail.members.filter(
        (m) =>
          m.status === 'active' &&
          m.member_role !== 'client_primary' &&
          m.member_role !== 'client_stakeholder'
      ).length,
    [detail.members]
  );

  const openEscalationsCount = useMemo(
    () => detail.escalations.filter((e) => e.status !== 'resolved').length,
    [detail.escalations]
  );

  const unreviewedDlpCount = useMemo(
    () => detail.incidents.filter((i) => !i.reviewed_at).length,
    [detail.incidents]
  );

  const syntheticProjectRow: HubControlCenterProjectRow = useMemo(
    () => ({
      work_id: detail.project.id,
      project_code: detail.project.project_code,
      client_name: detail.project.client_name,
      company: detail.project.company,
      service_scope: '',
      delivery_stage: detail.project.delivery_stage,
      health_status: 'on_track',
      client_progress_percent: detail.project.client_progress_percent,
      hub_enabled: hubEnabled,
      dlp_client_mode: dlpMode,
      can_see_full_team_names: canSeeFullTeamNames,
      hub_enabled_at: detail.project.hub_enabled_at,
      active_client_seats: activeClientCount,
      active_staff_members: activeStaffCount,
      open_escalations_count: openEscalationsCount,
      unreviewed_dlp_count: unreviewedDlpCount,
      unread_client_messages_count: 0,
      updated_at: detail.project.hub_enabled_at ?? new Date(renderedAtMs).toISOString(),
    }),
    [
      detail.project,
      hubEnabled,
      dlpMode,
      canSeeFullTeamNames,
      activeClientCount,
      activeStaffCount,
      openEscalationsCount,
      unreviewedDlpCount,
      renderedAtMs,
    ]
  );

  const projectArray = useMemo(() => [syntheticProjectRow], [syntheticProjectRow]);

  const milestoneTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const ms of detail.project.milestones) {
      map.set(ms.id, ms.title);
    }
    return map;
  }, [detail.project.milestones]);

  const clientVisibleTasks = useMemo(
    () => detail.tasks.filter((t) => t.is_client_visible),
    [detail.tasks]
  );

  function refreshPageData(): void {
    router.refresh();
  }

  function handleSaveGovernance(
    nextEnabled: boolean,
    nextDlp: HubDlpClientMode,
    nextFullNames: boolean
  ): void {
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await toggleClientHubAction({
        workId,
        enabled: nextEnabled,
        dlpClientMode: nextDlp,
        canSeeFullTeamNames: nextFullNames,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to update Client Hub governance settings.');
        return;
      }

      setHubEnabled(res.data.hubEnabled);
      setDlpMode(nextDlp);
      setCanSeeFullTeamNames(nextFullNames);
      setShowKillSwitchModal(false);
      setSuccessMsg(
        res.data.hubEnabled
          ? 'Client Hub governance settings saved.'
          : `Client Hub disabled. ${res.data.revokedUserCount} active client session(s) terminated.`
      );
      refreshPageData();
    });
  }

  function handleSaveSeatPermissions(memberId: string): void {
    const draft = seatDrafts[memberId];
    if (!draft) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await updateClientSeatPermissionsAction({
        workId,
        memberId,
        memberRole: draft.memberRole,
        canAccessFinancials:
          draft.memberRole === 'client_primary' ? true : draft.canAccessFinancials,
        canFileEscalations:
          draft.memberRole === 'client_primary' ? true : draft.canFileEscalations,
      });

      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to update seat permissions.');
        return;
      }

      setSuccessMsg('Client seat permissions updated.');
      refreshPageData();
    });
  }

  function handleRevokeSeat(memberId: string): void {
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await revokeHubMemberAction({
        workId,
        memberId,
        reason: 'Revoked from project Client Hub console.',
      });

      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to revoke client seat.');
        return;
      }

      setSuccessMsg('Client seat revoked and active sessions terminated.');
      refreshPageData();
    });
  }

  function handleReactivateSeat(memberId: string): void {
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await reactivateHubMemberAction({ workId, memberId });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to reactivate client seat.');
        return;
      }

      setSuccessMsg('Client seat reactivated.');
      refreshPageData();
    });
  }

  function handleIssuePasswordReset(e: React.FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    if (!passwordTarget) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    if (newPassword.length < 10) {
      setErrorMsg('New password must be at least 10 characters.');
      return;
    }

    startTransition(async () => {
      const res = await issueHubPasswordResetAction({
        workId,
        userId: passwordTarget.user_id,
        password: newPassword,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to update client password.');
        return;
      }

      setLatestCredentials(res.data.inviteCredentials);
      setLatestCredName(passwordTarget.full_name ?? undefined);
      setPasswordTarget(null);
      setSuccessMsg('New client Hub password set and ready to copy.');
      refreshPageData();
    });
  }

  async function handleCopyPortalUrl(): Promise<void> {
    if (typeof window === 'undefined' || !navigator.clipboard?.writeText) return;
    const portalUrl = `${window.location.origin}/hub/${detail.project.project_code}`;
    try {
      await navigator.clipboard.writeText(portalUrl);
      setPortalUrlCopied(true);
      setTimeout(() => setPortalUrlCopied(false), 2000);
    } catch {
      setErrorMsg('Unable to copy URL to clipboard.');
    }
  }

  return (
    <div className={styles.pageShell}>
      <div className={styles.topBar}>
        <Link href="/admin/client-hub" className={styles.backLink}>
          &larr; All Client Hubs
        </Link>

        <div className={styles.headerActionRail}>
          <span
            className={`${styles.statusPill} ${
              hubEnabled ? styles.statusPillActive : styles.statusPillDisabled
            }`}
          >
            {hubEnabled ? 'Hub Active' : 'Hub Disabled'}
          </span>

          <Link href={`/admin/works/${workId}`} className={styles.secondaryLink}>
            View in Works
          </Link>

          <Link
            href={`/hub/${detail.project.project_code}`}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.secondaryLink}
          >
            Open Portal &#8599;
          </Link>

          {isSuperAdmin ? (
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => setShowAddUserModal(true)}
            >
              + Add Client User
            </button>
          ) : null}
        </div>
      </div>

      <header className={styles.heroMasthead}>
        <div className={styles.heroLeft}>
          <span className={styles.heroCode}>
            {detail.project.project_code} &middot; {formatStageLabel(detail.project.delivery_stage)}
          </span>
          <h1 className={styles.heroTitle}>
            {detail.project.company || detail.project.client_name}
          </h1>
          <p className={styles.heroSubline}>
            Primary Contact: {detail.project.client_name}
          </p>
        </div>

        <div className={styles.heroStats}>
          <div className={styles.heroStatItem}>
            <span className={styles.heroStatLabel}>Client Progress</span>
            <span className={styles.heroStatValue}>
              {detail.project.client_progress_percent}%
            </span>
          </div>
          <div className={styles.heroStatItem}>
            <span className={styles.heroStatLabel}>Client Seats</span>
            <span className={styles.heroStatValue}>{activeClientCount}</span>
          </div>
          <div className={styles.heroStatItem}>
            <span className={styles.heroStatLabel}>Open Escalations</span>
            <span className={styles.heroStatValue}>{openEscalationsCount}</span>
          </div>
        </div>
      </header>

      {errorMsg ? (
        <div role="alert" className={`${styles.feedbackBanner} ${styles.feedbackError}`}>
          <span>{errorMsg}</span>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => setErrorMsg(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {successMsg ? (
        <div role="status" className={`${styles.feedbackBanner} ${styles.feedbackSuccess}`}>
          <span>{successMsg}</span>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => setSuccessMsg(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <nav className={styles.tabBar} role="tablist" aria-label="Project Client Hub sections">
        {SECTION_TABS.map((tab, idx) => {
          const isSelected = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              id={`hub-detail-tab-${tab.id}`}
              aria-selected={isSelected}
              aria-controls={`hub-detail-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              className={`${styles.tabButton} ${isSelected ? styles.tabButtonActive : ''}`}
              onClick={() => handleSelectSection(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      <div
        role="tabpanel"
        id={`hub-detail-panel-${activeSection}`}
        aria-labelledby={`hub-detail-tab-${activeSection}`}
      >
        {activeSection === 'overview' ? (
          <div className={styles.overviewGrid}>
            <div className={styles.columnStack}>
              <section className={styles.surfaceCard}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>Portal Activation &amp; Kill Switch</h2>
                  <span
                    className={`${styles.statusPill} ${
                      hubEnabled ? styles.statusPillActive : styles.statusPillDisabled
                    }`}
                  >
                    {hubEnabled ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
                <p className={styles.cardDesc}>
                  Disabling the Client Hub immediately revokes active external client sessions
                  and locks portal access until re-enabled by a Super Admin.
                </p>

                <div className={styles.controlRow}>
                  <div className={styles.controlMeta}>
                    <span className={styles.controlLabel}>Portal Access</span>
                    <span className={styles.controlHint}>
                      Last activated: {formatTimestamp(detail.project.hub_enabled_at)}
                    </span>
                  </div>

                  {isSuperAdmin ? (
                    hubEnabled ? (
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        disabled={isPending}
                        onClick={() => setShowKillSwitchModal(true)}
                      >
                        Disable Hub (Kill Switch)
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        disabled={isPending}
                        onClick={() =>
                          handleSaveGovernance(true, dlpMode, canSeeFullTeamNames)
                        }
                      >
                        Activate Client Hub
                      </button>
                    )
                  ) : (
                    <span className={styles.controlHint}>Super Admin required</span>
                  )}
                </div>
              </section>

              <section className={styles.surfaceCard}>
                <h2 className={styles.cardTitle}>DLP &amp; Identity Governance</h2>

                <div className={styles.controlRow}>
                  <div className={styles.controlMeta}>
                    <label htmlFor="dlp-mode-select" className={styles.controlLabel}>
                      DLP Enforcement Mode
                    </label>
                    <span className={styles.controlHint}>
                      Controls whether off-platform contact attempts are redacted or flagged.
                    </span>
                  </div>
                  <select
                    id="dlp-mode-select"
                    className={styles.selectInput}
                    value={dlpMode}
                    disabled={!isSuperAdmin || isPending}
                    onChange={(e) => {
                      const nextMode: HubDlpClientMode =
                        e.target.value === 'flag_and_alert' ? 'flag_and_alert' : 'hard_redact';
                      handleSaveGovernance(hubEnabled, nextMode, canSeeFullTeamNames);
                    }}
                  >
                    <option value="hard_redact">Hard Redact (Block &amp; Mask)</option>
                    <option value="flag_and_alert">Flag &amp; Alert Only</option>
                  </select>
                </div>

                <div className={styles.controlRow}>
                  <div className={styles.controlMeta}>
                    <label htmlFor="team-names-toggle" className={styles.controlLabel}>
                      Show Full Team Names to Client
                    </label>
                    <span className={styles.controlHint}>
                      When off, clients see role aliases instead of internal staff full names.
                    </span>
                  </div>
                  <label
                    htmlFor="team-names-toggle"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      minWidth: 44,
                      minHeight: 44,
                      cursor: !isSuperAdmin || isPending ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <input
                      id="team-names-toggle"
                      type="checkbox"
                      checked={canSeeFullTeamNames}
                      disabled={!isSuperAdmin || isPending}
                      onChange={(e) =>
                        handleSaveGovernance(hubEnabled, dlpMode, e.target.checked)
                      }
                      style={{ width: 20, height: 20, accentColor: '#ea002a', cursor: 'inherit' }}
                    />
                  </label>
                </div>
              </section>
            </div>

            <div className={styles.columnStack}>
              <section className={styles.surfaceCard}>
                <h2 className={styles.cardTitle}>Portal URL &amp; Quick Launch</h2>
                <div className={styles.urlBox}>
                  <span className={styles.monoText}>/hub/{detail.project.project_code}</span>
                  <div className={styles.actionCluster}>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => void handleCopyPortalUrl()}
                    >
                      {portalUrlCopied ? 'Copied URL' : 'Copy URL'}
                    </button>
                    <Link
                      href={`/hub/${detail.project.project_code}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.primaryBtn}
                      style={{ textDecoration: 'none' }}
                    >
                      Open Portal &#8599;
                    </Link>
                  </div>
                </div>
              </section>

              <section className={styles.surfaceCard}>
                <h2 className={styles.cardTitle}>Project Snapshot</h2>
                <dl className={styles.snapshotList}>
                  <div className={styles.snapshotItem}>
                    <dt>Client</dt>
                    <dd>{detail.project.client_name}</dd>
                  </div>
                  <div className={styles.snapshotItem}>
                    <dt>Company</dt>
                    <dd>{detail.project.company || 'Not specified'}</dd>
                  </div>
                  <div className={styles.snapshotItem}>
                    <dt>Delivery Stage</dt>
                    <dd>{formatStageLabel(detail.project.delivery_stage)}</dd>
                  </div>
                  <div className={styles.snapshotItem}>
                    <dt>Client Progress</dt>
                    <dd>{detail.project.client_progress_percent}%</dd>
                  </div>
                  <div className={styles.snapshotItem}>
                    <dt>Active Client Seats</dt>
                    <dd>{activeClientCount}</dd>
                  </div>
                  <div className={styles.snapshotItem}>
                    <dt>Active Staff Members</dt>
                    <dd>{activeStaffCount}</dd>
                  </div>
                  <div className={styles.snapshotItem}>
                    <dt>Open Escalations</dt>
                    <dd>{openEscalationsCount}</dd>
                  </div>
                  <div className={styles.snapshotItem}>
                    <dt>Unreviewed DLP</dt>
                    <dd>{unreviewedDlpCount}</dd>
                  </div>
                </dl>
              </section>
            </div>
          </div>
        ) : null}

        {activeSection === 'users' ? (
          <div className={styles.columnStack}>
            {latestCredentials ? (
              <HubInviteCard
                credentials={latestCredentials}
                clientName={latestCredName}
                onDismiss={() => setLatestCredentials(null)}
              />
            ) : null}

            <section className={styles.surfaceCard}>
              <div className={styles.cardHeader}>
                <div>
                  <h2 className={styles.cardTitle}>Client Seat Roster</h2>
                  <p className={styles.cardDesc}>
                    Manage external client access, #financials visibility, SLA escalation rights,
                    and admin-issued passwords.
                  </p>
                </div>
                {isSuperAdmin ? (
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => setShowAddUserModal(true)}
                  >
                    + Add Client User
                  </button>
                ) : null}
              </div>

              {clientSeats.length === 0 ? (
                <div className={styles.emptyState}>
                  No external client seats have been provisioned for this project yet.
                </div>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.rosterTable}>
                    <thead>
                      <tr>
                        <th>Client User</th>
                        <th>Seat Role</th>
                        <th>Permissions</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clientSeats.map((seat) => {
                        const draft = seatDrafts[seat.id] ?? {
                          memberRole:
                            seat.member_role === 'client_primary'
                              ? 'client_primary'
                              : 'client_stakeholder',
                          canAccessFinancials: seat.can_access_financials,
                          canFileEscalations: seat.can_file_escalations,
                        };
                        const isPrimary = draft.memberRole === 'client_primary';

                        return (
                          <tr key={seat.id}>
                            <td>
                              <div className={styles.seatIdentity}>
                                <span className={styles.seatName}>
                                  {seat.full_name || seat.public_display_alias}
                                </span>
                                <span className={styles.seatEmail}>
                                  {seat.email || 'No email'} &middot; Alias:{' '}
                                  {seat.public_display_alias}
                                </span>
                              </div>
                            </td>

                            <td>
                              <select
                                aria-label={`Seat role for ${seat.full_name || seat.public_display_alias}`}
                                className={styles.selectInput}
                                value={draft.memberRole}
                                disabled={!isSuperAdmin || isPending}
                                onChange={(e) => {
                                  const nextRole =
                                    e.target.value === 'client_primary'
                                      ? 'client_primary'
                                      : 'client_stakeholder';
                                  setSeatDrafts((prev) => ({
                                    ...prev,
                                    [seat.id]: {
                                      memberRole: nextRole,
                                      canAccessFinancials:
                                        nextRole === 'client_primary'
                                          ? true
                                          : prev[seat.id]?.canAccessFinancials ?? false,
                                      canFileEscalations:
                                        nextRole === 'client_primary'
                                          ? true
                                          : prev[seat.id]?.canFileEscalations ?? true,
                                    },
                                  }));
                                }}
                              >
                                <option value="client_primary">Client Primary</option>
                                <option value="client_stakeholder">Client Stakeholder</option>
                              </select>
                            </td>

                            <td>
                              <div className={styles.permStack}>
                                <label className={styles.permCheck}>
                                  <input
                                    type="checkbox"
                                    checked={isPrimary ? true : draft.canAccessFinancials}
                                    disabled={!isSuperAdmin || isPrimary || isPending}
                                    onChange={(e) =>
                                      setSeatDrafts((prev) => ({
                                        ...prev,
                                        [seat.id]: {
                                          ...draft,
                                          canAccessFinancials: e.target.checked,
                                        },
                                      }))
                                    }
                                  />
                                  <span>#financials</span>
                                </label>
                                <label className={styles.permCheck}>
                                  <input
                                    type="checkbox"
                                    checked={isPrimary ? true : draft.canFileEscalations}
                                    disabled={!isSuperAdmin || isPrimary || isPending}
                                    onChange={(e) =>
                                      setSeatDrafts((prev) => ({
                                        ...prev,
                                        [seat.id]: {
                                          ...draft,
                                          canFileEscalations: e.target.checked,
                                        },
                                      }))
                                    }
                                  />
                                  <span>SLA escalations</span>
                                </label>
                              </div>
                            </td>

                            <td>
                              <span
                                className={`${styles.statusPill} ${
                                  seat.status === 'active'
                                    ? styles.statusPillActive
                                    : styles.statusPillDisabled
                                }`}
                              >
                                {seat.status === 'active'
                                  ? 'Active'
                                  : `Revoked ${seat.revoked_at ? formatTimestamp(seat.revoked_at) : ''}`}
                              </span>
                            </td>

                            <td>
                              {isSuperAdmin ? (
                                <div className={styles.actionCluster}>
                                  <button
                                    type="button"
                                    className={styles.secondaryBtn}
                                    disabled={isPending}
                                    onClick={() => handleSaveSeatPermissions(seat.id)}
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    className={styles.secondaryBtn}
                                    disabled={isPending}
                                    onClick={() => {
                                      setNewPassword(generateStrongHubPassword(14));
                                      setShowNewPassword(false);
                                      setPasswordTarget(seat);
                                    }}
                                  >
                                    Set New Password
                                  </button>
                                  {seat.status === 'active' ? (
                                    <button
                                      type="button"
                                      className={styles.dangerBtn}
                                      disabled={isPending}
                                      onClick={() => handleRevokeSeat(seat.id)}
                                    >
                                      Revoke
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      className={styles.primaryBtn}
                                      disabled={isPending}
                                      onClick={() => handleReactivateSeat(seat.id)}
                                    >
                                      Reactivate
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className={styles.controlHint}>Read-only</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        ) : null}

        {activeSection === 'chat' ? (
          <LiveChatMirrorTab
            projects={projectArray}
            selectedWorkId={workId}
            selectedChannelId={selectedChannelId}
            currentUserId={currentUserId}
            currentUserRole={currentUserRole}
            renderedAtMs={renderedAtMs}
            lockedWorkId={workId}
            onSelectProject={() => {}}
            onSelectChannel={(channelId) => {
              setSelectedChannelId(channelId);
              syncSectionUrl('chat', channelId);
            }}
          />
        ) : null}

        {activeSection === 'milestones' ? (
          <div className={styles.columnStack}>
            <section className={styles.surfaceCard}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Client Delivery Progress</h2>
                <span className={styles.heroStatValue}>
                  {detail.project.client_progress_percent}%
                </span>
              </div>
              <div
                className={styles.progressTrack}
                role="progressbar"
                aria-valuenow={detail.project.client_progress_percent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={styles.progressFill}
                  style={{
                    width: `${Math.min(100, Math.max(0, detail.project.client_progress_percent))}%`,
                  }}
                />
              </div>
            </section>

            <section className={styles.surfaceCard}>
              <h2 className={styles.cardTitle}>Project Milestones</h2>
              {detail.project.milestones.length === 0 ? (
                <div className={styles.emptyState}>
                  No milestones configured for this project yet.
                </div>
              ) : (
                <div className={styles.milestoneList}>
                  {detail.project.milestones.map((ms) => (
                    <div key={ms.id} className={styles.milestoneRow}>
                      <div className={styles.controlMeta}>
                        <span className={styles.controlLabel}>{ms.title}</span>
                        <span className={styles.controlHint}>
                          {ms.due_date ? `Due ${ms.due_date}` : 'No due date'}
                          {typeof ms.weight_percent === 'number'
                            ? ` · Weight ${ms.weight_percent}%`
                            : ''}
                        </span>
                      </div>
                      <span
                        className={`${styles.statusPill} ${
                          ms.status === 'completed'
                            ? styles.statusPillActive
                            : ms.status === 'in_progress'
                              ? styles.statusPillWarn
                              : styles.statusPillNeutral
                        }`}
                      >
                        {ms.status.replace('_', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className={styles.surfaceCard}>
              <h2 className={styles.cardTitle}>Client-Visible Deliverable Sign-offs</h2>
              {clientVisibleTasks.length === 0 ? (
                <div className={styles.emptyState}>
                  No client-visible deliverables have been published yet.
                </div>
              ) : (
                <div className={styles.taskList}>
                  {clientVisibleTasks.map((task) => {
                    const statusClass =
                      task.status === 'client_approved'
                        ? styles.statusPillActive
                        : task.status === 'revision_requested'
                          ? styles.statusPillDisabled
                          : task.status === 'client_approval'
                            ? styles.statusPillWarn
                            : styles.statusPillNeutral;

                    return (
                      <div key={task.id} className={styles.taskRow}>
                        <div className={styles.controlMeta}>
                          <span className={styles.controlLabel}>{task.title}</span>
                          <span className={styles.controlHint}>
                            Milestone: {milestoneTitleMap.get(task.milestone_id) ?? 'General'} &middot;{' '}
                            Updated {formatTimestamp(task.updated_at)}
                          </span>
                          {task.revision_feedback ? (
                            <span className={styles.controlHint}>
                              Revision note: {task.revision_feedback}
                            </span>
                          ) : null}
                        </div>

                        <div className={styles.actionCluster}>
                          {task.deliverable_drive_url ? (
                            <a
                              href={task.deliverable_drive_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={styles.secondaryLink}
                            >
                              Drive Asset &#8599;
                            </a>
                          ) : null}
                          <span className={`${styles.statusPill} ${statusClass}`}>
                            {formatTaskStatusLabel(task.status)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : null}

        {activeSection === 'governance' ? (
          <div className={styles.governanceStack}>
            <section>
              <h2 className={styles.governanceSectionTitle}>SLA Escalations</h2>
              <SlaEscalationsTab
                escalations={detail.escalations}
                projects={projectArray}
                assignees={detail.assignees}
                isSuperAdmin={isSuperAdmin}
                initialNowMs={renderedAtMs}
                onJumpToChat={(_wId, channelId) => {
                  setSelectedChannelId(channelId ?? null);
                  setActiveSection('chat');
                  syncSectionUrl('chat', channelId ?? null);
                }}
                onDataMutated={refreshPageData}
              />
            </section>

            <section>
              <h2 className={styles.governanceSectionTitle}>DLP Compliance &amp; Whitelist</h2>
              <DlpComplianceTab
                incidents={detail.incidents}
                whitelist={detail.whitelist}
                projects={projectArray}
                onJumpToChat={(_wId, channelId) => {
                  setSelectedChannelId(channelId ?? null);
                  setActiveSection('chat');
                  syncSectionUrl('chat', channelId ?? null);
                }}
                onDataMutated={refreshPageData}
              />
            </section>

            <section>
              <h2 className={styles.governanceSectionTitle}>Project Audit Trail</h2>
              <AuditLogTab
                projects={projectArray}
                initialWorkId={workId}
                initialEntries={initialAuditEntries}
              />
            </section>
          </div>
        ) : null}
      </div>

      {showAddUserModal ? (
        <AddClientUserModal
          isOpen={showAddUserModal}
          workId={workId}
          projectCode={detail.project.project_code}
          onClose={() => setShowAddUserModal(false)}
          onProvisioned={refreshPageData}
        />
      ) : null}

      {showKillSwitchModal ? (
        <div
          className={styles.modalOverlayNested}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isPending) {
              setShowKillSwitchModal(false);
            }
          }}
        >
          <div
            ref={killSwitchDialogRef}
            className={styles.modalCard}
            role="dialog"
            aria-modal="true"
            aria-labelledby="kill-switch-modal-title"
          >
            <h2 id="kill-switch-modal-title" className={styles.cardTitle}>
              Disable Client Hub for {detail.project.project_code}?
            </h2>
            <p className={styles.cardDesc}>
              This immediately terminates active client sessions and blocks external login for{' '}
              <strong>{detail.project.company || detail.project.client_name}</strong>. You can
              re-enable the Hub at any time.
            </p>
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={isPending}
                onClick={() => setShowKillSwitchModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.dangerBtn}
                disabled={isPending}
                onClick={() => handleSaveGovernance(false, dlpMode, canSeeFullTeamNames)}
              >
                {isPending ? 'Disabling...' : 'Confirm Kill Switch'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {passwordTarget ? (
        <div
          className={styles.modalOverlayNested}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isPending) {
              setPasswordTarget(null);
            }
          }}
        >
          <div
            ref={passwordModalRef}
            className={styles.modalCard}
            role="dialog"
            aria-modal="true"
            aria-labelledby="set-password-modal-title"
          >
            <h2 id="set-password-modal-title" className={styles.cardTitle}>
              Set New Password
            </h2>
            <p className={styles.cardDesc}>
              Rotate Hub password for{' '}
              <strong>{passwordTarget.full_name || passwordTarget.public_display_alias}</strong> (
              {passwordTarget.email || 'No email'}).
            </p>
            <form onSubmit={handleIssuePasswordReset} className={styles.columnStack}>
              <div className={styles.passwordRow}>
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={10}
                  maxLength={128}
                  aria-label="New client Hub password"
                  className={`${styles.textInput} ${styles.passwordInput}`}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setShowNewPassword((prev) => !prev)}
                >
                  {showNewPassword ? 'Hide' : 'Reveal'}
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setNewPassword(generateStrongHubPassword(14))}
                >
                  Generate
                </button>
              </div>
              <div className={styles.modalActions}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={isPending}
                  onClick={() => setPasswordTarget(null)}
                >
                  Cancel
                </button>
                <button type="submit" className={styles.primaryBtn} disabled={isPending}>
                  {isPending ? 'Updating...' : 'Save New Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
