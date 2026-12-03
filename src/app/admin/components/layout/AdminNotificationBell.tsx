"use client";

/**
 * @file AdminNotificationBell.tsx
 * @description Global Client Hub notification bell in the /admin header.
 *              Lazy-loads the chronological notification feed on open, polls
 *              lightweight summary counts every 60s when the tab is visible,
 *              and routes directly into the corresponding Client Hub tab.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  getAdminHubNotificationsFeedAction,
  getAdminHubNotificationsSummaryAction,
} from "@/app/actions/admin-notifications";
import type {
  AdminHubNotificationCounts,
  AdminNotificationItem,
  AdminNotificationKind,
} from "@/types/client-hub";
import type { CrmUserRole } from "@/types/crm";
import styles from "./AdminNotificationBell.module.scss";

type NotificationFilterTab = "all" | AdminNotificationKind;

export interface AdminNotificationBellProps {
  userRole: CrmUserRole;
  initialCount?: number;
}

function formatRelativeTime(isoDate: string): string {
  const parsed = new Date(isoDate).getTime();
  if (Number.isNaN(parsed)) return "";
  const diffSeconds = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (diffSeconds < 60) return "Just now";
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(isoDate).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
}

function buildNotificationTargetUrl(item: AdminNotificationItem): string {
  const workId = encodeURIComponent(item.work_id);
  if (item.kind === "client_message") {
    if (item.channel_id) {
      return `/admin/client-hub?tab=chat&workId=${workId}&channelId=${encodeURIComponent(item.channel_id)}`;
    }
    return `/admin/client-hub?tab=chat&workId=${workId}`;
  }
  if (item.kind === "escalation") {
    return `/admin/client-hub?tab=escalations&workId=${workId}`;
  }
  return `/admin/client-hub?tab=dlp&workId=${workId}`;
}

function getKindBadgeMeta(kind: AdminNotificationKind): {
  label: string;
  className: string;
} {
  if (kind === "client_message") {
    return { label: "Message", className: styles.kindMessage };
  }
  if (kind === "escalation") {
    return { label: "Escalation", className: styles.kindEscalation };
  }
  return { label: "DLP", className: styles.kindDlp };
}

export function AdminNotificationBell({
  userRole,
  initialCount = 0,
}: AdminNotificationBellProps): React.ReactElement {
  const router = useRouter();
  const isSuperAdmin = userRole === "admin";
  const canOpenClientHub = userRole === "admin" || userRole === "sales_manager";

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [activeFilter, setActiveFilter] = useState<NotificationFilterTab>("all");
  const [unreadCount, setUnreadCount] = useState<number>(initialCount);
  const [counts, setCounts] = useState<AdminHubNotificationCounts | null>(null);
  const [items, setItems] = useState<AdminNotificationItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setUnreadCount(initialCount);
  }, [initialCount]);

  const loadFeed = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const result = await getAdminHubNotificationsFeedAction();
      if (!result.success || !result.data) {
        setErrorMessage(result.error || "Unable to load notifications.");
        return;
      }
      setCounts(result.data.counts);
      setUnreadCount(result.data.counts.total);
      setItems(result.data.items);
      setHasLoadedOnce(true);
    } catch {
      setErrorMessage("Unable to load notifications.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const refreshSummaryCount = useCallback(async (): Promise<void> => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      return;
    }
    try {
      const summary = await getAdminHubNotificationsSummaryAction();
      setCounts(summary);
      setUnreadCount(summary.total);
    } catch {
      // Background count polling fails quietly to avoid disrupting active workspace tasks.
    }
  }, []);

  // Visibility-aware 60s background count refresh.
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshSummaryCount();
      }
    }, 60_000);

    const handleVisibilityChange = (): void => {
      if (document.visibilityState === "visible") {
        void refreshSummaryCount();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [refreshSummaryCount]);

  // Close on Escape key or outside click while popover is open.
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handlePointerDown = (event: PointerEvent): void => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setIsOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isOpen]);

  const handleToggle = (): void => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    if (nextOpen) {
      void loadFeed();
    }
  };

  const handleItemSelect = (item: AdminNotificationItem): void => {
    setIsOpen(false);
    router.push(buildNotificationTargetUrl(item));
  };

  const filterTabs = useMemo(() => {
    const tabs: Array<{
      id: NotificationFilterTab;
      label: string;
      count?: number;
    }> = [
      { id: "all", label: "All", count: counts?.total },
      {
        id: "client_message",
        label: "Messages",
        count: counts?.unread_client_messages,
      },
      {
        id: "escalation",
        label: "Escalations",
        count: counts?.open_escalations,
      },
    ];
    if (isSuperAdmin) {
      tabs.push({
        id: "dlp_incident",
        label: "DLP",
        count: counts?.unreviewed_dlp,
      });
    }
    return tabs;
  }, [counts, isSuperAdmin]);

  const filteredItems = useMemo(() => {
    const visibleItems = isSuperAdmin
      ? items
      : items.filter((item) => item.kind !== "dlp_incident");
    if (activeFilter === "all") return visibleItems;
    return visibleItems.filter((item) => item.kind === activeFilter);
  }, [activeFilter, isSuperAdmin, items]);

  const formattedUnread =
    unreadCount > 99 ? "99+" : unreadCount.toLocaleString("en-IN");

  return (
    <div ref={containerRef} className={styles.bellRoot}>
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.bellTrigger} ${isOpen ? styles.bellTriggerActive : ""}`}
        onClick={handleToggle}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-label={
          unreadCount > 0
            ? `Client Hub notifications (${unreadCount} unread)`
            : "Client Hub notifications"
        }
      >
        <svg
          aria-hidden="true"
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span className={styles.countPill} aria-hidden="true">
            {formattedUnread}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          className={styles.popover}
          role="dialog"
          aria-label="Client Hub notifications"
        >
          <div className={styles.popoverHeader}>
            <div className={styles.popoverTitleGroup}>
              <h2 className={styles.popoverTitle}>Client Hub Activity</h2>
              {unreadCount > 0 && (
                <span className={styles.popoverCountMeta}>
                  {unreadCount.toLocaleString("en-IN")} active
                </span>
              )}
            </div>
            <button
              type="button"
              className={styles.refreshButton}
              onClick={() => void loadFeed()}
              disabled={isLoading}
              aria-label="Refresh notifications"
              title="Refresh notifications"
            >
              <svg
                aria-hidden="true"
                className={isLoading ? styles.spinning : undefined}
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <polyline points="21 3 21 9 15 9" />
              </svg>
            </button>
          </div>

          <div className={styles.filterBar} role="tablist" aria-label="Filter notifications">
            {filterTabs.map((tab) => {
              const selected = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`${styles.filterTab} ${selected ? styles.filterTabActive : ""}`}
                  onClick={() => setActiveFilter(tab.id)}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === "number" && tab.count > 0 && (
                    <span className={styles.filterCount}>
                      {tab.count.toLocaleString("en-IN")}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className={styles.feedBody}>
            {isLoading && !hasLoadedOnce ? (
              <div className={styles.stateBox}>Loading Client Hub activity...</div>
            ) : errorMessage ? (
              <div className={`${styles.stateBox} ${styles.stateError}`}>
                <span>{errorMessage}</span>
                <button
                  type="button"
                  className={styles.retryButton}
                  onClick={() => void loadFeed()}
                >
                  Retry
                </button>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className={styles.stateBox}>
                No active items in this view.
              </div>
            ) : (
              <ul className={styles.feedList}>
                {filteredItems.map((item) => {
                  const badgeMeta = getKindBadgeMeta(item.kind);
                  return (
                    <li key={`${item.kind}-${item.id}`} className={styles.feedRow}>
                      <button
                        type="button"
                        className={styles.feedItemButton}
                        onClick={() => handleItemSelect(item)}
                      >
                        <div className={styles.itemMetaRow}>
                          <span className={styles.itemBadges}>
                            <span
                              className={`${styles.kindTag} ${badgeMeta.className}`}
                            >
                              {badgeMeta.label}
                            </span>
                            <span className={styles.projectCode}>
                              {item.project_code}
                            </span>
                          </span>
                          <span className={styles.timestamp}>
                            {formatRelativeTime(item.created_at)}
                          </span>
                        </div>
                        <span className={styles.itemTitle}>{item.title}</span>
                        {item.preview && (
                          <span className={styles.itemPreview}>
                            {item.preview}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {canOpenClientHub && (
            <div className={styles.popoverFooter}>
              <Link
                href="/admin/client-hub"
                className={styles.footerLink}
                onClick={() => setIsOpen(false)}
              >
                Open Client Hub
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
