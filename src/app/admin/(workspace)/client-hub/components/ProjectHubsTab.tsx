'use client';

/**
 * @file ProjectHubsTab.tsx
 * @description Tab 1 of `/admin/client-hub`: Searchable, filterable 5-column Project Hubs
 *              directory inside the unified `.directorySurface` with inline Kill Switch
 *              confirmation modal, DLP mode badge, seat and signal telemetry, primary
 *              `Manage Hub` link to `/admin/client-hub/[workId]`, and a 44x44px overflow
 *              action menu.
 * @module admin/client-hub/components/ProjectHubsTab
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { toggleClientHubAction } from '@/app/actions/client-hub-admin';
import type { HubControlCenterProjectRow } from '@/types/client-hub';
import styles from './ProjectHubsTab.module.scss';

type ProjectFilterMode = 'all' | 'enabled' | 'disabled' | 'delivered';

export interface ProjectHubsTabProps {
  projects: HubControlCenterProjectRow[];
  isSuperAdmin: boolean;
  onJumpToChat: (workId: string) => void;
  onDataMutated: () => void;
}

function SearchLineIcon(): React.ReactElement {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx={11} cy={11} r={7} />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function MoreHorizontalIcon(): React.ReactElement {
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
      <circle cx={12} cy={12} r={1} fill="currentColor" />
      <circle cx={19} cy={12} r={1} fill="currentColor" />
      <circle cx={5} cy={12} r={1} fill="currentColor" />
    </svg>
  );
}

export function ProjectHubsTab({
  projects,
  isSuperAdmin,
  onJumpToChat,
  onDataMutated,
}: ProjectHubsTabProps): React.ReactElement {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<ProjectFilterMode>('all');
  const [openMenuWorkId, setOpenMenuWorkId] = useState<string | null>(null);
  const [killSwitchTarget, setKillSwitchTarget] = useState<HubControlCenterProjectRow | null>(null);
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
  const openMenuWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuWorkId) return;

    function handlePointerDown(event: MouseEvent): void {
      if (
        openMenuWrapRef.current &&
        event.target instanceof Node &&
        !openMenuWrapRef.current.contains(event.target)
      ) {
        setOpenMenuWorkId(null);
      }
    }

    function handleEscape(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpenMenuWorkId(null);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [openMenuWorkId]);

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
    setOpenMenuWorkId(null);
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

  return (
    <div className={styles.container}>
      <div className={styles.toolbar}>
        <label className={styles.searchBox}>
          <SearchLineIcon />
          <input
            type="search"
            aria-label="Search projects by code, client, or company"
            className={styles.searchInput}
            placeholder="Search PRJ-XXXX, client, or company..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </label>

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
              aria-pressed={filterMode === item.id}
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
                  <th>Seats &amp; Signals</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredProjects.map((project) => {
                  const clampedProgress = Math.max(
                    0,
                    Math.min(100, project.client_progress_percent)
                  );
                  const isMenuOpen = openMenuWorkId === project.work_id;

                  return (
                    <tr key={project.work_id}>
                      <td>
                        <Link
                          href={`/admin/client-hub/${project.work_id}`}
                          className={styles.projectLink}
                        >
                          <span className={styles.projectCode}>{project.project_code}</span>
                          <span className={styles.projectTitle}>
                            {project.company || project.client_name}
                          </span>
                          {project.company && (
                            <span className={styles.projectSub}>{project.client_name}</span>
                          )}
                        </Link>
                      </td>

                      <td>
                        <div className={styles.stageMeta}>
                          <div className={styles.stageHeader}>
                            <span className={styles.stageText}>
                              {project.delivery_stage.replace(/_/g, ' ')}
                            </span>
                            <span className={styles.progressNum}>{clampedProgress}%</span>
                          </div>
                          <div
                            className={styles.progressTrack}
                            role="progressbar"
                            aria-valuenow={clampedProgress}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${project.project_code} progress`}
                          >
                            <div
                              className={styles.progressFill}
                              style={{ width: `${clampedProgress}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      <td>
                        <div className={styles.hubCell}>
                          <span
                            className={`${styles.statusPill} ${
                              project.hub_enabled ? styles.statusPillActive : ''
                            }`}
                          >
                            <span
                              className={`${styles.statusDot} ${
                                project.hub_enabled ? styles.statusDotActive : ''
                              }`}
                            />
                            {project.hub_enabled ? 'Hub Active' : 'Hub Disabled'}
                          </span>
                          <span className={styles.dlpBadge}>
                            {project.dlp_client_mode === 'hard_redact'
                              ? 'Hard Redact'
                              : 'Flag & Alert'}
                          </span>
                        </div>
                      </td>

                      <td>
                        <div className={styles.seatsCell}>
                          <span className={styles.seatsCount}>
                            {project.active_client_seats} client · {project.active_staff_members}{' '}
                            staff
                          </span>
                          <span className={styles.seatsSub}>
                            {project.open_escalations_count} esc · {project.unreviewed_dlp_count}{' '}
                            DLP · {project.unread_client_messages_count} unread
                          </span>
                        </div>
                      </td>

                      <td>
                        <div className={styles.actionsCell}>
                          <Link
                            href={`/admin/client-hub/${project.work_id}`}
                            className={styles.primaryRowCta}
                          >
                            Manage Hub
                          </Link>

                          <div
                            ref={isMenuOpen ? openMenuWrapRef : null}
                            className={styles.overflowWrap}
                          >
                            <button
                              type="button"
                              className={styles.overflowBtn}
                              aria-label={`More actions for ${project.project_code}`}
                              aria-haspopup="menu"
                              aria-expanded={isMenuOpen}
                              onClick={() =>
                                setOpenMenuWorkId((prev) =>
                                  prev === project.work_id ? null : project.work_id
                                )
                              }
                            >
                              <MoreHorizontalIcon />
                            </button>

                            {isMenuOpen && (
                              <div className={styles.overflowMenu} role="menu">
                                <button
                                  type="button"
                                  role="menuitem"
                                  className={styles.overflowMenuItem}
                                  onClick={() => {
                                    setOpenMenuWorkId(null);
                                    onJumpToChat(project.work_id);
                                  }}
                                >
                                  <span>Open Live Chat</span>
                                </button>
                                <Link
                                  href={`/hub/${project.project_code}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  role="menuitem"
                                  className={styles.overflowMenuItem}
                                  onClick={() => setOpenMenuWorkId(null)}
                                >
                                  <span>Open Client Portal</span>
                                  <span aria-hidden="true">↗</span>
                                </Link>
                                {isSuperAdmin && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={isPending}
                                    className={`${styles.overflowMenuItem} ${
                                      project.hub_enabled ? styles.overflowMenuItemDanger : ''
                                    }`}
                                    onClick={() => handleToggleHubClick(project)}
                                  >
                                    <span>
                                      {project.hub_enabled ? 'Disable Hub' : 'Enable Hub'}
                                    </span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className={styles.mobileList}>
            {filteredProjects.map((project) => {
              const clampedProgress = Math.max(0, Math.min(100, project.client_progress_percent));
              return (
                <div key={project.work_id} className={styles.mobileRow}>
                  <div className={styles.mobileHeader}>
                    <Link
                      href={`/admin/client-hub/${project.work_id}`}
                      className={styles.projectLink}
                    >
                      <span className={styles.projectCode}>{project.project_code}</span>
                      <span className={styles.projectTitle}>
                        {project.company || project.client_name}
                      </span>
                      <span className={styles.projectSub}>
                        {project.delivery_stage.replace(/_/g, ' ')} ·{' '}
                        <span className={styles.progressNum}>{clampedProgress}%</span>
                      </span>
                    </Link>

                    <div className={styles.mobileBadges}>
                      <span
                        className={`${styles.statusPill} ${
                          project.hub_enabled ? styles.statusPillActive : ''
                        }`}
                      >
                        <span
                          className={`${styles.statusDot} ${
                            project.hub_enabled ? styles.statusDotActive : ''
                          }`}
                        />
                        {project.hub_enabled ? 'Hub Active' : 'Hub Disabled'}
                      </span>
                      <span className={styles.dlpBadge}>
                        {project.dlp_client_mode === 'hard_redact' ? 'Hard Redact' : 'Flag & Alert'}
                      </span>
                    </div>
                  </div>

                  <div className={styles.seatsSub}>
                    {project.active_client_seats} client · {project.active_staff_members} staff ·{' '}
                    {project.open_escalations_count} esc · {project.unreviewed_dlp_count} DLP ·{' '}
                    {project.unread_client_messages_count} unread
                  </div>

                  <div className={styles.mobileActions}>
                    <Link
                      href={`/admin/client-hub/${project.work_id}`}
                      className={styles.primaryRowCta}
                    >
                      Manage Hub
                    </Link>
                    <button
                      type="button"
                      className={styles.actionBtn}
                      onClick={() => onJumpToChat(project.work_id)}
                    >
                      Open Live Chat
                    </button>
                    <Link
                      href={`/hub/${project.project_code}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.actionBtn}
                    >
                      Open Client Portal ↗
                    </Link>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        className={styles.actionBtn}
                        disabled={isPending}
                        onClick={() => handleToggleHubClick(project)}
                      >
                        {project.hub_enabled ? 'Disable Hub' : 'Enable Hub'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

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
    </div>
  );
}
