'use client';

/**
 * @file ClientHubShell.tsx
 * @description Unified 5-tab Control Center shell for `/admin/client-hub`.
 *              Coordinates inline operational metrics, Super-Admin Guided Wizard lazy-loading,
 *              WAI-ARIA keyboard tab navigation (`ArrowLeft`/`ArrowRight`/`Home`/`End`),
 *              URL query sync (`tab`, `workId`, `channelId`), and cross-tab deep jumps.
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
  { id: 'projects', label: 'Project Hubs' },
  { id: 'chat', label: 'Live Chat & Mirror' },
  { id: 'escalations', label: 'SLA Escalations' },
  { id: 'dlp', label: 'DLP Compliance' },
  { id: 'audit', label: 'Activity & Audit Log' },
];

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
    const provisionedSeats = projects.reduce(
      (sum, p) => sum + p.active_client_seats + p.active_staff_members,
      0
    );
    const unreadThreads = projects.reduce((sum, p) => sum + p.unread_client_messages_count, 0);
    const openEscCount = escalations.filter((e) => e.status !== 'resolved').length;
    const unreviewedDlpCount = incidents.filter((i) => !i.reviewed_at).length;

    return {
      activeHubs,
      provisionedSeats,
      unreadThreads,
      openEscCount,
      unreviewedDlpCount,
    };
  }, [projects, escalations, incidents]);

  return (
    <div className={styles.workspace}>
      <header className={styles.headerRail}>
        <div>
          <span className={styles.eyebrow}>Enterprise Client Hub</span>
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
            Launch Guided Wizard
          </button>
        )}
      </header>

      <section className={styles.metricsStrip} aria-label="Control Center snapshot metrics">
        <div className={styles.metricCell}>
          <span className={styles.metricLabel}>Active Hubs</span>
          <span className={styles.metricValue}>
            {metrics.activeHubs} / {projects.length}
          </span>
        </div>
        <div className={styles.metricCell}>
          <span className={styles.metricLabel}>Provisioned Seats</span>
          <span className={styles.metricValue}>{metrics.provisionedSeats}</span>
        </div>
        <div className={styles.metricCell}>
          <span className={styles.metricLabel}>Unread Threads</span>
          <span className={styles.metricValue}>{metrics.unreadThreads}</span>
        </div>
        <div className={styles.metricCell}>
          <span className={styles.metricLabel}>Open Escalations / DLP</span>
          <span
            className={`${styles.metricValue} ${
              metrics.openEscCount + metrics.unreviewedDlpCount > 0 ? styles.metricAccent : ''
            }`}
          >
            {metrics.openEscCount} / {metrics.unreviewedDlpCount}
          </span>
        </div>
      </section>

      <div className={styles.tabBar} role="tablist" aria-label="Client Hub Control Center tabs">
        {TAB_ITEMS.map((tab, idx) => {
          const isSelected = activeTab === tab.id;
          let countBadge: number | null = null;
          if (tab.id === 'escalations' && metrics.openEscCount > 0) {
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
              {countBadge !== null && <span className={styles.tabCount}>{countBadge}</span>}
            </button>
          );
        })}
      </div>

      <div
        id={`hub-tabpanel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`hub-tab-${activeTab}`}
        className={styles.tabPanel}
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
