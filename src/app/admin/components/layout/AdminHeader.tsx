"use client";
import React, {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { AdminBreadcrumbs } from "./AdminBreadcrumbs";
import { AdminNotificationBell } from "./AdminNotificationBell";
import {
  getNavigationSearchResults,
  WORKSPACE_LAUNCHER_FOCUS_EVENT,
  type NavigationSearchResult,
} from "./navigationConfig";
import type { CurrentUserSession } from "./UserProfileDropdown";
import styles from "./AdminHeader.module.scss";

interface AdminHeaderProps {
  isMobileNavOpen: boolean;
  onOpenMobileNav: () => void;
  /** Full session (role + granular overrides) — the launcher scopes itself to it. */
  currentUser: CurrentUserSession;
  initialHubNotificationsCount?: number;
  className?: string;
}

/**
 * Keeps route context and global navigation controls available above every workspace page.
 * The embedded launcher is a real combobox wired to the permission-scoped navigation search
 * source: results are computed through `getNavigationSearchResults`, which filters every
 * destination and record-search route through `isTabAuthorized` (the same policy the routes
 * themselves enforce), so the UI can never surface a tab the session cannot open — including
 * the Client Hub, which surfaces only for roles its route guard grants.
 */
export function AdminHeader({
  isMobileNavOpen,
  onOpenMobileNav,
  currentUser,
  initialHubNotificationsCount,
  className,
}: AdminHeaderProps): React.ReactElement {
  const router = useRouter();
  const canViewHubNotifications =
    currentUser.role === "admin" || currentUser.role === "sales_manager";
  const [query, setQuery] = useState<string>("");
  const [isListboxOpen, setIsListboxOpen] = useState<boolean>(false);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const launcherRootRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const results = useMemo(
    () => getNavigationSearchResults(query, currentUser),
    [query, currentUser],
  );

  const openListbox = (): void => {
    setIsListboxOpen(true);
    setActiveIndex(0);
  };

  const focusLauncher = (): void => {
    inputRef.current?.focus();
    inputRef.current?.select();
    openListbox();
  };

  // ⌘K / Ctrl+K always lands in the launcher, even from inside other chrome.
  // Sidebar capsules request the same behavior through the focus event.
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent): void => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        focusLauncher();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    window.addEventListener(WORKSPACE_LAUNCHER_FOCUS_EVENT, focusLauncher);
    return () => {
      window.removeEventListener("keydown", handleShortcut);
      window.removeEventListener(WORKSPACE_LAUNCHER_FOCUS_EVENT, focusLauncher);
    };
  }, []);

  // Outside pointer interaction closes the listbox without blurring the input,
  // so a click into the result list never races the document blur handler.
  useEffect(() => {
    if (!isListboxOpen) return;
    const handlePointerDown = (event: PointerEvent): void => {
      if (!launcherRootRef.current?.contains(event.target as Node)) {
        setIsListboxOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isListboxOpen]);

  const commitResult = (result: NavigationSearchResult): void => {
    setIsListboxOpen(false);
    setQuery("");
    // The shell remounts on route change (keyed by pathname); blur first so the
    // stale listbox never survives into the next page's first paint.
    inputRef.current?.blur();
    router.push(result.href);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Escape") {
      if (isListboxOpen) {
        event.preventDefault();
        setIsListboxOpen(false);
      }
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!results.length) return;
      if (!isListboxOpen) openListbox();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex(
        (current) => (current + delta + results.length) % results.length,
      );
      return;
    }
    if (event.key === "Enter") {
      const selected = results[activeIndex] ?? results[0];
      if (selected) {
        event.preventDefault();
        commitResult(selected);
      }
      return;
    }
    if (event.key === "Tab") setIsListboxOpen(false);
  };

  const optionId = (index: number): string => `${listboxId}-option-${index}`;

  return (
    <header
      className={`${styles.executiveToolbar} ${className || ""}`}
      role="banner"
    >
      <div className={styles.toolbarLeft}>
        <button
          type="button"
          className={styles.mobileMenuTrigger}
          onClick={onOpenMobileNav}
          aria-expanded={isMobileNavOpen}
          aria-label="Open navigation"
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        <div className={styles.contextCluster}>
          <AdminBreadcrumbs />
        </div>
      </div>

      <div className={styles.toolbarRight}>
        <div ref={launcherRootRef} className={styles.launcherRoot}>
          <svg
            className={styles.launcherIcon}
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <circle cx="10.5" cy="10.5" r="7" />
            <path d="m16 16 5 5" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            id="workspace-launcher-input"
            className={styles.launcherInput}
            placeholder="Search workspace…"
            aria-label="Search workspace"
            aria-autocomplete="list"
            aria-expanded={isListboxOpen}
            aria-controls={listboxId}
            aria-activedescendant={
              isListboxOpen && results[activeIndex]
                ? optionId(activeIndex)
                : undefined
            }
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              openListbox();
            }}
            onFocus={openListbox}
            onKeyDown={handleKeyDown}
          />
          <kbd className={styles.launcherKbd} aria-hidden="true">
            ⌘K
          </kbd>
          {isListboxOpen && results.length > 0 ? (
            <ul
              role="listbox"
              id={listboxId}
              className={styles.launcherListbox}
              aria-label="Workspace search results"
            >
              {results.map((result, index) => (
                <li
                  key={`${result.kind}-${result.href}`}
                  role="option"
                  id={optionId(index)}
                  aria-selected={index === activeIndex}
                  className={`${styles.launcherOption} ${
                    index === activeIndex ? styles.launcherOptionActive : ""
                  }`}
                  tabIndex={-1}
                  // Preventing mousedown keeps caret focus in the combobox while
                  // the pointer selects an entry; click commits the navigation.
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => setActiveIndex(index)}
                  onClick={() => commitResult(result)}
                >
                  <span className={styles.launcherOptionKind}>
                    {result.kind === "destination" ? "Tab" : "Search"}
                  </span>
                  <span className={styles.launcherOptionLabel}>
                    {result.label}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {isListboxOpen && query.trim() && results.length === 0 ? (
            <div className={styles.launcherEmpty} role="status">
              No matches in your permitted tabs
            </div>
          ) : null}
        </div>
        {canViewHubNotifications ? (
          <AdminNotificationBell
            userRole={currentUser.role}
            initialCount={initialHubNotificationsCount}
          />
        ) : null}
      </div>
    </header>
  );
}
