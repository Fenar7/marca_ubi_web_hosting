'use client';

/**
 * @file ClientHubShell.tsx
 * @description Unified 5-tab Control Center shell for `/admin/client-hub`.
 *              Renders the Obsidian Executive Hero Band with integrated 4-column
 *              telemetry, Super-Admin provisioning wizard trigger, frosted Audit
 *              Trail jump, and Swiss Editorial Underline Tabs (`All Portals`,
 *              `Live Chat Desk`, `SLA Escalations`, `DLP Compliance`, `Audit Trail`)
 *              with WAI-ARIA keyboard navigation and URL query sync.
 * @module admin/client-hub/ClientHubShell
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import '@/app/hub/styles/hub-tokens.scss';
import type {
  HubAgencyAssigneeOption,
  HubAuditLogEntry,
  HubControlCenterProjectRow,
  HubDlpIncidentRow,
  HubDlpWhitelistItem,
  HubEscalationItem,
} from '@/types/client-hub';
import { ProjectHubsTab } from './components/ProjectHubsTab';
import styles from './ClientHub.module.scss';

function TabPanelSkeleton(): React.ReactElement {
  return <div className={styles.skeletonBody} aria-busy="true" aria-label="Loading tab content" />;
}

const LiveChatMirrorTab = dynamic(
  () => import('./components/LiveChatMirrorTab').then((mod) => mod.LiveChatMirrorTab),
  { ssr: false, loading: () => <TabPanelSkeleton /> }
);
const SlaEscalationsTab = dynamic(
  () => import('./components/SlaEscalationsTab').then((mod) => mod.SlaEscalationsTab),
  { ssr: false, loading: () => <TabPanelSkeleton /> }
);
const DlpComplianceTab = dynamic(
  () => import('./components/DlpComplianceTab').then((mod) => mod.DlpComplianceTab),
  { ssr: false, loading: () => <TabPanelSkeleton /> }
);
const AuditLogTab = dynamic(
  () => import('./components/AuditLogTab').then((mod) => mod.AuditLogTab),
  { ssr: false, loading: () => <TabPanelSkeleton /> }
);

const ClientHubGuidedWizardModal = dynamic(
  () =>
    import('@/app/admin/components/client-hub/ClientHubGuidedWizardModal').then(
      (mod) => mod.ClientHubGuidedWizardModal
    ),
  { ssr: false }
);

export type ClientHubTabId = 'projects' | 'chat' | 'escalations' | 'dlp' | 'audit';

const TAB_ITEMS: ReadonlyArray<{ id: ClientHubTabId; label: string }> = [
  { id: 'projects', label: 'All Portals' },
  { id: 'chat', label: 'Live Chat Desk' },
  { id: 'escalations', label: 'SLA Escalations' },
  { id: 'dlp', label: 'DLP Compliance' },
  { id: 'audit', label: 'Audit Trail' },
];

const ARC_SIZE = 28;
const ARC_STROKE = 3;
const ARC_RADIUS = (ARC_SIZE - ARC_STROKE * 2) / 2;
const ARC_CIRCUMFERENCE = 2 * Math.PI * ARC_RADIUS;

function ActivePortalMiniArc({
  activeCount,
  totalCount,
}: {
  activeCount: number;
  totalCount: number;
}): React.ReactElement {
  const ratio = totalCount > 0 ? Math.min(1, Math.max(0, activeCount / totalCount)) : 0;
  const dashOffset = ARC_CIRCUMFERENCE * (1 - ratio);

  return (
    <svg
      width={ARC_SIZE}
      height={ARC_SIZE}
      viewBox={`0 0 ${ARC_SIZE} ${ARC_SIZE}`}
      className={styles.miniArcSvg}
      aria-hidden="true"
    >
      <circle
        cx={ARC_SIZE / 2}
        cy={ARC_SIZE / 2}
        r={ARC_RADIUS}
        fill="none"
        stroke="#e5e7eb"
        strokeWidth={ARC_STROKE}
      />
      <circle
        cx={ARC_SIZE / 2}
        cy={ARC_SIZE / 2}
        r={ARC_RADIUS}
        fill="none"
        stroke="#4f46e5"
        strokeWidth={ARC_STROKE}
        strokeLinecap="round"
        strokeDasharray={ARC_CIRCUMFERENCE}
        strokeDashoffset={dashOffset}
        transform={`rotate(-90 ${ARC_SIZE / 2} ${ARC_SIZE / 2})`}
      />
    </svg>
  );
}

function PortalsScorecardIcon(): React.ReactElement {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x={3} y={3} width={7} height={7} rx={1.5} />
      <rect x={14} y={3} width={7} height={7} rx={1.5} />
      <rect x={3} y={14} width={7} height={7} rx={1.5} />
      <rect x={14} y={14} width={7} height={7} rx={1.5} />
    </svg>
  );
}

function SeatsScorecardIcon(): React.ReactElement {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx={9} cy={7} r={4} />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function ChannelsScorecardIcon(): React.ReactElement {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function ShieldScorecardIcon(): React.ReactElement {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="M12 8v4" />
      <path d="M12 16h.01" />
    </svg>
  );
}

function PlusIcon(): React.ReactElement {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function AuditTrailIcon(): React.ReactElement {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 8v4l3 3" />
      <circle cx={12} cy={12} r={9} />
    </svg>
  );
}

export interface ClientHubShellProps {
  currentUserId: string;
  currentUserRole: string;
  initialTab: ClientHubTabId;
  initialWorkId: string;
  initialChannelId: string | null;
  renderedAtMs: number;
  projects: HubControlCenterProjectRow[];
  escalations: HubEscalationItem[];
  incidents: HubDlpIncidentRow[];
  whitelist: HubDlpWhitelistItem[];
  assignees: HubAgencyAssigneeOption[];
  initialAuditEntries: HubAuditLogEntry[];
}

export function ClientHubShell({
  currentUserId,
  currentUserRole,
  initialTab,
  initialWorkId,
  initialChannelId,
  renderedAtMs,
  projects,
  escalations,
  incidents,
  whitelist,
  assignees,
  initialAuditEntries,
}: ClientHubShellProps): React.ReactElement {
  const router = useRouter();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [activeTab, setActiveTab] = useState<ClientHubTabId>(initialTab);
  const [selectedWorkId, setSelectedWorkId] = useState<string>(
    initialWorkId || projects[0]?.work_id || ''
  );
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(initialChannelId);
  const [wizardOpen, setWizardOpen] = useState(false);

  const isSuperAdmin = currentUserRole === 'admin';

  const syncUrl = useCallback(
    (nextTab: ClientHubTabId, nextWorkId: string, nextChannelId: string | null) => {
      const params = new URLSearchParams();
      params.set('tab', nextTab);
      if (nextWorkId) params.set('workId', nextWorkId);
      if (nextChannelId && nextTab === 'chat') params.set('channelId', nextChannelId);
      const nextUrl = `/admin/client-hub?${params.toString()}`;
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', nextUrl);
      }
    },
    []
  );

  const handleSelectProject = useCallback(
    (workId: string) => {
      setSelectedWorkId(workId);
      setSelectedChannelId(null);
      syncUrl('chat', workId, null);
    },
    [syncUrl]
  );

  const handleSelectChannel = useCallback(
    (channelId: string | null) => {
      setSelectedChannelId(channelId);
      syncUrl('chat', selectedWorkId, channelId);
    },
    [selectedWorkId, syncUrl]
  );

  const handleSelectTab = useCallback(
    (nextTab: ClientHubTabId) => {
      setActiveTab(nextTab);
      syncUrl(nextTab, selectedWorkId, selectedChannelId);
    },
    [selectedWorkId, selectedChannelId, syncUrl]
  );

  const handleJumpToChat = useCallback(
    (workId: string, channelId?: string | null) => {
      setSelectedWorkId(workId);
      setSelectedChannelId(channelId ?? null);
      setActiveTab('chat');
      syncUrl('chat', workId, channelId ?? null);
    },
    [syncUrl]
  );

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number): void {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % TAB_ITEMS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + TAB_ITEMS.length) % TAB_ITEMS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = TAB_ITEMS.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const targetTab = TAB_ITEMS[nextIndex];
      handleSelectTab(targetTab.id);
      tabRefs.current[nextIndex]?.focus();
    }
  }

  const metrics = useMemo(() => {
    const activeHubs = projects.filter((p) => p.hub_enabled).length;
    const clientSeats = projects.reduce((sum, p) => sum + p.active_client_seats, 0);
    const staffSeats = projects.reduce((sum, p) => sum + p.active_staff_members, 0);
    const provisionedSeats = clientSeats + staffSeats;
    const unreadThreads = projects.reduce((sum, p) => sum + p.unread_client_messages_count, 0);
    const openEscCount = escalations.filter((e) => e.status !== 'resolved').length;
    const unreviewedDlpCount = incidents.filter((i) => !i.reviewed_at).length;
    const governanceTotal = openEscCount + unreviewedDlpCount;

    return {
      activeHubs,
      clientSeats,
      staffSeats,
      provisionedSeats,
      unreadThreads,
      openEscCount,
      unreviewedDlpCount,
      governanceTotal,
    };
  }, [projects, escalations, incidents]);

  const hasGovernanceAlert = metrics.governanceTotal > 0;
  const isGovernanceCritical = metrics.openEscCount > 0;
  const governanceTargetTab: ClientHubTabId =
    metrics.openEscCount === 0 && metrics.unreviewedDlpCount > 0 ? 'dlp' : 'escalations';
  const clientSeatPct =
    metrics.provisionedSeats > 0
      ? Math.round((metrics.clientSeats / metrics.provisionedSeats) * 100)
      : 0;
  const governanceHealthPct = hasGovernanceAlert
    ? Math.max(18, 100 - Math.min(82, metrics.governanceTotal * 12))
    : 100;

  return (
    <div className={styles.workspace} data-client-hub-workspace="true">
      <header className={styles.headerRail} aria-label="Client Hub Executive Overview">
        <div className={styles.headerCopy}>
          <h1 className={styles.title}>Client Hub Control Center</h1>
          <p className={styles.subtitle}>
            Portfolio oversight for client portals, live channel messaging, SLA escalations,
            DLP compliance, and audit trails.
          </p>
        </div>

        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.auditJumpBtn}
            onClick={() => handleSelectTab('audit')}
          >
            <AuditTrailIcon />
            <span>Audit Trail</span>
          </button>

          {isSuperAdmin && (
            <button
              type="button"
              className={styles.wizardBtn}
              onClick={() => setWizardOpen(true)}
            >
              <PlusIcon />
              <span>Provision New Hub</span>
            </button>
          )}
        </div>
      </header>

      <section className={styles.scorecardStrip} aria-label="Control Center telemetry metrics">
        <button
          type="button"
          className={`${styles.scorecard} ${styles.scorecardIndigo}`}
          onClick={() => handleSelectTab('projects')}
        >
          <div className={styles.scorecardTop}>
            <span className={styles.scorecardLabel}>Active Portals</span>
            <span className={`${styles.scorecardIconChip} ${styles.iconChipIndigo}`}>
              <PortalsScorecardIcon />
            </span>
          </div>
          <div className={styles.scorecardValueRow}>
            <strong className={styles.scorecardValue}>
              {metrics.activeHubs.toLocaleString('en-IN')} /{' '}
              {projects.length.toLocaleString('en-IN')}
            </strong>
            <ActivePortalMiniArc
              activeCount={metrics.activeHubs}
              totalCount={projects.length}
            />
          </div>
          <span className={styles.scorecardSubtext}>
            {projects.length.toLocaleString('en-IN')} total client workspaces
          </span>
        </button>

        <button
          type="button"
          className={`${styles.scorecard} ${styles.scorecardEmerald}`}
          onClick={() => handleSelectTab('projects')}
        >
          <div className={styles.scorecardTop}>
            <span className={styles.scorecardLabel}>Provisioned Seats</span>
            <span className={`${styles.scorecardIconChip} ${styles.iconChipEmerald}`}>
              <SeatsScorecardIcon />
            </span>
          </div>
          <div className={styles.scorecardValueRow}>
            <strong className={styles.scorecardValue}>
              {metrics.provisionedSeats.toLocaleString('en-IN')}
            </strong>
          </div>
          <div className={styles.ratioTrack} aria-hidden="true">
            <div
              className={styles.ratioFillEmerald}
              style={{ width: `${clientSeatPct}%` }}
            />
          </div>
          <span className={styles.scorecardSubtext}>
            {metrics.clientSeats.toLocaleString('en-IN')} client ·{' '}
            {metrics.staffSeats.toLocaleString('en-IN')} staff
          </span>
        </button>

        <button
          type="button"
          className={`${styles.scorecard} ${styles.scorecardTeal}`}
          onClick={() => handleSelectTab('chat')}
        >
          <div className={styles.scorecardTop}>
            <span className={styles.scorecardLabelWithDot}>
              <span
                className={`${styles.tealDot} ${
                  metrics.unreadThreads > 0 ? styles.tealDotPulse : ''
                }`}
                aria-hidden="true"
              />
              <span className={styles.scorecardLabel}>Unread Channels</span>
            </span>
            <span className={`${styles.scorecardIconChip} ${styles.iconChipTeal}`}>
              <ChannelsScorecardIcon />
            </span>
          </div>
          <div className={styles.scorecardValueRow}>
            <strong
              className={`${styles.scorecardValue} ${
                metrics.unreadThreads > 0 ? styles.scorecardValueTeal : ''
              }`}
            >
              {metrics.unreadThreads.toLocaleString('en-IN')}
            </strong>
          </div>
          <span
            className={`${styles.scorecardSubtext} ${
              metrics.unreadThreads > 0 ? styles.scorecardSubtextTeal : ''
            }`}
          >
            {metrics.unreadThreads > 0 ? 'Awaiting agency reply' : 'All channels clear'}
          </span>
        </button>

        <button
          type="button"
          className={`${styles.scorecard} ${
            isGovernanceCritical
              ? styles.scorecardCrimson
              : hasGovernanceAlert
                ? styles.scorecardAmber
                : styles.scorecardEmerald
          }`}
          onClick={() => handleSelectTab(governanceTargetTab)}
        >
          <div className={styles.scorecardTop}>
            <span className={styles.scorecardLabel}>SLA &amp; DLP Queue</span>
            <span
              className={`${styles.scorecardIconChip} ${
                isGovernanceCritical
                  ? styles.iconChipCrimson
                  : hasGovernanceAlert
                    ? styles.iconChipAmber
                    : styles.iconChipEmerald
              }`}
            >
              <ShieldScorecardIcon />
            </span>
          </div>
          <div className={styles.scorecardValueRow}>
            <strong
              className={`${styles.scorecardValue} ${
                isGovernanceCritical
                  ? styles.scorecardValueCrimson
                  : hasGovernanceAlert
                    ? styles.scorecardValueAmber
                    : ''
              }`}
            >
              {metrics.governanceTotal.toLocaleString('en-IN')}
            </strong>
          </div>
          <div className={styles.ratioTrack} aria-hidden="true">
            <div
              className={
                isGovernanceCritical
                  ? styles.ratioFillCrimson
                  : hasGovernanceAlert
                    ? styles.ratioFillAmber
                    : styles.ratioFillEmerald
              }
              style={{ width: `${governanceHealthPct}%` }}
            />
          </div>
          <span
            className={`${styles.scorecardSubtext} ${
              isGovernanceCritical
                ? styles.scorecardSubtextCrimson
                : hasGovernanceAlert
                  ? styles.scorecardSubtextAmber
                  : styles.scorecardSubtextClear
            }`}
          >
            {hasGovernanceAlert
              ? `${metrics.openEscCount.toLocaleString('en-IN')} esc · ${metrics.unreviewedDlpCount.toLocaleString('en-IN')} DLP`
              : 'All clear'}
          </span>
        </button>
      </section>

      <div className={styles.directorySurface}>
        <div className={styles.directoryTabsRow}>
          <div className={styles.tabBar} role="tablist" aria-label="Client Hub Control Center tabs">
            {TAB_ITEMS.map((tab, idx) => {
              const isSelected = activeTab === tab.id;
              let countBadge: number | null = null;
              if (tab.id === 'projects') {
                countBadge = projects.length;
              } else if (tab.id === 'chat' && metrics.unreadThreads > 0) {
                countBadge = metrics.unreadThreads;
              } else if (tab.id === 'escalations' && metrics.openEscCount > 0) {
                countBadge = metrics.openEscCount;
              } else if (tab.id === 'dlp' && metrics.unreviewedDlpCount > 0) {
                countBadge = metrics.unreviewedDlpCount;
              }

              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={`hub-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`hub-tabpanel-${tab.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  className={`${styles.tabBtn} ${isSelected ? styles.tabBtnActive : ''}`}
                  onClick={() => handleSelectTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                >
                  <span>{tab.label}</span>
                  {countBadge !== null && (
                    <span className={styles.tabCount}>{countBadge.toLocaleString('en-IN')}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div
          id={`hub-tabpanel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`hub-tab-${activeTab}`}
          className={`${styles.tabPanel} ${activeTab !== 'projects' ? styles.tabPanelPadded : ''}`}
        >
          {activeTab === 'projects' && (
            <ProjectHubsTab
              projects={projects}
              renderedAtMs={renderedAtMs}
              onJumpToChat={(workId) => handleJumpToChat(workId)}
            />
          )}

          {activeTab === 'chat' && (
            <LiveChatMirrorTab
              projects={projects}
              selectedWorkId={selectedWorkId}
              selectedChannelId={selectedChannelId}
              currentUserId={currentUserId}
              currentUserRole={currentUserRole}
              renderedAtMs={renderedAtMs}
              onSelectProject={handleSelectProject}
              onSelectChannel={handleSelectChannel}
            />
          )}

          {activeTab === 'escalations' && (
            <SlaEscalationsTab
              escalations={escalations}
              projects={projects}
              assignees={assignees}
              isSuperAdmin={isSuperAdmin}
              initialNowMs={renderedAtMs}
              onJumpToChat={handleJumpToChat}
              onDataMutated={() => router.refresh()}
            />
          )}

          {activeTab === 'dlp' && (
            <DlpComplianceTab
              incidents={incidents}
              whitelist={whitelist}
              projects={projects}
              onJumpToChat={handleJumpToChat}
              onDataMutated={() => router.refresh()}
            />
          )}

          {activeTab === 'audit' && (
            <AuditLogTab
              projects={projects}
              initialWorkId={selectedWorkId || projects[0]?.work_id || ''}
              initialEntries={initialAuditEntries}
            />
          )}
        </div>
      </div>

      {isSuperAdmin && wizardOpen && (
        <ClientHubGuidedWizardModal
          isOpen={wizardOpen}
          projects={projects}
          initialWorkId={selectedWorkId}
          onClose={() => setWizardOpen(false)}
          onCompleted={(workId) => {
            setSelectedWorkId(workId);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
