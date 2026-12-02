"use client";
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CurrentUserSession } from "./UserProfileDropdown";
import { getNavigationSearchResults, isTabAuthorized } from "./navigationConfig";
import { isCrmWriteRole } from "@/app/lib/team-permissions-config";
import styles from "./WorkspaceLauncher.module.scss";

type QuickAction =
  | {
      id: string;
      label: string;
      description: string;
      shortcut?: string;
      keywords: readonly string[];
      kind: "event";
      eventName: "open-new-lead-modal" | "open-add-member-modal";
    }
  | {
      id: string;
      label: string;
      description: string;
      keywords: readonly string[];
      kind: "route";
      href: string;
    };

const subscribeNoop = () => () => {};
const getServerIsMac = () => true;
const getClientIsMac = () =>
  typeof navigator !== "undefined" &&
  /(Mac|iPhone|iPod|iPad)/i.test(navigator.userAgent || navigator.platform);

/** Native modal semantics provide focus containment and inert background; results retain route tab policy. */
export function WorkspaceLauncher({
  currentUser,
}: {
  currentUser: CurrentUserSession;
}): React.ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const skipFocusRestore = useRef(false);
  const [query, setQuery] = useState("");
  const router = useRouter();
  const isMac = useSyncExternalStore(subscribeNoop, getClientIsMac, getServerIsMac);
  const results = getNavigationSearchResults(query, currentUser);

  const authorizedQuickActions: QuickAction[] = [];
  if (isCrmWriteRole(currentUser.role) && isTabAuthorized("leads", currentUser)) {
    authorizedQuickActions.push({
      id: "create-new-lead",
      label: "Create New Lead",
      description: "Quick modal",
      shortcut: isMac ? "⌘L" : "Ctrl+L",
      keywords: ["new", "add", "create", "lead", "client", "prospect"],
      kind: "event",
      eventName: "open-new-lead-modal",
    });
  }
  if (
    (currentUser.role === "admin" || currentUser.role === "sales_manager") &&
    isTabAuthorized("ingestion", currentUser)
  ) {
    authorizedQuickActions.push({
      id: "add-inquiry",
      label: "Add Inquiry",
      description: "Inquiries",
      keywords: ["new", "add", "create", "inquiry", "brief", "ingestion"],
      kind: "route",
      href: "/admin/ingestion?action=add",
    });
  }
  if (
    (currentUser.role === "admin" || currentUser.role === "sales_manager") &&
    isTabAuthorized("works", currentUser)
  ) {
    authorizedQuickActions.push({
      id: "create-client-project",
      label: "Create Client Project",
      description: "Client works",
      keywords: ["new", "add", "create", "project", "client", "work", "works"],
      kind: "route",
      href: "/admin/works?action=new",
    });
  }
  if (currentUser.role === "admin" && isTabAuthorized("users", currentUser)) {
    authorizedQuickActions.push({
      id: "add-team-member",
      label: "Add Team Member",
      description: "Quick modal",
      shortcut: isMac ? "⌘M" : "Ctrl+M",
      keywords: ["new", "add", "create", "member", "team", "user", "staff"],
      kind: "event",
      eventName: "open-add-member-modal",
    });
  }

  const cleanQuery = query.trim().toLowerCase();
  const queryTokens = cleanQuery ? cleanQuery.split(/\s+/).filter(Boolean) : [];
  const quickActions = authorizedQuickActions.filter((action) => {
    if (queryTokens.length === 0) return true;
    const labelLower = action.label.toLowerCase();
    return queryTokens.every(
      (token) =>
        labelLower.includes(token) ||
        action.keywords.some((keyword) => keyword.includes(token)),
    );
  });

  useEffect(() => {
    const open = () => {
      if (dialog.current?.open) return;
      skipFocusRestore.current = false;
      previousFocus.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setQuery("");
      dialog.current?.showModal();
      input.current?.focus();
    };
    const shortcut = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        open();
      }
    };
    window.addEventListener("open-command-palette", open);
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("open-command-palette", open);
      window.removeEventListener("keydown", shortcut);
    };
  }, []);

  function close(): void {
    dialog.current?.close();
  }

  function triggerQuickAction(action: Extract<QuickAction, { kind: "event" }>): void {
    // Suppress native close focus restoration so the newly opened modal keeps focus.
    skipFocusRestore.current = true;
    close();
    window.dispatchEvent(new CustomEvent(action.eventName));
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="workspace-launcher-title"
      onClose={() => {
        if (!skipFocusRestore.current && previousFocus.current?.isConnected) {
          previousFocus.current.focus();
        }
        skipFocusRestore.current = false;
      }}
      onClick={(event) => {
        if (event.target === dialog.current) close();
      }}
    >
      <div className={styles.surface}>
        <div className={styles.heading}>
          <h2 id="workspace-launcher-title">Search or navigate</h2>
          <button type="button" onClick={close} aria-label="Close search">
            Esc
          </button>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (results[0]) {
              skipFocusRestore.current = true;
              close();
              router.push(results[0].href);
            } else if (quickActions[0]) {
              if (quickActions[0].kind === "event") {
                triggerQuickAction(quickActions[0]);
              } else {
                skipFocusRestore.current = true;
                close();
                router.push(quickActions[0].href);
              }
            }
          }}
        >
          <label className={styles.label} htmlFor="workspace-launcher-query">
            Find a page, run a quick action, or search leads and deals
          </label>
          <input
            ref={input}
            id="workspace-launcher-query"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            maxLength={200}
            autoComplete="off"
            placeholder="Type a page, action, or client name…"
          />
        </form>
        {quickActions.length > 0 && (
          <section
            className={styles.quickActions}
            aria-labelledby="workspace-launcher-quick-actions"
          >
            <p
              id="workspace-launcher-quick-actions"
              className={styles.sectionLabel}
            >
              Quick Actions
            </p>
            <ul>
              {quickActions.map((action) => (
                <li key={action.id}>
                  {action.kind === "event" ? (
                    <button
                      type="button"
                      className={styles.quickActionButton}
                      onClick={() => triggerQuickAction(action)}
                    >
                      <span className={styles.actionTitle}>{action.label}</span>
                      <span className={styles.actionMeta}>
                        {action.shortcut && (
                          <kbd className={styles.shortcutBadge}>
                            {action.shortcut}
                          </kbd>
                        )}
                        <small>{action.description}</small>
                      </span>
                    </button>
                  ) : (
                    <Link
                      href={action.href}
                      className={styles.quickActionLink}
                      onClick={() => {
                        skipFocusRestore.current = true;
                        close();
                      }}
                    >
                      <span className={styles.actionTitle}>{action.label}</span>
                      <span className={styles.actionMeta}>
                        <small>{action.description}</small>
                      </span>
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className={styles.results}>
          <p className={styles.count} role="status">
            {results.length
              ? `${results.length} available destinations`
              : "No permitted destinations match this search."}
          </p>
          <ul>
            {results.map((result) => (
              <li key={result.href}>
                <Link
                  href={result.href}
                  onClick={() => {
                    skipFocusRestore.current = true;
                    close();
                  }}
                >
                  <span>{result.label}</span>
                  <small>
                    {result.kind === "search" ? "Search records" : "Open page"}
                  </small>
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <p className={styles.help}>
          Record searches open the selected workspace with your query applied.
        </p>
      </div>
    </dialog>
  );
}
