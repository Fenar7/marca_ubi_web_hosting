'use client';

/**
 * @file ProjectHubsTab.tsx
 * @description Tab 1 of `/admin/client-hub`: Searchable, filterable Project Hubs directory
 *              with inline Kill Switch confirmation modal, DLP mode badge, seat telemetry,
 *              `HubProvisioningDrawer` hydration, and direct portal / live-chat jump actions.
 * @module admin/client-hub/components/ProjectHubsTab
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { toggleClientHubAction } from '@/app/actions/client-hub-admin';
import { loadProjectMembersForProvisioningAction } from '@/app/actions/client-hub-control-center';
import { HubProvisioningDrawer } from '@/app/admin/(workspace)/works/[id]/components/HubProvisioningDrawer';
import type {
  HubControlCenterProjectRow,
  HubDlpClientMode,
  WorkMemberItem,
} from '@/types/client-hub';
import styles from './ProjectHubsTab.module.scss';

type ProjectFilterMode = 'all' | 'enabled' | 'disabled' | 'delivered';

export interface ProjectHubsTabProps {
  projects: HubControlCenterProjectRow[];
  isSuperAdmin: boolean;
  onJumpToChat: (workId: string) => void;
  onDataMutated: () => void;
}

interface DrawerState {
  workId: string;
  projectCode: string;
  hubEnabled: boolean;
  dlpMode: HubDlpClientMode;
  canSeeFullTeamNames: boolean;
  clientMembers: WorkMemberItem[];
}

export function ProjectHubsTab({
  projects,
  isSuperAdmin,
  onJumpToChat,
  onDataMutated,
}: ProjectHubsTabProps): React.ReactElement {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<ProjectFilterMode>('all');
  const [killSwitchTarget, setKillSwitchTarget] = useState<HubControlCenterProjectRow | null>(null);
  const [drawerState, setDrawerState] = useState<DrawerState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const isPendingRef = useRef(isPending);
  useEffect(() => {
    isPendingRef.current = isPending;
  }, [isPending]);
  const killSwitchDialogRef = useRef<HTMLDivElement | null>(null);
  const killSwitchCancelRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!killSwitchTarget) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    killSwitchCancelRef.current?.focus();

    function handleKeyDown(e: KeyboardEvent): void {
      if (e.key === 'Escape') {
        if (!isPendingRef.current) {
          e.preventDefault();
          setKillSwitchTarget(null);
        }
        return;
      }

      if (e.key === 'Tab' && killSwitchDialogRef.current) {
        const focusable = Array.from(
          killSwitchDialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey) {
          if (
            document.activeElement === first ||
            !killSwitchDialogRef.current.contains(document.activeElement)
          ) {
            e.preventDefault();
            last.focus();
          }
        } else if (
          document.activeElement === last ||
          !killSwitchDialogRef.current.contains(document.activeElement)
        ) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [killSwitchTarget]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (filterMode === 'enabled' && !p.hub_enabled) return false;
      if (filterMode === 'disabled' && p.hub_enabled) return false;
      if (filterMode === 'delivered' && p.delivery_stage !== 'delivered') return false;

      if (!q) return true;
      return (
        p.project_code.toLowerCase().includes(q) ||
        p.client_name.toLowerCase().includes(q) ||
        (p.company ?? '').toLowerCase().includes(q)
      );
    });
  }, [projects, searchQuery, filterMode]);

  function handleToggleHubClick(project: HubControlCenterProjectRow): void {
    if (!isSuperAdmin) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (project.hub_enabled) {
      setKillSwitchTarget(project);
      return;
    }

    startTransition(async () => {
      const res = await toggleClientHubAction({
        workId: project.work_id,
        enabled: true,
        dlpClientMode: project.dlp_client_mode,
        canSeeFullTeamNames: project.can_see_full_team_names,
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to enable Client Hub.');
        return;
      }
      setSuccessMsg(`Client Hub enabled for ${project.project_code}.`);
      onDataMutated();
    });
  }

  function handleConfirmKillSwitch(): void {
    if (!killSwitchTarget) return;
    const target = killSwitchTarget;
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await toggleClientHubAction({
        workId: target.work_id,
        enabled: false,
      });
      setKillSwitchTarget(null);
      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to disable Client Hub.');
        return;
      }
      setSuccessMsg(
        `Kill Switch activated for ${target.project_code}: ${res.data.revokedUserCount} active client session(s) terminated.`
      );
      onDataMutated();
    });
  }

  function handleOpenProvisioning(project: HubControlCenterProjectRow): void {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await loadProjectMembersForProvisioningAction(project.work_id);
      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to load project seat roster.');
        return;
      }

      const clientMembers: WorkMemberItem[] = res.data.members
        .filter((m) => m.member_role === 'client_primary' || m.member_role === 'client_stakeholder')
        .map((m) => ({
          id: m.id,
          work_id: m.work_id,
          user_id: m.user_id,
          member_role: m.member_role,
          discipline_tag: m.discipline_tag,
          public_display_alias: m.public_display_alias,
          can_access_financials: m.can_access_financials,
          can_direct_message_client: m.can_direct_message_client,
          can_file_escalations: m.can_file_escalations,
          status: m.status,
          expires_at: m.expires_at,
          revoked_at: m.revoked_at,
          revoked_by: null,
          created_at: m.created_at,
          updated_at: m.created_at,
        }));

      setDrawerState({
        workId: res.data.project.work_id,
        projectCode: res.data.project.project_code,
        hubEnabled: res.data.project.hub_enabled,
        dlpMode: res.data.project.dlp_client_mode,
        canSeeFullTeamNames: res.data.project.can_see_full_team_names,
        clientMembers,
      });
    });
  }

  return (
    <div className={styles.container}>
      <div className={styles.toolbar}>
        <input
          type="search"
          aria-label="Search projects by code, client, or company"
          className={styles.searchInput}
          placeholder="Search PRJ-XXXX, client, or company..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />

        <div className={styles.filterGroup} role="group" aria-label="Filter projects by Hub status">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'enabled', label: 'Hub Enabled' },
              { id: 'disabled', label: 'Hub Disabled' },
              { id: 'delivered', label: 'Delivered' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className={`${styles.filterBtn} ${
                filterMode === item.id ? styles.filterBtnActive : ''
              }`}
              onClick={() => setFilterMode(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className={styles.bannerError}>
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div role="status" className={styles.bannerSuccess}>
          {successMsg}
        </div>
      )}

      <div className={styles.surface}>
        {filteredProjects.length === 0 ? (
          <div className={styles.emptyState}>
            No projects match the selected Hub filter. Adjust your search or filter criteria.
          </div>
        ) : (
          <>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Project</th>
                    <th>Stage &amp; Progress</th>
                    <th>Hub &amp; DLP</th>
                    <th>Seats</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProjects.map((project) => (
                    <tr key={project.work_id}>
                      <td>
                        <div className={styles.projectCode}>{project.project_code}</div>
                        <div className={styles.projectTitle}>
                          {project.company || project.client_name}
                        </div>
                        {project.company && (
                          <div className={styles.projectSub}>{project.client_name}</div>
                        )}
                      </td>
                      <td>
                        <div className={styles.stageMeta}>
                          <span className={styles.stageText}>
                            {project.delivery_stage.replace(/_/g, ' ')}
                          </span>
                          <span className={styles.progressNum}>
                            {project.client_progress_percent}% complete
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className={styles.hubCell}>
                          {isSuperAdmin ? (
                            <button
                              type="button"
                              className={`${styles.toggleBtn} ${
                                project.hub_enabled ? styles.toggleBtnEnabled : ''
                              }`}
                              disabled={isPending}
                              onClick={() => handleToggleHubClick(project)}
                            >
                              <span
                                className={`${styles.statusDot} ${
                                  project.hub_enabled ? styles.statusDotActive : ''
                                }`}
                              />
                              {project.hub_enabled ? 'Hub Enabled' : 'Hub Disabled'}
                            </button>
                          ) : (
                            <span
                              className={`${styles.toggleBtn} ${
                                project.hub_enabled ? styles.toggleBtnEnabled : ''
                              }`}
                            >
                              <span
                                className={`${styles.statusDot} ${
                                  project.hub_enabled ? styles.statusDotActive : ''
                                }`}
                              />
                              {project.hub_enabled ? 'Hub Enabled' : 'Hub Disabled'}
                            </span>
                          )}
                          <span className={styles.dlpBadge}>
                            DLP: {project.dlp_client_mode === 'hard_redact' ? 'Hard Redact' : 'Flag & Alert'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className={styles.seatsCell}>
                          <span className={styles.seatsCount}>
                            {project.active_client_seats} client · {project.active_staff_members} staff
                          </span>
                          <span className={styles.seatsSub}>
                            {project.open_escalations_count} esc · {project.unreviewed_dlp_count} DLP
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className={styles.actionRow}>
                          {isSuperAdmin && (
                            <button
                              type="button"
                              className={styles.actionBtn}
                              disabled={isPending}
                              onClick={() => handleOpenProvisioning(project)}
                            >
                              Manage Seats
                            </button>
                          )}
                          <button
                            type="button"
                            className={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
                            onClick={() => onJumpToChat(project.work_id)}
                          >
                            Live Chat
                          </button>
                          <Link
                            href={`/hub/${project.project_code}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={styles.actionBtn}
                          >
                            Open Portal ↗
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className={styles.mobileList}>
              {filteredProjects.map((project) => (
                <div key={project.work_id} className={styles.mobileRow}>
                  <div className={styles.mobileHeader}>
                    <div>
                      <div className={styles.projectCode}>{project.project_code}</div>
                      <div className={styles.projectTitle}>
                        {project.company || project.client_name}
                      </div>
                      <div className={styles.projectSub}>
                        {project.delivery_stage.replace(/_/g, ' ')} ·{' '}
                        <span className={styles.progressNum}>
                          {project.client_progress_percent}%
                        </span>
                      </div>
                    </div>
                    <span className={styles.dlpBadge}>
                      {project.dlp_client_mode === 'hard_redact' ? 'Hard Redact' : 'Flag & Alert'}
                    </span>
                  </div>

                  <div className={styles.seatsSub}>
                    {project.active_client_seats} client seats · {project.active_staff_members} staff
                    · {project.open_escalations_count} open esc
                  </div>

                  <div className={styles.actionRow}>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        className={`${styles.toggleBtn} ${
                          project.hub_enabled ? styles.toggleBtnEnabled : ''
                        }`}
                        disabled={isPending}
                        onClick={() => handleToggleHubClick(project)}
                      >
                        <span
                          className={`${styles.statusDot} ${
                            project.hub_enabled ? styles.statusDotActive : ''
                          }`}
                        />
                        {project.hub_enabled ? 'Hub Enabled' : 'Hub Disabled'}
                      </button>
                    )}
                    {isSuperAdmin && (
                      <button
                        type="button"
                        className={styles.actionBtn}
                        disabled={isPending}
                        onClick={() => handleOpenProvisioning(project)}
                      >
                        Manage Seats
                      </button>
                    )}
                    <button
                      type="button"
                      className={`${styles.actionBtn} ${styles.actionBtnPrimary}`}
                      onClick={() => onJumpToChat(project.work_id)}
                    >
                      Live Chat
                    </button>
                    <Link
                      href={`/hub/${project.project_code}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.actionBtn}
                    >
                      Open Portal ↗
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {killSwitchTarget && (
        <div
          className={styles.modalOverlay}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setKillSwitchTarget(null);
          }}
        >
          <div
            ref={killSwitchDialogRef}
            className={styles.modalDialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby="kill-switch-title"
          >
            <h2 id="kill-switch-title" className={styles.modalTitle}>
              Activate Kill Switch for {killSwitchTarget.project_code}?
            </h2>
            <p className={styles.modalBody}>
              Disabling the Client Hub immediately locks external client logins, broadcasts a
              realtime eviction event, and terminates active client refresh tokens for{' '}
              <strong>{killSwitchTarget.company || killSwitchTarget.client_name}</strong>.
            </p>
            <div className={styles.modalFooter}>
              <button
                ref={killSwitchCancelRef}
                type="button"
                className={styles.actionBtn}
                disabled={isPending}
                onClick={() => setKillSwitchTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.dangerBtn}
                disabled={isPending}
                onClick={handleConfirmKillSwitch}
              >
                {isPending ? 'Disabling...' : 'Confirm Kill Switch'}
              </button>
            </div>
          </div>
        </div>
      )}

      {drawerState && (
        <HubProvisioningDrawer
          isOpen
          onClose={() => setDrawerState(null)}
          workId={drawerState.workId}
          projectCode={drawerState.projectCode}
          initialHubEnabled={drawerState.hubEnabled}
          initialDlpMode={drawerState.dlpMode}
          initialCanSeeFullTeamNames={drawerState.canSeeFullTeamNames}
          clientMembers={drawerState.clientMembers}
          onHubStateChanged={() => {
            onDataMutated();
          }}
          onMembersChanged={() => {
            const targetProject = projects.find((p) => p.work_id === drawerState.workId);
            if (targetProject) {
              handleOpenProvisioning(targetProject);
            }
            onDataMutated();
          }}
        />
      )}
    </div>
  );
}
