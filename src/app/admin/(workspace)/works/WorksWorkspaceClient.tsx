'use client';

/**
 * @file WorksWorkspaceClient.tsx
 * @description Production Client Works workspace coordinating URL-driven filtering,
 *              interactive KPI ribbon, Table/Board/Accounts views, New Project creation,
 *              and the 4-tab Project Command Drawer (?workId=...).
 * @module app/admin/(workspace)/works/WorksWorkspaceClient
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useCallback, useMemo, useRef, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type {
  ClientWorkDeliveryStage,
  ClientWorkItem,
  WorksWorkspaceSummary,
} from '@/types/crm';
import { updateClientWorkStageAction } from '@/app/actions/works';
import { WorksIcon } from './components/WorksIcons';
import { WorksKpiRibbon } from './components/WorksKpiRibbon';
import { WorksToolbar } from './components/WorksToolbar';
import { WorksTableView } from './components/WorksTableView';
import { WorksBoardView } from './components/WorksBoardView';
import { WorksAccountsView } from './components/WorksAccountsView';
import { WorkCommandDrawer } from './components/WorkCommandDrawer';
import { NewProjectModal } from './components/NewProjectModal';
import {
  canEditWorkItem,
  getStageLabel,
  type AvailableLeadOption,
  type WorksKpiFilter,
  type WorksSortMode,
  type WorksStaffMember,
  type WorksViewMode,
} from './components/worksModels';
import styles from './WorksWorkspaceClient.module.scss';

export interface WorksWorkspaceClientProps {
  initialWorks: ClientWorkItem[];
  summary: WorksWorkspaceSummary | null;
  initialDeepLinkedWork?: ClientWorkItem | null;
  initialWorkId?: string;
  renderedAtIso?: string;
  totalMatchingCount?: number;
  userRole?: string;
  userId?: string;
  canOpenDeals?: boolean;
  canOpenLeads?: boolean;
  canViewFinancials?: boolean;
  staffMembers?: WorksStaffMember[];
  availableLeads?: AvailableLeadOption[];
  directoryIncomplete?: boolean;
  pagination?: React.ReactNode;
}

/**
 * Interactive Client Works workspace with URL-owned filtering and zero-clutter editorial surfaces.
 */
export function WorksWorkspaceClient({
  initialWorks,
  summary,
  initialDeepLinkedWork = null,
  initialWorkId,
  renderedAtIso,
  totalMatchingCount = 0,
  userRole,
  userId,
  canOpenDeals = false,
  canOpenLeads = false,
  canViewFinancials = true,
  staffMembers = [],
  availableLeads = [],
  directoryIncomplete = false,
  pagination,
}: WorksWorkspaceClientProps): React.ReactElement {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isNavigating, startTransition] = useTransition();

  const [worksState, setWorksState] = useState<{
    base: ClientWorkItem[];
    items: ClientWorkItem[];
  }>(() => ({ base: initialWorks, items: initialWorks }));

  const works = worksState.base === initialWorks ? worksState.items : initialWorks;
  const setWorks = useCallback(
    (updater: (prev: ClientWorkItem[]) => ClientWorkItem[]) => {
      setWorksState((prev) => ({
        base: initialWorks,
        items: updater(prev.base === initialWorks ? prev.items : initialWorks),
      }));
    },
    [initialWorks]
  );

  const [extraWorkState, setExtraWorkState] = useState<{
    base: ClientWorkItem | null;
    item: ClientWorkItem | null;
  }>(() => ({ base: initialDeepLinkedWork, item: initialDeepLinkedWork }));

  const extraWork =
    extraWorkState.base === initialDeepLinkedWork
      ? extraWorkState.item
      : initialDeepLinkedWork;

  const setExtraWork = useCallback(
    (nextItem: ClientWorkItem | null) => {
      setExtraWorkState({ base: initialDeepLinkedWork, item: nextItem });
    },
    [initialDeepLinkedWork]
  );

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [pendingWorkIds, setPendingWorkIds] = useState<Set<string>>(new Set());
  const pendingRef = useRef<Set<string>>(new Set());

  const referenceNowMs = useMemo(() => {
    if (!renderedAtIso) return null;
    const parsed = Date.parse(renderedAtIso);
    return Number.isFinite(parsed) ? parsed : null;
  }, [renderedAtIso]);

  const rawView = searchParams.get('view');
  const viewMode: WorksViewMode =
    rawView === 'board' || rawView === 'accounts' ? rawView : 'table';
  const searchQuery = searchParams.get('q') || '';
  const selectedStage = searchParams.get('stage') || 'all';
  const selectedHealth = searchParams.get('health') || 'all';
  const selectedDue = searchParams.get('due') || '';
  const selectedMemberId = searchParams.get('member') || '';
  const selectedAccount = searchParams.get('account') || '';
  const includeArchived = searchParams.get('archived') === '1';
  const rawSort = searchParams.get('sort');
  const sortMode: WorksSortMode =
    rawSort === 'delivery_asc' ||
    rawSort === 'created_desc' ||
    (rawSort === 'value_desc' && canViewFinancials)
      ? rawSort
      : 'updated_desc';

  const activeWorkId = searchParams.get('workId') || initialWorkId || null;

  const activeWork = useMemo(() => {
    if (!activeWorkId) return null;
    return (
      works.find((w) => w.id === activeWorkId) ??
      (extraWork && extraWork.id === activeWorkId ? extraWork : null)
    );
  }, [activeWorkId, works, extraWork]);

  const activeCard: WorksKpiFilter | null = useMemo(() => {
    const hasUnrelatedFilters = Boolean(
      searchQuery.trim() ||
        selectedStage !== 'all' ||
        selectedMemberId ||
        selectedAccount ||
        includeArchived
    );
    if (hasUnrelatedFilters) return null;
    if (selectedDue === 'soon' && selectedHealth === 'all') return 'due_soon';
    if (selectedHealth === 'attention' && selectedDue !== 'soon') return 'attention';
    if (
      sortMode === 'value_desc' &&
      canViewFinancials &&
      selectedHealth === 'all' &&
      selectedDue !== 'soon'
    ) {
      return 'value';
    }
    const isUnfilteredActive =
      selectedHealth === 'all' &&
      selectedDue !== 'soon' &&
      sortMode === 'updated_desc';
    return isUnfilteredActive ? 'all' : null;
  }, [
    selectedDue,
    selectedHealth,
    sortMode,
    canViewFinancials,
    searchQuery,
    selectedStage,
    selectedMemberId,
    selectedAccount,
    includeArchived,
  ]);

  const updateQueryParams = useCallback(
    (updates: Record<string, string | null>, resetPage = true): void => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === '') {
          next.delete(key);
        } else {
          next.set(key, value);
        }
      }
      if (resetPage && !('workId' in updates && Object.keys(updates).length === 1)) {
        next.delete('page');
      }
      const query = next.toString();
      const targetUrl = query ? `${pathname}?${query}` : pathname;
      startTransition(() => {
        router.replace(targetUrl, { scroll: false });
      });
    },
    [pathname, router, searchParams]
  );

  const handleClearAllFilters = useCallback((): void => {
    updateQueryParams({
      q: null,
      stage: null,
      health: null,
      due: null,
      member: null,
      account: null,
      archived: null,
      sort: null,
    });
  }, [updateQueryParams]);

  const handleSelectKpiCard = useCallback(
    (card: WorksKpiFilter): void => {
      if (card === 'all') {
        handleClearAllFilters();
        return;
      }
      if (card === 'attention') {
        updateQueryParams({
          health: selectedHealth === 'attention' ? null : 'attention',
          due: null,
        });
        return;
      }
      if (card === 'due_soon') {
        updateQueryParams({
          due: selectedDue === 'soon' ? null : 'soon',
          health: selectedHealth === 'attention' ? null : selectedHealth === 'all' ? null : selectedHealth,
        });
        return;
      }
      if (card === 'value' && canViewFinancials) {
        updateQueryParams({
          sort: sortMode === 'value_desc' ? null : 'value_desc',
        });
      }
    },
    [
      canViewFinancials,
      handleClearAllFilters,
      selectedDue,
      selectedHealth,
      sortMode,
      updateQueryParams,
    ]
  );

  const handleOpenWork = useCallback(
    (workId: string): void => {
      setActionError(null);
      updateQueryParams({ workId }, false);
    },
    [updateQueryParams]
  );

  const handleCloseDrawer = useCallback((): void => {
    updateQueryParams({ workId: null }, false);
  }, [updateQueryParams]);

  const handleInlineStageChange = useCallback(
    async (workId: string, nextStage: ClientWorkDeliveryStage): Promise<void> => {
      const target = works.find((w) => w.id === workId);
      if (!target || !canEditWorkItem(target, userRole, userId)) return;
      if (pendingRef.current.has(workId)) return;

      pendingRef.current.add(workId);
      setPendingWorkIds(new Set(pendingRef.current));
      setActionError(null);
      setActionNotice(null);

      const previousStage = target.delivery_stage;
      const previousHealth = target.health_status;
      const optimisticHealth =
        nextStage === 'delivered'
          ? 'completed'
          : previousStage === 'delivered'
          ? 'on_track'
          : previousHealth;

      setWorks((prev) =>
        prev.map((w) =>
          w.id === workId
            ? {
                ...w,
                delivery_stage: nextStage,
                health_status: optimisticHealth,
              }
            : w
        )
      );

      try {
        const res = await updateClientWorkStageAction({
          workId,
          stage: nextStage,
        });
        if (!res.success) {
          throw new Error(res.error || 'Could not update delivery stage.');
        }
        setActionNotice(
          `${target.project_code} moved to ${getStageLabel(nextStage)}.`
        );
        router.refresh();
      } catch (err: unknown) {
        setWorks((prev) =>
          prev.map((w) =>
            w.id === workId
              ? {
                  ...w,
                  delivery_stage: previousStage,
                  health_status: previousHealth,
                }
              : w
          )
        );
        setActionError(
          err instanceof Error
            ? err.message
            : 'Stage update failed. Reverted to previous state.'
        );
      } finally {
        pendingRef.current.delete(workId);
        setPendingWorkIds(new Set(pendingRef.current));
      }
    },
    [router, setWorks, userId, userRole, works]
  );

  const handleWorkUpdated = useCallback(
    (updated: ClientWorkItem): void => {
      setWorks((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
      if (extraWork && extraWork.id === updated.id) {
        setExtraWork(updated);
      }
      router.refresh();
    },
    [extraWork, router, setExtraWork, setWorks]
  );

  const handleWorkCreated = useCallback(
    (created: ClientWorkItem): void => {
      setWorks((prev) => [created, ...prev]);
      setActionNotice(`Created ${created.project_code}.`);
      router.refresh();
    },
    [router, setWorks]
  );

  const handleWorkDeleted = useCallback(
    (deletedId: string): void => {
      setWorks((prev) => prev.filter((w) => w.id !== deletedId));
      if (extraWork && extraWork.id === deletedId) {
        setExtraWork(null);
      }
      setActionNotice('Project deleted.');
      router.refresh();
    },
    [extraWork, router, setExtraWork, setWorks]
  );

  const canCreateProject = userRole === 'admin' || userRole === 'sales_manager';
  const canCreateUpsell = Boolean(userRole && userRole !== 'viewer' && canOpenLeads);
  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      selectedStage !== 'all' ||
      selectedHealth !== 'all' ||
      selectedDue === 'soon' ||
      selectedMemberId ||
      selectedAccount ||
      includeArchived
  );

  return (
    <div className={styles.workspaceClient}>
      <header className={styles.masthead}>
        <div className={styles.mastheadCopy}>
          <h1 className={styles.mastheadTitle}>Client works</h1>
          <p className={styles.mastheadSubtitle}>
            Manage active client deliverables, milestone progress, and account leadership.
          </p>
        </div>

        {canCreateProject && (
          <button
            type="button"
            className={styles.primaryCta}
            onClick={() => setNewModalOpen(true)}
          >
            <WorksIcon name="plus" size={16} />
            <span>New Project</span>
          </button>
        )}
      </header>

      <WorksKpiRibbon
        summary={summary}
        canViewFinancials={canViewFinancials}
        activeCard={activeCard}
        onSelectCard={handleSelectKpiCard}
      />

      <WorksToolbar
        summary={summary}
        viewMode={viewMode}
        searchQuery={searchQuery}
        selectedStage={selectedStage}
        selectedHealth={selectedHealth}
        selectedDue={selectedDue}
        selectedMemberId={selectedMemberId}
        selectedAccount={selectedAccount}
        includeArchived={includeArchived}
        sortMode={sortMode}
        canViewFinancials={canViewFinancials}
        staffMembers={staffMembers}
        pending={isNavigating}
        onViewChange={(view) =>
          updateQueryParams({ view: view === 'table' ? null : view }, false)
        }
        onSearchChange={(q) => updateQueryParams({ q: q.trim() || null })}
        onFilterChange={(updates) => updateQueryParams(updates)}
        onClearAll={handleClearAllFilters}
      />

      {directoryIncomplete && (
        <p className={styles.inlineNotice} role="status">
          Team directory is partially scoped; some staff names may resolve after refresh.
        </p>
      )}

      {actionError && (
        <div className={styles.actionErrorBanner} role="alert">
          <span>{actionError}</span>
          <button
            type="button"
            className={styles.dismissBtn}
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
          >
            <WorksIcon name="close" size={14} />
          </button>
        </div>
      )}

      {actionNotice && (
        <div className={styles.actionNoticeBanner} role="status">
          <span>{actionNotice}</span>
          <button
            type="button"
            className={styles.dismissBtn}
            onClick={() => setActionNotice(null)}
            aria-label="Dismiss notice"
          >
            <WorksIcon name="close" size={14} />
          </button>
        </div>
      )}

      {works.length === 0 ? (
        totalMatchingCount > 0 ? (
          <section className={styles.emptyState}>
            <h2>No projects on this page</h2>
            <p>
              This page exceeds the current result set. Return to the first page to view matching engagements.
            </p>
            <div className={styles.emptyStateActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => updateQueryParams({ page: null }, false)}
              >
                Return to page 1
              </button>
            </div>
          </section>
        ) : (
          <section className={styles.emptyState}>
            <h2>
              {hasActiveFilters
                ? 'No projects match these filters'
                : 'No active client projects yet'}
            </h2>
            <p>
              {hasActiveFilters
                ? 'Adjust your stage, health, or search filters to view other client engagements.'
                : 'Convert a deal to Won or create a direct client project to begin tracking deliverables.'}
            </p>
            <div className={styles.emptyStateActions}>
              {hasActiveFilters && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={handleClearAllFilters}
                >
                  Clear all filters
                </button>
              )}
              {canCreateProject && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setNewModalOpen(true)}
                >
                  <WorksIcon name="plus" size={16} />
                  <span>New Project</span>
                </button>
              )}
            </div>
          </section>
        )
      ) : (
        <>
          {viewMode === 'table' && (
            <WorksTableView
              works={works}
              userRole={userRole}
              userId={userId}
              canOpenDeals={canOpenDeals}
              canOpenLeads={canOpenLeads}
              canViewFinancials={canViewFinancials}
              pendingWorkIds={pendingWorkIds}
              referenceNowMs={referenceNowMs}
              onOpenWork={handleOpenWork}
              onStageChange={handleInlineStageChange}
            />
          )}

          {viewMode === 'board' && (
            <WorksBoardView
              works={works}
              summary={summary}
              userRole={userRole}
              userId={userId}
              canOpenDeals={canOpenDeals}
              canOpenLeads={canOpenLeads}
              canViewFinancials={canViewFinancials}
              pendingWorkIds={pendingWorkIds}
              referenceNowMs={referenceNowMs}
              onOpenWork={handleOpenWork}
              onStageChange={handleInlineStageChange}
            />
          )}

          {viewMode === 'accounts' && (
            <WorksAccountsView
              works={works}
              totalMatchingCount={totalMatchingCount}
              canViewFinancials={canViewFinancials}
              canCreateUpsell={canCreateUpsell}
              onOpenWork={handleOpenWork}
              onFilterByAccount={(accountName) =>
                updateQueryParams({ account: accountName, view: null })
              }
            />
          )}
        </>
      )}

      {pagination}

      <WorkCommandDrawer
        work={activeWork}
        userRole={userRole}
        userId={userId}
        canOpenDeals={canOpenDeals}
        canOpenLeads={canOpenLeads}
        canViewFinancials={canViewFinancials}
        canCreateUpsell={canCreateUpsell}
        staffMembers={staffMembers}
        onClose={handleCloseDrawer}
        onWorkUpdated={handleWorkUpdated}
        onWorkDeleted={handleWorkDeleted}
      />

      {canCreateProject && (
        <NewProjectModal
          isOpen={newModalOpen}
          canViewFinancials={canViewFinancials}
          staffMembers={staffMembers}
          availableLeads={availableLeads}
          onClose={() => setNewModalOpen(false)}
          onCreated={handleWorkCreated}
        />
      )}
    </div>
  );
}
