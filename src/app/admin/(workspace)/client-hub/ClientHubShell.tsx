'use client';

/**
 * @file ClientHubShell.tsx
 * @description Unified 5-tab Control Center shell for `/admin/client-hub`.
 *              Renders the portfolio summary, Super-Admin
 *              provisioning wizard trigger, soft-tinted Audit Trail jump, and underline
 *              view tabs (`All Portals`, `Live Chat Desk`, `SLA Escalations`,
 *              `DLP Compliance`, `Audit Trail`) with WAI-ARIA keyboard navigation.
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
  initialAuditError: string | null;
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
  initialAuditError,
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
    const unreadMessages = projects.reduce((sum, p) => sum + p.unread_client_messages_count, 0);
    const openEscCount = escalations.filter((e) => e.status !== 'resolved').length;
    const unreviewedDlpCount = incidents.filter((i) => !i.reviewed_at).length;
    const governanceTotal = openEscCount + unreviewedDlpCount;

    return {
      activeHubs,
      clientSeats,
      staffSeats,
      provisionedSeats,
      unreadMessages,
      openEscCount,
      unreviewedDlpCount,
      governanceTotal,
    };
  }, [projects, escalations, incidents]);

  const hasGovernanceAlert = metrics.governanceTotal > 0;
  const isGovernanceCritical = metrics.openEscCount > 0;
  const governanceTargetTab: ClientHubTabId =
    metrics.openEscCount === 0 && metrics.unreviewedDlpCount > 0 ? 'dlp' : 'escalations';
  const livePct =
    projects.length > 0 ? Math.round((metrics.activeHubs / projects.length) * 100) : 0;
  const clientSeatPct =
    metrics.provisionedSeats > 0
      ? Math.round((metrics.clientSeats / metrics.provisionedSeats) * 100)
      : 0;


  return (
    <div className={styles.workspace} data-client-hub-workspace="true">
      <header className={styles.headerRail} aria-label="Client Hub Executive Overview">
        <div className={styles.headerCopy}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>Client Hub</h1>
            <span className={styles.portalCountPill}>
              {projects.length.toLocaleString('en-IN')}{' '}
              {projects.length === 1 ? 'project' : 'projects'}
            </span>
          </div>
          <p className={styles.subtitle}>
            Manage client access, conversations and project activity.
          </p>
        </div>

        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.auditJumpBtn}
            onClick={() => handleSelectTab('audit')}
          >
            <AuditTrailIcon />
            <span>View Audit Trail</span>
          </button>

          {isSuperAdmin && (
            <button
              type="button"
              className={styles.wizardBtn}
              onClick={() => setWizardOpen(true)}
            >
              <PlusIcon />
              <span>Provision Hub</span>
            </button>
          )}
        </div>
      </header>

      <section className={styles.kpiStrip} aria-label="Client Hub summary">
        <div className={styles.kpiCell}>
          <div className={styles.kpiTop}>
            <span className={styles.kpiLabel}>Active Portals</span>
            <span className={`${styles.kpiTrendPill} ${styles.kpiTrendAccent}`}>
              {projects.length > 0 ? `${livePct}% live` : 'No projects'}
            </span>
          </div>
          <div className={styles.kpiBottom}>
            <div className={styles.kpiMetricGroup}>
              <strong className={styles.kpiValue}>
                {metrics.activeHubs.toLocaleString('en-IN')} /{' '}
                {projects.length.toLocaleString('en-IN')}
              </strong>
              <span className={styles.kpiSubtext}>
                {projects.length.toLocaleString('en-IN')} total workspaces
              </span>
            </div>
          </div>
        </div>

        <div className={styles.kpiCell}>
          <div className={styles.kpiTop}>
            <span className={styles.kpiLabel}>Provisioned Seats</span>
            <span className={`${styles.kpiTrendPill} ${styles.kpiTrendEmerald}`}>
              {metrics.provisionedSeats > 0 ? `${clientSeatPct}% client` : 'No seats'}
            </span>
          </div>
          <div className={styles.kpiBottom}>
            <div className={styles.kpiMetricGroup}>
              <strong className={styles.kpiValue}>
                {metrics.provisionedSeats.toLocaleString('en-IN')}
              </strong>
              <span className={styles.kpiSubtext}>
                {metrics.clientSeats.toLocaleString('en-IN')} client ·{' '}
                {metrics.staffSeats.toLocaleString('en-IN')} staff
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          className={styles.kpiCell}
          onClick={() => handleSelectTab('chat')}
        >
          <div className={styles.kpiTop}>
            <span className={styles.kpiLabel}>Unread Messages</span>
            <span
              className={`${styles.kpiTrendPill} ${
                metrics.unreadMessages > 0 ? styles.kpiTrendSky : styles.kpiTrendNeutral
              }`}
            >
              {metrics.unreadMessages > 0 ? 'Unread' : 'None'}
            </span>
          </div>
          <div className={styles.kpiBottom}>
            <div className={styles.kpiMetricGroup}>
              <strong
                className={`${styles.kpiValue} ${
                  metrics.unreadMessages > 0 ? styles.kpiValueSky : ''
                }`}
              >
                {metrics.unreadMessages.toLocaleString('en-IN')}
              </strong>
              <span className={styles.kpiSubtext}>
                {metrics.unreadMessages > 0 ? 'Unread client messages' : 'No unread messages'}
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          className={styles.kpiCell}
          onClick={() => handleSelectTab(governanceTargetTab)}
        >
          <div className={styles.kpiTop}>
            <span className={styles.kpiLabel}>SLA &amp; DLP Queue</span>
            <span
              className={`${styles.kpiTrendPill} ${
                isGovernanceCritical
                  ? styles.kpiTrendCrimson
                  : hasGovernanceAlert
                    ? styles.kpiTrendAmber
                    : styles.kpiTrendEmerald
              }`}
            >
              {isGovernanceCritical
                ? 'Open'
                : hasGovernanceAlert
                  ? 'Review'
                  : 'None'}
            </span>
          </div>
          <div className={styles.kpiBottom}>
            <div className={styles.kpiMetricGroup}>
              <strong
                className={`${styles.kpiValue} ${
                  isGovernanceCritical
                    ? styles.kpiValueCrimson
                    : hasGovernanceAlert
                      ? styles.kpiValueAmber
                      : ''
                }`}
              >
                {metrics.governanceTotal.toLocaleString('en-IN')}
              </strong>
              <span className={styles.kpiSubtext}>
                {hasGovernanceAlert
                  ? `${metrics.openEscCount.toLocaleString('en-IN')} esc · ${metrics.unreviewedDlpCount.toLocaleString('en-IN')} DLP`
                  : 'Zero open alerts'}
              </span>
            </div>
          </div>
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
              } else if (tab.id === 'chat' && metrics.unreadMessages > 0) {
                countBadge = metrics.unreadMessages;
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
              initialWorkId={initialWorkId}
              initialEntries={initialAuditEntries}
              initialError={initialAuditError}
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
