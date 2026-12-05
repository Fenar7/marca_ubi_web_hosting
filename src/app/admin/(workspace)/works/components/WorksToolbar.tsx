'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { WorksWorkspaceSummary } from '@/types/crm';
import { WorksIcon } from './WorksIcons';
import {
  HEALTH_FILTER_OPTIONS,
  WORK_STAGES,
  type WorksSortMode,
  type WorksStaffMember,
  type WorksViewMode,
} from './worksModels';
import styles from '../WorksWorkspaceClient.module.scss';

export interface WorksToolbarProps {
  summary: WorksWorkspaceSummary | null;
  viewMode: WorksViewMode;
  searchQuery: string;
  selectedStage: string;
  selectedHealth: string;
  selectedDue: string;
  selectedMemberId: string;
  selectedAccount: string;
  selectedHub: string;
  includeArchived: boolean;
  sortMode: WorksSortMode;
  canViewFinancials: boolean;
  staffMembers: WorksStaffMember[];
  pending: boolean;
  onViewChange: (view: WorksViewMode) => void;
  onSearchChange: (q: string) => void;
  onFilterChange: (updates: Record<string, string | null>) => void;
  onClearAll: () => void;
}

interface FilterChip {
  key: 'q' | 'stage' | 'health' | 'due' | 'member' | 'account' | 'hub' | 'archived' | 'sort';
  label: string;
  valueLabel: string;
}

/**
 * Unified Stage Pill Rail, View Switcher (Table / Board / Accounts), Search & Filter Controls,
 * and removable active filter chips for Client Works.
 */
export function WorksToolbar({
  summary,
  viewMode,
  searchQuery,
  selectedStage,
  selectedHealth,
  selectedDue,
  selectedMemberId,
  selectedAccount,
  selectedHub,
  includeArchived,
  sortMode,
  canViewFinancials,
  staffMembers,
  pending,
  onViewChange,
  onSearchChange,
  onFilterChange,
  onClearAll,
}: WorksToolbarProps): React.ReactElement {
  const [localSearch, setLocalSearch] = useState(searchQuery);
  const [prevSearch, setPrevSearch] = useState(searchQuery);
  const [pendingSubmitted, setPendingSubmitted] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (searchQuery !== prevSearch) {
    setPrevSearch(searchQuery);
    if (pendingSubmitted !== null && searchQuery === pendingSubmitted) {
      setPendingSubmitted(null);
    } else {
      setPendingSubmitted(null);
      setLocalSearch(searchQuery);
    }
  }

  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const cancelSearchDebounce = useCallback((): void => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  const applyFilterChange = useCallback(
    (updates: Record<string, string | null>): void => {
      cancelSearchDebounce();
      onFilterChange(updates);
    },
    [cancelSearchDebounce, onFilterChange]
  );

  const applyViewChange = useCallback(
    (view: WorksViewMode): void => {
      cancelSearchDebounce();
      onViewChange(view);
    },
    [cancelSearchDebounce, onViewChange]
  );

  const handleSearchInput = (value: string): void => {
    setLocalSearch(value);
    cancelSearchDebounce();
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      setPendingSubmitted(value.trim());
      onSearchChange(value);
    }, 260);
  };

  const totalAllStages = summary
    ? Object.values(summary.stage_counts).reduce((sum, count) => sum + count, 0)
    : null;

  const handleRemoveChip = (key: FilterChip['key']): void => {
    if (key === 'q') {
      cancelSearchDebounce();
      setPendingSubmitted(null);
      setLocalSearch('');
      onSearchChange('');
      return;
    }
    applyFilterChange({ [key]: null });
  };

  const activeChips: FilterChip[] = [];
  if (searchQuery.trim()) {
    activeChips.push({
      key: 'q',
      label: 'Search',
      valueLabel: searchQuery.trim(),
    });
  }
  if (selectedStage !== 'all') {
    const stageObj = WORK_STAGES.find((s) => s.key === selectedStage);
    activeChips.push({
      key: 'stage',
      label: 'Stage',
      valueLabel: stageObj?.label ?? selectedStage,
    });
  }
  if (selectedHealth !== 'all') {
    const healthObj = HEALTH_FILTER_OPTIONS.find((h) => h.key === selectedHealth);
    activeChips.push({
      key: 'health',
      label: 'Health',
      valueLabel: healthObj?.label ?? selectedHealth,
    });
  }
  if (selectedDue === 'soon') {
    activeChips.push({
      key: 'due',
      label: 'Timeline',
      valueLabel: 'Due within 14 days or overdue',
    });
  }
  if (selectedMemberId) {
    const member = staffMembers.find((m) => m.id === selectedMemberId);
    activeChips.push({
      key: 'member',
      label: 'Team Lead',
      valueLabel: member?.full_name ?? 'Assigned staff',
    });
  }
  if (selectedAccount) {
    activeChips.push({
      key: 'account',
      label: 'Account',
      valueLabel: selectedAccount,
    });
  }
  if (selectedHub === 'active' || selectedHub === 'off') {
    activeChips.push({
      key: 'hub',
      label: 'Hub Status',
      valueLabel: selectedHub === 'active' ? 'Hub Active' : 'Hub Off',
    });
  }
  if (includeArchived) {
    activeChips.push({
      key: 'archived',
      label: 'Scope',
      valueLabel: 'Including archived',
    });
  }
  if (sortMode !== 'updated_desc') {
    const sortLabels: Record<WorksSortMode, string> = {
      updated_desc: 'Recently updated',
      delivery_asc: 'Target delivery (soonest)',
      value_desc: 'Contract value (high to low)',
      created_desc: 'Newest created',
    };
    activeChips.push({
      key: 'sort',
      label: 'Sort',
      valueLabel: sortLabels[sortMode],
    });
  }

  return (
    <section className={styles.toolbar} aria-label="Project filters and view controls">
      <div className={styles.stagePillsRow} role="group" aria-label="Filter by delivery stage">
        <button
          type="button"
          className={styles.stagePill}
          aria-pressed={selectedStage === 'all'}
          onClick={() => applyFilterChange({ stage: null })}
        >
          <span>All stages</span>
          {totalAllStages !== null && (
            <span className={styles.stagePillCount}>{totalAllStages.toLocaleString('en-IN')}</span>
          )}
        </button>

        {WORK_STAGES.map((stage) => {
          const count = summary ? summary.stage_counts[stage.key] : null;
          const isSelected = selectedStage === stage.key;
          return (
            <button
              key={stage.key}
              type="button"
              className={styles.stagePill}
              aria-pressed={isSelected}
              onClick={() =>
                applyFilterChange({ stage: isSelected ? null : stage.key })
              }
            >
              <span>{stage.label}</span>
              {count !== null && (
                <span className={styles.stagePillCount}>{count.toLocaleString('en-IN')}</span>
              )}
            </button>
          );
        })}
      </div>

      <div className={styles.controlsRow}>
        <div className={styles.viewSwitcher} role="group" aria-label="Workspace view">
          <button
            type="button"
            aria-pressed={viewMode === 'table'}
            onClick={() => applyViewChange('table')}
          >
            <WorksIcon name="table" size={16} />
            <span>Table</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'board'}
            onClick={() => applyViewChange('board')}
          >
            <WorksIcon name="board" size={16} />
            <span>Board</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'accounts'}
            onClick={() => applyViewChange('accounts')}
          >
            <WorksIcon name="accounts" size={16} />
            <span>Accounts</span>
          </button>
        </div>

        <div className={styles.filterInputs}>
          <label className={styles.searchBox}>
            <WorksIcon name="search" size={16} />
            <span className={styles.srOnly}>Search client works</span>
            <input
              type="search"
              value={localSearch}
              onChange={(e) => handleSearchInput(e.target.value)}
              placeholder="Search code, client, company or scope"
              maxLength={120}
            />
          </label>

          <label className={styles.selectField}>
            <span className={styles.srOnly}>Filter by health status</span>
            <select
              aria-label="Filter by health status"
              value={selectedHealth}
              onChange={(e) =>
                applyFilterChange({ health: e.target.value === 'all' ? null : e.target.value })
              }
            >
              {HEALTH_FILTER_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className={styles.selectField}>
            <span className={styles.srOnly}>Filter by team lead</span>
            <select
              aria-label="Filter by team lead"
              value={selectedMemberId}
              onChange={(e) =>
                applyFilterChange({ member: e.target.value || null })
              }
            >
              <option value="">All team leads</option>
              {staffMembers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.full_name}
                </option>
              ))}
            </select>
          </label>

          <label className={styles.selectField}>
            <span className={styles.srOnly}>Filter by Client Hub status</span>
            <select
              aria-label="Filter by Client Hub status"
              value={selectedHub}
              onChange={(e) =>
                applyFilterChange({ hub: e.target.value === 'all' ? null : e.target.value })
              }
            >
              <option value="all">Hub Status: All</option>
              <option value="active">Hub Active</option>
              <option value="off">Hub Off</option>
            </select>
          </label>

          <label className={styles.selectField}>
            <span className={styles.srOnly}>Sort projects</span>
            <select
              aria-label="Sort projects"
              value={sortMode}
              onChange={(e) =>
                applyFilterChange({
                  sort: e.target.value === 'updated_desc' ? null : e.target.value,
                })
              }
            >
              <option value="updated_desc">Recently updated</option>
              <option value="delivery_asc">Target delivery (soonest)</option>
              {canViewFinancials && (
                <option value="value_desc">Contract value (high to low)</option>
              )}
              <option value="created_desc">Newest created</option>
            </select>
          </label>

          <button
            type="button"
            className={styles.archiveToggle}
            aria-pressed={includeArchived}
            onClick={() =>
              applyFilterChange({ archived: includeArchived ? null : '1' })
            }
          >
            <WorksIcon name="archive" size={15} />
            <span>Archived</span>
            {summary && (
              <span className={styles.archiveCount}>
                {summary.total_archived.toLocaleString('en-IN')}
              </span>
            )}
          </button>
        </div>
      </div>

      {(activeChips.length > 0 || pending) && (
        <div className={styles.chipsRow}>
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className={styles.filterChip}
              onClick={() => handleRemoveChip(chip.key)}
              aria-label={`Remove ${chip.label} filter`}
            >
              <span className={styles.chipLabel}>{chip.label}:</span>
              <span className={styles.chipValue}>{chip.valueLabel}</span>
              <WorksIcon name="close" size={12} />
            </button>
          ))}
          {activeChips.length > 0 && (
            <button
              type="button"
              className={styles.clearAllBtn}
              onClick={() => {
                cancelSearchDebounce();
                setPendingSubmitted(null);
                setLocalSearch('');
                onClearAll();
              }}
            >
              Clear all
            </button>
          )}
          {pending && (
            <span className={styles.pendingNote} role="status">
              Updating view...
            </span>
          )}
        </div>
      )}
    </section>
  );
}
