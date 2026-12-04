'use client';

/**
 * @file WorkDetailWorkspaceClient.tsx
 * @description Dedicated full-page command workspace for a single Client Work project (/admin/works/[id]).
 *              Replaces the cramped side-drawer architecture with a spacious 7/5 asymmetric workspace for
 *              milestones CRUD (reorder, due dates, deliverable links, assignees), scope/dates/notes editing,
 *              delivery stage & health governance, director oversight, and immutable work audit history.
 * @module app/admin/(workspace)/works/[id]/WorkDetailWorkspaceClient
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type {
  ClientWorkDeliveryStage,
  ClientWorkHealthStatus,
  ClientWorkItem,
  ClientWorkMilestone,
  CrmUserRole,
  WorkActivityEventType,
  WorkActivityItem,
} from '@/types/crm';
import {
  archiveClientWorkAction,
  assignClientWorkDirectorsAction,
  deleteClientWorkAction,
  getWorkActivitiesAction,
  updateClientWorkDetailsAction,
  updateClientWorkHealthAction,
  updateClientWorkStageAction,
  upsertWorkMilestonesAction,
} from '@/app/actions/works';
import { formatCrmCurrency } from '@/app/admin/lib/currency';
import { WorksIcon } from '../components/WorksIcons';
import {
  canEditWorkItem,
  formatWorkDate,
  formatWorkDateTime,
  getMilestoneStats,
  getStageLabel,
  getUpsellHref,
  HEALTH_CLASS_MAP,
  HEALTH_LABELS,
  isOverdueWork,
  toDateInputValue,
  WORK_STAGES,
  type WorksStaffMember,
} from '../components/worksModels';
import type {
  HubDlpClientMode,
  HubTaskInternalNoteItem,
  WorkMemberItem,
  WorkTaskItem,
} from '@/types/client-hub';
import { HubProvisioningDrawer } from './components/HubProvisioningDrawer';
import { SquadRosterPanel } from './components/SquadRosterPanel';
import { WorkTasksAccordion } from './components/WorkTasksAccordion';
import styles from './WorkDetail.module.scss';

export interface WorkDetailWorkspaceClientProps {
  initialWork: ClientWorkItem;
  initialActivities: WorkActivityItem[];
  staffOptions: WorksStaffMember[];
  userRole: CrmUserRole;
  userId: string;
  canOpenDeals: boolean;
  canOpenLeads: boolean;
  canViewFinancials: boolean;
  renderedAtIso: string;
  initialHubEnabled?: boolean;
  initialDlpMode?: HubDlpClientMode;
  initialClientProgressPercent?: number;
  initialCanSeeFullTeamNames?: boolean;
  initialWorkMembers?: WorkMemberItem[];
  clientEmailByUserId?: Record<string, string>;
  initialWorkTasks?: WorkTaskItem[];
  initialTaskNotes?: HubTaskInternalNoteItem[];
}

const ACTIVITY_LABELS: Record<WorkActivityEventType, string> = {
  created: 'Project Created',
  details_updated: 'Scope & Schedule Updated',
  stage_changed: 'Delivery Stage Updated',
  health_changed: 'Operational Health Updated',
  milestone_updated: 'Milestones Updated',
  directors_assigned: 'Leadership Roster Updated',
  archived: 'Project Archived',
  restored: 'Project Restored',
  upsell_linked: 'Expansion Deal Linked',
};

/**
 * Validates external deliverable URLs before rendering anchor elements
 * so javascript: or data: payloads cannot execute on click.
 */
function isSafeHttpUrl(raw: string | null | undefined): raw is string {
  if (!raw || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function generateMilestoneId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ms-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `ms-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function buildDetailsFormState(work: ClientWorkItem) {
  return {
    clientName: work.client_name,
    company: work.company ?? '',
    serviceScope: work.service_scope,
    contractValue: String(work.contract_value ?? 0),
    kickoffDate: toDateInputValue(work.kickoff_date),
    targetDeliveryDate: toDateInputValue(work.target_delivery_date),
    deliverablesUrl: work.deliverables_url ?? '',
    notes: work.notes ?? '',
  };
}

function buildMilestoneDrafts(milestones: ClientWorkMilestone[]): ClientWorkMilestone[] {
  return milestones.map((item) => ({
    ...item,
    due_date: toDateInputValue(item.due_date) || null,
    assignee_id: item.assignee_id ?? null,
    deliverable_url: item.deliverable_url ?? null,
  }));
}

function formatActivitySummary(activity: WorkActivityItem): string {
  const meta = activity.metadata || {};
  if (activity.event_type === 'stage_changed') {
    const fromStage = typeof meta.from_stage === 'string' ? meta.from_stage : null;
    const toStage = typeof meta.to_stage === 'string' ? meta.to_stage : null;
    const note = typeof meta.notes === 'string' && meta.notes ? ` · ${meta.notes}` : '';
    if (fromStage && toStage) {
      return `Stage moved from ${fromStage} to ${toStage}${note}`;
    }
  }
  if (activity.event_type === 'health_changed') {
    const nextHealth = typeof meta.to_health === 'string' ? meta.to_health : null;
    const reason = typeof meta.reason === 'string' && meta.reason ? ` · ${meta.reason}` : '';
    if (nextHealth) {
      return `Health set to ${nextHealth}${reason}`;
    }
  }
  if (activity.event_type === 'milestone_updated') {
    const total = typeof meta.total_count === 'number' ? meta.total_count : null;
    const completed = typeof meta.completed_count === 'number' ? meta.completed_count : null;
    if (total !== null && completed !== null) {
      return `${completed} of ${total} milestones marked completed`;
    }
  }
  if (typeof meta.summary === 'string' && meta.summary) {
    return meta.summary;
  }
  return `Logged by ${activity.actor_name}`;
}

export function WorkDetailWorkspaceClient({
  initialWork,
  initialActivities,
  staffOptions,
  userRole,
  userId,
  canOpenDeals,
  canOpenLeads,
  canViewFinancials,
  renderedAtIso,
  initialHubEnabled = false,
  initialDlpMode = 'hard_redact',
  initialClientProgressPercent = 0,
  initialCanSeeFullTeamNames = false,
  initialWorkMembers = [],
  clientEmailByUserId = {},
  initialWorkTasks = [],
  initialTaskNotes = [],
}: WorkDetailWorkspaceClientProps): React.ReactElement {
  const router = useRouter();
  const [work, setWork] = useState<ClientWorkItem>(initialWork);
  const [activities, setActivities] = useState<WorkActivityItem[]>(initialActivities);
  const [milestoneDrafts, setMilestoneDrafts] = useState<ClientWorkMilestone[]>(() =>
    buildMilestoneDrafts(initialWork.milestones)
  );
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');

  const [detailsForm, setDetailsForm] = useState(() => buildDetailsFormState(initialWork));
  const [stageInput, setStageInput] = useState<ClientWorkDeliveryStage>(initialWork.delivery_stage);
  const [stageNote, setStageNote] = useState('');
  const [healthInput, setHealthInput] = useState<ClientWorkHealthStatus>(initialWork.health_status);
  const [healthReason, setHealthReason] = useState('');

  const [accountLeadId, setAccountLeadId] = useState(initialWork.account_lead_id ?? '');
  const [creativeLeadId, setCreativeLeadId] = useState(initialWork.creative_lead_id ?? '');
  const [techLeadId, setTechLeadId] = useState(initialWork.tech_lead_id ?? '');

  const [copiedCode, setCopiedCode] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setWork(initialWork);
    setMilestoneDrafts(buildMilestoneDrafts(initialWork.milestones));
    setDetailsForm(buildDetailsFormState(initialWork));
    setStageInput(initialWork.delivery_stage);
    setHealthInput(initialWork.health_status);
    setAccountLeadId(initialWork.account_lead_id ?? '');
    setCreativeLeadId(initialWork.creative_lead_id ?? '');
    setTechLeadId(initialWork.tech_lead_id ?? '');
  }, [initialWork]);

  useEffect(() => {
    setActivities(initialActivities);
  }, [initialActivities]);

  // Synchronizes the breadcrumb segment in the persistent header with the human project code.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('admin-breadcrumb-label-update', {
        detail: {
          path: window.location.pathname,
          label: work.project_code,
        },
      })
    );
  }, [work.project_code]);

  const referenceMs = useMemo(() => {
    const parsed = Date.parse(renderedAtIso);
    return Number.isFinite(parsed) ? parsed : null;
  }, [renderedAtIso]);

  const isArchived = Boolean(work.archived_at);
  const isManagerOrAdmin = userRole === 'admin' || userRole === 'sales_manager';
  const canEdit = !isArchived && canEditWorkItem(work, userRole, userId);
  const canAssignDirectors = !isArchived && isManagerOrAdmin;
  const canDelete = userRole === 'admin';
  const overdue = isOverdueWork(work, referenceMs);
  const milestoneStats = useMemo(() => getMilestoneStats(work), [work]);

  const activeStaffDirectory = useMemo(() => {
    const knownIds = new Set(staffOptions.map((member) => member.id));
    const extras: WorksStaffMember[] = [];
    const candidates: Array<{ id: string | null | undefined; name: string | null | undefined }> = [
      { id: work.account_lead_id, name: work.account_lead?.full_name },
      { id: work.creative_lead_id, name: work.creative_lead?.full_name },
      { id: work.tech_lead_id, name: work.tech_lead?.full_name },
    ];
    for (const candidate of candidates) {
      if (candidate.id && !knownIds.has(candidate.id)) {
        knownIds.add(candidate.id);
        extras.push({
          id: candidate.id,
          full_name: candidate.name || 'Assigned Staff',
          role: 'sales_executive',
        });
      }
    }
    return [...staffOptions, ...extras];
  }, [staffOptions, work]);

  const refreshTimeline = useCallback(async (targetWorkId: string) => {
    const activityRes = await getWorkActivitiesAction(targetWorkId);
    if (activityRes.success && activityRes.data) {
      setActivities(activityRes.data);
    }
  }, []);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(work.project_code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setErrorMessage('Clipboard copy is unavailable in this browser context.');
    }
  };

  const handleAddMilestone = () => {
    const trimmed = newMilestoneTitle.trim();
    if (!trimmed || !canEdit) return;
    setMilestoneDrafts((prev) => [
      ...prev,
      {
        id: generateMilestoneId(),
        title: trimmed,
        status: 'pending',
        completed_at: null,
        due_date: null,
        assignee_id: null,
        deliverable_url: null,
      },
    ]);
    setNewMilestoneTitle('');
  };

  const handleMilestoneFieldChange = (
    milestoneId: string,
    patch: Partial<ClientWorkMilestone>
  ) => {
    setMilestoneDrafts((prev) =>
      prev.map((item) => (item.id === milestoneId ? { ...item, ...patch } : item))
    );
  };

  const handleMoveMilestone = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= milestoneDrafts.length) return;
    setMilestoneDrafts((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, moved);
      return copy;
    });
  };

  const handleRemoveMilestone = (milestoneId: string) => {
    setMilestoneDrafts((prev) => prev.filter((item) => item.id !== milestoneId));
  };

  const handleSaveMilestones = () => {
    if (!canEdit) return;
    setErrorMessage(null);
    setFeedbackNotice(null);

    startTransition(async () => {
      const payload = {
        workId: work.id,
        milestones: milestoneDrafts.map((item) => ({
          id: item.id,
          title: item.title.trim(),
          status: item.status,
          completed_at: item.completed_at ?? null,
          due_date: item.due_date || null,
          assignee_id: item.assignee_id || null,
          deliverable_url: item.deliverable_url?.trim() || null,
        })),
      };

      const res = await upsertWorkMilestonesAction(payload);
      if (!res.success || !res.data) {
        setErrorMessage(res.error || 'Could not save milestone updates.');
        return;
      }

      setWork((prev) => ({ ...prev, milestones: res.data! }));
      setMilestoneDrafts(buildMilestoneDrafts(res.data));
      setFeedbackNotice('Deliverable milestones saved.');
      await refreshTimeline(work.id);
      router.refresh();
    });
  };

  const handleSaveDetails = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit) return;
    setErrorMessage(null);
    setFeedbackNotice(null);

    startTransition(async () => {
      // Omit contractValue when the caller lacks financial view authority to avoid server 403 rejection.
      const res = await updateClientWorkDetailsAction({
        workId: work.id,
        clientName: detailsForm.clientName.trim(),
        company: detailsForm.company.trim() || null,
        serviceScope: detailsForm.serviceScope.trim(),
        ...(canViewFinancials ? { contractValue: Number(detailsForm.contractValue || 0) } : {}),
        kickoffDate: detailsForm.kickoffDate || null,
        targetDeliveryDate: detailsForm.targetDeliveryDate || null,
        deliverablesUrl: detailsForm.deliverablesUrl.trim() || null,
        notes: detailsForm.notes.trim() || null,
      });

      if (!res.success || !res.data) {
        setErrorMessage(res.error || 'Could not update project details.');
        return;
      }

      setWork(res.data);
      setDetailsForm(buildDetailsFormState(res.data));
      setFeedbackNotice('Scope, timeline, and client brief updated.');
      await refreshTimeline(work.id);
      router.refresh();
    });
  };

  const handleUpdateStage = () => {
    if (!canEdit) return;
    setErrorMessage(null);
    setFeedbackNotice(null);

    startTransition(async () => {
      const res = await updateClientWorkStageAction({
        workId: work.id,
        stage: stageInput,
        notes: stageNote.trim() || null,
      });

      if (!res.success || !res.data) {
        setErrorMessage(res.error || 'Could not update production stage.');
        return;
      }

      const nextStage = res.data.stage as ClientWorkDeliveryStage;
      const nextHealth = res.data.healthStatus as ClientWorkHealthStatus;
      setWork((prev) => ({
        ...prev,
        delivery_stage: nextStage,
        health_status: nextHealth,
      }));
      setStageInput(nextStage);
      setHealthInput(nextHealth);
      setStageNote('');
      setFeedbackNotice(`Delivery stage moved to ${getStageLabel(nextStage)}.`);
      await refreshTimeline(work.id);
      router.refresh();
    });
  };

  const handleUpdateHealth = () => {
    if (!canEdit) return;
    setErrorMessage(null);
    setFeedbackNotice(null);

    startTransition(async () => {
      const res = await updateClientWorkHealthAction({
        workId: work.id,
        healthStatus: healthInput,
        reason: healthReason.trim() || null,
      });

      if (!res.success || !res.data) {
        setErrorMessage(res.error || 'Could not update health posture.');
        return;
      }

      const nextHealth = res.data.healthStatus as ClientWorkHealthStatus;
      setWork((prev) => ({ ...prev, health_status: nextHealth }));
      setHealthReason('');
      setFeedbackNotice(`Health posture updated to ${HEALTH_LABELS[nextHealth]}.`);
      await refreshTimeline(work.id);
      router.refresh();
    });
  };

  const handleAssignDirectors = () => {
    if (!canAssignDirectors) return;
    setErrorMessage(null);
    setFeedbackNotice(null);

    startTransition(async () => {
      const res = await assignClientWorkDirectorsAction({
        workId: work.id,
        accountLeadId: accountLeadId || null,
        creativeLeadId: creativeLeadId || null,
        techLeadId: techLeadId || null,
      });

      if (!res.success || !res.data) {
        setErrorMessage(res.error || 'Could not update project leadership roster.');
        return;
      }

      const staffLookup = new Map(activeStaffDirectory.map((member) => [member.id, member.full_name]));
      const nextAccId = res.data.accountLeadId ?? null;
      const nextCreId = res.data.creativeLeadId ?? null;
      const nextTechId = res.data.techLeadId ?? null;

      setWork((prev) => ({
        ...prev,
        account_lead_id: nextAccId,
        creative_lead_id: nextCreId,
        tech_lead_id: nextTechId,
        account_lead: nextAccId
          ? { full_name: staffLookup.get(nextAccId) ?? prev.account_lead?.full_name ?? 'Assigned Staff' }
          : null,
        creative_lead: nextCreId
          ? { full_name: staffLookup.get(nextCreId) ?? prev.creative_lead?.full_name ?? 'Assigned Staff' }
          : null,
        tech_lead: nextTechId
          ? { full_name: staffLookup.get(nextTechId) ?? prev.tech_lead?.full_name ?? 'Assigned Staff' }
          : null,
      }));
      setFeedbackNotice('Leadership oversight roster updated.');
      await refreshTimeline(work.id);
      router.refresh();
    });
  };

  const handleArchiveToggle = () => {
    if (!isManagerOrAdmin) return;
    setErrorMessage(null);
    setFeedbackNotice(null);

    const nextArchived = !isArchived;
    startTransition(async () => {
      const res = await archiveClientWorkAction({
        workId: work.id,
        archived: nextArchived,
      });

      if (!res.success || !res.data) {
        setErrorMessage(res.error || 'Could not change archive status.');
        return;
      }

      setWork((prev) => ({ ...prev, archived_at: res.data!.archivedAt }));
      setFeedbackNotice(nextArchived ? 'Project moved to archive.' : 'Project restored to active delivery.');
      await refreshTimeline(work.id);
      router.refresh();
    });
  };

  const handlePermanentDelete = () => {
    if (!canDelete) return;
    setErrorMessage(null);

    startTransition(async () => {
      const res = await deleteClientWorkAction({ workId: work.id });
      if (!res.success) {
        setErrorMessage(res.error || 'Failed to permanently delete project.');
        return;
      }
      router.push('/admin/works');
      router.refresh();
    });
  };

  const [hubEnabled, setHubEnabled] = useState<boolean>(initialHubEnabled);
  const [dlpMode, setDlpMode] = useState<HubDlpClientMode>(initialDlpMode);
  const [canSeeFullTeamNames, setCanSeeFullTeamNames] = useState<boolean>(
    initialCanSeeFullTeamNames
  );
  const [prevHubProps, setPrevHubProps] = useState({
    enabled: initialHubEnabled,
    dlp: initialDlpMode,
    canSeeNames: initialCanSeeFullTeamNames,
  });
  if (
    prevHubProps.enabled !== initialHubEnabled ||
    prevHubProps.dlp !== initialDlpMode ||
    prevHubProps.canSeeNames !== initialCanSeeFullTeamNames
  ) {
    setPrevHubProps({
      enabled: initialHubEnabled,
      dlp: initialDlpMode,
      canSeeNames: initialCanSeeFullTeamNames,
    });
    setHubEnabled(initialHubEnabled);
    setDlpMode(initialDlpMode);
    setCanSeeFullTeamNames(initialCanSeeFullTeamNames);
  }
  const [hubDrawerOpen, setHubDrawerOpen] = useState<boolean>(false);
  const clientSeats = useMemo(
    () =>
      initialWorkMembers.filter(
        (m) => m.member_role === 'client_primary' || m.member_role === 'client_stakeholder'
      ),
    [initialWorkMembers]
  );
  const visibleDeliverablesCount = useMemo(
    () => initialWorkTasks.filter((t) => t.is_client_visible).length,
    [initialWorkTasks]
  );
  const healthClass = styles[HEALTH_CLASS_MAP[work.health_status]] ?? styles.healthOnTrack;
  const upsellHref = canOpenDeals ? getUpsellHref(work.company || work.client_name) : null;
  const safeDeliverablesHref = isSafeHttpUrl(work.deliverables_url)
    ? work.deliverables_url
    : null;

  return (
    <div className={styles.pageShell}>
      <nav className={styles.topBar} aria-label="Project navigation bar">
        <Link href="/admin/works" className={styles.backLink}>
          <WorksIcon name="chevron" size={16} />
          <span>Back to Client Works</span>
        </Link>

        <div className={styles.headerActionRail}>
          {canOpenLeads && work.lead_id ? (
            <Link href={`/admin/leads/${work.lead_id}`} className={styles.secondaryButton}>
              <span>Source Lead</span>
              <WorksIcon name="external" size={14} />
            </Link>
          ) : null}

          {safeDeliverablesHref ? (
            <a
              href={safeDeliverablesHref}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.secondaryButton}
            >
              <span>Deliverables Drive</span>
              <WorksIcon name="external" size={14} />
            </a>
          ) : null}

          {upsellHref ? (
            <Link href={upsellHref} className={styles.primaryAction}>
              <WorksIcon name="plus" size={15} />
              <span>Create Expansion Deal</span>
            </Link>
          ) : null}

          <a
            href="#client-hub-panel"
            className={hubEnabled ? styles.hubNavPillActive : styles.hubNavPillOff}
          >
            <span
              className={hubEnabled ? styles.hubNavDotActive : styles.hubNavDotOff}
              aria-hidden="true"
            />
            <span>{hubEnabled ? 'Hub Active' : 'Hub Off'}</span>
          </a>
        </div>
      </nav>

      {feedbackNotice ? (
        <div className={styles.feedbackBanner} role="status" aria-live="polite">
          <span>{feedbackNotice}</span>
          <button
            type="button"
            className={styles.dismissNoticeBtn}
            onClick={() => setFeedbackNotice(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {errorMessage ? (
        <div className={styles.errorBanner} role="alert">
          <div>
            <strong className={styles.errorTitle}>Action Blocked</strong>
            <p className={styles.errorText}>{errorMessage}</p>
          </div>
          <div className={styles.errorActions}>
            <button
              type="button"
              className={styles.dismissNoticeBtn}
              onClick={() => setErrorMessage(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      <header className={styles.heroCard}>
        <div className={styles.heroMeta}>
          <div className={styles.codeBadgeRow}>
            <button
              type="button"
              className={styles.copyCodeBtn}
              onClick={handleCopyCode}
              title="Copy project code"
            >
              <span>{work.project_code}</span>
              <span>{copiedCode ? 'Copied' : 'Copy'}</span>
            </button>
            <span className={styles.stagePill}>{getStageLabel(work.delivery_stage)}</span>
            <span className={`${styles.healthBadge} ${healthClass}`}>
              {HEALTH_LABELS[work.health_status]}
            </span>
            <span className={hubEnabled ? styles.hubEnabledPill : styles.hubInactivePill}>
              {hubEnabled ? `Hub Active · ${initialClientProgressPercent}%` : 'Hub Inactive'}
            </span>
            {isArchived ? <span className={styles.archivedBadge}>Archived</span> : null}
            {overdue ? <span className={styles.overduePill}>Overdue Target</span> : null}
          </div>

          <h1 className={styles.heroTitle}>{work.service_scope}</h1>
          <p className={styles.heroSubtitle}>
            {work.client_name}
            {work.company ? ` · ${work.company}` : ''}
          </p>
        </div>
      </header>

      <section className={styles.summaryStrip} aria-label="Project summary telemetry">
        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Contract Value</span>
          {canViewFinancials ? (
            <strong className={styles.summaryValue}>{formatCrmCurrency(work.contract_value)}</strong>
          ) : (
            <span className={styles.summaryRestricted}>Restricted to Finance Roles</span>
          )}
          <div className={styles.summaryMetaRow}>
            <span>Account Lead: {work.account_lead?.full_name || 'Unassigned'}</span>
          </div>
        </div>

        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Milestone Completion</span>
          <strong className={styles.summaryValue}>{milestoneStats.percent}%</strong>
          <div className={styles.progressTrack} aria-hidden="true">
            <div
              className={`${styles.progressFill} ${
                milestoneStats.percent === 100 ? styles.progressFillComplete : ''
              }`}
              style={{ width: `${milestoneStats.percent}%` }}
            />
          </div>
          <div className={styles.summaryMetaRow}>
            <span>
              {milestoneStats.completed} of {milestoneStats.total} completed
            </span>
          </div>
        </div>

        <div className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Delivery Schedule</span>
          <strong className={styles.summaryValue}>
            {formatWorkDate(work.target_delivery_date, 'Not Scheduled')}
          </strong>
          <div className={styles.summaryMetaRow}>
            <span>Kickoff: {formatWorkDate(work.kickoff_date, 'Pending')}</span>
          </div>
        </div>
      </section>

      <div className={styles.workspaceGrid}>
        <div className={styles.mainColumn}>
          <section
            id="client-hub-panel"
            className={styles.clientHubPanel}
            aria-label="Client Hub"
          >
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Client Hub</h2>
              <span className={hubEnabled ? styles.hubEnabledPill : styles.hubInactivePill}>
                {hubEnabled ? 'Portal Live' : 'Portal Locked'}
              </span>
            </div>

            <dl className={styles.clientHubTelemetry}>
              <div className={styles.clientHubMetric}>
                <dt>Portal Status</dt>
                <dd>{hubEnabled ? 'Portal Live' : 'Portal Locked'}</dd>
              </div>
              <div className={styles.clientHubMetric}>
                <dt>DLP Mode</dt>
                <dd>{dlpMode === 'flag_and_alert' ? 'Flag & Alert' : 'Hard Redact'}</dd>
              </div>
              <div className={styles.clientHubMetric}>
                <dt>Client Progress</dt>
                <dd>{initialClientProgressPercent}%</dd>
              </div>
              <div className={styles.clientHubMetric}>
                <dt>Visible Deliverables</dt>
                <dd>{visibleDeliverablesCount}</dd>
              </div>
            </dl>

            <div className={styles.clientSeatsSection}>
              <h3 className={styles.clientSeatsHeading}>
                Provisioned Client Seats ({clientSeats.length})
              </h3>
              {clientSeats.length === 0 ? (
                <p className={styles.sectionMeta}>No external client seats provisioned yet.</p>
              ) : (
                <ul className={styles.clientSeatsList}>
                  {clientSeats.map((seat) => {
                    const seatEmail = clientEmailByUserId[seat.user_id] ?? null;
                    const roleLabel =
                      seat.member_role === 'client_primary' ? 'Primary Client' : 'Stakeholder';
                    return (
                      <li key={seat.id} className={styles.clientSeatRow}>
                        <div className={styles.clientSeatIdentity}>
                          <span className={styles.clientSeatEmail}>
                            {seatEmail || seat.public_display_alias}
                          </span>
                          {seatEmail && seat.public_display_alias ? (
                            <span className={styles.clientSeatAlias}>
                              {seat.public_display_alias}
                            </span>
                          ) : null}
                        </div>
                        <div className={styles.clientSeatBadges}>
                          <span className={styles.clientSeatRole}>{roleLabel}</span>
                          <span
                            className={
                              seat.status === 'active'
                                ? styles.clientSeatStatusActive
                                : styles.clientSeatStatusRevoked
                            }
                          >
                            {seat.status === 'active' ? 'Active' : 'Revoked'}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className={styles.clientHubActions}>
              {userRole === 'admin' ? (
                <button
                  type="button"
                  className={styles.primaryAction}
                  onClick={() => setHubDrawerOpen(true)}
                >
                  Manage Hub, Seats &amp; Passwords
                </button>
              ) : null}
              {userRole === 'admin' || userRole === 'sales_manager' ? (
                <>
                  <Link
                    href={`/admin/client-hub/${work.id}`}
                    className={styles.secondaryButton}
                  >
                    Manage Hub Console
                  </Link>
                  <Link
                    href={`/admin/client-hub?tab=chat&workId=${work.id}`}
                    className={styles.secondaryButton}
                  >
                    Open Live Chat
                  </Link>
                </>
              ) : null}
              <a
                href={`/hub/${work.project_code}`}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.secondaryButton}
              >
                Open Client Portal ↗
              </a>
            </div>
          </section>

          <SquadRosterPanel
            key={initialWorkMembers.map((m) => `${m.id}:${m.status}:${m.updated_at}`).join('|')}
            workId={work.id}
            userId={userId}
            userRole={userRole}
            staffOptions={staffOptions}
            initialMembers={initialWorkMembers}
          />

          <WorkTasksAccordion
            key={`${initialWorkTasks.map((t) => `${t.id}:${t.status}:${t.updated_at}`).join('|')}__${initialTaskNotes.length}`}
            workId={work.id}
            userId={userId}
            userRole={userRole}
            milestones={work.milestones}
            members={initialWorkMembers}
            initialTasks={initialWorkTasks}
            initialNotes={initialTaskNotes}
          />

          <section className={styles.sectionCard} aria-labelledby="milestones-heading">
            <div className={styles.sectionHeader}>
              <h2 id="milestones-heading" className={styles.sectionTitle}>
                Deliverable Milestones
              </h2>
              <span className={styles.sectionMeta}>
                {milestoneDrafts.filter((m) => m.status === 'completed').length} /{' '}
                {milestoneDrafts.length} Complete
              </span>
            </div>

            {canEdit ? (
              <div className={styles.addMilestoneRow}>
                <input
                  type="text"
                  value={newMilestoneTitle}
                  onChange={(e) => setNewMilestoneTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddMilestone();
                    }
                  }}
                  placeholder="Add deliverable milestone title..."
                  aria-label="New deliverable milestone title"
                  maxLength={160}
                />
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={handleAddMilestone}
                  disabled={!newMilestoneTitle.trim() || milestoneDrafts.length >= 40}
                >
                  <WorksIcon name="plus" size={15} />
                  <span>Add Milestone</span>
                </button>
              </div>
            ) : null}

            <div className={styles.milestoneChecklist}>
              {milestoneDrafts.length === 0 ? (
                <p className={styles.sectionMeta}>
                  No milestones defined yet. Add production checkpoints above to track progress.
                </p>
              ) : (
                milestoneDrafts.map((milestone, index) => {
                  const safeLink = isSafeHttpUrl(milestone.deliverable_url)
                    ? milestone.deliverable_url
                    : null;

                  return (
                    <article key={milestone.id} className={styles.milestoneCard}>
                      <div className={styles.milestoneTopBar}>
                        <label className={styles.milestoneCheckLabel}>
                          <input
                            type="checkbox"
                            checked={milestone.status === 'completed'}
                            disabled={!canEdit}
                            onChange={(e) =>
                              handleMilestoneFieldChange(milestone.id, {
                                status: e.target.checked ? 'completed' : 'pending',
                                completed_at: e.target.checked ? new Date().toISOString() : null,
                              })
                            }
                          />
                          <span>
                            #{index + 1} — {milestone.status === 'completed' ? 'Completed' : milestone.status === 'in_progress' ? 'In Progress' : 'Pending'}
                          </span>
                        </label>

                        {canEdit ? (
                          <div className={styles.milestoneUtilityBtns}>
                            {safeLink ? (
                              <a
                                href={safeLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={styles.iconSquareBtn}
                                aria-label={`Open deliverable for ${milestone.title}`}
                                title="Open deliverable link"
                              >
                                <WorksIcon name="external" size={14} />
                              </a>
                            ) : null}
                            <button
                              type="button"
                              className={styles.iconSquareBtn}
                              disabled={index === 0}
                              onClick={() => handleMoveMilestone(index, -1)}
                              aria-label={`Move milestone ${milestone.title} up`}
                            >
                              <WorksIcon name="up" size={14} />
                            </button>
                            <button
                              type="button"
                              className={styles.iconSquareBtn}
                              disabled={index === milestoneDrafts.length - 1}
                              onClick={() => handleMoveMilestone(index, 1)}
                              aria-label={`Move milestone ${milestone.title} down`}
                            >
                              <WorksIcon name="down" size={14} />
                            </button>
                            <button
                              type="button"
                              className={styles.iconSquareBtn}
                              onClick={() => handleRemoveMilestone(milestone.id)}
                              aria-label={`Remove milestone ${milestone.title}`}
                            >
                              <WorksIcon name="trash" size={14} />
                            </button>
                          </div>
                        ) : null}
                      </div>

                      <div className={styles.milestoneFieldsGrid}>
                        <label className={`${styles.fieldLabel} ${styles.fieldFull}`}>
                          <span>Milestone Title</span>
                          <input
                            type="text"
                            value={milestone.title}
                            disabled={!canEdit}
                            maxLength={160}
                            onChange={(e) =>
                              handleMilestoneFieldChange(milestone.id, { title: e.target.value })
                            }
                          />
                        </label>
                      </div>

                      <div className={styles.milestoneFieldsTriple}>
                        <label className={styles.fieldLabel}>
                          <span>Status</span>
                          <select
                            value={milestone.status}
                            disabled={!canEdit}
                            onChange={(e) => {
                              const nextStatus = e.target.value as ClientWorkMilestone['status'];
                              handleMilestoneFieldChange(milestone.id, {
                                status: nextStatus,
                                completed_at:
                                  nextStatus === 'completed'
                                    ? milestone.completed_at || new Date().toISOString()
                                    : null,
                              });
                            }}
                          >
                            <option value="pending">Pending</option>
                            <option value="in_progress">In Progress</option>
                            <option value="completed">Completed</option>
                          </select>
                        </label>

                        <label className={styles.fieldLabel}>
                          <span>Due Date</span>
                          <input
                            type="date"
                            value={toDateInputValue(milestone.due_date)}
                            disabled={!canEdit}
                            onChange={(e) =>
                              handleMilestoneFieldChange(milestone.id, {
                                due_date: e.target.value || null,
                              })
                            }
                          />
                        </label>

                        <label className={styles.fieldLabel}>
                          <span>Assignee</span>
                          <select
                            value={milestone.assignee_id ?? ''}
                            disabled={!canEdit}
                            onChange={(e) =>
                              handleMilestoneFieldChange(milestone.id, {
                                assignee_id: e.target.value || null,
                              })
                            }
                          >
                            <option value="">Unassigned</option>
                            {activeStaffDirectory.map((staff) => (
                              <option key={staff.id} value={staff.id}>
                                {staff.full_name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <label className={styles.fieldLabel}>
                        <span>Deliverable URL (https://)</span>
                        <input
                          type="url"
                          value={milestone.deliverable_url ?? ''}
                          disabled={!canEdit}
                          placeholder="https://figma.com/file/..."
                          maxLength={500}
                          onChange={(e) =>
                            handleMilestoneFieldChange(milestone.id, {
                              deliverable_url: e.target.value || null,
                            })
                          }
                        />
                      </label>
                    </article>
                  );
                })
              )}
            </div>

            {canEdit ? (
              <div className={styles.sectionFooterActions}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={isPending}
                  onClick={() => setMilestoneDrafts(buildMilestoneDrafts(work.milestones))}
                >
                  Reset Draft
                </button>
                <button
                  type="button"
                  className={styles.primarySubmitBtn}
                  disabled={isPending}
                  onClick={handleSaveMilestones}
                >
                  {isPending ? 'Saving...' : 'Save Milestones'}
                </button>
              </div>
            ) : null}
          </section>

          <section className={styles.sectionCard} aria-labelledby="scope-heading">
            <div className={styles.sectionHeader}>
              <h2 id="scope-heading" className={styles.sectionTitle}>
                Scope, Dates &amp; Client Brief
              </h2>
              <span className={styles.sectionMeta}>
                Updated {formatWorkDate(work.updated_at)}
              </span>
            </div>

            <form className={styles.formGridTwo} onSubmit={handleSaveDetails}>
              <label className={styles.fieldLabel}>
                <span>Client Name</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  disabled={!canEdit}
                  value={detailsForm.clientName}
                  onChange={(e) =>
                    setDetailsForm((prev) => ({ ...prev, clientName: e.target.value }))
                  }
                />
              </label>

              <label className={styles.fieldLabel}>
                <span>Company / Organization</span>
                <input
                  type="text"
                  maxLength={120}
                  disabled={!canEdit}
                  value={detailsForm.company}
                  onChange={(e) =>
                    setDetailsForm((prev) => ({ ...prev, company: e.target.value }))
                  }
                />
              </label>

              <label className={`${styles.fieldLabel} ${styles.fieldFull}`}>
                <span>Service Scope</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={200}
                  disabled={!canEdit}
                  value={detailsForm.serviceScope}
                  onChange={(e) =>
                    setDetailsForm((prev) => ({ ...prev, serviceScope: e.target.value }))
                  }
                />
              </label>

              {canViewFinancials ? (
                <label className={styles.fieldLabel}>
                  <span>Contract Value (INR)</span>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    disabled={!canEdit}
                    value={detailsForm.contractValue}
                    onChange={(e) =>
                      setDetailsForm((prev) => ({ ...prev, contractValue: e.target.value }))
                    }
                  />
                </label>
              ) : null}

              <label className={styles.fieldLabel}>
                <span>Deliverables URL (https://)</span>
                <input
                  type="url"
                  maxLength={500}
                  disabled={!canEdit}
                  placeholder="https://drive.google.com/..."
                  value={detailsForm.deliverablesUrl}
                  onChange={(e) =>
                    setDetailsForm((prev) => ({ ...prev, deliverablesUrl: e.target.value }))
                  }
                />
              </label>

              <label className={styles.fieldLabel}>
                <span>Kickoff Date</span>
                <input
                  type="date"
                  disabled={!canEdit}
                  value={detailsForm.kickoffDate}
                  onChange={(e) =>
                    setDetailsForm((prev) => ({ ...prev, kickoffDate: e.target.value }))
                  }
                />
              </label>

              <label className={styles.fieldLabel}>
                <span>Target Delivery Date</span>
                <input
                  type="date"
                  disabled={!canEdit}
                  value={detailsForm.targetDeliveryDate}
                  onChange={(e) =>
                    setDetailsForm((prev) => ({ ...prev, targetDeliveryDate: e.target.value }))
                  }
                />
              </label>

              <label className={`${styles.fieldLabel} ${styles.fieldFull}`}>
                <span>Project Brief &amp; Delivery Notes</span>
                <textarea
                  maxLength={4000}
                  disabled={!canEdit}
                  value={detailsForm.notes}
                  onChange={(e) =>
                    setDetailsForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                />
              </label>

              {canEdit ? (
                <div className={`${styles.sectionFooterActions} ${styles.fieldFull}`}>
                  <button
                    type="submit"
                    className={styles.primarySubmitBtn}
                    disabled={isPending}
                  >
                    {isPending ? 'Saving...' : 'Save Scope & Dates'}
                  </button>
                </div>
              ) : null}
            </form>
          </section>
        </div>

        <aside className={styles.sideColumn} aria-label="Governance and activity history">
          <section className={styles.sectionCard} aria-labelledby="stage-health-heading">
            <div className={styles.sectionHeader}>
              <h2 id="stage-health-heading" className={styles.sectionTitle}>
                Delivery Stage &amp; Health
              </h2>
            </div>

            <div className={styles.controlStack}>
              <div className={styles.controlRow}>
                <label className={styles.fieldLabel}>
                  <span>Production Stage</span>
                  <select
                    value={stageInput}
                    disabled={!canEdit}
                    onChange={(e) => setStageInput(e.target.value as ClientWorkDeliveryStage)}
                  >
                    {WORK_STAGES.map((stage) => (
                      <option key={stage.key} value={stage.key}>
                        {stage.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={styles.fieldLabel}>
                  <span>Transition Note (optional)</span>
                  <input
                    type="text"
                    maxLength={1000}
                    disabled={!canEdit}
                    placeholder="Reason or milestone sign-off reference..."
                    value={stageNote}
                    onChange={(e) => setStageNote(e.target.value)}
                  />
                </label>
                {canEdit ? (
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    disabled={isPending}
                    onClick={handleUpdateStage}
                  >
                    Update Stage
                  </button>
                ) : null}
              </div>

              <div className={styles.controlRow}>
                <label className={styles.fieldLabel}>
                  <span>Health Posture</span>
                  <select
                    value={healthInput}
                    disabled={!canEdit}
                    onChange={(e) => setHealthInput(e.target.value as ClientWorkHealthStatus)}
                  >
                    {(Object.keys(HEALTH_LABELS) as ClientWorkHealthStatus[]).map((statusKey) => (
                      <option key={statusKey} value={statusKey}>
                        {HEALTH_LABELS[statusKey]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={styles.fieldLabel}>
                  <span>Health Explanation (optional)</span>
                  <input
                    type="text"
                    maxLength={500}
                    disabled={!canEdit}
                    placeholder="Blocker, escalation, or mitigation plan..."
                    value={healthReason}
                    onChange={(e) => setHealthReason(e.target.value)}
                  />
                </label>
                {canEdit ? (
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    disabled={isPending}
                    onClick={handleUpdateHealth}
                  >
                    Update Health
                  </button>
                ) : null}
              </div>
            </div>
          </section>

          <section className={styles.sectionCard} aria-labelledby="directors-heading">
            <div className={styles.sectionHeader}>
              <h2 id="directors-heading" className={styles.sectionTitle}>
                Project Leadership
              </h2>
            </div>

            <div className={styles.controlStack}>
              <label className={styles.fieldLabel}>
                <span>Account Lead</span>
                <select
                  value={accountLeadId}
                  disabled={!canAssignDirectors}
                  onChange={(e) => setAccountLeadId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {activeStaffDirectory.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.full_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className={styles.fieldLabel}>
                <span>Creative Director</span>
                <select
                  value={creativeLeadId}
                  disabled={!canAssignDirectors}
                  onChange={(e) => setCreativeLeadId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {activeStaffDirectory.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.full_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className={styles.fieldLabel}>
                <span>Technical Director</span>
                <select
                  value={techLeadId}
                  disabled={!canAssignDirectors}
                  onChange={(e) => setTechLeadId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {activeStaffDirectory.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.full_name}
                    </option>
                  ))}
                </select>
              </label>

              {canAssignDirectors ? (
                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={isPending}
                  onClick={handleAssignDirectors}
                >
                  Save Leadership Roster
                </button>
              ) : null}
            </div>
          </section>

          <section className={styles.sectionCard} aria-labelledby="activity-heading">
            <div className={styles.sectionHeader}>
              <h2 id="activity-heading" className={styles.sectionTitle}>
                Activity Audit Trail
              </h2>
              <span className={styles.sectionMeta}>{activities.length} entries</span>
            </div>

            {activities.length === 0 ? (
              <p className={styles.sectionMeta}>No activity events recorded yet.</p>
            ) : (
              <ul className={styles.timelineList}>
                {activities.map((activity) => (
                  <li key={activity.id} className={styles.timelineItem}>
                    <div className={styles.timelineTop}>
                      <span className={styles.timelineEvent}>
                        {ACTIVITY_LABELS[activity.event_type] ?? activity.event_type}
                      </span>
                      <span className={styles.timelineTime}>
                        {formatWorkDateTime(activity.created_at)}
                      </span>
                    </div>
                    <span className={styles.timelineActor}>{formatActivitySummary(activity)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {isManagerOrAdmin || canDelete ? (
            <section className={styles.sectionCard} aria-labelledby="governance-heading">
              <div className={styles.sectionHeader}>
                <h2 id="governance-heading" className={styles.sectionTitle}>
                  Governance Controls
                </h2>
              </div>

              <div className={styles.governanceBox}>
                {isManagerOrAdmin ? (
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    disabled={isPending}
                    onClick={handleArchiveToggle}
                  >
                    <WorksIcon name="archive" size={15} />
                    <span>{isArchived ? 'Restore Active Project' : 'Archive Project'}</span>
                  </button>
                ) : null}

                {canDelete ? (
                  !confirmDeleteOpen ? (
                    <button
                      type="button"
                      className={styles.dangerOutlineBtn}
                      disabled={isPending}
                      onClick={() => setConfirmDeleteOpen(true)}
                    >
                      <WorksIcon name="trash" size={15} />
                      <span>Delete Permanently</span>
                    </button>
                  ) : (
                    <div className={styles.deleteConfirmBox}>
                      <strong>
                        Permanently delete {work.project_code}? This removes all deliverables and
                        activity history.
                      </strong>
                      <div className={styles.headerActionRail}>
                        <button
                          type="button"
                          className={styles.secondaryButton}
                          disabled={isPending}
                          onClick={() => setConfirmDeleteOpen(false)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className={styles.primarySubmitBtn}
                          disabled={isPending}
                          onClick={handlePermanentDelete}
                        >
                          Confirm Permanent Delete
                        </button>
                      </div>
                    </div>
                  )
                ) : null}
              </div>
            </section>
          ) : null}
        </aside>
      </div>

      {userRole === 'admin' ? (
        <HubProvisioningDrawer
          key={`${hubEnabled}:${dlpMode}:${canSeeFullTeamNames}:${initialWorkMembers.length}`}
          isOpen={hubDrawerOpen}
          onClose={() => setHubDrawerOpen(false)}
          workId={work.id}
          projectCode={work.project_code}
          initialHubEnabled={hubEnabled}
          initialDlpMode={dlpMode}
          initialCanSeeFullTeamNames={canSeeFullTeamNames}
          clientMembers={clientSeats}
          onHubStateChanged={(nextEnabled, nextDlp, nextCanSeeNames) => {
            setHubEnabled(nextEnabled);
            setDlpMode(nextDlp);
            if (typeof nextCanSeeNames === 'boolean') {
              setCanSeeFullTeamNames(nextCanSeeNames);
            }
          }}
          onMembersChanged={() => router.refresh()}
        />
      ) : null}
    </div>
  );
}
