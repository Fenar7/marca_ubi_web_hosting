'use client';

/**
 * @file FilterActionBar.tsx
 * @description Master Multi-Filter Action Bar, Pipeline Bucket Segmented Tabs & Search Gateway.
 *              Provides sub-16ms interactive filtering across acquisition source, assigned representative,
 *              deal priority tier, and funnel status buckets, with automatic URL deep-link synchronization.
 * @module app/admin/components/FilterActionBar
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useEffect, useRef, useTransition } from 'react';
import SegmentedControl from '@/app/admin/components/primitives/SegmentedControl';
import styles from './FilterActionBar.module.scss';

export type BucketTabId = 'all' | 'active' | 'open' | 'potential' | 'converted' | 'lost' | 'overdue';

export interface BucketCounts {
  all: number;
  active?: number;
  open: number;
  potential: number;
  converted: number;
  lost: number;
  overdue: number;
}

export interface FilterDropdownOption {
  id: string;
  label: string;
  colorCode?: string;
  avatarText?: string;
  subtext?: string;
}

export interface FilterActionBarProps {
  /** Real-time aggregated record count per bucket */
  counts: BucketCounts;
  /** Currently selected pipeline bucket */
  selectedBucket: BucketTabId;
  /** Current search input value */
  searchQuery: string;
  /** Active source filter ID (UUID) */
  selectedSourceId: string | null;
  /** Active assignee profile UUID */
  selectedAssigneeId: string | null;
  /** Active priority level ('High' | 'Medium' | 'Low') */
  selectedPriority: string | null;
  /** Active specific stage filter (from KPI ribbon or deep links) */
  selectedStageId: string | null;
  /** Available lead acquisition sources from database lookup */
  availableSources: FilterDropdownOption[];
  /** Available agency staff representatives */
  availableAssignees: FilterDropdownOption[];
  /** Event handlers for filter state transitions */
  onBucketChange: (bucket: BucketTabId) => void;
  onSearchChange: (query: string) => void;
  onSourceChange: (sourceId: string | null) => void;
  onAssigneeChange: (assigneeId: string | null) => void;
  onPriorityChange: (priority: string | null) => void;
  onStageClear: () => void;
  onClearAll: () => void;
  /** Optional workspace context to dynamically label tabs ('leads' | 'deals') */
  scope?: 'leads' | 'deals';
  /** Whether pipeline value descending sort (from KPI card) is currently active */
  isPipelineSortActive?: boolean;
  /** Callback to clear pipeline value descending sort */
  onSortClear?: () => void;
  /** Optional custom class name */
  className?: string;
}

interface BucketTabConfig {
  id: BucketTabId;
  label: string;
}

const PRIORITY_OPTIONS: readonly FilterDropdownOption[] = [
  { id: 'High', label: 'High Priority', colorCode: '#991b1b' },
  { id: 'Medium', label: 'Medium Priority', colorCode: '#92400e' },
  { id: 'Low', label: 'Low Priority', colorCode: '#525965' },
] as const;

export function FilterActionBar({
  counts,
  selectedBucket,
  searchQuery,
  selectedSourceId,
  selectedAssigneeId,
  selectedPriority,
  selectedStageId,
  availableSources,
  availableAssignees,
  onBucketChange,
  onSearchChange,
  onSourceChange,
  onAssigneeChange,
  onPriorityChange,
  onStageClear,
  onClearAll,
  scope = 'deals',
  isPipelineSortActive = false,
  onSortClear,
  className,
}: FilterActionBarProps): React.ReactElement {
  /**
   * Scope-to-entity vocabulary invariant: scope ids name workspaces, and each workspace
   * renders only its own entity noun — 'leads' → "Leads", 'deals' → "Deals". The
   * "Inquiries" vocabulary belongs exclusively to the ingestion workspace, so a crossed
   * mapping here mislabels the workspace's primary filter tab and every aria-label derived
   * from itemTypeLabel (screen readers would announce "5 inquiries" on a leads screen).
   * The noun is derived solely from `scope` in this one place and falls back to 'deals',
   * never to foreign-vocabulary copy, keeping the label fail-closed to a valid workspace
   * noun when a new scope is added without an explicit branch.
   */
  const itemTypeLabel = scope === 'leads' ? 'leads' : 'deals';
  /**
   * Re-click invariant (pinned contract): activating the already-selected
   * non-'all' bucket toggles back to the unfiltered 'all' view; every other
   * option routes its own id. The shared radiogroup only reports selections,
   * so this consumer owns the toggle-off. Option values are statically the
   * BucketTabId vocabulary, narrowing the string param without widening types.
   */
  const handleBucketSelect = (value: string): void => {
    onBucketChange(
      value === selectedBucket && value !== 'all' ? 'all' : (value as BucketTabId),
    );
  };

  const bucketTabs: readonly BucketTabConfig[] = [
    { id: 'all', label: scope === 'leads' ? 'All Leads' : 'All Deals' },
    { id: 'open', label: 'Open' },
    { id: 'potential', label: 'Potential' },
    { id: 'converted', label: 'Won' },
    { id: 'lost', label: 'Lost' },
    { id: 'overdue', label: 'Overdue' },
  ];
  const [localSearch, setLocalSearch] = useState<string>(searchQuery);
  const [prevSearchQuery, setPrevSearchQuery] = useState<string>(searchQuery);
  const [activeDropdown, setActiveDropdown] = useState<'source' | 'assignee' | 'priority' | null>(null);
  const [, startTransition] = useTransition();

  const containerRef = useRef<HTMLDivElement>(null);
  const searchDebounceRef = useRef<NodeJS.Timeout | null>(null);

  // Synchronize internal search draft when parent URL query changes externally without effect cascades
  if (searchQuery !== prevSearchQuery) {
    setPrevSearchQuery(searchQuery);
    setLocalSearch(searchQuery);
  }

  // Cancel any stale pending search timer whenever the parent query resets to empty
  useEffect(() => {
    if (searchQuery === '' && searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
  }, [searchQuery]);

  // Clean up debounce timer on component unmount
  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
    };
  }, []);

  // Click outside and Escape key handler for popover dismissal
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setActiveDropdown(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setActiveDropdown(null);
      }
    };

    if (activeDropdown) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeDropdown]);

  // Debounced search dispatcher (250ms debounce window via React 19 transition)
  const handleSearchInputChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const val = e.target.value;
    setLocalSearch(val);

    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }

    searchDebounceRef.current = setTimeout(() => {
      searchDebounceRef.current = null;
      startTransition(() => {
        onSearchChange(val);
      });
    }, 250);
  };

  const handleClearSearch = (): void => {
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    setLocalSearch('');
    onSearchChange('');
  };

  /**
   * Cancels any in-flight search debounce timer before clearing all filters
   * so stale keystrokes never re-apply after a full reset.
   */
  const handleClearAllClick = (): void => {
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    setLocalSearch('');
    onClearAll();
  };

  const toggleDropdown = (key: 'source' | 'assignee' | 'priority'): void => {
    setActiveDropdown((prev) => (prev === key ? null : key));
  };

  // Resolve display labels for active filters
  const activeSource = availableSources.find((s) => s.id === selectedSourceId);
  const activeAssignee = availableAssignees.find((a) => a.id === selectedAssigneeId);

  const activeFilterCount =
    (selectedBucket !== 'all' ? 1 : 0) +
    (searchQuery.trim().length > 0 ? 1 : 0) +
    (selectedSourceId ? 1 : 0) +
    (selectedAssigneeId ? 1 : 0) +
    (selectedPriority ? 1 : 0) +
    (selectedStageId ? 1 : 0) +
    (isPipelineSortActive ? 1 : 0);

  const hasActiveFilters = activeFilterCount > 0;

  return (
    <div
      className={`${styles.filterActionBar} ${className || ''}`}
      ref={containerRef}
      role="region"
      aria-label="Pipeline filters"
      data-scope={scope}
    >
      {/* 1. Main Controls Bar */}
      <div className={styles.controlsRow}>
        {/* Pipeline bucket scope on the shared segmented primitive: one ARIA
            radiogroup with roving tabindex replaces the per-button toggle row,
            and per-tab counts ride inside each option's accessible name. */}
        <div className={styles.bucketSegmented}>
          <SegmentedControl
            label="Pipeline views"
            value={selectedBucket}
            options={bucketTabs.map((tab) => {
              const count = counts[tab.id] ?? 0;
              return {
                value: tab.id,
                label: `${tab.label} (${count > 999 ? '999+' : count})`,
              };
            })}
            onChange={handleBucketSelect}
          />
        </div>

        {/* Search Engine & Filter Dropdowns */}
        <div className={styles.controlsRight}>
          {/* Debounced Search Input */}
          <div className={styles.searchBox}>
            <span className={styles.searchIcon} aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            </span>
            <input
              type="text"
              value={localSearch}
              onChange={handleSearchInputChange}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  handleClearSearch();
                }
              }}
              placeholder="Name, company or reference"
              className={styles.searchInput}
              aria-label={`Search commercial ${itemTypeLabel}`}
            />
            {localSearch.length > 0 && (
              <button
                type="button"
                onClick={handleClearSearch}
                className={styles.clearSearchBtn}
                title="Clear search"
                aria-label="Clear search"
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>

          {/* Source Dropdown Filter */}
          <div className={styles.filterDropdownContainer}>
            <button
              type="button"
              onClick={() => toggleDropdown('source')}
              className={`${styles.dropdownTrigger} ${selectedSourceId ? styles.activeFilter : ''}`}
              aria-expanded={activeDropdown === 'source'}
              aria-haspopup="listbox"
            >
              <span>{activeSource ? activeSource.label : 'Source'}</span>
              <span className={`${styles.dropdownChevron} ${activeDropdown === 'source' ? styles.chevronOpen : ''}`}>
                <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </span>
            </button>

            {activeDropdown === 'source' && (
              <div className={styles.popoverMenu} role="listbox" aria-label="Filter by Lead Source">
                <div className={styles.popoverHeader}>Lead Acquisition Source</div>
                <button
                  type="button"
                  onClick={() => {
                    onSourceChange(null);
                    setActiveDropdown(null);
                  }}
                  className={`${styles.popoverItem} ${!selectedSourceId ? styles.selectedItem : ''}`}
                  role="option"
                  aria-selected={!selectedSourceId}
                >
                  <span>All Sources</span>
                  {!selectedSourceId && (
                    <span className={styles.checkMark} aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </span>
                  )}
                </button>
                {availableSources.map((s) => {
                  const isSelected = selectedSourceId === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        onSourceChange(s.id);
                        setActiveDropdown(null);
                      }}
                      className={`${styles.popoverItem} ${isSelected ? styles.selectedItem : ''}`}
                      role="option"
                      aria-selected={isSelected}
                    >
                      <div className={styles.itemLeft}>
                        {s.colorCode && (
                          <span
                            className={styles.sourceColorDot}
                            style={{ background: s.colorCode }}
                            aria-hidden="true"
                          />
                        )}
                        <span>{s.label}</span>
                      </div>
                      {isSelected && (
                        <span className={styles.checkMark} aria-hidden="true">
                          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Assignee Dropdown Filter */}
          <div className={styles.filterDropdownContainer}>
            <button
              type="button"
              onClick={() => toggleDropdown('assignee')}
              className={`${styles.dropdownTrigger} ${selectedAssigneeId ? styles.activeFilter : ''}`}
              aria-expanded={activeDropdown === 'assignee'}
              aria-haspopup="listbox"
            >
              <span>{activeAssignee ? activeAssignee.label : 'Representative'}</span>
              <span className={`${styles.dropdownChevron} ${activeDropdown === 'assignee' ? styles.chevronOpen : ''}`}>
                <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </span>
            </button>

            {activeDropdown === 'assignee' && (
              <div className={styles.popoverMenu} role="listbox" aria-label="Filter by Representative">
                <div className={styles.popoverHeader}>Sales Representative</div>
                <button
                  type="button"
                  onClick={() => {
                    onAssigneeChange(null);
                    setActiveDropdown(null);
                  }}
                  className={`${styles.popoverItem} ${!selectedAssigneeId ? styles.selectedItem : ''}`}
                  role="option"
                  aria-selected={!selectedAssigneeId}
                >
                  <span>All Representatives</span>
                  {!selectedAssigneeId && (
                    <span className={styles.checkMark} aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </span>
                  )}
                </button>
                {availableAssignees.map((a) => {
                  const isSelected = selectedAssigneeId === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        onAssigneeChange(a.id);
                        setActiveDropdown(null);
                      }}
                      className={`${styles.popoverItem} ${isSelected ? styles.selectedItem : ''}`}
                      role="option"
                      aria-selected={isSelected}
                    >
                      <div className={styles.itemLeft}>
                        <span className={styles.avatarPillSmall}>
                          {a.avatarText || a.label.substring(0, 2).toUpperCase()}
                        </span>
                        <span>{a.label}</span>
                      </div>
                      {isSelected && (
                        <span className={styles.checkMark} aria-hidden="true">
                          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Priority Dropdown Filter */}
          <div className={styles.filterDropdownContainer}>
            <button
              type="button"
              onClick={() => toggleDropdown('priority')}
              className={`${styles.dropdownTrigger} ${selectedPriority ? styles.activeFilter : ''}`}
              aria-expanded={activeDropdown === 'priority'}
              aria-haspopup="listbox"
            >
              <span>{selectedPriority ? `${selectedPriority} Priority` : 'Priority'}</span>
              <span className={`${styles.dropdownChevron} ${activeDropdown === 'priority' ? styles.chevronOpen : ''}`}>
                <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </span>
            </button>

            {activeDropdown === 'priority' && (
              <div className={styles.popoverMenu} role="listbox" aria-label="Filter by Priority">
                <div className={styles.popoverHeader}>Deal Priority Tier</div>
                <button
                  type="button"
                  onClick={() => {
                    onPriorityChange(null);
                    setActiveDropdown(null);
                  }}
                  className={`${styles.popoverItem} ${!selectedPriority ? styles.selectedItem : ''}`}
                  role="option"
                  aria-selected={!selectedPriority}
                >
                  <span>All Priorities</span>
                  {!selectedPriority && (
                    <span className={styles.checkMark} aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </span>
                  )}
                </button>
                {PRIORITY_OPTIONS.map((p) => {
                  const isSelected = selectedPriority === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onPriorityChange(p.id);
                        setActiveDropdown(null);
                      }}
                      className={`${styles.popoverItem} ${isSelected ? styles.selectedItem : ''}`}
                      role="option"
                      aria-selected={isSelected}
                    >
                      <div className={styles.itemLeft}>
                        {p.colorCode && (
                          <span
                            className={styles.sourceColorDot}
                            style={{ background: p.colorCode }}
                            aria-hidden="true"
                          />
                        )}
                        <span>{p.label}</span>
                      </div>
                      {isSelected && (
                        <span className={styles.checkMark} aria-hidden="true">
                          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. Active Filter Chips Ribbon */}
      {hasActiveFilters && (
        <div className={styles.activeFiltersRibbon} role="status" aria-live="polite">
          <span className={styles.activeFiltersLabel}>Filtered by</span>

          {selectedBucket !== 'all' && (
            <span className={styles.filterChip}>
              {selectedBucket === 'active'
                ? 'View: Open & Potential'
                : `Bucket: ${bucketTabs.find((t) => t.id === selectedBucket)?.label || selectedBucket}`}
              <button
                type="button"
                onClick={() => onBucketChange('all')}
                className={styles.chipRemoveBtn}
                title={selectedBucket === 'active' ? 'Clear Open & Potential view' : 'Reset bucket'}
                aria-label={selectedBucket === 'active' ? 'Remove Open & Potential view filter' : 'Reset bucket filter'}
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </span>
          )}

          {isPipelineSortActive && (
            <span className={styles.filterChip}>
              Sort: Pipeline value (high to low)
              <button
                type="button"
                onClick={() => onSortClear?.()}
                className={styles.chipRemoveBtn}
                title="Clear pipeline value sort"
                aria-label="Remove pipeline value sort"
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </span>
          )}

          {searchQuery.trim().length > 0 && (
            <span className={styles.filterChip}>
              Query: &quot;{searchQuery}&quot;
              <button
                type="button"
                onClick={handleClearSearch}
                className={styles.chipRemoveBtn}
                title="Clear query"
                aria-label="Remove search query filter"
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </span>
          )}

          {activeSource && (
            <span className={styles.filterChip}>
              Source: {activeSource.label}
              <button
                type="button"
                onClick={() => onSourceChange(null)}
                className={styles.chipRemoveBtn}
                title="Remove source filter"
                aria-label="Remove source filter"
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </span>
          )}

          {activeAssignee && (
            <span className={styles.filterChip}>
              Rep: {activeAssignee.label}
              <button
                type="button"
                onClick={() => onAssigneeChange(null)}
                className={styles.chipRemoveBtn}
                title="Remove representative filter"
                aria-label="Remove representative filter"
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </span>
          )}

          {selectedPriority && (
            <span className={styles.filterChip}>
              Priority: {selectedPriority}
              <button
                type="button"
                onClick={() => onPriorityChange(null)}
                className={styles.chipRemoveBtn}
                title="Remove priority filter"
                aria-label="Remove priority filter"
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </span>
          )}

          {selectedStageId && (
            <span className={styles.filterChip}>
              Stage Filter Active
              <button
                type="button"
                onClick={onStageClear}
                className={styles.chipRemoveBtn}
                title="Clear stage filter"
                aria-label="Remove stage filter"
              >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </span>
          )}

          <button
            type="button"
            onClick={handleClearAllClick}
            className={styles.clearAllBtn}
            aria-label={activeFilterCount <= 1 ? 'Clear active filter' : 'Clear all active filters'}
          >
            {activeFilterCount <= 1 ? 'Clear filter' : 'Clear all'}
          </button>
        </div>
      )}
    </div>
  );
}
