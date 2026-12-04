'use client';

/**
 * @file ProjectHubsTab.tsx
 * @description Tab 1 of `/admin/client-hub`: V3 Asymmetric 62% / 38% (`1.45fr : 0.95fr`)
 *              Portal Card Grid + Obsidian-Capped Sticky Command Inspector. Features
 *              searchable/filterable project portal cards with keyboard navigation,
 *              live governance controls (`toggleClientHubAction`), focus-trapped Kill
 *              Switch confirmation modal, lazy client seat inspection via
 *              `loadProjectMembersForProvisioningAction`, and inline `AddClientUserModal`
 *              provisioning.
 * @module admin/client-hub/components/ProjectHubsTab
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { toggleClientHubAction } from '@/app/actions/client-hub-admin';
import { loadProjectMembersForProvisioningAction } from '@/app/actions/client-hub-control-center';
import { AddClientUserModal } from '@/app/admin/components/client-hub/AddClientUserModal';
import type {
  HubControlCenterProjectRow,
  HubDlpClientMode,
  WorkMemberRole,
  WorkMemberStatus,
} from '@/types/client-hub';
import styles from './ProjectHubsTab.module.scss';

type ProjectFilterMode = 'all' | 'enabled' | 'disabled' | 'delivered';

interface ClientSeatMember {
  id: string;
  user_id: string;
  email: string | null;
  full_name: string | null;
  member_role: WorkMemberRole;
  public_display_alias: string;
  status: WorkMemberStatus;
}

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

function getSeatInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function formatClientRole(role: WorkMemberRole): string {
  if (role === 'client_primary') return 'Primary';
  if (role === 'client_stakeholder') return 'Stakeholder';
  return role.replace(/_/g, ' ');
}

export function ProjectHubsTab({
  projects,
  isSuperAdmin,
  onJumpToChat,
  onDataMutated,
}: ProjectHubsTabProps): React.ReactElement {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<ProjectFilterMode>('all');
  const [selectedWorkId, setSelectedWorkId] = useState<string | null>(
    () => projects[0]?.work_id ?? null
  );
  const [killSwitchTarget, setKillSwitchTarget] = useState<HubControlCenterProjectRow | null>(null);
  const [addUserModalOpen, setAddUserModalOpen] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [clientMembers, setClientMembers] = useState<ClientSeatMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [membersReloadKey, setMembersReloadKey] = useState(0);

  const isPendingRef = useRef(isPending);
  useEffect(() => {
    isPendingRef.current = isPending;
  }, [isPending]);

  const killSwitchDialogRef = useRef<HTMLDivElement | null>(null);
  const killSwitchCancelRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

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

  const selectedProject = useMemo(() => {
    if (filteredProjects.length === 0) return null;
    return filteredProjects.find((p) => p.work_id === selectedWorkId) ?? filteredProjects[0];
  }, [filteredProjects, selectedWorkId]);

  const [dlpModeDraft, setDlpModeDraft] = useState<HubDlpClientMode>(
    () => selectedProject?.dlp_client_mode ?? 'hard_redact'
  );
  const [showFullNamesDraft, setShowFullNamesDraft] = useState<boolean>(
    () => selectedProject?.can_see_full_team_names ?? false
  );
  const activeSelectedWorkId = selectedProject?.work_id ?? null;

  const [prevSelectionSync, setPrevSelectionSync] = useState<{
    workId: string | null;
    dlpMode: HubDlpClientMode | null;
    canSeeFull: boolean | null;
  }>(() => ({
    workId: activeSelectedWorkId,
    dlpMode: selectedProject?.dlp_client_mode ?? null,
    canSeeFull: selectedProject?.can_see_full_team_names ?? null,
  }));

  if (
    prevSelectionSync.workId !== activeSelectedWorkId ||
    prevSelectionSync.dlpMode !== (selectedProject?.dlp_client_mode ?? null) ||
    prevSelectionSync.canSeeFull !== (selectedProject?.can_see_full_team_names ?? null)
  ) {
    setPrevSelectionSync({
      workId: activeSelectedWorkId,
      dlpMode: selectedProject?.dlp_client_mode ?? null,
      canSeeFull: selectedProject?.can_see_full_team_names ?? null,
    });
    if (selectedProject) {
      setDlpModeDraft(selectedProject.dlp_client_mode);
      setShowFullNamesDraft(selectedProject.can_see_full_team_names);
    }
    if (prevSelectionSync.workId !== activeSelectedWorkId) {
      setClientMembers([]);
      setMembersError(null);
      setMembersLoading(Boolean(activeSelectedWorkId));
    }
  }

  useEffect(() => {
    if (!activeSelectedWorkId) return;

    let cancelled = false;

    void loadProjectMembersForProvisioningAction(activeSelectedWorkId)
      .then((res) => {
        if (cancelled) return;
        if (!res.success || !res.data) {
          setClientMembers([]);
          setMembersError(res.error ?? 'Failed to load client seats.');
          setMembersLoading(false);
          return;
        }
        const filteredSeats = res.data.members
          .filter(
            (m) => m.member_role === 'client_primary' || m.member_role === 'client_stakeholder'
          )
          .map((m) => ({
            id: m.id,
            user_id: m.user_id,
            email: m.email,
            full_name: m.full_name,
            member_role: m.member_role,
            public_display_alias: m.public_display_alias,
            status: m.status,
          }));
        setClientMembers(filteredSeats);
        setMembersLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setClientMembers([]);
        setMembersError('Unable to load client seats.');
        setMembersLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSelectedWorkId, membersReloadKey]);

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

  const handleSelectCard = useCallback((workId: string) => {
    setSelectedWorkId(workId);
    setErrorMsg(null);
    setSuccessMsg(null);
  }, []);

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
        dlpClientMode: dlpModeDraft,
        canSeeFullTeamNames: showFullNamesDraft,
      });
      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to activate Client Portal.');
        return;
      }
      setSuccessMsg(`Client Portal activated for ${project.project_code}.`);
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
        setErrorMsg(res.error ?? 'Failed to lock Client Portal.');
        return;
      }
      setSuccessMsg(
        `Portal locked for ${target.project_code}: ${res.data.revokedUserCount} active client session(s) terminated.`
      );
      onDataMutated();
    });
  }

  function handleGovernanceChange(
    nextDlpMode: HubDlpClientMode,
    nextShowFullNames: boolean
  ): void {
    if (!isSuperAdmin || !selectedProject) return;
    const prevDlp = dlpModeDraft;
    const prevShow = showFullNamesDraft;

    setDlpModeDraft(nextDlpMode);
    setShowFullNamesDraft(nextShowFullNames);
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await toggleClientHubAction({
        workId: selectedProject.work_id,
        enabled: selectedProject.hub_enabled,
        dlpClientMode: nextDlpMode,
        canSeeFullTeamNames: nextShowFullNames,
      });
      if (!res.success) {
        setDlpModeDraft(prevDlp);
        setShowFullNamesDraft(prevShow);
        setErrorMsg(res.error ?? 'Failed to update governance settings.');
        return;
      }
      setSuccessMsg(`Governance updated for ${selectedProject.project_code}.`);
      onDataMutated();
    });
  }

  const selectedClampedProgress = selectedProject
    ? Math.max(0, Math.min(100, selectedProject.client_progress_percent))
    : 0;

  return (
    <div className={styles.container}>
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

      <div className={styles.asymmetricShell}>
        <div className={styles.leftColumn}>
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
                  { id: 'enabled', label: 'Live' },
                  { id: 'disabled', label: 'Locked' },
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

          {filteredProjects.length === 0 ? (
            <div className={styles.emptyState}>
              No projects match the selected Hub filter. Adjust your search or filter criteria.
            </div>
          ) : (
            <div className={styles.portalGrid} role="list" aria-label="Project Portals">
              {filteredProjects.map((project) => {
                const isSelected = selectedProject?.work_id === project.work_id;
                const clampedProgress = Math.max(
                  0,
                  Math.min(100, project.client_progress_percent)
                );
                const displayTitle = project.company || project.client_name;
                const initials = getSeatInitials(displayTitle);

                return (
                  <article
                    key={project.work_id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    aria-label={`Inspect ${project.project_code} ${displayTitle}`}
                    className={`${styles.portalCard} ${
                      isSelected ? styles.portalCardSelected : ''
                    }`}
                    onClick={() => handleSelectCard(project.work_id)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectCard(project.work_id);
                      }
                    }}
                  >
                    <div className={styles.cardTop}>
                      <span className={styles.projectCodeChip}>{project.project_code}</span>
                      <div className={styles.cardTopPills}>
                        <span
                          className={`${styles.statusPill} ${
                            project.hub_enabled ? styles.statusPillLive : styles.statusPillLocked
                          }`}
                        >
                          <span
                            className={`${styles.statusDot} ${
                              project.hub_enabled ? styles.statusDotLive : ''
                            }`}
                          />
                          {project.hub_enabled ? 'Live' : 'Locked'}
                        </span>
                        <span className={styles.dlpBadge}>
                          {project.dlp_client_mode === 'hard_redact'
                            ? 'Hard Redact'
                            : 'Flag & Alert'}
                        </span>
                      </div>
                    </div>

                    <div className={styles.cardBody}>
                      <h3 className={styles.cardTitle}>{displayTitle}</h3>
                      <p className={styles.cardContact}>
                        {project.company ? project.client_name : project.service_scope}
                      </p>

                      <div className={styles.progressBlock}>
                        <div className={styles.progressHeader}>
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
                          aria-label={`${project.project_code} delivery progress`}
                        >
                          <div
                            className={styles.progressFill}
                            style={{ width: `${clampedProgress}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className={styles.cardFooter}>
                      <div className={styles.seatTelemetry}>
                        <span className={styles.seatAvatar} aria-hidden="true">
                          {initials}
                        </span>
                        <div className={styles.seatMeta}>
                          <span className={styles.seatsCount}>
                            {project.active_client_seats} client · {project.active_staff_members}{' '}
                            staff
                          </span>
                          <div className={styles.signalRow}>
                            <span
                              className={`${styles.signalChip} ${
                                project.open_escalations_count > 0 ? styles.signalChipAlert : ''
                              }`}
                            >
                              {project.open_escalations_count} esc
                            </span>
                            <span
                              className={`${styles.signalChip} ${
                                project.unreviewed_dlp_count > 0 ? styles.signalChipAlert : ''
                              }`}
                            >
                              {project.unreviewed_dlp_count} DLP
                            </span>
                            <span
                              className={`${styles.signalChip} ${
                                project.unread_client_messages_count > 0
                                  ? styles.signalChipUnread
                                  : ''
                              }`}
                            >
                              {project.unread_client_messages_count} unread
                            </span>
                          </div>
                        </div>
                      </div>

                      <Link
                        href={`/admin/client-hub/${project.work_id}`}
                        className={styles.consoleLink}
                        onClick={(e) => e.stopPropagation()}
                      >
                        Console →
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <aside className={styles.inspectorColumn} aria-label="Command Inspector">
          {selectedProject ? (
            <div className={styles.inspectorSurface}>
              <header className={styles.obsidianHeader}>
                <div className={styles.obsidianTopRow}>
                  <span className={styles.obsidianCode}>{selectedProject.project_code}</span>
                  <span
                    className={`${styles.obsidianStatusPill} ${
                      selectedProject.hub_enabled
                        ? styles.obsidianStatusLive
                        : styles.obsidianStatusLocked
                    }`}
                  >
                    <span
                      className={`${styles.statusDot} ${
                        selectedProject.hub_enabled ? styles.statusDotLive : ''
                      }`}
                    />
                    {selectedProject.hub_enabled ? 'Live' : 'Locked'}
                  </span>
                </div>

                <h2 className={styles.obsidianTitle}>
                  {selectedProject.company || selectedProject.client_name}
                </h2>
                <p className={styles.obsidianContact}>
                  Primary Contact: {selectedProject.client_name} · {selectedClampedProgress}%{' '}
                  {selectedProject.delivery_stage.replace(/_/g, ' ')}
                </p>

                <div className={styles.obsidianActions}>
                  <Link
                    href={`/hub/${selectedProject.project_code}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.openPortalBtn}
                  >
                    Open Portal ↗
                  </Link>
                </div>
              </header>

              <section className={styles.inspectorSection} aria-labelledby="governance-heading">
                <div className={styles.sectionHeader}>
                  <h3 id="governance-heading" className={styles.sectionTitle}>
                    Live Governance Controls
                  </h3>
                  {!isSuperAdmin && (
                    <span className={styles.readOnlyTag}>Super Admin only</span>
                  )}
                </div>

                <div className={styles.governanceStack}>
                  <button
                    type="button"
                    disabled={!isSuperAdmin || isPending}
                    className={
                      selectedProject.hub_enabled
                        ? styles.lockPortalBtn
                        : styles.activatePortalBtn
                    }
                    onClick={() => handleToggleHubClick(selectedProject)}
                  >
                    {selectedProject.hub_enabled ? 'Lock Portal' : 'Activate Portal'}
                  </button>

                  <div className={styles.controlRow}>
                    <label htmlFor="inspector-dlp-mode" className={styles.controlLabel}>
                      DLP Mode
                    </label>
                    <select
                      id="inspector-dlp-mode"
                      className={styles.controlSelect}
                      disabled={!isSuperAdmin || isPending}
                      value={dlpModeDraft}
                      onChange={(e) =>
                        handleGovernanceChange(
                          e.target.value as HubDlpClientMode,
                          showFullNamesDraft
                        )
                      }
                    >
                      <option value="hard_redact">Hard Redact</option>
                      <option value="flag_and_alert">Flag &amp; Alert</option>
                    </select>
                  </div>

                  <label className={styles.toggleRow}>
                    <span className={styles.controlLabel}>Show Full Team Names</span>
                    <input
                      type="checkbox"
                      className={styles.toggleCheckbox}
                      disabled={!isSuperAdmin || isPending}
                      checked={showFullNamesDraft}
                      onChange={(e) =>
                        handleGovernanceChange(dlpModeDraft, e.target.checked)
                      }
                    />
                  </label>
                </div>
              </section>

              <section className={styles.inspectorSection} aria-labelledby="client-users-heading">
                <div className={styles.sectionHeader}>
                  <h3 id="client-users-heading" className={styles.sectionTitle}>
                    Client Users &amp; Passwords
                  </h3>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      className={styles.addClientBtn}
                      onClick={() => setAddUserModalOpen(true)}
                    >
                      + Add Client User
                    </button>
                  )}
                </div>

                {membersLoading ? (
                  <p className={styles.inspectorMuted} aria-busy="true">
                    Loading client seats...
                  </p>
                ) : membersError ? (
                  <p className={styles.inspectorError} role="alert">
                    {membersError}
                  </p>
                ) : clientMembers.length === 0 ? (
                  <p className={styles.inspectorMuted}>
                    No client seats provisioned for this portal yet.
                  </p>
                ) : (
                  <ul className={styles.clientSeatList}>
                    {clientMembers.map((seat) => (
                      <li key={seat.id} className={styles.clientSeatRow}>
                        <div className={styles.clientSeatInfo}>
                          <span className={styles.clientSeatAlias}>
                            {seat.public_display_alias || seat.full_name || 'Client User'}
                          </span>
                          <span className={styles.clientSeatEmail}>
                            {seat.email || 'No email recorded'}
                          </span>
                        </div>
                        <div className={styles.clientSeatBadges}>
                          <span className={styles.seatRoleTag}>
                            {formatClientRole(seat.member_role)}
                          </span>
                          <span
                            className={`${styles.seatStatusTag} ${
                              seat.status === 'active'
                                ? styles.seatStatusActive
                                : styles.seatStatusInactive
                            }`}
                          >
                            {seat.status}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className={styles.inspectorSection} aria-label="Quick-Jump Action Dock">
                <div className={styles.quickJumpGrid}>
                  <button
                    type="button"
                    className={styles.quickJumpBtn}
                    onClick={() => onJumpToChat(selectedProject.work_id)}
                  >
                    Live Chat
                  </button>
                  <Link
                    href={`/admin/client-hub/${selectedProject.work_id}?section=milestones`}
                    className={styles.quickJumpBtn}
                  >
                    Milestones
                  </Link>
                  <Link
                    href={`/admin/client-hub/${selectedProject.work_id}?section=governance`}
                    className={styles.quickJumpBtn}
                  >
                    Governance
                  </Link>
                </div>

                <Link
                  href={`/admin/client-hub/${selectedProject.work_id}`}
                  className={styles.primaryConsoleBtn}
                >
                  Open Full Project Console →
                </Link>
              </section>
            </div>
          ) : (
            <div className={styles.inspectorEmpty}>
              Select a project portal on the left to inspect governance, client seats, and live
              controls.
            </div>
          )}
        </aside>
      </div>

      {selectedProject && (
        <AddClientUserModal
          isOpen={addUserModalOpen}
          workId={selectedProject.work_id}
          projectCode={selectedProject.project_code}
          onClose={() => setAddUserModalOpen(false)}
          onProvisioned={() => {
            setMembersReloadKey((prev) => prev + 1);
            onDataMutated();
          }}
        />
      )}

      {killSwitchTarget && (
        <div
          className={styles.modalOverlay}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isPending) setKillSwitchTarget(null);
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
              Lock Portal for {killSwitchTarget.project_code}?
            </h2>
            <p className={styles.modalBody}>
              Locking the Client Portal immediately blocks external client logins, broadcasts a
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
                {isPending ? 'Locking...' : 'Confirm Lock Portal'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
