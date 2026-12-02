'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import {
  bulkTriageInquiriesAction,
  updateInquiryAction,
} from '@/app/actions/inquiries';
import {
  CHANNEL_LABELS,
  INQUIRY_PATH,
  ORIGIN_LABELS,
  STATE_LABELS,
  computeSlaStatus,
  inboxHref,
  ownerLabel,
  receivedLabel,
  receivedShortLabel,
  relativeAgeLabel,
  type FunnelStageOption,
  type InboxFilters,
  type InquiryRow,
  type OwnerOption,
} from '../inquiryView';
import { AddInquiry, QualifyPromoteModal } from './InquiryActions';
import styles from './IngestionWorkspaceClient.module.scss';

interface InboxProps {
  currentUserId: string;
  canWrite: boolean;
  canManageAll: boolean;
  canResolve: boolean;
  canViewFinancials: boolean;
  slaMinutes: number;
  renderedAtIso: string;
  filters: InboxFilters;
  rows: InquiryRow[];
  listUnavailable: boolean;
  metrics: {
    all: number | null;
    needsReview: number | null;
    unassigned: number | null;
    slaAttention: number | null;
  };
  owners: OwnerOption[];
  assignmentOwners: OwnerOption[];
  funnelStages: FunnelStageOption[];
  previous: string | null;
  next: string | null;
}

const CHANNELS = [
  ['all', 'All'],
  ['website', 'Website'],
  ['manual', 'Manual'],
] as const;

function RowStatus({ state }: { state: InquiryRow['state'] }) {
  return (
    <span className={styles.stateBadge} data-state={state}>
      {STATE_LABELS[state]}
    </span>
  );
}

function CloseIcon({ size = 12 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function ExternalArrowIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  );
}

/**
 * Interactive Inquiries command workspace (/admin/ingestion).
 * Keeps filter/scope URL-owned so server queries, KPI counts, and pagination stay unified.
 */
export function IngestionWorkspaceClient({
  currentUserId,
  canManageAll,
  canResolve,
  canViewFinancials,
  slaMinutes,
  renderedAtIso,
  filters,
  rows,
  listUnavailable,
  metrics,
  owners,
  assignmentOwners,
  funnelStages,
  previous,
  next,
}: InboxProps) {
  const router = useRouter();
  const [isPendingNav, startNavTransition] = useTransition();
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [searchDraft, setSearchDraft] = useState<{
    syncedQuery: string;
    value: string;
  }>({ syncedQuery: filters.q, value: filters.q });
  const searchInput =
    searchDraft.syncedQuery === filters.q ? searchDraft.value : filters.q;
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkOwnerId, setBulkOwnerId] = useState('');
  const [bulkCloseMode, setBulkCloseMode] = useState(false);
  const [bulkCloseReason, setBulkCloseReason] = useState('');
  const [pendingOwnerRowId, setPendingOwnerRowId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [qualifyTarget, setQualifyTarget] = useState<InquiryRow | null>(null);

  const popoverRef = useRef<HTMLDivElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const kpiLinkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const chipLinkRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const clearAllRef = useRef<HTMLAnchorElement>(null);
  const pendingFocusRef = useRef<
    | { type: 'kpi'; key: string }
    | { type: 'chip'; index: number }
    | { type: 'clearAll' }
    | null
  >(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const nowMs = Date.parse(renderedAtIso);

  const cancelPendingSearch = () => {
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
  };

  // Restore focus after client-side filter/KPI/chip transitions unmount or update targets.
  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;
    requestAnimationFrame(() => {
      if (pending.type === 'kpi') {
        kpiLinkRefs.current[pending.key]?.focus();
      } else if (pending.type === 'chip') {
        const target =
          chipLinkRefs.current[pending.index] ??
          chipLinkRefs.current[pending.index - 1] ??
          clearAllRef.current ??
          filterTriggerRef.current;
        target?.focus();
      } else if (pending.type === 'clearAll') {
        filterTriggerRef.current?.focus();
      }
    });
  }, [filters]);

  // Clear selection when visible rows change.
  useEffect(() => {
    setSelectedIds(new Set());
    setBulkCloseMode(false);
    setBulkCloseReason('');
  }, [rows]);

  // Trap keyboard focus inside the multi-filter popover and close on Escape or outside click.
  useEffect(() => {
    if (!popoverOpen) return;
    const focusTimer = requestAnimationFrame(() => {
      const firstFocusable = popoverRef.current?.querySelector<HTMLElement>(
        'a[href], button:not(:disabled), select:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      );
      firstFocusable?.focus();
    });
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setPopoverOpen(false);
        filterTriggerRef.current?.focus();
        return;
      }
      if (event.key === 'Tab' && popoverRef.current) {
        const focusables = Array.from(
          popoverRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not(:disabled), select:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (event.shiftKey) {
          if (active === first || !popoverRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !popoverRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    }
    function handlePointer(event: MouseEvent) {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(event.target as Node) &&
        !filterTriggerRef.current?.contains(event.target as Node)
      ) {
        setPopoverOpen(false);
      }
    }
    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handlePointer);
    return () => {
      cancelAnimationFrame(focusTimer);
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handlePointer);
    };
  }, [popoverOpen]);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const navigateWithFilters = (
    overrides: Parameters<typeof inboxHref>[1],
    replace = false,
  ) => {
    cancelPendingSearch();
    const href = inboxHref(filters, {
      ...overrides,
      inquiry: null,
      before: null,
      after: null,
    });
    startNavTransition(() => {
      if (replace) router.replace(href);
      else router.push(href);
    });
  };

  const handleSearchChange = (value: string) => {
    setSearchDraft({ syncedQuery: filters.q, value });
    cancelPendingSearch();
    searchTimerRef.current = setTimeout(() => {
      navigateWithFilters({ q: value.trim() || null }, true);
    }, 280);
  };

  const resetHref = inboxHref(filters, {
    live: null,
    sort: null,
    state: null,
    sla: null,
    owner: null,
    q: null,
    origin: null,
    originalChannel: null,
    from: null,
    to: null,
    window: null,
    inquiry: null,
    before: null,
    after: null,
  });

  const activeFilters = Boolean(
    filters.origin ||
      filters.originalChannel ||
      filters.state ||
      filters.sla ||
      filters.owner ||
      filters.q ||
      filters.from ||
      filters.to ||
      filters.window ||
      filters.live ||
      filters.sort === 'oldest',
  );

  const createHref = (id: string) =>
    INQUIRY_PATH +
    '/' +
    encodeURIComponent(id) +
    '?returnTo=' +
    encodeURIComponent(inboxHref(filters, { inquiry: null }));

  const filterHref = (
    state: string | null,
    owner: string | null,
    sla: string | null,
  ) =>
    inboxHref(filters, {
      state,
      owner,
      sla,
      window: null,
      from: null,
      to: null,
      q: null,
      origin: null,
      originalChannel: null,
      inquiry: null,
      before: null,
      after: null,
    });

  /** Clears workload-card filters while preserving channel and test scope so metric cards toggle cleanly. */
  const clearMetricHref = inboxHref(filters, {
    live: null,
    state: null,
    owner: null,
    sla: null,
    window: null,
    from: null,
    to: null,
    q: null,
    inquiry: null,
    before: null,
    after: null,
  });

  const hasAuxiliaryFilters = Boolean(
    filters.q ||
      filters.from ||
      filters.to ||
      filters.origin ||
      filters.originalChannel,
  );

  const metricCards = [
    {
      key: 'all',
      label: 'All Inquiries',
      subtext:
        filters.scope === 'all' ? 'Live and test records' : 'Active live inbox',
      value: metrics.all,
      href: clearMetricHref,
      iconTone: styles.iconNeutral,
      isAlert: false,
      isActive:
        !hasAuxiliaryFilters &&
        !filters.state &&
        !filters.owner &&
        !filters.sla &&
        !filters.window,
      icon: (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
          <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        </svg>
      ),
    },
    {
      key: 'needs_review',
      label: 'Needs Review',
      subtext: 'Awaiting initial triage',
      value: metrics.needsReview,
      href: filterHref('new', null, null),
      iconTone: styles.iconAmber,
      isAlert: false,
      isActive:
        !hasAuxiliaryFilters &&
        filters.state === 'new' &&
        !filters.owner &&
        !filters.sla &&
        !filters.window,
      icon: (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
      ),
    },
    {
      key: 'unassigned',
      label: 'Unassigned',
      subtext: 'Open without an owner',
      value: metrics.unassigned,
      href: filterHref('open', 'unassigned', null),
      iconTone: styles.iconSlate,
      isAlert: false,
      isActive:
        !hasAuxiliaryFilters &&
        filters.state === 'open' &&
        filters.owner === 'unassigned' &&
        !filters.sla &&
        !filters.window,
      icon: (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <line x1="19" y1="8" x2="19" y2="14" />
          <line x1="22" y1="11" x2="16" y2="11" />
        </svg>
      ),
    },
    {
      key: 'sla_attention',
      label: 'SLA Attention',
      subtext:
        metrics.slaAttention && metrics.slaAttention > 0
          ? `Due soon or past ${slaMinutes}m target`
          : `All within ${slaMinutes}m target`,
      value: metrics.slaAttention,
      href: filterHref(null, null, 'attention'),
      iconTone: styles.iconRose,
      isAlert: Boolean(metrics.slaAttention && metrics.slaAttention > 0),
      isActive:
        !hasAuxiliaryFilters &&
        filters.sla === 'attention' &&
        !filters.state &&
        !filters.owner &&
        !filters.window,
      icon: (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      ),
    },
  ] as const;

  const removableChips: { label: string; removeHref: string }[] = [];
  if (filters.q) {
    removableChips.push({
      label: `Search: ${filters.q}`,
      removeHref: inboxHref(filters, { q: null, before: null, after: null }),
    });
  }
  if (filters.state) {
    removableChips.push({
      label: `Status: ${
        filters.state === 'open' ? 'Open' : STATE_LABELS[filters.state]
      }`,
      removeHref: inboxHref(filters, {
        state: null,
        before: null,
        after: null,
      }),
    });
  }
  if (filters.sla) {
    removableChips.push({
      label: 'SLA: Attention needed',
      removeHref: inboxHref(filters, { sla: null, before: null, after: null }),
    });
  }
  if (filters.origin) {
    removableChips.push({
      label: `Source: ${ORIGIN_LABELS[filters.origin]}`,
      removeHref: inboxHref(filters, {
        origin: null,
        before: null,
        after: null,
      }),
    });
  }
  if (filters.originalChannel) {
    removableChips.push({
      label: `Channel: ${CHANNEL_LABELS[filters.originalChannel]}`,
      removeHref: inboxHref(filters, {
        originalChannel: null,
        before: null,
        after: null,
      }),
    });
  }
  if (filters.owner) {
    removableChips.push({
      label: `Owner: ${
        filters.owner === 'unassigned'
          ? 'Unassigned'
          : ownerLabel(filters.owner, owners)
      }`,
      removeHref: inboxHref(filters, {
        owner: null,
        before: null,
        after: null,
      }),
    });
  }
  if (filters.from) {
    removableChips.push({
      label: `From: ${filters.from}`,
      removeHref: inboxHref(filters, {
        from: null,
        before: null,
        after: null,
      }),
    });
  }
  if (filters.to) {
    removableChips.push({
      label: `To: ${filters.to}`,
      removeHref: inboxHref(filters, { to: null, before: null, after: null }),
    });
  }
  if (filters.window) {
    removableChips.push({
      label: 'Window: Last 24h',
      removeHref: inboxHref(filters, {
        window: null,
        before: null,
        after: null,
      }),
    });
  }
  if (filters.sort === 'oldest') {
    removableChips.push({
      label: 'Sort: Oldest first',
      removeHref: inboxHref(filters, {
        sort: null,
        before: null,
        after: null,
      }),
    });
  }

  const popoverFilterCount = [
    filters.origin,
    filters.originalChannel,
    filters.state,
    filters.sla,
    filters.owner,
    filters.from,
    filters.to,
    filters.sort === 'oldest' ? 'oldest' : '',
  ].filter(Boolean).length;

  const allSelected = rows.length > 0 && rows.every((r) => selectedIds.has(r.id));
  const selectedRows = rows.filter((r) => selectedIds.has(r.id));
  const hasSelectedTestRows = selectedRows.some((r) => Boolean(r.test_batch));

  const toggleRowSelection = (id: string) => {
    setSelectedIds((prev) => {
      const nextSet = new Set(prev);
      if (nextSet.has(id)) nextSet.delete(id);
      else nextSet.add(id);
      return nextSet;
    });
  };

  const toggleAllSelection = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(rows.map((r) => r.id)));
    }
  };

  const handleCopy = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setNotice(`${label} copied.`);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setActionError('Clipboard access unavailable in this browser.');
    }
  };

  const handleInlineOwnerChange = async (row: InquiryRow, nextOwnerId: string) => {
    setPendingOwnerRowId(row.id);
    setActionError('');
    setNotice('');
    try {
      const result = await updateInquiryAction({
        inquiryId: row.id,
        expectedUpdatedAt: row.updated_at,
        state: row.state,
        ownerId: nextOwnerId || null,
        closeReason:
          row.state === 'closed' ? (row.close_reason ?? 'Closed') : null,
      });
      if (!result.success) {
        setActionError(result.error);
        return;
      }
      setNotice(
        `Assigned ${row.inquiry_ref} to ${ownerLabel(nextOwnerId || null, owners)}.`,
      );
      router.refresh();
    } catch {
      setActionError('Owner reassignment failed. Refresh and try again.');
    } finally {
      setPendingOwnerRowId(null);
    }
  };

  const runBulkAction = async (
    action: 'mark_reviewed' | 'assign' | 'close' | 'archive_test',
  ) => {
    if (selectedIds.size === 0 || bulkBusy) return;
    if (action === 'assign' && !bulkOwnerId) {
      setActionError('Select an owner before assigning selected inquiries.');
      return;
    }
    if (action === 'close' && !bulkCloseReason.trim()) {
      setActionError('Enter a reason before closing selected inquiries.');
      return;
    }
    setBulkBusy(true);
    setActionError('');
    setNotice('');
    try {
      const result = await bulkTriageInquiriesAction({
        inquiryIds: Array.from(selectedIds),
        action,
        assignedTo: action === 'assign' ? bulkOwnerId || null : null,
        closeReason: action === 'close' ? bulkCloseReason.trim() : null,
      });
      if (!result.success) {
        setActionError(result.error);
        return;
      }
      setNotice(`Updated ${result.data.updated_count} inquiries.`);
      setSelectedIds(new Set());
      setBulkCloseMode(false);
      setBulkCloseReason('');
      router.refresh();
    } catch {
      setActionError('Bulk action could not be completed. Refresh and try again.');
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className={styles.workspace} data-busy={isPendingNav ? 'true' : 'false'}>
      <header className={styles.pageHeader}>
        <div>
          <h1>Inquiries</h1>
          <p>
            Triage website briefs, enforce response SLAs, and convert qualified
            prospects into pipeline leads.
          </p>
        </div>
        {canManageAll && (
          <AddInquiry
            owners={assignmentOwners}
            canResolve={canResolve}
            canViewFinancials={canViewFinancials}
            onSaved={(id) => {
              setNotice('Inquiry recorded.');
              router.push(createHref(id));
            }}
          />
        )}
      </header>

      {(notice || actionError) && (
        <div
          className={actionError ? styles.errorBanner : styles.notice}
          role={actionError ? 'alert' : 'status'}
        >
          <span>{actionError || notice}</span>
          <button
            type="button"
            className={styles.dismissNotice}
            onClick={() => {
              setNotice('');
              setActionError('');
            }}
            aria-label="Dismiss notification"
          >
            <CloseIcon size={14} />
          </button>
        </div>
      )}

      <section className={styles.overview} aria-label="Inquiry workload">
        <ul className={styles.metrics}>
          {metricCards.map((card) => {
            const showClear = card.isActive && card.key !== 'all';
            return (
              <li key={card.key} className={styles.metricItem}>
                <Link
                  ref={(el) => {
                    kpiLinkRefs.current[card.key] = el;
                  }}
                  href={card.isActive ? clearMetricHref : card.href}
                  aria-current={card.isActive ? 'page' : undefined}
                  className={card.isActive ? styles.metricActive : undefined}
                  onClick={() => {
                    cancelPendingSearch();
                    pendingFocusRef.current = { type: 'kpi', key: card.key };
                  }}
                >
                  <div
                    className={`${styles.metricTop} ${showClear ? styles.metricTopWithClear : ''}`}
                  >
                    <span className={styles.metricLabel}>{card.label}</span>
                    {card.isActive && (
                      <span className={styles.metricBadge}>Active</span>
                    )}
                    <span className={`${styles.iconBadge} ${card.iconTone}`}>
                      {card.icon}
                    </span>
                  </div>
                  <strong className={card.isAlert ? styles.metricAlertValue : undefined}>
                    {card.value === null
                      ? 'Unavailable'
                      : card.value.toLocaleString('en-IN')}
                  </strong>
                  <span className={styles.metricSub}>{card.subtext}</span>
                </Link>
                {showClear && (
                  <Link
                    href={clearMetricHref}
                    className={styles.metricClearLink}
                    aria-label={`Clear ${card.label} filter`}
                    onClick={() => {
                      cancelPendingSearch();
                      pendingFocusRef.current = { type: 'kpi', key: 'all' };
                    }}
                  >
                    <span>Clear</span>
                    <CloseIcon size={12} />
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className={styles.queue} aria-labelledby="inquiry-queue">
        <header className={styles.toolbar}>
          <div className={styles.toolbarLeft}>
            <h2 id="inquiry-queue" className={styles.srOnly}>
              Inbox queue
            </h2>
            <nav className={styles.segmentedTabs} aria-label="Inquiry channels">
              {CHANNELS.map(([value, label]) => (
                <Link
                  key={value}
                  href={inboxHref(filters, {
                    channel: value === 'all' ? null : value,
                    origin: null,
                    inquiry: null,
                    before: null,
                    after: null,
                  })}
                  aria-current={filters.channel === value ? 'page' : undefined}
                  onClick={cancelPendingSearch}
                >
                  {label}
                </Link>
              ))}
            </nav>

            <nav className={styles.scopeToggle} aria-label="Record scope">
              <Link
                href={inboxHref(filters, {
                  scope: null,
                  live: null,
                  before: null,
                  after: null,
                })}
                aria-current={filters.scope !== 'all' ? 'page' : undefined}
                onClick={cancelPendingSearch}
              >
                Live only
              </Link>
              <Link
                href={inboxHref(filters, {
                  scope: 'all',
                  live: null,
                  before: null,
                  after: null,
                })}
                aria-current={filters.scope === 'all' ? 'page' : undefined}
                onClick={cancelPendingSearch}
              >
                Include Test
              </Link>
            </nav>
          </div>

          <div className={styles.toolbarRight}>
            <form
              action={INQUIRY_PATH}
              className={styles.searchForm}
              role="search"
              aria-label="Search inquiries"
              onSubmit={(event) => {
                event.preventDefault();
                if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
                navigateWithFilters({ q: searchInput.trim() || null });
              }}
            >
              <div className={styles.searchInputWrap}>
                <svg
                  className={styles.searchIcon}
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="search"
                  name="q"
                  aria-label="Search name, company, reference, email, phone, or summary"
                  value={searchInput}
                  onChange={(event) => handleSearchChange(event.target.value)}
                  maxLength={100}
                  placeholder="Search name, company, ref, email, phone..."
                />
                {searchInput && (
                  <button
                    type="button"
                    className={styles.clearSearchBtn}
                    onClick={() => {
                      cancelPendingSearch();
                      setSearchDraft({ syncedQuery: filters.q, value: '' });
                      navigateWithFilters({ q: null }, true);
                    }}
                    aria-label="Clear search"
                  >
                    <CloseIcon size={14} />
                  </button>
                )}
              </div>
            </form>

            <div className={styles.popoverAnchor}>
              <button
                ref={filterTriggerRef}
                type="button"
                className={styles.filterTrigger}
                aria-expanded={popoverOpen}
                onClick={() => setPopoverOpen((prev) => !prev)}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                </svg>
                <span>Filters</span>
                {popoverFilterCount > 0 && (
                  <span className={styles.filterCount}>{popoverFilterCount}</span>
                )}
              </button>

              {popoverOpen && (
                <div
                  ref={popoverRef}
                  className={styles.filterPopover}
                  role="dialog"
                  aria-label="Filter inquiries"
                >
                  <form
                    className={styles.filterPopoverForm}
                    onSubmit={(event) => {
                      event.preventDefault();
                      const data = new FormData(event.currentTarget);
                      const get = (key: string) =>
                        String(data.get(key) ?? '').trim() || null;
                      setPopoverOpen(false);
                      navigateWithFilters({
                        origin: get('origin'),
                        originalChannel: get('originalChannel'),
                        state: get('state'),
                        sla: get('sla'),
                        owner: get('owner'),
                        sort: get('sort'),
                        from: get('from'),
                        to: get('to'),
                      });
                      requestAnimationFrame(() => filterTriggerRef.current?.focus());
                    }}
                  >
                    <label>
                      Source
                      <select name="origin" defaultValue={filters.origin}>
                        <option value="">Any source</option>
                        {Object.entries(ORIGIN_LABELS)
                          .filter(
                            ([origin]) =>
                              filters.channel === 'all' ||
                              (filters.channel === 'manual') ===
                                (origin === 'manual'),
                          )
                          .map(([value, label]) => (
                            <option value={value} key={value}>
                              {label}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Original channel
                      <select
                        name="originalChannel"
                        defaultValue={filters.originalChannel}
                      >
                        <option value="">Any channel</option>
                        {Object.entries(CHANNEL_LABELS).map(([value, label]) => (
                          <option value={value} key={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Status
                      <select name="state" defaultValue={filters.state}>
                        <option value="">Any status</option>
                        <option value="open">Open (New + Reviewed)</option>
                        {Object.entries(STATE_LABELS).map(([value, label]) => (
                          <option value={value} key={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      SLA health
                      <select name="sla" defaultValue={filters.sla}>
                        <option value="">Any SLA state</option>
                        <option value="attention">
                          Attention needed (Due soon / Breached)
                        </option>
                      </select>
                    </label>
                    <label>
                      Owner
                      <select name="owner" defaultValue={filters.owner}>
                        <option value="">Any owner</option>
                        <option value="unassigned">Unassigned</option>
                        {owners.map((owner) => (
                          <option key={owner.id} value={owner.id}>
                            {owner.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Order
                      <select name="sort" defaultValue={filters.sort}>
                        <option value="newest">Newest first</option>
                        <option value="oldest">Oldest first</option>
                      </select>
                    </label>
                    <label>
                      From (IST)
                      <input type="date" name="from" defaultValue={filters.from} />
                    </label>
                    <label>
                      To (IST)
                      <input type="date" name="to" defaultValue={filters.to} />
                    </label>
                    <div className={styles.popoverFooter}>
                      <Link
                        href={resetHref}
                        className={styles.secondary}
                        onClick={() => {
                          cancelPendingSearch();
                          setPopoverOpen(false);
                          requestAnimationFrame(() =>
                            filterTriggerRef.current?.focus(),
                          );
                        }}
                      >
                        Reset
                      </Link>
                      <button type="submit" className={styles.primaryHeaderBtn}>
                        Apply filters
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </div>
        </header>

        {(activeFilters || (!listUnavailable && rows.length > 0)) && (
          <div className={styles.listSummary}>
            <span className={styles.rowCounter}>
              {listUnavailable
                ? 'Results unavailable'
                : `${rows.length} ${rows.length === 1 ? 'inquiry' : 'inquiries'} shown${
                    filters.scope === 'all' ? ' (including test)' : ''
                  }`}
            </span>
            {removableChips.length > 0 && (
              <div className={styles.activeChips} aria-label="Applied filters">
                {removableChips.map((chip, index) => (
                  <Link
                    key={chip.label}
                    ref={(el) => {
                      chipLinkRefs.current[index] = el;
                    }}
                    href={chip.removeHref}
                    className={styles.filterChip}
                    onClick={() => {
                      cancelPendingSearch();
                      pendingFocusRef.current = { type: 'chip', index };
                    }}
                  >
                    <span>{chip.label}</span>
                    <CloseIcon size={11} />
                  </Link>
                ))}
                <Link
                  ref={clearAllRef}
                  href={resetHref}
                  className={styles.clearAllLink}
                  onClick={() => {
                    cancelPendingSearch();
                    pendingFocusRef.current = { type: 'clearAll' };
                  }}
                >
                  Clear all
                </Link>
              </div>
            )}
          </div>
        )}

        {listUnavailable ? (
          <div className={styles.empty} role="status">
            <h3>Could not load the inbox</h3>
            <p>Retry to fetch the current inquiry records.</p>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => router.refresh()}
            >
              Retry
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className={styles.empty}>
            <h3>
              {activeFilters ? 'No matching inquiries' : 'No inquiries in this view'}
            </h3>
            <p>
              {activeFilters
                ? 'Adjust or clear active filters to inspect other inquiries.'
                : 'New website briefs and manually logged inquiries appear here.'}
            </p>
            <div className={styles.emptyActions}>
              {activeFilters && (
                <Link
                  href={resetHref}
                  className={styles.secondary}
                  onClick={cancelPendingSearch}
                >
                  Clear filters
                </Link>
              )}
              {(filters.before || filters.after) && (
                <Link
                  href={inboxHref(filters, { before: null, after: null })}
                  className={styles.secondary}
                  onClick={cancelPendingSearch}
                >
                  Return to first page
                </Link>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Desktop high-density operational table */}
            <div className={styles.tableWrap}>
              <table className={styles.table} role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    {canManageAll && (
                      <th role="columnheader" scope="col" className={styles.checkCol}>
                        <label className={styles.checkboxHit}>
                          <input
                            type="checkbox"
                            checked={allSelected}
                            onChange={toggleAllSelection}
                            aria-label="Select all visible inquiries"
                          />
                        </label>
                      </th>
                    )}
                    <th role="columnheader" scope="col">
                      Contact & Brief
                    </th>
                    <th role="columnheader" scope="col">
                      Source
                    </th>
                    <th
                      role="columnheader"
                      scope="col"
                      aria-sort={
                        filters.sort === 'oldest' ? 'ascending' : 'descending'
                      }
                    >
                      Received & SLA
                    </th>
                    <th role="columnheader" scope="col">
                      Status & Lead
                    </th>
                    <th role="columnheader" scope="col">
                      Owner
                    </th>
                    <th role="columnheader" scope="col" className={styles.actionsCol}>
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {rows.map((row) => {
                    const sla = computeSlaStatus(row, nowMs, slaMinutes);
                    const hasDuplicate =
                      !row.lead_id &&
                      ((row.matching_lead_count ?? 0) > 0 ||
                        (row.matching_peer_inquiry_count ?? 0) > 0);
                    const isChecked = selectedIds.has(row.id);

                    return (
                      <tr
                        role="row"
                        key={row.id}
                        data-selected={isChecked ? 'true' : 'false'}
                      >
                        {canManageAll && (
                          <td role="cell" className={styles.checkCol}>
                            <label className={styles.checkboxHit}>
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleRowSelection(row.id)}
                                aria-label={`Select ${row.name}`}
                              />
                            </label>
                          </td>
                        )}
                        <th role="rowheader" scope="row" className={styles.primaryCell}>
                          <div className={styles.contactTop}>
                            <Link
                              href={createHref(row.id)}
                              id={'inquiry-open-' + row.id}
                              className={styles.rowTitleLink}
                            >
                              <strong>{row.name}</strong>
                            </Link>
                            {row.company && (
                              <span className={styles.companyTag}>{row.company}</span>
                            )}
                            {row.test_batch && (
                              <span className={styles.testBadge}>Test</span>
                            )}
                            {hasDuplicate && (
                              <span
                                className={styles.duplicateBadge}
                                title={
                                  (row.matching_lead_count ?? 0) > 0
                                    ? `${row.matching_lead_count} matching CRM lead(s)`
                                    : `${row.matching_peer_inquiry_count} matching open inquiry(s)`
                                }
                              >
                                Duplicate Match
                              </span>
                            )}
                          </div>
                          {row.summary && (
                            <p className={styles.rowPreview}>{row.summary}</p>
                          )}
                          <div className={styles.metaStrip}>
                            <span className={styles.refMono}>{row.inquiry_ref}</span>
                            {row.service_category && (
                              <span>{row.service_category}</span>
                            )}
                            {row.email && (
                              <button
                                type="button"
                                className={styles.copyChip}
                                onClick={() =>
                                  void handleCopy(
                                    `${row.id}-email`,
                                    row.email ?? '',
                                    'Email',
                                  )
                                }
                                title={`Copy ${row.email}`}
                              >
                                <CopyIcon />
                                <span>
                                  {copiedKey === `${row.id}-email`
                                    ? 'Copied'
                                    : row.email}
                                </span>
                              </button>
                            )}
                            {row.phone && (
                              <button
                                type="button"
                                className={styles.copyChip}
                                onClick={() =>
                                  void handleCopy(
                                    `${row.id}-phone`,
                                    row.phone ?? '',
                                    'Phone',
                                  )
                                }
                                title={`Copy ${row.phone}`}
                              >
                                <CopyIcon />
                                <span>
                                  {copiedKey === `${row.id}-phone`
                                    ? 'Copied'
                                    : row.phone}
                                </span>
                              </button>
                            )}
                          </div>
                        </th>
                        <td role="cell">
                          <div className={styles.sourceCell}>
                            <span>{ORIGIN_LABELS[row.origin]}</span>
                            {row.original_channel &&
                              Object.hasOwn(CHANNEL_LABELS, row.original_channel) && (
                                <small>
                                  {
                                    CHANNEL_LABELS[
                                      row.original_channel as keyof typeof CHANNEL_LABELS
                                    ]
                                  }
                                </small>
                              )}
                          </div>
                        </td>
                        <td role="cell">
                          <div className={styles.timeCell}>
                            <time
                              dateTime={row.received_at}
                              title={receivedLabel(row.received_at)}
                            >
                              {relativeAgeLabel(row.received_at, nowMs)}
                            </time>
                            <small title={receivedLabel(row.received_at)}>
                              {receivedShortLabel(row.received_at)}
                            </small>
                            <span className={styles.slaBadge} data-sla={sla.state}>
                              {sla.label}
                              {sla.detail ? ` (${sla.detail})` : ''}
                            </span>
                          </div>
                        </td>
                        <td role="cell">
                          <div className={styles.statusCell}>
                            <RowStatus state={row.state} />
                            {row.lead_id && canResolve && (
                              <Link
                                href={`/admin/leads/${row.lead_id}`}
                                className={styles.linkedLeadBadge}
                              >
                                <span>
                                  {row.linked_lead_ref
                                    ? `Lead ${row.linked_lead_ref}`
                                    : 'Lead Linked'}
                                </span>
                                <ExternalArrowIcon />
                              </Link>
                            )}
                          </div>
                        </td>
                        <td role="cell">
                          {canManageAll ? (
                            <select
                              aria-label={`Assign owner for ${row.name}`}
                              className={styles.inlineSelect}
                              value={row.assigned_to ?? ''}
                              disabled={pendingOwnerRowId === row.id}
                              onChange={(event) =>
                                void handleInlineOwnerChange(row, event.target.value)
                              }
                            >
                              <option value="">Unassigned</option>
                              {row.assigned_to &&
                                !assignmentOwners.some(
                                  (o) => o.id === row.assigned_to,
                                ) && (
                                  <option value={row.assigned_to}>
                                    {ownerLabel(row.assigned_to, owners)}
                                  </option>
                                )}
                              {assignmentOwners.map((owner) => (
                                <option key={owner.id} value={owner.id}>
                                  {owner.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className={styles.ownerText}>
                              {ownerLabel(row.assigned_to, owners)}
                            </span>
                          )}
                        </td>
                        <td role="cell" className={styles.actionsCol}>
                          <div className={styles.rowActions}>
                            {!row.lead_id &&
                              !row.test_batch &&
                              row.state !== 'closed' &&
                              canResolve &&
                              (canManageAll || row.assigned_to === currentUserId) && (
                                <button
                                  type="button"
                                  className={styles.qualifyBtn}
                                  onClick={() => setQualifyTarget(row)}
                                >
                                  Qualify
                                </button>
                              )}
                            <Link
                              href={createHref(row.id)}
                              className={styles.openBtn}
                            >
                              Open
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Purpose-built mobile card list (< 760px) */}
            <ul className={styles.mobileCards} aria-label="Inquiries mobile list">
              {rows.map((row) => {
                const sla = computeSlaStatus(row, nowMs, slaMinutes);
                const hasDuplicate =
                  !row.lead_id &&
                  ((row.matching_lead_count ?? 0) > 0 ||
                    (row.matching_peer_inquiry_count ?? 0) > 0);
                const isChecked = selectedIds.has(row.id);

                return (
                  <li
                    key={row.id}
                    className={styles.mobileCard}
                    data-selected={isChecked ? 'true' : 'false'}
                  >
                    <div className={styles.mobileCardTop}>
                      {canManageAll && (
                        <label className={styles.checkboxHit}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleRowSelection(row.id)}
                            aria-label={`Select ${row.name}`}
                          />
                        </label>
                      )}
                      <div className={styles.mobileIdentity}>
                        <Link
                          href={createHref(row.id)}
                          className={styles.rowTitleLink}
                        >
                          <strong>{row.name}</strong>
                        </Link>
                        <small>
                          <span className={styles.refMono}>{row.inquiry_ref}</span>
                          {row.company ? ` | ${row.company}` : ''}
                        </small>
                      </div>
                      <RowStatus state={row.state} />
                    </div>

                    <div className={styles.mobileBadges}>
                      <span className={styles.slaBadge} data-sla={sla.state}>
                        {sla.label}
                        {sla.detail ? ` (${sla.detail})` : ''}
                      </span>
                      {row.test_batch && (
                        <span className={styles.testBadge}>Test</span>
                      )}
                      {hasDuplicate && (
                        <span className={styles.duplicateBadge}>
                          Duplicate Match
                        </span>
                      )}
                      {row.lead_id && canResolve && (
                        <Link
                          href={`/admin/leads/${row.lead_id}`}
                          className={styles.linkedLeadBadge}
                        >
                          <span>
                            {row.linked_lead_ref
                              ? `Lead ${row.linked_lead_ref}`
                              : 'Lead Linked'}
                          </span>
                          <ExternalArrowIcon />
                        </Link>
                      )}
                    </div>

                    {row.summary && (
                      <p className={styles.mobileSummary}>{row.summary}</p>
                    )}

                    {(row.service_category || row.email || row.phone) && (
                      <div className={styles.metaStrip}>
                        {row.service_category && (
                          <span>{row.service_category}</span>
                        )}
                        {row.email && (
                          <button
                            type="button"
                            className={styles.copyChip}
                            onClick={() =>
                              void handleCopy(
                                `${row.id}-email`,
                                row.email ?? '',
                                'Email',
                              )
                            }
                            title={`Copy ${row.email}`}
                          >
                            <CopyIcon />
                            <span>
                              {copiedKey === `${row.id}-email`
                                ? 'Copied'
                                : row.email}
                            </span>
                          </button>
                        )}
                        {row.phone && (
                          <button
                            type="button"
                            className={styles.copyChip}
                            onClick={() =>
                              void handleCopy(
                                `${row.id}-phone`,
                                row.phone ?? '',
                                'Phone',
                              )
                            }
                            title={`Copy ${row.phone}`}
                          >
                            <CopyIcon />
                            <span>
                              {copiedKey === `${row.id}-phone`
                                ? 'Copied'
                                : row.phone}
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                    <div className={styles.mobileMeta}>
                      <span>
                        {ORIGIN_LABELS[row.origin]}
                        {row.original_channel &&
                        Object.hasOwn(CHANNEL_LABELS, row.original_channel)
                          ? ` · ${
                              CHANNEL_LABELS[
                                row.original_channel as keyof typeof CHANNEL_LABELS
                              ]
                            }`
                          : ''}
                      </span>
                      <time
                        dateTime={row.received_at}
                        title={receivedLabel(row.received_at)}
                      >
                        {relativeAgeLabel(row.received_at, nowMs)} (
                        {receivedShortLabel(row.received_at)})
                      </time>
                    </div>

                    <div className={styles.mobileActions}>
                      {canManageAll ? (
                        <select
                          aria-label={`Assign owner for ${row.name}`}
                          className={styles.inlineSelect}
                          value={row.assigned_to ?? ''}
                          disabled={pendingOwnerRowId === row.id}
                          onChange={(event) =>
                            void handleInlineOwnerChange(row, event.target.value)
                          }
                        >
                          <option value="">Unassigned</option>
                          {row.assigned_to &&
                            !assignmentOwners.some(
                              (o) => o.id === row.assigned_to,
                            ) && (
                              <option value={row.assigned_to}>
                                {ownerLabel(row.assigned_to, owners)}
                              </option>
                            )}
                          {assignmentOwners.map((owner) => (
                            <option key={owner.id} value={owner.id}>
                              {owner.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className={styles.ownerText}>
                          {ownerLabel(row.assigned_to, owners)}
                        </span>
                      )}
                      <div className={styles.mobileButtons}>
                        {!row.lead_id &&
                          !row.test_batch &&
                          row.state !== 'closed' &&
                          canResolve &&
                          (canManageAll || row.assigned_to === currentUserId) && (
                            <button
                              type="button"
                              className={styles.qualifyBtn}
                              onClick={() => setQualifyTarget(row)}
                            >
                              Qualify
                            </button>
                          )}
                        <Link href={createHref(row.id)} className={styles.openBtn}>
                          Open
                        </Link>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {(previous || next) && (
              <nav className={styles.paging} aria-label="Inbox pages">
                {previous && (
                  <Link
                    href={previous}
                    className={styles.secondary}
                    onClick={cancelPendingSearch}
                  >
                    Previous page
                  </Link>
                )}
                {next && (
                  <Link
                    href={next}
                    className={styles.secondary}
                    onClick={cancelPendingSearch}
                  >
                    Next page
                  </Link>
                )}
              </nav>
            )}
          </>
        )}
      </section>

      {canManageAll && selectedIds.size > 0 && (
        <div
          className={styles.bulkBar}
          role="region"
          aria-label="Bulk inquiry actions"
          aria-busy={bulkBusy}
        >
          <div className={styles.bulkCount}>
            <strong>{selectedIds.size}</strong>
            <span>selected</span>
            <button
              type="button"
              className={styles.bulkClearBtn}
              onClick={() => setSelectedIds(new Set())}
              disabled={bulkBusy}
            >
              Clear
            </button>
          </div>

          <div className={styles.bulkControls}>
            <div className={styles.bulkAssignGroup}>
              <select
                aria-label="Bulk assign owner"
                value={bulkOwnerId}
                onChange={(event) => setBulkOwnerId(event.target.value)}
                disabled={bulkBusy}
              >
                <option value="">Select owner...</option>
                {assignmentOwners.map((owner) => (
                  <option key={owner.id} value={owner.id}>
                    {owner.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={styles.bulkBtn}
                disabled={bulkBusy || !bulkOwnerId}
                onClick={() => void runBulkAction('assign')}
              >
                Assign Owner
              </button>
            </div>

            <button
              type="button"
              className={styles.bulkBtn}
              disabled={bulkBusy}
              onClick={() => void runBulkAction('mark_reviewed')}
            >
              Mark Reviewed
            </button>

            {!bulkCloseMode ? (
              <button
                type="button"
                className={styles.bulkBtn}
                disabled={bulkBusy}
                onClick={() => setBulkCloseMode(true)}
              >
                Close / Spam
              </button>
            ) : (
              <div className={styles.bulkCloseGroup}>
                <input
                  type="text"
                  value={bulkCloseReason}
                  onChange={(event) => setBulkCloseReason(event.target.value)}
                  placeholder="Close reason (e.g. Spam)"
                  maxLength={500}
                  aria-label="Close reason"
                  disabled={bulkBusy}
                />
                <button
                  type="button"
                  className={styles.bulkDangerBtn}
                  disabled={bulkBusy || !bulkCloseReason.trim()}
                  onClick={() => void runBulkAction('close')}
                >
                  Confirm Close
                </button>
                <button
                  type="button"
                  className={styles.bulkBtn}
                  disabled={bulkBusy}
                  onClick={() => {
                    setBulkCloseMode(false);
                    setBulkCloseReason('');
                  }}
                >
                  Cancel
                </button>
              </div>
            )}

            {(filters.scope === 'all' || hasSelectedTestRows) && (
              <button
                type="button"
                className={styles.bulkBtn}
                disabled={bulkBusy}
                onClick={() => void runBulkAction('archive_test')}
              >
                Archive Test
              </button>
            )}
          </div>
        </div>
      )}

      <QualifyPromoteModal
        inquiry={qualifyTarget}
        owners={assignmentOwners}
        stages={funnelStages}
        canViewFinancials={canViewFinancials}
        onClose={() => setQualifyTarget(null)}
        onPromoted={(leadId) => {
          setNotice(
            leadId
              ? 'Inquiry qualified and promoted to pipeline lead.'
              : 'Inquiry promoted.',
          );
          router.refresh();
        }}
      />
    </div>
  );
}
