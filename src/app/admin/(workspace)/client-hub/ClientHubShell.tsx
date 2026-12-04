'use client';

/**
 * @file ClientHubShell.tsx
 * @description Unified 5-tab Control Center shell for `/admin/client-hub`.
 *              Coordinates the 4-card editorial KPI ribbon, Super-Admin provisioning wizard,
 *              Swiss Editorial Underline Tab Bar with WAI-ARIA keyboard navigation
 *              (`ArrowLeft`/`ArrowRight`/`Home`/`End`), URL query sync (`tab`, `workId`,
 *              `channelId`), and cross-tab deep jumps.
 * @module admin/client-hub/ClientHubShell
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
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
  { id: 'projects', label: 'Project Portals' },
  { id: 'chat', label: 'Live Chat & Mirror' },
  { id: 'escalations', label: 'SLA Escalations' },
  { id: 'dlp', label: 'DLP Compliance' },
  { id: 'audit', label: 'Activity & Audit Log' },
];

const RING_SIZE = 44;
const RING_STROKE = 3.5;
const RING_RADIUS = (RING_SIZE - RING_STROKE * 2) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function PortalProgressRing({
  activeCount,
  totalCount,
}: {
  activeCount: number;
  totalCount: number;
}): React.ReactElement {
  const ratio = totalCount > 0 ? Math.min(1, Math.max(0, activeCount / totalCount)) : 0;
  const dashOffset = RING_CIRCUMFERENCE * (1 - ratio);
  const pct = Math.round(ratio * 100);
  const strokeColor = activeCount > 0 ? '#ea002a' : '#111111';

  return (
    <div className={styles.ringWrap} aria-hidden="true">
      <svg
        width={RING_SIZE}
        height={RING_SIZE}
        viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
        className={styles.ringSvg}
      >
        <circle
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_RADIUS}
          fill="none"
          stroke="#e7e7e4"
          strokeWidth={RING_STROKE}
        />
        <circle
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_RADIUS}
          fill="none"
          stroke={strokeColor}
          strokeWidth={RING_STROKE}
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
        />
      </svg>
      <span className={styles.ringLabel}>{pct}%</span>
    </div>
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
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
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
  const governanceTargetTab: ClientHubTabId =
    metrics.openEscCount === 0 && metrics.unreviewedDlpCount > 0 ? 'dlp' : 'escalations';
  const clientSeatPct =
    metrics.provisionedSeats > 0 ? (metrics.clientSeats / metrics.provisionedSeats) * 100 : 0;
  const staffSeatPct =
    metrics.provisionedSeats > 0 ? (metrics.staffSeats / metrics.provisionedSeats) * 100 : 0;

  return (
    <div className={styles.workspace}>
      <header className={styles.headerRail}>
        <div className={styles.headerCopy}>
          <h1 className={styles.title}>Client Hub Control Center</h1>
          <p className={styles.subtitle}>
            Govern client portals, live channel oversight, SLA escalations, DLP compliance, and
            audit trails from one workspace.
          </p>
        </div>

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
      </header>

      <section className={styles.kpiRibbon} aria-label="Control Center telemetry metrics">
        <button
          type="button"
          className={styles.kpiCard}
          onClick={() => handleSelectTab('projects')}
        >
          <div className={styles.kpiCardHeader}>
            <span className={styles.kpiLabel}>Active Portals</span>
            <PortalProgressRing activeCount={metrics.activeHubs} totalCount={projects.length} />
          </div>
          <strong className={styles.kpiValue}>
            {metrics.activeHubs.toLocaleString('en-IN')} / {projects.length.toLocaleString('en-IN')}
          </strong>
          <span className={styles.kpiSubtext}>
            {projects.length.toLocaleString('en-IN')} total client workspaces
          </span>
        </button>

        <button
          type="button"
          className={styles.kpiCard}
          onClick={() => handleSelectTab('projects')}
        >
          <div className={styles.kpiCardHeader}>
            <span className={styles.kpiLabel}>Seats &amp; Access</span>
            <span className={styles.kpiMetaTag}>Capacity</span>
          </div>
          <strong className={styles.kpiValue}>
            {metrics.provisionedSeats.toLocaleString('en-IN')}
          </strong>
          <div className={styles.ratioTrack} aria-hidden="true">
            {metrics.provisionedSeats > 0 && (
              <>
                <span
                  className={styles.ratioClient}
                  style={{ width: `${clientSeatPct}%` }}
                />
                <span
                  className={styles.ratioStaff}
                  style={{ width: `${staffSeatPct}%` }}
                />
              </>
            )}
          </div>
          <span className={styles.kpiSubtext}>
            {metrics.clientSeats.toLocaleString('en-IN')} client ·{' '}
            {metrics.staffSeats.toLocaleString('en-IN')} staff
          </span>
        </button>

        <button
          type="button"
          className={styles.kpiCard}
          onClick={() => handleSelectTab('chat')}
        >
          <div className={styles.kpiCardHeader}>
            <span className={styles.kpiLabel}>Live Messaging</span>
            <span
              className={`${styles.pulseDot} ${
                metrics.unreadThreads > 0 ? styles.pulseDotActive : styles.pulseDotClear
              }`}
              aria-hidden="true"
            />
          </div>
          <strong className={styles.kpiValue}>
            {metrics.unreadThreads.toLocaleString('en-IN')}
          </strong>
          <div className={styles.kpiFooterRow}>
            <span className={styles.kpiSubtext}>
              {metrics.unreadThreads > 0 ? 'Awaiting reply' : 'All channels clear'}
            </span>
            <span className={styles.kpiActionHint}>Open Chat Desk →</span>
          </div>
        </button>

        <button
          type="button"
          className={`${styles.kpiCard} ${hasGovernanceAlert ? styles.kpiCardAlert : ''}`}
          onClick={() => handleSelectTab(governanceTargetTab)}
        >
          <div className={styles.kpiCardHeader}>
            <span className={`${styles.kpiLabel} ${hasGovernanceAlert ? styles.kpiLabelAlert : ''}`}>
              Governance &amp; SLA
            </span>
            <span
              className={`${styles.healthPill} ${
                hasGovernanceAlert ? styles.healthPillAlert : styles.healthPillClear
              }`}
            >
              {hasGovernanceAlert ? 'Attention' : 'Healthy'}
            </span>
          </div>
          <strong className={`${styles.kpiValue} ${hasGovernanceAlert ? styles.kpiValueAlert : ''}`}>
            {metrics.governanceTotal.toLocaleString('en-IN')}
          </strong>
          <div className={styles.healthTrack} aria-hidden="true">
            <span
              className={hasGovernanceAlert ? styles.healthFillAlert : styles.healthFillClear}
            />
          </div>
          <span className={styles.kpiSubtext}>
            {metrics.openEscCount.toLocaleString('en-IN')} esc ·{' '}
            {metrics.unreviewedDlpCount.toLocaleString('en-IN')} DLP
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
              isSuperAdmin={isSuperAdmin}
              onJumpToChat={(workId) => handleJumpToChat(workId)}
              onDataMutated={() => router.refresh()}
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
