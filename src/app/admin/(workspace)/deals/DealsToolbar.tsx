"use client";

import React, { useRef, useState } from "react";
import { SERVICE_CATEGORIES } from "@/app/lib/lead-schemas";
import type { FunnelStatusItem } from "./DealsWorkspaceClient";
import { DealIcon } from "./DealIcon";
import styles from "./DealsWorkspaceClient.module.scss";

interface Option {
  id: string;
  name: string;
}

const BUCKET_OPTIONS = [
  { key: "all", name: "All stages" },
  { key: "open", name: "Open" },
  { key: "potential", name: "Potential" },
  { key: "converted", name: "Converted" },
  { key: "lost", name: "Lost" },
] as const;

interface ActiveFilterChip {
  key: string;
  label: string;
  valueLabel: string;
  ariaLabel: string;
  onClear: () => void;
}

interface DealsToolbarProps {
  view: "kanban" | "table";
  search: string;
  params: string;
  stages: FunnelStatusItem[];
  owners: Option[];
  sources: Option[];
  pending: boolean;
  onSearch: (value: string) => void;
  onChange: (changes: Record<string, string | null>) => void;
}

/**
 * Filters use one explicit submission; keyboard exploration never changes the server query by itself.
 * Active bucket tabs and search terms surface alongside modal filters in the removable chips strip
 * so "Clear filters" remains accessible whenever any scope narrows the deals workspace.
 */
export function DealsToolbar({
  view,
  search,
  params,
  stages,
  owners,
  sources,
  pending,
  onSearch,
  onChange,
}: DealsToolbarProps): React.ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [filterVersion, setFilterVersion] = useState(0);
  const current = new URLSearchParams(params);
  const options = [
    {
      key: "stage",
      label: "Stage",
      values: stages.map((stage) => ({ id: stage.id, name: stage.name })),
    },
    { key: "assigned_to", label: "Owner", values: owners },
    { key: "source", label: "Source", values: sources },
    {
      key: "priority",
      label: "Priority",
      values: ["High", "Medium", "Low"].map((name) => ({
        id: name.toLowerCase(),
        name,
      })),
    },
    {
      key: "service_category",
      label: "Practice",
      values: SERVICE_CATEGORIES.map((name) => ({ id: name, name })),
    },
  ];
  const modalSelected = options.filter((option) => current.has(option.key));
  const activeBucket = current.get("bucket") || "all";
  const activeSearch =
    search.trim() ||
    current.get("search")?.trim() ||
    current.get("q")?.trim() ||
    "";
  const activeChips: ActiveFilterChip[] = [
    ...(activeBucket !== "all"
      ? [
          {
            key: "bucket",
            label: "Bucket",
            valueLabel:
              BUCKET_OPTIONS.find((bucket) => bucket.key === activeBucket)
                ?.name || activeBucket,
            ariaLabel: "Remove Bucket filter",
            onClear: () => onChange({ bucket: null }),
          },
        ]
      : []),
    ...(activeSearch
      ? [
          {
            key: "search",
            label: "Search",
            valueLabel: activeSearch,
            ariaLabel: "Remove Search filter",
            onClear: () => onChange({ search: null }),
          },
        ]
      : []),
    ...modalSelected.map((option) => ({
      key: option.key,
      label: option.label,
      valueLabel:
        option.values.find(
          (value) =>
            value.id.toLowerCase() === current.get(option.key)?.toLowerCase(),
        )?.name || "Selected value",
      ariaLabel: `Remove ${option.label} filter`,
      onClear: () => onChange({ [option.key]: null }),
    })),
  ];
  function apply(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onChange(
      Object.fromEntries(
        options.map((option) => [
          option.key,
          String(data.get(option.key) || ""),
        ]),
      ),
    );
    dialog.current?.close();
  }
  return (
    <div className={styles.toolbar}>
      <div className={styles.toolbarMain}>
        <div className={styles.viewTabs} role="group" aria-label="Deals view">
          <button
            type="button"
            aria-pressed={view === "kanban"}
            onClick={() => onChange({ view: null })}
          >
            <DealIcon name="stage" /> Board
          </button>
          <button
            type="button"
            aria-pressed={view === "table"}
            onClick={() => onChange({ view: "table" })}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>{" "}
            Table
          </button>
        </div>
        <div className={styles.searchTools}>
          <label className={styles.searchWrapper}>
            <svg
              viewBox="0 0 24 24"
              width="17"
              height="17"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden="true"
            >
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m16 16 5 5" />
            </svg>
            <span className={styles.srOnly}>Search deals</span>
            <input
              type="search"
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              maxLength={200}
              placeholder="Search deals, clients or reference…"
            />
          </label>
          <button
            ref={trigger}
            type="button"
            className={styles.filterButton}
            onClick={() => {
              setFilterVersion((value) => value + 1);
              dialog.current?.showModal();
            }}
            aria-haspopup="dialog"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden="true"
            >
              <path d="M4 7h16M7 12h10M10 17h4" />
            </svg>{" "}
            Filters{modalSelected.length > 0 && <span>{modalSelected.length}</span>}
          </button>
        </div>
      </div>
      <div
        className={styles.bucketRow}
        role="group"
        aria-label="Pipeline buckets"
      >
        {BUCKET_OPTIONS.map((bucket) => (
          <button
            key={bucket.key}
            type="button"
            aria-pressed={activeBucket === bucket.key}
            onClick={() =>
              onChange({
                bucket:
                  activeBucket === bucket.key && bucket.key !== "all"
                    ? null
                    : bucket.key,
              })
            }
          >
            {bucket.name}
          </button>
        ))}
        <span className={styles.queryState} role="status">
          {pending
            ? "Updating results…"
            : "Counts and sorting apply to this result page"}
        </span>
      </div>
      {activeChips.length > 0 && (
        <div className={styles.chips}>
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.onClear}
              aria-label={chip.ariaLabel}
            >
              {chip.label}: {chip.valueLabel} <span aria-hidden="true">×</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() =>
              onChange({
                bucket: null,
                search: null,
                stage: null,
                assigned_to: null,
                source: null,
                priority: null,
                service_category: null,
              })
            }
          >
            Clear filters
          </button>
        </div>
      )}
      <dialog
        ref={dialog}
        className={styles.filterDialog}
        aria-labelledby="deals-filters-title"
        onClose={() => trigger.current?.focus()}
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current.close();
        }}
      >
        <form ref={form} key={filterVersion} onSubmit={apply}>
          <header>
            <div>
              <h2 id="deals-filters-title">Filter deals</h2>
              <p>Refine the records in both views.</p>
            </div>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label="Close filters"
            >
              ×
            </button>
          </header>
          {options.map((option) => (
            <label key={option.key}>
              {option.label}
              <select
                name={option.key}
                defaultValue={current.get(option.key) || ""}
              >
                <option value="">All {option.label.toLowerCase()}s</option>
                {option.values.map((value) => (
                  <option key={value.id} value={value.id}>
                    {value.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <footer>
            <button
              type="button"
              onClick={() => {
                form.current?.reset();
                onChange({
                  stage: null,
                  assigned_to: null,
                  source: null,
                  priority: null,
                  service_category: null,
                });
                dialog.current?.close();
              }}
            >
              Reset
            </button>
            <button type="submit" className={styles.primary}>
              Apply filters
            </button>
          </footer>
        </form>
      </dialog>
    </div>
  );
}
