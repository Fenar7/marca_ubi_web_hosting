'use client';

/**
 * @file ClientHubDetailClient.tsx
 * @description V4 Dedicated 2-Column Executive Project Console (`/admin/client-hub/[workId]`).
 *              Pairs a 280px sticky Obsidian project identity rail and vertical workspace
 *              navigation (`overview`, `users`, `chat`, `milestones`, `governance`, `audit`)
 *              with a multi-module Command Overview stage and full-fidelity operational sub-views.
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
  ProjectChannelPreviewItem,
  WorkMemberRole,
  WorkMemberStatus,
  WorkTaskStatus,
} from '@/types/client-hub';
import type { ClientWorkDeliveryStage, ClientWorkMilestone } from '@/types/crm';
import '@/app/hub/styles/hub-tokens.scss';
import styles from './ClientHubDetail.module.scss';

export type ClientHubDetailSection =
  | 'overview'
  | 'users'
  | 'chat'
  | 'milestones'
  | 'governance'
  | 'audit';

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
  channelPreviews: ProjectChannelPreviewItem[];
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

interface WorkspaceNavItem {
  id: ClientHubDetailSection;
  label: string;
  badge?: number;
  alertWhenPositive?: boolean;
}

const PROGRESS_RING_RADIUS = 21;
const PROGRESS_RING_CIRCUMFERENCE = 2 * Math.PI * PROGRESS_RING_RADIUS;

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

function formatChannelEnclaveLabel(channelType: string): string {
  switch (channelType) {
    case 'public_project':
      return 'Client & Team';
    case 'team_internal':
      return 'Internal Only';
    case 'super_admin_client_only':
      return 'Executive Financials';
    case 'direct_monitored':
      return 'Monitored DM';
    default:
      return 'Project Channel';
  }
}

function formatAuditActionLabel(action: string): string {
  return action
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function getInitials(name: string | null, fallback: string): string {
  const source = (name || fallback).trim();
  if (!source) return 'CU';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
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

function computeMilestoneProgress(
  milestone: ClientWorkMilestone,
  tasks: SingleProjectHubTaskItem[]
): number {
  const linked = tasks.filter((t) => t.milestone_id === milestone.id);
  if (linked.length === 0) {
    if (milestone.status === 'completed') return 100;
    if (milestone.status === 'in_progress') return 50;
    return 0;
  }
  const doneCount = linked.filter(
    (t) => t.status === 'completed' || t.status === 'client_approved'
  ).length;
  return Math.round((doneCount / linked.length) * 100);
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

  function handleSelectSection(section: ClientHubDetailSection, channelId?: string | null): void {
    if (channelId !== undefined) {
      setSelectedChannelId(channelId);
    }
    setActiveSection(section);
    syncSectionUrl(section, section === 'chat' ? (channelId ?? selectedChannelId) : null);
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

  const totalUnreadMessages = useMemo(
    () => detail.channelPreviews.reduce((sum, ch) => sum + ch.unread_count, 0),
    [detail.channelPreviews]
  );

  const clientVisibleTasks = useMemo(
    () => detail.tasks.filter((t) => t.is_client_visible),
    [detail.tasks]
  );

  const pendingSignOffsCount = useMemo(
    () =>
      clientVisibleTasks.filter(
        (t) => t.status === 'client_approval' || t.status === 'revision_requested'
      ).length,
    [clientVisibleTasks]
  );

  const approvedSignOffsCount = useMemo(
    () => clientVisibleTasks.filter((t) => t.status === 'client_approved').length,
    [clientVisibleTasks]
  );

  const completedMilestonesCount = useMemo(
    () => detail.project.milestones.filter((ms) => ms.status === 'completed').length,
    [detail.project.milestones]
  );

  const navItems: WorkspaceNavItem[] = useMemo(
    () => [
      { id: 'overview', label: 'Command Overview' },
      { id: 'users', label: 'Users & Passwords', badge: activeClientCount },
      {
        id: 'milestones',
        label: 'Milestones & Sign-Offs',
        badge: pendingSignOffsCount,
        alertWhenPositive: true,
      },
      {
        id: 'governance',
        label: 'Escalations & DLP',
        badge: openEscalationsCount + unreviewedDlpCount,
        alertWhenPositive: true,
      },
      { id: 'audit', label: 'Audit Trail' },
    ],
    [
      activeClientCount,
      pendingSignOffsCount,
      openEscalationsCount,
      unreviewedDlpCount,
    ]
  );

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, idx: number): void {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      nextIndex = (idx + 1) % navItems.length;
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      nextIndex = (idx - 1 + navItems.length) % navItems.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = navItems.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const targetTab = navItems[nextIndex];
      handleSelectSection(targetTab.id);
      tabRefs.current[nextIndex]?.focus();
    }
  }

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
      unread_client_messages_count: totalUnreadMessages,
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
      totalUnreadMessages,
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

  const clampedProgress = Math.min(100, Math.max(0, detail.project.client_progress_percent));
  const ringOffset =
    PROGRESS_RING_CIRCUMFERENCE - (clampedProgress / 100) * PROGRESS_RING_CIRCUMFERENCE;
  const recentAuditSlice = useMemo(() => initialAuditEntries.slice(0, 5), [initialAuditEntries]);
  const queueTotal = openEscalationsCount + unreviewedDlpCount;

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
          : `Client Hub locked. ${res.data.revokedUserCount} active client session(s) terminated.`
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
    <div className={styles.pageShell} data-client-hub-workspace="true">
      <div className={styles.consoleShell}>
        <aside className={styles.leftRail} aria-label="Project identity and workspace navigation">
          <Link href="/admin/client-hub" className={styles.backLink}>
            &larr; All Portals
          </Link>

          <section className={styles.obsidianIdentityCard} aria-label="Project identity">
            <div className={styles.identityTopRow}>
              <span className={styles.projectCodeChip}>{detail.project.project_code}</span>
              <span
                className={`${styles.identityStatusPill} ${
                  hubEnabled ? styles.identityStatusLive : styles.identityStatusLocked
                }`}
              >
                <span className={styles.identityStatusDot} aria-hidden="true" />
                {hubEnabled ? 'Live' : 'Locked'}
              </span>
            </div>

            <div className={styles.identityTitles}>
              <h1 className={styles.identityCompany}>
                {detail.project.company || detail.project.client_name}
              </h1>
              <p className={styles.identityContact}>Primary: {detail.project.client_name}</p>
            </div>

            <div className={styles.identityProgressRow}>
              <div className={styles.progressRingWrap}>
                <svg className={styles.progressRingSvg} viewBox="0 0 52 52" aria-hidden="true">
                  <circle className={styles.progressRingTrack} cx={26} cy={26} r={PROGRESS_RING_RADIUS} />
                  <circle
                    className={styles.progressRingValue}
                    cx={26}
                    cy={26}
                    r={PROGRESS_RING_RADIUS}
                    stroke={hubEnabled ? '#10b981' : '#ea002a'}
                    strokeDasharray={PROGRESS_RING_CIRCUMFERENCE}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <span className={styles.progressRingLabel}>{clampedProgress}%</span>
              </div>

              <div className={styles.identityStageMeta}>
                <span className={styles.identityStageEyebrow}>Delivery Stage</span>
                <span className={styles.identityStageValue}>
                  {formatStageLabel(detail.project.delivery_stage)}
                </span>
              </div>
            </div>
          </section>

          <div className={styles.railGroup}>
            <span className={styles.railGroupLabel}>Workspace</span>
            <nav
              className={styles.railNav}
              role="tablist"
              aria-orientation="vertical"
              aria-label="Project Client Hub sections"
            >
              {navItems.map((item, idx) => {
                const isSelected = activeSection === item.id;
                const showAlertBadge = Boolean(item.alertWhenPositive && (item.badge ?? 0) > 0);
                return (
                  <button
                    key={item.id}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`hub-detail-tab-${item.id}`}
                    aria-selected={isSelected}
                    aria-controls={`hub-detail-panel-${item.id}`}
                    tabIndex={isSelected ? 0 : -1}
                    className={`${styles.railNavItem} ${isSelected ? styles.railNavItemActive : ''}`}
                    onClick={() => handleSelectSection(item.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  >
                    <span className={styles.railNavLabel}>{item.label}</span>
                    {typeof item.badge === 'number' ? (
                      <span
                        className={`${styles.railNavBadge} ${
                          showAlertBadge ? styles.railNavBadgeAlert : ''
                        }`}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className={styles.railGroup}>
            <span className={styles.railGroupLabel}>Channels</span>
            <nav className={styles.railChannelTree} aria-label="Project Slack channels">
              {detail.channelPreviews.length === 0 ? (
                <button
                  type="button"
                  className={`${styles.railNavItem} ${
                    activeSection === 'chat' ? styles.railNavItemActive : ''
                  }`}
                  onClick={() => handleSelectSection('chat')}
                >
                  <span className={styles.railNavLabel}>Live Chat &amp; Channels</span>
                </button>
              ) : (
                detail.channelPreviews.map((ch, idx) => {
                  const isActiveChannel =
                    activeSection === 'chat' &&
                    (selectedChannelId === ch.channel_id || (!selectedChannelId && idx === 0));
                  const isDm = ch.channel_type === 'direct_monitored';
                  const isInternal = ch.channel_type === 'team_internal';
                  const isExec = ch.channel_type === 'super_admin_client_only';
                  const channelDisplay = isDm ? `@ ${ch.name || ch.slug}` : `# ${ch.slug}`;

                  return (
                    <button
                      key={ch.channel_id}
                      type="button"
                      className={`${styles.railNavItem} ${
                        isActiveChannel ? styles.railNavItemActive : ''
                      }`}
                      onClick={() => handleSelectSection('chat', ch.channel_id)}
                      title={`${channelDisplay} (${formatChannelEnclaveLabel(ch.channel_type)})`}
                    >
                      <span className={styles.railChannelNameWrap}>
                        <span className={styles.railNavLabel}>{channelDisplay}</span>
                        {isInternal ? (
                          <span className={styles.railEnclaveTag}>INT</span>
                        ) : isExec ? (
                          <span className={styles.railEnclaveTag}>EXEC</span>
                        ) : null}
                      </span>
                      {ch.unread_count > 0 ? (
                        <span className={`${styles.railNavBadge} ${styles.railNavBadgeAlert}`}>
                          {ch.unread_count}
                        </span>
                      ) : null}
                    </button>
                  );
                })
              )}
            </nav>
          </div>

          <div className={styles.railFooterLinks}>
            <Link
              href={`/hub/${detail.project.project_code}`}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.railFooterLink}
            >
              <span>Open Client Portal</span>
              <span aria-hidden="true">&#8599;</span>
            </Link>
            <Link href={`/admin/works/${workId}`} className={styles.railFooterLink}>
              <span>View in Works</span>
              <span aria-hidden="true">&rarr;</span>
            </Link>
          </div>
        </aside>

      <main className={styles.mainStage}>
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

        <div
          role="tabpanel"
          id={`hub-detail-panel-${activeSection}`}
          aria-labelledby={`hub-detail-tab-${activeSection}`}
          className={styles.tabpanel}
        >
          {activeSection === 'overview' ? (
            <div className={styles.columnStack}>
              <section
                className={`${styles.portalBanner} ${
                  hubEnabled ? styles.portalBannerLive : styles.portalBannerLocked
                }`}
                aria-label="Portal status and quick-switch"
              >
                <div className={styles.portalBannerInfo}>
                  <span className={styles.portalBannerEyebrow}>
                    {hubEnabled
                      ? `Portal Live · Activated ${formatTimestamp(detail.project.hub_enabled_at)}`
                      : 'Portal Locked · External client logins blocked'}
                  </span>
                  <div className={styles.portalBannerUrlRow}>
                    <span className={styles.portalBannerUrl}>
                      /hub/{detail.project.project_code}
                    </span>
                  </div>
                </div>

                <div className={styles.portalBannerActions}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => void handleCopyPortalUrl()}
                  >
                    {portalUrlCopied ? 'Copied URL' : 'Copy URL'}
                  </button>
                  {isSuperAdmin ? (
                    hubEnabled ? (
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        disabled={isPending}
                        onClick={() => setShowKillSwitchModal(true)}
                      >
                        Lock Portal (Kill Switch)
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
                  ) : null}
                </div>
              </section>

              <section className={styles.telemetryStrip} aria-label="Project Hub telemetry">
                <div className={`${styles.telemetryCell} ${styles.telemetryEmerald}`}>
                  <div className={styles.telemetryHeader}>
                    <span className={styles.telemetryLabel}>Client Progress</span>
                    <span className={`${styles.telemetryIconChip} ${styles.chipEmerald}`} aria-hidden="true">
                      <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                        <path
                          d="M2.5 8.5L6 12L13.5 4.5"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                  </div>
                  <span className={styles.telemetryValue}>{clampedProgress}%</span>
                  <span className={styles.telemetrySub}>
                    {completedMilestonesCount}/{detail.project.milestones.length} milestones complete
                  </span>
                </div>

                <div className={`${styles.telemetryCell} ${styles.telemetryIndigo}`}>
                  <div className={styles.telemetryHeader}>
                    <span className={styles.telemetryLabel}>Client Seats</span>
                    <span className={`${styles.telemetryIconChip} ${styles.chipIndigo}`} aria-hidden="true">
                      <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                        <circle cx="8" cy="5.5" r="2.75" stroke="currentColor" strokeWidth="1.6" />
                        <path
                          d="M3 13.5C3.6 10.9 5.5 9.75 8 9.75C10.5 9.75 12.4 10.9 13 13.5"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                  </div>
                  <span className={styles.telemetryValue}>{activeClientCount}</span>
                  <span className={styles.telemetrySub}>
                    {clientSeats.length} provisioned · {activeStaffCount} staff
                  </span>
                </div>

                <div className={`${styles.telemetryCell} ${styles.telemetryTeal}`}>
                  <div className={styles.telemetryHeader}>
                    <span className={styles.telemetryLabel}>Channel Activity</span>
                    <span className={`${styles.telemetryIconChip} ${styles.chipTeal}`} aria-hidden="true">
                      <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                        <path
                          d="M2.5 3.5H13.5V10.5H6.5L3 13V10.5H2.5V3.5Z"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                  </div>
                  <span className={styles.telemetryValue}>{detail.channelPreviews.length}</span>
                  <span className={styles.telemetrySub}>
                    {totalUnreadMessages} unread message{totalUnreadMessages === 1 ? '' : 's'}
                  </span>
                </div>

                <div
                  className={`${styles.telemetryCell} ${
                    queueTotal > 0 ? styles.telemetryCrimson : styles.telemetryAmber
                  }`}
                >
                  <div className={styles.telemetryHeader}>
                    <span className={styles.telemetryLabel}>SLA &amp; DLP Queue</span>
                    <span
                      className={`${styles.telemetryIconChip} ${
                        queueTotal > 0 ? styles.chipCrimson : styles.chipAmber
                      }`}
                      aria-hidden="true"
                    >
                      <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                        <path
                          d="M8 2.5L14 13H2L8 2.5Z"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinejoin="round"
                        />
                        <path d="M8 6.5V9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                      </svg>
                    </span>
                  </div>
                  <span className={styles.telemetryValue}>{queueTotal}</span>
                  <span className={styles.telemetrySub}>
                    {openEscalationsCount} escalation{openEscalationsCount === 1 ? '' : 's'} ·{' '}
                    {unreviewedDlpCount} DLP
                  </span>
                </div>
              </section>

              <div className={styles.commandGrid}>
                <div className={styles.columnStack}>
                  <section className={styles.surfaceCard}>
                    <div className={styles.cardHeader}>
                      <h2 className={styles.cardTitle}>Active Channels &amp; Latest Messages</h2>
                      <button
                        type="button"
                        className={styles.inlineActionBtn}
                        onClick={() => handleSelectSection('chat')}
                      >
                        Open Live Chat &rarr;
                      </button>
                    </div>

                    {detail.channelPreviews.length === 0 ? (
                      <div className={styles.emptyState}>
                        No active channels initialized for this project yet.
                      </div>
                    ) : (
                      <div className={styles.flatList}>
                        {detail.channelPreviews.map((ch) => (
                          <div key={ch.channel_id} className={styles.channelPreviewRow}>
                            <div className={styles.channelPreviewMain}>
                              <div className={styles.channelPreviewTop}>
                                <span className={styles.channelSlug}>#{ch.slug}</span>
                                <span className={styles.enclaveBadge}>
                                  {formatChannelEnclaveLabel(ch.channel_type)}
                                </span>
                                {ch.unread_count > 0 ? (
                                  <span className={styles.channelUnreadPill}>
                                    {ch.unread_count} unread
                                  </span>
                                ) : null}
                              </div>
                              <p className={styles.channelSnippet}>
                                {ch.last_message_preview
                                  ? `${ch.last_sender_alias ? `${ch.last_sender_alias}: ` : ''}${ch.last_message_preview}`
                                  : 'No messages posted in this channel yet.'}
                              </p>
                              <span className={styles.channelTimestamp}>
                                {ch.last_message_at
                                  ? formatTimestamp(ch.last_message_at)
                                  : 'Awaiting first message'}
                              </span>
                            </div>

                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              onClick={() => handleSelectSection('chat', ch.channel_id)}
                            >
                              Open Chat &rarr;
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className={styles.surfaceCard}>
                    <div className={styles.cardHeader}>
                      <h2 className={styles.cardTitle}>Milestones &amp; Deliverables Breakdown</h2>
                      <button
                        type="button"
                        className={styles.inlineActionBtn}
                        onClick={() => handleSelectSection('milestones')}
                      >
                        Manage Sign-Offs &rarr;
                      </button>
                    </div>

                    <div className={styles.signoffSummaryStrip}>
                      <span className={`${styles.statusPill} ${styles.statusPillActive}`}>
                        {approvedSignOffsCount} Approved
                      </span>
                      <span className={`${styles.statusPill} ${styles.statusPillWarn}`}>
                        {pendingSignOffsCount} Pending Sign-Off
                      </span>
                      <span className={`${styles.statusPill} ${styles.statusPillNeutral}`}>
                        {clientVisibleTasks.length} Client-Visible Tasks
                      </span>
                    </div>

                    {detail.project.milestones.length === 0 ? (
                      <div className={styles.emptyState}>
                        No milestones configured for this project yet.
                      </div>
                    ) : (
                      <div className={styles.flatList}>
                        {detail.project.milestones.map((ms) => {
                          const msPct = computeMilestoneProgress(ms, detail.tasks);
                          return (
                            <div key={ms.id} className={styles.milestoneOverviewRow}>
                              <div className={styles.milestoneOverviewTop}>
                                <span className={styles.controlLabel}>{ms.title}</span>
                                <span className={styles.channelTimestamp}>{msPct}%</span>
                              </div>
                              <div
                                className={styles.progressTrack}
                                role="progressbar"
                                aria-valuenow={msPct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-label={`${ms.title} progress`}
                              >
                                <div
                                  className={`${styles.progressFill} ${
                                    msPct === 100 ? styles.progressFillEmerald : ''
                                  }`}
                                  style={{ width: `${msPct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </div>

                <div className={styles.columnStack}>
                  <section className={styles.surfaceCard}>
                    <div className={styles.cardHeader}>
                      <h2 className={styles.cardTitle}>Client Seats &amp; Quick Invite</h2>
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
                        No external client seats provisioned yet.
                      </div>
                    ) : (
                      <div className={styles.flatList}>
                        {clientSeats.slice(0, 5).map((seat) => (
                          <div key={seat.id} className={styles.avatarSeatRow}>
                            <div className={styles.avatarSeatLeft}>
                              <span
                                className={`${styles.seatAvatar} ${
                                  seat.status !== 'active' ? styles.seatAvatarRevoked : ''
                                }`}
                                aria-hidden="true"
                              >
                                {getInitials(seat.full_name, seat.public_display_alias)}
                              </span>
                              <div className={styles.seatIdentity}>
                                <span className={styles.seatName}>
                                  {seat.full_name || seat.public_display_alias}
                                </span>
                                <span className={styles.controlHint}>
                                  {seat.member_role === 'client_primary'
                                    ? 'Client Primary'
                                    : 'Client Stakeholder'}
                                </span>
                              </div>
                            </div>
                            <span
                              className={`${styles.statusPill} ${
                                seat.status === 'active'
                                  ? styles.statusPillActive
                                  : styles.statusPillDisabled
                              }`}
                            >
                              {seat.status === 'active' ? 'Active' : 'Revoked'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className={styles.cardHeader}>
                      <span className={styles.controlHint}>
                        {activeClientCount} active of {clientSeats.length} seat(s)
                      </span>
                      <button
                        type="button"
                        className={styles.inlineActionBtn}
                        onClick={() => handleSelectSection('users')}
                      >
                        Manage Users &rarr;
                      </button>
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
                          Controls off-platform contact redaction vs. flagging.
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
                          When off, clients see role aliases instead of staff names.
                        </span>
                      </div>
                      <label
                        htmlFor="team-names-toggle"
                        className={`${styles.toggleHitbox} ${
                          !isSuperAdmin || isPending ? styles.toggleHitboxDisabled : ''
                        }`}
                      >
                        <input
                          id="team-names-toggle"
                          type="checkbox"
                          checked={canSeeFullTeamNames}
                          disabled={!isSuperAdmin || isPending}
                          onChange={(e) =>
                            handleSaveGovernance(hubEnabled, dlpMode, e.target.checked)
                          }
                        />
                      </label>
                    </div>
                  </section>

                  <section className={styles.surfaceCard}>
                    <div className={styles.cardHeader}>
                      <h2 className={styles.cardTitle}>Recent Project Audit Trail</h2>
                      <button
                        type="button"
                        className={styles.inlineActionBtn}
                        onClick={() => handleSelectSection('audit')}
                      >
                        View Full Log &rarr;
                      </button>
                    </div>

                    {recentAuditSlice.length === 0 ? (
                      <div className={styles.emptyState}>
                        No audit events recorded for this project yet.
                      </div>
                    ) : (
                      <div>
                        {recentAuditSlice.map((entry) => (
                          <div key={entry.id} className={styles.auditMiniRow}>
                            <span className={styles.auditMiniAction}>
                              {formatAuditActionLabel(entry.event_type)}
                            </span>
                            <span className={styles.auditMiniMeta}>
                              {entry.actor_name || 'System'} &middot;{' '}
                              {formatTimestamp(entry.created_at)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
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
              hideChannelRail
              controlledChannelId={selectedChannelId}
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
                  <span className={styles.heroStatValue}>{clampedProgress}%</span>
                </div>
                <div
                  className={styles.progressTrack}
                  role="progressbar"
                  aria-valuenow={clampedProgress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={styles.progressFill}
                    style={{ width: `${clampedProgress}%` }}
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
                              Milestone: {milestoneTitleMap.get(task.milestone_id) ?? 'General'}{' '}
                              &middot; Updated {formatTimestamp(task.updated_at)}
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
                    handleSelectSection('chat', channelId ?? null);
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
                    handleSelectSection('chat', channelId ?? null);
                  }}
                  onDataMutated={refreshPageData}
                />
              </section>
            </div>
          ) : null}

          {activeSection === 'audit' ? (
            <section>
              <h2 className={styles.governanceSectionTitle}>Project Audit Trail</h2>
              <AuditLogTab
                projects={projectArray}
                initialWorkId={workId}
                initialEntries={initialAuditEntries}
              />
            </section>
          ) : null}
        </div>
      </main>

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
              Lock Portal for {detail.project.project_code}?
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
                {isPending ? 'Locking...' : 'Confirm Kill Switch'}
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
    </div>
  );
}
