'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type {
  ClientWorkDeliveryStage,
  ClientWorkHealthStatus,
  ClientWorkItem,
  ClientWorkMilestone,
  WorkActivityItem,
} from '@/types/crm';
import { formatCrmCurrency } from '@/app/admin/lib/currency';
import {
  archiveClientWorkAction,
  assignClientWorkDirectorsAction,
  deleteClientWorkAction,
  getWorkActivitiesAction,
  updateClientWorkDetailsAction,
  updateClientWorkHealthAction,
  updateClientWorkMilestoneAction,
  updateClientWorkStageAction,
  upsertWorkMilestonesAction,
} from '@/app/actions/works';
import { WorksIcon } from './WorksIcons';
import {
  canEditWorkItem,
  formatWorkDateTime,
  getMilestoneStats,
  getStageLabel,
  getUpsellHref,
  HEALTH_CLASS_MAP,
  HEALTH_LABELS,
  toDateInputValue,
  WORK_STAGES,
  type WorksStaffMember,
} from './worksModels';
import styles from '../WorksWorkspaceClient.module.scss';

type DrawerTab = 'overview' | 'milestones' | 'team' | 'activity';

export interface WorkCommandDrawerProps {
  work: ClientWorkItem | null;
  userRole?: string;
  userId?: string;
  canOpenDeals: boolean;
  canOpenLeads: boolean;
  canViewFinancials: boolean;
  canCreateUpsell: boolean;
  staffMembers: WorksStaffMember[];
  onClose: () => void;
  onWorkUpdated: (updated: ClientWorkItem) => void;
  onWorkDeleted: (deletedId: string) => void;
}

const EVENT_LABELS: Record<WorkActivityItem['event_type'], string> = {
  created: 'Project Created',
  stage_changed: 'Stage Transitioned',
  health_changed: 'Health Status Updated',
  milestone_updated: 'Milestones Updated',
  directors_assigned: 'Team Assigned',
  details_updated: 'Details Updated',
  archived: 'Project Archived',
  restored: 'Project Restored',
  upsell_linked: 'Upsell Linked',
};

/**
 * Slide-over Project Command Drawer synced with ?workId=... URL deep links.
 * Implements 4 operational tabs: Overview & Edit, Milestones & Deliverables, Team Assignment, and Activity History.
 */
export function WorkCommandDrawer({
  work,
  userRole,
  userId,
  canOpenDeals,
  canOpenLeads,
  canViewFinancials,
  canCreateUpsell,
  staffMembers,
  onClose,
  onWorkUpdated,
  onWorkDeleted,
}: WorkCommandDrawerProps): React.ReactElement | null {
  const [activeTab, setActiveTab] = useState<DrawerTab>('overview');
  const [trackedWorkId, setTrackedWorkId] = useState<string | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [drawerSuccess, setDrawerSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [clientName, setClientName] = useState('');
  const [company, setCompany] = useState('');
  const [serviceScope, setServiceScope] = useState('');
  const [contractValue, setContractValue] = useState('');
  const [kickoffDate, setKickoffDate] = useState('');
  const [targetDeliveryDate, setTargetDeliveryDate] = useState('');
  const [deliverablesUrl, setDeliverablesUrl] = useState('');
  const [notes, setNotes] = useState('');

  const [stageDraft, setStageDraft] = useState<ClientWorkDeliveryStage>('kickoff');
  const [stageNote, setStageNote] = useState('');
  const [healthDraft, setHealthDraft] = useState<ClientWorkHealthStatus>('on_track');
  const [healthReason, setHealthReason] = useState('');

  const [milestonesDraft, setMilestonesDraft] = useState<ClientWorkMilestone[]>([]);
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');

  const [accountLeadDraft, setAccountLeadDraft] = useState('');
  const [creativeLeadDraft, setCreativeLeadDraft] = useState('');
  const [techLeadDraft, setTechLeadDraft] = useState('');

  const [confirmDelete, setConfirmDelete] = useState(false);

  const [activities, setActivities] = useState<WorkActivityItem[]>([]);
  const [activitiesLoading, setActivitiesLoading] = useState(false);
  const [activitiesError, setActivitiesError] = useState<string | null>(null);

  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const activeWorkIdRef = useRef<string | null>(work?.id ?? null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    activeWorkIdRef.current = work?.id ?? null;
  }, [work?.id]);

  if (work && work.id !== trackedWorkId) {
    setTrackedWorkId(work.id);
    setActiveTab('overview');
    setDrawerError(null);
    setDrawerSuccess(null);
    setConfirmDelete(false);
    setClientName(work.client_name);
    setCompany(work.company ?? '');
    setServiceScope(work.service_scope);
    setContractValue(canViewFinancials ? String(work.contract_value ?? 0) : '');
    setKickoffDate(toDateInputValue(work.kickoff_date));
    setTargetDeliveryDate(toDateInputValue(work.target_delivery_date));
    setDeliverablesUrl(work.deliverables_url ?? '');
    setNotes(work.notes ?? '');
    setStageDraft(work.delivery_stage);
    setStageNote('');
    setHealthDraft(work.health_status);
    setHealthReason('');
    setMilestonesDraft(work.milestones.map((m) => ({ ...m })));
    setNewMilestoneTitle('');
    setAccountLeadDraft(work.account_lead_id ?? '');
    setCreativeLeadDraft(work.creative_lead_id ?? '');
    setTechLeadDraft(work.tech_lead_id ?? '');
    setActivities([]);
    setActivitiesError(null);
  } else if (!work && trackedWorkId !== null) {
    setTrackedWorkId(null);
  }

  const loadActivities = useCallback(async (workId: string): Promise<void> => {
    setActivitiesLoading(true);
    setActivitiesError(null);
    const res = await getWorkActivitiesAction(workId);
    if (activeWorkIdRef.current !== workId) return;
    setActivitiesLoading(false);
    if (!res.success || !res.data) {
      setActivitiesError(res.error || 'Could not load activity history.');
      return;
    }
    setActivities(res.data);
  }, []);

  const currentWorkId = work?.id ?? null;

  useEffect(() => {
    if (!currentWorkId) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      panelRef.current?.focus();
    }, 10);

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusable = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus?.();
    };
  }, [currentWorkId]);

  if (!work) return null;

  const editable = canEditWorkItem(work, userRole, userId) && !work.archived_at;
  const canManageGovernance = userRole === 'admin' || userRole === 'sales_manager';
  const canDelete = userRole === 'admin';
  const stats = getMilestoneStats(work);
  const accountLabel = (work.company || '').trim() || work.client_name.trim();
  const upsellHref = getUpsellHref(accountLabel);

  const handleSaveDetails = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!editable || isSaving) return;
    setIsSaving(true);
    setDrawerError(null);
    setDrawerSuccess(null);

    const payload: Record<string, unknown> = {
      workId: work.id,
      clientName,
      company: company || null,
      serviceScope,
      kickoffDate: kickoffDate || null,
      targetDeliveryDate: targetDeliveryDate || null,
      deliverablesUrl: deliverablesUrl || null,
      notes: notes || null,
    };
    if (canViewFinancials) {
      payload.contractValue = contractValue === '' ? 0 : Number(contractValue);
    }

    const res = await updateClientWorkDetailsAction(payload);
    setIsSaving(false);
    if (!res.success || !res.data) {
      setDrawerError(res.error || 'Failed to update project details.');
      return;
    }
    onWorkUpdated(res.data);
    setDrawerSuccess('Project details saved.');
  };

  const handleApplyStage = async (): Promise<void> => {
    if (!editable || isSaving) return;
    setIsSaving(true);
    setDrawerError(null);
    setDrawerSuccess(null);

    const res = await updateClientWorkStageAction({
      workId: work.id,
      stage: stageDraft,
      notes: stageNote || null,
    });
    setIsSaving(false);
    if (!res.success || !res.data) {
      setDrawerError(res.error || 'Failed to update delivery stage.');
      return;
    }
    const nextHealth = res.data.healthStatus as ClientWorkHealthStatus;
    setHealthDraft(nextHealth);
    setStageNote('');
    onWorkUpdated({
      ...work,
      delivery_stage: stageDraft,
      health_status: nextHealth,
      updated_at: new Date().toISOString(),
    });
    setDrawerSuccess(`Stage updated to ${getStageLabel(stageDraft)}.`);
  };

  const handleApplyHealth = async (): Promise<void> => {
    if (!editable || isSaving) return;
    setIsSaving(true);
    setDrawerError(null);
    setDrawerSuccess(null);

    const res = await updateClientWorkHealthAction({
      workId: work.id,
      healthStatus: healthDraft,
      reason: healthReason || null,
    });
    setIsSaving(false);
    if (!res.success) {
      setDrawerError(res.error || 'Failed to update health status.');
      return;
    }
    setHealthReason('');
    onWorkUpdated({
      ...work,
      health_status: healthDraft,
      updated_at: new Date().toISOString(),
    });
    setDrawerSuccess(`Health updated to ${HEALTH_LABELS[healthDraft]}.`);
  };

  const handleAddMilestoneDraft = (): void => {
    const trimmed = newMilestoneTitle.trim();
    if (!trimmed) return;
    const nextItem: ClientWorkMilestone = {
      id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: trimmed,
      status: 'pending',
      completed_at: null,
      due_date: null,
      assignee_id: null,
      deliverable_url: null,
    };
    setMilestonesDraft((prev) => [...prev, nextItem]);
    setNewMilestoneTitle('');
  };

  const handleMoveMilestone = (index: number, delta: -1 | 1): void => {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= milestonesDraft.length) return;
    const copy = [...milestonesDraft];
    const [item] = copy.splice(index, 1);
    copy.splice(targetIndex, 0, item);
    setMilestonesDraft(copy);
  };

  const handleRemoveMilestone = (id: string): void => {
    setMilestonesDraft((prev) => prev.filter((m) => m.id !== id));
  };

  const handleQuickToggleMilestone = async (milestone: ClientWorkMilestone): Promise<void> => {
    if (!editable || isSaving) return;
    const isSavedOnServer = work.milestones.some((m) => m.id === milestone.id);
    const nextStatus: ClientWorkMilestone['status'] =
      milestone.status === 'completed' ? 'pending' : 'completed';

    setMilestonesDraft((prev) =>
      prev.map((m) => (m.id === milestone.id ? { ...m, status: nextStatus } : m))
    );

    if (!isSavedOnServer) return;

    setIsSaving(true);
    setDrawerError(null);
    const res = await updateClientWorkMilestoneAction({
      workId: work.id,
      milestoneId: milestone.id,
      status: nextStatus,
    });
    setIsSaving(false);
    if (!res.success || !res.data) {
      setDrawerError(res.error || 'Failed to toggle milestone.');
      setMilestonesDraft((prev) =>
        prev.map((m) =>
          m.id === milestone.id ? { ...m, status: milestone.status } : m
        )
      );
      return;
    }
    const serverToggled = res.data.find((m) => m.id === milestone.id);
    setMilestonesDraft((prev) =>
      prev.map((m) =>
        m.id === milestone.id
          ? {
              ...m,
              status: nextStatus,
              completed_at:
                serverToggled?.completed_at ??
                (nextStatus === 'completed' ? new Date().toISOString() : null),
            }
          : m
      )
    );
    onWorkUpdated({
      ...work,
      milestones: res.data,
      updated_at: new Date().toISOString(),
    });
  };

  const handleSaveMilestones = async (): Promise<void> => {
    if (!editable || isSaving) return;
    setIsSaving(true);
    setDrawerError(null);
    setDrawerSuccess(null);

    const res = await upsertWorkMilestonesAction({
      workId: work.id,
      milestones: milestonesDraft,
    });
    setIsSaving(false);
    if (!res.success || !res.data) {
      setDrawerError(res.error || 'Failed to save milestones.');
      return;
    }
    setMilestonesDraft(res.data);
    onWorkUpdated({
      ...work,
      milestones: res.data,
      updated_at: new Date().toISOString(),
    });
    setDrawerSuccess('Milestones saved.');
  };

  const handleSaveTeam = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!canManageGovernance || isSaving) return;
    setIsSaving(true);
    setDrawerError(null);
    setDrawerSuccess(null);

    const res = await assignClientWorkDirectorsAction({
      workId: work.id,
      accountLeadId: accountLeadDraft || null,
      creativeLeadId: creativeLeadDraft || null,
      techLeadId: techLeadDraft || null,
    });
    setIsSaving(false);
    if (!res.success) {
      setDrawerError(res.error || 'Failed to update project team.');
      return;
    }

    const resolveName = (id: string) => {
      if (!id) return null;
      const found = staffMembers.find((m) => m.id === id);
      return found ? { full_name: found.full_name } : null;
    };

    onWorkUpdated({
      ...work,
      account_lead_id: accountLeadDraft || null,
      creative_lead_id: creativeLeadDraft || null,
      tech_lead_id: techLeadDraft || null,
      account_lead: resolveName(accountLeadDraft),
      creative_lead: resolveName(creativeLeadDraft),
      tech_lead: resolveName(techLeadDraft),
      updated_at: new Date().toISOString(),
    });
    setDrawerSuccess('Project team leads updated.');
  };

  const handleToggleArchive = async (): Promise<void> => {
    if (!canManageGovernance || isSaving) return;
    const nextArchived = !work.archived_at;
    setIsSaving(true);
    setDrawerError(null);
    setDrawerSuccess(null);

    const res = await archiveClientWorkAction({
      workId: work.id,
      archived: nextArchived,
    });
    setIsSaving(false);
    if (!res.success || !res.data) {
      setDrawerError(res.error || 'Failed to change archive state.');
      return;
    }
    onWorkUpdated({
      ...work,
      archived_at: res.data.archivedAt,
      updated_at: new Date().toISOString(),
    });
    setDrawerSuccess(nextArchived ? 'Project archived.' : 'Project restored to active portfolio.');
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!canDelete || isSaving) return;
    setIsSaving(true);
    setDrawerError(null);

    const res = await deleteClientWorkAction({ workId: work.id });
    setIsSaving(false);
    if (!res.success) {
      setDrawerError(res.error || 'Failed to delete project.');
      return;
    }
    onWorkDeleted(work.id);
    onClose();
  };

  return (
    <div
      className={styles.drawerOverlay}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={styles.drawerPanel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-project-title"
        tabIndex={-1}
      >
        <header className={styles.drawerHeader}>
          <div className={styles.drawerHeaderTop}>
            <div className={styles.drawerBadges}>
              <span className={styles.projectCode}>{work.project_code}</span>
              <span className={`${styles.healthBadge} ${HEALTH_CLASS_MAP[work.health_status]}`}>
                <span className={styles.healthDot} aria-hidden="true" />
                <span>{HEALTH_LABELS[work.health_status]}</span>
              </span>
              <span className={styles.stageTag}>{getStageLabel(work.delivery_stage)}</span>
              {work.archived_at && <span className={styles.archivedTag}>Archived</span>}
            </div>
            <button
              type="button"
              className={styles.drawerCloseBtn}
              aria-label="Close project command drawer"
              onClick={onClose}
            >
              <WorksIcon name="close" size={18} />
            </button>
          </div>

          <h2 id="drawer-project-title" className={styles.drawerTitle}>
            {work.company || work.client_name}
          </h2>
          <p className={styles.drawerSubtitle}>
            {work.company ? `Contact: ${work.client_name} | ` : ''}
            {work.service_scope}
            {canViewFinancials
              ? ` | ${formatCrmCurrency(work.contract_value)}`
              : ''}
          </p>

          <div className={styles.drawerQuickLinks}>
            {work.lead_id && (canOpenDeals || canOpenLeads) && (
              <Link
                href={
                  canOpenDeals
                    ? `/admin/deals/${encodeURIComponent(work.lead_id)}`
                    : `/admin/leads/${encodeURIComponent(work.lead_id)}`
                }
                className={styles.drawerActionLink}
              >
                <span>{canOpenDeals ? 'Open Linked Lead / Deal' : 'Open Linked Lead'}</span>
                <WorksIcon name="external" size={14} />
              </Link>
            )}
            {canCreateUpsell && (
              <Link href={upsellHref} className={styles.drawerActionLink}>
                <WorksIcon name="plus" size={14} />
                <span>New Offer / Upsell</span>
              </Link>
            )}
            {work.deliverables_url && /^https?:\/\//i.test(work.deliverables_url) && (
              <a
                href={work.deliverables_url}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.drawerActionLink}
              >
                <span>Deliverables Folder</span>
                <WorksIcon name="external" size={14} />
              </a>
            )}
          </div>
        </header>

        <nav className={styles.drawerTabs} aria-label="Project sections">
          {(
            [
              ['overview', 'Overview & Edit'],
              ['milestones', `Milestones (${stats.completed}/${stats.total})`],
              ['team', 'Team Assignment'],
              ['activity', 'Activity History'],
            ] as Array<[DrawerTab, string]>
          ).map(([tabKey, label]) => (
            <button
              key={tabKey}
              type="button"
              aria-current={activeTab === tabKey ? 'page' : undefined}
              className={
                activeTab === tabKey ? styles.drawerTabActive : styles.drawerTab
              }
              onClick={() => {
                setActiveTab(tabKey);
                setDrawerError(null);
                setDrawerSuccess(null);
                if (tabKey === 'activity') {
                  void loadActivities(work.id);
                }
              }}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className={styles.drawerBody}>
          {drawerError && (
            <div className={styles.drawerAlertError} role="alert">
              {drawerError}
            </div>
          )}
          {drawerSuccess && (
            <div className={styles.drawerAlertSuccess} role="status">
              {drawerSuccess}
            </div>
          )}

          {activeTab === 'overview' && (
            <div className={styles.drawerSectionStack}>
              <section className={styles.drawerCard}>
                <h3 className={styles.drawerCardTitle}>Stage &amp; Delivery Health</h3>
                <div className={styles.twoColGrid}>
                  <div className={styles.controlGroup}>
                    <label htmlFor="drawer-stage-select">Delivery stage</label>
                    <select
                      id="drawer-stage-select"
                      value={stageDraft}
                      disabled={!editable || isSaving}
                      onChange={(e) =>
                        setStageDraft(e.target.value as ClientWorkDeliveryStage)
                      }
                    >
                      {WORK_STAGES.map((stage) => (
                        <option key={stage.key} value={stage.key}>
                          {stage.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={stageNote}
                      disabled={!editable || isSaving}
                      onChange={(e) => setStageNote(e.target.value)}
                      placeholder="Optional stage transition note"
                      maxLength={1000}
                    />
                    {editable && (
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        disabled={isSaving}
                        onClick={handleApplyStage}
                      >
                        Update Stage
                      </button>
                    )}
                  </div>

                  <div className={styles.controlGroup}>
                    <label htmlFor="drawer-health-select">Health status</label>
                    <select
                      id="drawer-health-select"
                      value={healthDraft}
                      disabled={!editable || isSaving}
                      onChange={(e) =>
                        setHealthDraft(e.target.value as ClientWorkHealthStatus)
                      }
                    >
                      {Object.entries(HEALTH_LABELS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={healthReason}
                      disabled={!editable || isSaving}
                      onChange={(e) => setHealthReason(e.target.value)}
                      placeholder="Optional health explanation or blocker"
                      maxLength={500}
                    />
                    {editable && (
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        disabled={isSaving}
                        onClick={handleApplyHealth}
                      >
                        Update Health
                      </button>
                    )}
                  </div>
                </div>
              </section>

              <form className={styles.drawerCard} onSubmit={handleSaveDetails}>
                <h3 className={styles.drawerCardTitle}>Project Details</h3>
                <div className={styles.twoColGrid}>
                  <label className={styles.fieldLabel}>
                    <span>Client contact name</span>
                    <input
                      type="text"
                      required
                      disabled={!editable || isSaving}
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      maxLength={120}
                    />
                  </label>
                  <label className={styles.fieldLabel}>
                    <span>Company / Account</span>
                    <input
                      type="text"
                      disabled={!editable || isSaving}
                      value={company}
                      onChange={(e) => setCompany(e.target.value)}
                      maxLength={120}
                    />
                  </label>
                </div>

                <label className={styles.fieldLabel}>
                  <span>Service scope</span>
                  <input
                    type="text"
                    required
                    disabled={!editable || isSaving}
                    value={serviceScope}
                    onChange={(e) => setServiceScope(e.target.value)}
                    maxLength={200}
                  />
                </label>

                <div className={styles.threeColGrid}>
                  <label className={styles.fieldLabel}>
                    <span>Contract value (INR)</span>
                    {canViewFinancials ? (
                      <input
                        type="number"
                        min="0"
                        step="1"
                        disabled={!editable || isSaving}
                        value={contractValue}
                        onChange={(e) => setContractValue(e.target.value)}
                      />
                    ) : (
                      <input type="text" readOnly disabled value="Restricted" />
                    )}
                  </label>
                  <label className={styles.fieldLabel}>
                    <span>Kickoff date</span>
                    <input
                      type="date"
                      disabled={!editable || isSaving}
                      value={kickoffDate}
                      onChange={(e) => setKickoffDate(e.target.value)}
                    />
                  </label>
                  <label className={styles.fieldLabel}>
                    <span>Target delivery date</span>
                    <input
                      type="date"
                      disabled={!editable || isSaving}
                      value={targetDeliveryDate}
                      onChange={(e) => setTargetDeliveryDate(e.target.value)}
                    />
                  </label>
                </div>

                <label className={styles.fieldLabel}>
                  <span>Shared deliverables URL (Figma, Drive, Staging)</span>
                  <input
                    type="url"
                    disabled={!editable || isSaving}
                    value={deliverablesUrl}
                    onChange={(e) => setDeliverablesUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </label>

                <label className={styles.fieldLabel}>
                  <span>Delivery notes</span>
                  <textarea
                    rows={4}
                    disabled={!editable || isSaving}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    maxLength={4000}
                    placeholder="Client requirements, stakeholder cadence, or scope clarifications"
                  />
                </label>

                {editable && (
                  <div className={styles.drawerFormActions}>
                    <button
                      type="submit"
                      className={styles.primaryCta}
                      disabled={isSaving}
                    >
                      {isSaving ? 'Saving...' : 'Save Project Details'}
                    </button>
                  </div>
                )}
              </form>

              {canManageGovernance && (
                <section className={styles.drawerCard}>
                  <h3 className={styles.drawerCardTitle}>Project Governance</h3>
                  <div className={styles.governanceActions}>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      disabled={isSaving}
                      onClick={handleToggleArchive}
                    >
                      <WorksIcon name="archive" size={15} />
                      <span>
                        {work.archived_at ? 'Restore to Active' : 'Archive Project'}
                      </span>
                    </button>

                    {canDelete && !confirmDelete && (
                      <button
                        type="button"
                        className={styles.dangerOutlineBtn}
                        disabled={isSaving}
                        onClick={() => setConfirmDelete(true)}
                      >
                        <WorksIcon name="trash" size={15} />
                        <span>Delete Project</span>
                      </button>
                    )}

                    {canDelete && confirmDelete && (
                      <div className={styles.confirmDeleteRow}>
                        <span>Permanently delete {work.project_code}?</span>
                        <button
                          type="button"
                          className={styles.dangerSolidBtn}
                          disabled={isSaving}
                          onClick={handleConfirmDelete}
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          disabled={isSaving}
                          onClick={() => setConfirmDelete(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>
          )}

          {activeTab === 'milestones' && (
            <div className={styles.drawerSectionStack}>
              {editable && (
                <div className={styles.addMilestoneBar}>
                  <input
                    type="text"
                    value={newMilestoneTitle}
                    onChange={(e) => setNewMilestoneTitle(e.target.value)}
                    placeholder="Add a deliverable milestone title"
                    maxLength={160}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddMilestoneDraft();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={handleAddMilestoneDraft}
                  >
                    <WorksIcon name="plus" size={15} />
                    <span>Add</span>
                  </button>
                </div>
              )}

              {milestonesDraft.length === 0 ? (
                <p className={styles.emptyNotice}>
                  No milestones recorded yet. Add milestones above to track delivery progress.
                </p>
              ) : (
                <ul className={styles.milestoneEditorList}>
                  {milestonesDraft.map((m, idx) => (
                    <li key={m.id} className={styles.milestoneEditorItem}>
                      <div className={styles.milestoneEditorTop}>
                        <button
                          type="button"
                          className={
                            m.status === 'completed'
                              ? styles.milestoneCheckDone
                              : styles.milestoneCheck
                          }
                          disabled={!editable || isSaving}
                          aria-label={`Toggle ${m.title} completion`}
                          onClick={() => void handleQuickToggleMilestone(m)}
                        >
                          {m.status === 'completed' && <WorksIcon name="check" size={14} />}
                        </button>

                        <input
                          type="text"
                          className={styles.milestoneTitleInput}
                          aria-label="Milestone title"
                          disabled={!editable || isSaving}
                          value={m.title}
                          onChange={(e) =>
                            setMilestonesDraft((prev) =>
                              prev.map((item) =>
                                item.id === m.id
                                  ? { ...item, title: e.target.value }
                                  : item
                              )
                            )
                          }
                          maxLength={160}
                        />

                        {editable && (
                          <div className={styles.milestoneOrderBtns}>
                            <button
                              type="button"
                              aria-label="Move milestone up"
                              disabled={idx === 0 || isSaving}
                              onClick={() => handleMoveMilestone(idx, -1)}
                            >
                              <WorksIcon name="up" size={14} />
                            </button>
                            <button
                              type="button"
                              aria-label="Move milestone down"
                              disabled={idx === milestonesDraft.length - 1 || isSaving}
                              onClick={() => handleMoveMilestone(idx, 1)}
                            >
                              <WorksIcon name="down" size={14} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove milestone ${m.title}`}
                              disabled={isSaving}
                              onClick={() => handleRemoveMilestone(m.id)}
                            >
                              <WorksIcon name="trash" size={14} />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className={styles.milestoneEditorMeta}>
                        <label className={styles.fieldLabel}>
                          <span>Status</span>
                          <select
                            disabled={!editable || isSaving}
                            value={m.status}
                            onChange={(e) =>
                              setMilestonesDraft((prev) =>
                                prev.map((item) =>
                                  item.id === m.id
                                    ? {
                                        ...item,
                                        status: e.target.value as ClientWorkMilestone['status'],
                                      }
                                    : item
                                )
                              )
                            }
                          >
                            <option value="pending">Pending</option>
                            <option value="in_progress">In Progress</option>
                            <option value="completed">Completed</option>
                          </select>
                        </label>

                        <label className={styles.fieldLabel}>
                          <span>Due date</span>
                          <input
                            type="date"
                            disabled={!editable || isSaving}
                            value={toDateInputValue(m.due_date)}
                            onChange={(e) =>
                              setMilestonesDraft((prev) =>
                                prev.map((item) =>
                                  item.id === m.id
                                    ? { ...item, due_date: e.target.value || null }
                                    : item
                                )
                              )
                            }
                          />
                        </label>

                        <label className={styles.fieldLabel}>
                          <span>Assignee</span>
                          <select
                            disabled={!editable || isSaving}
                            value={m.assignee_id ?? ''}
                            onChange={(e) =>
                              setMilestonesDraft((prev) =>
                                prev.map((item) =>
                                  item.id === m.id
                                    ? { ...item, assignee_id: e.target.value || null }
                                    : item
                                )
                              )
                            }
                          >
                            <option value="">Unassigned</option>
                            {staffMembers.map((member) => (
                              <option key={member.id} value={member.id}>
                                {member.full_name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className={styles.milestoneUrlRow}>
                        <input
                          type="url"
                          aria-label={`Deliverable URL for ${m.title}`}
                          disabled={!editable || isSaving}
                          value={m.deliverable_url ?? ''}
                          onChange={(e) =>
                            setMilestonesDraft((prev) =>
                              prev.map((item) =>
                                item.id === m.id
                                  ? { ...item, deliverable_url: e.target.value || null }
                                  : item
                              )
                            )
                          }
                          placeholder="Deliverable URL (https://...)"
                        />
                        {m.deliverable_url && /^https?:\/\//i.test(m.deliverable_url) && (
                          <a
                            href={m.deliverable_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={styles.inlineExternalLink}
                          >
                            <span>Open</span>
                            <WorksIcon name="external" size={12} />
                          </a>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {editable && (
                <div className={styles.drawerFormActions}>
                  <button
                    type="button"
                    className={styles.primaryCta}
                    disabled={isSaving}
                    onClick={handleSaveMilestones}
                  >
                    {isSaving ? 'Saving...' : 'Save Milestones'}
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'team' && (
            <form className={styles.drawerCard} onSubmit={handleSaveTeam}>
              <h3 className={styles.drawerCardTitle}>Project Leadership &amp; Delivery Team</h3>
              <p className={styles.drawerHint}>
                Only eligible team members with active CRM access may be assigned as project leads.
              </p>

              <label className={styles.fieldLabel}>
                <span>Account Lead</span>
                <select
                  disabled={!canManageGovernance || Boolean(work.archived_at) || isSaving}
                  value={accountLeadDraft}
                  onChange={(e) => setAccountLeadDraft(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {staffMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.full_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className={styles.fieldLabel}>
                <span>Creative Lead</span>
                <select
                  disabled={!canManageGovernance || Boolean(work.archived_at) || isSaving}
                  value={creativeLeadDraft}
                  onChange={(e) => setCreativeLeadDraft(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {staffMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.full_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className={styles.fieldLabel}>
                <span>Tech Lead</span>
                <select
                  disabled={!canManageGovernance || Boolean(work.archived_at) || isSaving}
                  value={techLeadDraft}
                  onChange={(e) => setTechLeadDraft(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {staffMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.full_name}
                    </option>
                  ))}
                </select>
              </label>

              {canManageGovernance && !work.archived_at ? (
                <div className={styles.drawerFormActions}>
                  <button
                    type="submit"
                    className={styles.primaryCta}
                    disabled={isSaving}
                  >
                    {isSaving ? 'Saving...' : 'Save Team Assignment'}
                  </button>
                </div>
              ) : (
                <p className={styles.drawerHint}>
                  {work.archived_at
                    ? 'Restore this project from archive before reassigning project leads.'
                    : 'Contact an administrator or sales manager to reassign project leads.'}
                </p>
              )}
            </form>
          )}

          {activeTab === 'activity' && (
            <div className={styles.drawerSectionStack}>
              {activitiesLoading && (
                <p className={styles.drawerHint}>Loading audit trail...</p>
              )}
              {activitiesError && (
                <div className={styles.drawerAlertError} role="alert">
                  {activitiesError}
                </div>
              )}
              {!activitiesLoading && !activitiesError && activities.length === 0 && (
                <p className={styles.emptyNotice}>
                  No audit events recorded for this project yet.
                </p>
              )}
              {activities.length > 0 && (
                <ul className={styles.activityList}>
                  {activities.map((item) => {
                    const noteText =
                      typeof item.metadata?.notes === 'string' && item.metadata.notes
                        ? item.metadata.notes
                        : typeof item.metadata?.reason === 'string' && item.metadata.reason
                        ? item.metadata.reason
                        : typeof item.metadata?.summary === 'string' && item.metadata.summary
                        ? item.metadata.summary
                        : null;

                    return (
                      <li key={item.id} className={styles.activityItem}>
                        <div className={styles.activityTop}>
                          <span className={styles.activityEventBadge}>
                            {EVENT_LABELS[item.event_type] ?? item.event_type}
                          </span>
                          <span className={styles.activityTime}>
                            {formatWorkDateTime(item.created_at)}
                          </span>
                        </div>
                        <div className={styles.activityActor}>
                          By {item.actor_name || 'System'}
                          {item.event_type === 'stage_changed' &&
                            typeof item.metadata?.new_stage === 'string' && (
                              <span>
                                {' '}
                                to {getStageLabel(item.metadata.new_stage as ClientWorkDeliveryStage)}
                              </span>
                            )}
                          {item.event_type === 'health_changed' &&
                            typeof item.metadata?.new_health === 'string' && (
                              <span>
                                {' '}
                                to {HEALTH_LABELS[item.metadata.new_health as ClientWorkHealthStatus] ?? String(item.metadata.new_health)}
                              </span>
                            )}
                        </div>
                        {noteText && (
                          <blockquote className={styles.activityNote}>
                            {noteText}
                          </blockquote>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
