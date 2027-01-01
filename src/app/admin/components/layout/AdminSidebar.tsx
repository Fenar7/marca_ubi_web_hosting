"use client";

/**
 * @file AdminSidebar.tsx
 * @description Master navigation rail for Marca Ubi Editorial Operations Desk (/admin).
 * @architecture
 *  - Brand lockup: shrunken Monogram/full 'M.' lockup in Circular XX inheriting ink
 *    via `currentColor`, signature brand-red dot, ghost collapse trigger (⌘B).
 *  - In-sidebar search capsule focuses the topbar launcher combobox (`focus-workspace-launcher`),
 *    keeping ⌘K and the permission-scoped results surface in the header.
 *  - Collapsible navigation groups with micro-chevrons ('Work', 'Workspace') — canonical
 *    10-tab NAVIGATION_GROUPS taxonomy, every `isTabAuthorized` key untouched.
 *  - Active state: ink text on a white-glass pill with a 2px red left marker; inactive
 *    rows stay bare glass so only selection lights up a pill.
 *  - Follow-up badge: neutral ink capsule or crimson for urgent counts; bottom identity
 *    via UserProfileDropdown with avatar squircle and presence dot.
 *  - Breakpoint: hidden at <= 1024px in favor of AdminMobileDrawer; prefers-reduced-motion honored.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MarcaUbiLogo } from "@/app/components/ui/MarcaUbiLogo/MarcaUbiLogo";
import {
  UserProfileDropdown,
  type CurrentUserSession,
} from "./UserProfileDropdown";
import { NAVIGATION_GROUPS, isTabAuthorized, WORKSPACE_LAUNCHER_FOCUS_EVENT } from "./navigationConfig";
import styles from "./AdminSidebar.module.scss";

export interface AdminSidebarProps {
  currentUser: CurrentUserSession;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  dueTasksCount?: number;
  hubNotificationsCount?: number;
}

export function AdminSidebar({
  currentUser,
  isCollapsed,
  onToggleCollapse,
  dueTasksCount,
  hubNotificationsCount,
}: AdminSidebarProps): React.ReactElement {
  const pathname = usePathname() || "/admin";
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const toggleGroup = (groupTitle: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupTitle]: !prev[groupTitle],
    }));
  };

  // The rail capsule hands off to the topbar combobox so search stays on one
  // permission-scoped surface; the quick-action modal remains account-menu only.
  const handleLaunchSearch = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(WORKSPACE_LAUNCHER_FOCUS_EVENT));
    }
  };

  return (
    <aside
      className={`${styles.sidebar} ${isCollapsed ? styles.collapsed : ""}`}
      aria-label="Commercial Desk navigation"
    >
      {/* 1. Brand Lockup & Integrated Collapse Trigger (⌘B) */}
      <div className={styles.brandRow}>
        <Link
          href="/admin"
          className={styles.brandLockup}
          aria-label="Marca Ubi Commercial Desk"
        >
          {isCollapsed ? (
            <MarcaUbiLogo variant="monogram" width={24} height={20} />
          ) : (
            <MarcaUbiLogo variant="full" width={112} height={24} />
          )}
        </Link>

        <button
          type="button"
          className={styles.collapseButton}
          onClick={onToggleCollapse}
          aria-label={isCollapsed ? "Expand navigation (⌘B)" : "Collapse navigation (⌘B)"}
          title={isCollapsed ? "Expand navigation (⌘B)" : "Collapse navigation (⌘B)"}
        >
          <svg
            className={styles.collapseIcon}
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {isCollapsed ? (
              <polyline points="9 18 15 12 9 6" />
            ) : (
              <polyline points="15 18 9 12 15 6" />
            )}
          </svg>
          <span className={styles.shortcutTag}>⌘B</span>
        </button>
      </div>

      {/* 2. In-Sidebar Search Capsule → topbar launcher (⌘K) */}
      <div className={styles.searchSection}>
        {isCollapsed ? (
          <button
            type="button"
            className={styles.searchLauncherCollapsed}
            onClick={handleLaunchSearch}
            aria-label="Search workspace or navigate (⌘K)"
            title="Search workspace or navigate (⌘K)"
          >
            <svg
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
          </button>
        ) : (
          <button
            type="button"
            className={styles.searchLauncher}
            onClick={handleLaunchSearch}
            aria-label="Search workspace or navigate (⌘K)"
            title="Search workspace or navigate (⌘K)"
          >
            <svg
              className={styles.searchIcon}
              width="14"
              height="14"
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
            <span className={styles.searchText}>Search or navigate...</span>
            <kbd className={styles.searchKbd}>⌘K</kbd>
          </button>
        )}
      </div>

      {/* 3. Collapsible Navigation Groups (Work, Workspace) */}
      <nav className={styles.navigation} aria-label="Commercial Desk navigation sections">
        {NAVIGATION_GROUPS.map((group) => {
          const items = group.items.filter((item) =>
            isTabAuthorized(item.key, currentUser),
          );
          if (!items.length) return null;

          const isGroupCollapsed = Boolean(collapsedGroups[group.groupTitle]);

          return (
            <section
              key={group.groupTitle}
              className={styles.group}
              aria-label={group.groupTitle}
            >
              {!isCollapsed && (
                <button
                  type="button"
                  className={styles.groupHeaderBtn}
                  onClick={() => toggleGroup(group.groupTitle)}
                  aria-expanded={!isGroupCollapsed}
                  aria-label={`Toggle ${group.groupTitle} section`}
                >
                  <span className={styles.groupHeading}>{group.groupTitle}</span>
                  <svg
                    className={`${styles.groupChevron} ${isGroupCollapsed ? styles.groupChevronCollapsed : ""}`}
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>
              )}

              {(!isGroupCollapsed || isCollapsed) && (
                <ul className={styles.itemList}>
                  {items.map((item) => {
                    const active =
                      item.href === "/admin"
                        ? pathname === item.href
                        : pathname === item.href ||
                          pathname.startsWith(`${item.href}/`);
                    const badge = item.getBadge?.({
                      dueTasksCount,
                      hubNotificationsCount,
                    });
                    const isUrgent = badge?.variant === "urgent";

                    return (
                      <li key={item.key}>
                        <Link
                          href={item.href}
                          className={`${styles.item} ${active ? styles.active : ""}`}
                          aria-current={active ? "page" : undefined}
                          title={isCollapsed ? item.label : undefined}
                        >
                          <span className={styles.itemIcon}>
                            {item.icon({ active })}
                          </span>
                          <span className={styles.itemLabel}>{item.label}</span>
                          {badge && (
                            <span
                              className={`${styles.counterBadge} ${isUrgent ? styles.urgencyPill : ""}`}
                              aria-label={
                                item.key === "client_hub"
                                  ? `${badge.text} Client Hub notifications`
                                  : `${badge.text} follow-ups due`
                              }
                            >
                              {badge.text}
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </nav>

      {/* 4. Single User Profile Card */}
      <div className={styles.accountCardWrapper}>
        <UserProfileDropdown
          currentUser={currentUser}
          compact={isCollapsed}
          placement="above"
        />
      </div>
    </aside>
  );
}
