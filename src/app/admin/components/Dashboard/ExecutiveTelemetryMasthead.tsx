"use client";

/**
 * @file ExecutiveTelemetryMasthead.tsx
 * @description Overview masthead for the Marca Ubi CRM (/admin), built on the
 *              Editorial Operations Desk primitives. One PageHeader (greeting,
 *              scope lede, timeframe scope dropdown, export trigger) followed
 *              by a single NumbersStrip ledger row. The former black hero card
 *              and boxed scorecards are retired: pipeline telemetry renders as
 *              hairline-separated ledger cells with semantic deltas, so red
 *              stays reserved for genuine declines and the metrics read as one
 *              quiet row instead of four competing cards.
 * @module admin/components/Dashboard/ExecutiveTelemetryMasthead
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useRef, useEffect, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { formatCrmCurrency } from "@/app/admin/lib/currency";
import {
  TIMEFRAME_SLUG_LABELS,
  type TimeframeSlug,
} from "@/app/admin/lib/timeframeUtils";
import { resolveTrendSemanticType } from "@/app/admin/lib/trendResolution";
import { PageHeader } from "@/app/admin/components/primitives/PageHeader";
import {
  NumbersStrip,
  type NumbersStripItem,
} from "@/app/admin/components/primitives/NumbersStrip";
import styles from "./ExecutiveTelemetryMasthead.module.scss";

export interface ExecutiveTelemetryMastheadProps {
  userName: string;
  timeframe: TimeframeSlug;
  periodLabel: string;
  cadenceLabel: string;
  pipelineValue: number | null;
  pipelineCount: number | null;
  pipelineReady?: boolean;
  weightedPotential: number | null;
  convertedValue: number | null;
  convertedCount: number | null;
  revenueDelta: number | null;
  priorConvertedValue: number | null;
  averageCycleDays: number | null;
  financials: boolean;
  canExport: boolean;
  canAnalytics?: boolean;
  recordRoute?: string | null;
  cohort?: { eligible: number; won: number } | null;
  onExportSummary?: () => void;
}

/**
 * Overview masthead.
 *
 * Architectural rationale: the strip is presentational, so every value here is
 * pre-formatted and derived only from props the fail-closed server assembly
 * already vetted. Financial masking is enforced again at the render boundary:
 * a restricted caller never sees a number, a delta, or an implied comparison —
 * only "Confidential" and dashes. Deltas are semantic (improvement/decline/
 * flat) via the shared trend resolver, because "revenue down" and "cycle time
 * down" must not share a colour; the strip renders the decline tone through
 * --admin-viz-negative and everything else stays ink.
 *
 * Edge cases: no prior-period baseline renders no delta rather than an
 * invented "0.0%"; an unavailable pipeline (pipelineReady=false) renders an
 * em dash, never a stale or zero value; counts fall back to "—" when the
 * server could not count them.
 */
export function ExecutiveTelemetryMasthead({
  userName,
  timeframe,
  periodLabel,
  pipelineValue,
  pipelineCount,
  pipelineReady = true,
  weightedPotential,
  convertedValue,
  convertedCount,
  revenueDelta,
  priorConvertedValue,
  averageCycleDays,
  financials,
  canExport,
  onExportSummary,
}: ExecutiveTelemetryMastheadProps): React.ReactElement {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const [isTimeframeOpen, setIsTimeframeOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setIsTimeframeOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsTimeframeOpen(false);
        triggerRef.current?.focus();
      }
    }
    if (isTimeframeOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleEscape);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isTimeframeOpen]);

  const handleTimeframeChange = (newSlug: string) => {
    setIsTimeframeOpen(false);
    const params = new URLSearchParams(searchParams ? searchParams.toString() : "");
    params.set("timeframe", newSlug);
    startTransition(() => {
      router.push(`/admin?${params.toString()}`, { scroll: false });
    });
  };

  // Signed delta text; the "(flat)" suffix is spoken detail, not ledger copy.
  const revenueDeltaStr =
    revenueDelta !== null
      ? revenueDelta === 0
        ? "0.0%"
        : `${revenueDelta > 0 ? "+" : ""}${revenueDelta}%`
      : "No baseline";

  const trendSemantic = resolveTrendSemanticType(revenueDeltaStr);

  const confidential = !financials;
  const stripItems: NumbersStripItem[] = [
    {
      label: "Visible pipeline",
      value: confidential
        ? "Confidential"
        : !pipelineReady || pipelineValue === null
          ? "—"
          : formatCrmCurrency(pipelineValue),
      caption: `${pipelineCount ?? "—"} open deals`,
    },
    {
      label: "Closed revenue",
      value: confidential
        ? "Confidential"
        : convertedValue === null
          ? "—"
          : formatCrmCurrency(convertedValue),
      delta:
        !confidential && revenueDelta !== null
          ? {
              trend:
                trendSemantic === "positive"
                  ? "improvement"
                  : trendSemantic === "negative"
                    ? "decline"
                    : "flat",
              text: revenueDeltaStr,
              detail:
                priorConvertedValue !== null
                  ? `Previous period closed ${formatCrmCurrency(priorConvertedValue)}`
                  : "Compared with the previous period",
            }
          : undefined,
      caption: `${convertedCount ?? "—"} deals closed`,
    },
    {
      label: "Weighted value",
      value: confidential
        ? "Confidential"
        : weightedPotential === null
          ? "—"
          : formatCrmCurrency(weightedPotential),
      caption: "Adjusted for deal stage probabilities",
    },
    {
      label: "Avg. sales cycle",
      value:
        averageCycleDays !== null &&
        Number.isFinite(averageCycleDays) &&
        averageCycleDays > 0
          ? `${averageCycleDays.toFixed(1)} days`
          : "—",
      caption: "From lead creation to close",
    },
  ];

  return (
    <div className={styles.mastheadWrapper}>
      <PageHeader
        title={`Welcome back, ${displayGreetingName(userName)}`}
        lede="Open pipeline, closed revenue, and sales cycle summary."
        actions={
          <>
            {/* Timeframe scope dropdown: accessible listbox with outside-click
                and Escape closure, focus returned to the trigger. */}
            <div
              className={styles.dropdownRelative}
              ref={dropdownRef}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setIsTimeframeOpen(false);
                }
              }}
            >
              <button
                ref={triggerRef}
                type="button"
                className={styles.timeframeButton}
                onClick={() => setIsTimeframeOpen((prev) => !prev)}
                aria-haspopup="listbox"
                aria-expanded={isTimeframeOpen}
                aria-label="Select dashboard timeframe"
                disabled={isPending}
              >
                <svg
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
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                  <line x1="16" y1="2" x2="16" y2="6" />
                  <line x1="8" y1="2" x2="8" y2="6" />
                  <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
                <span>{periodLabel}</span>
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {isTimeframeOpen && (
                <div className={styles.dropdownMenu} role="listbox">
                  {Object.entries(TIMEFRAME_SLUG_LABELS).map(([slug, option]) => (
                    <button
                      key={slug}
                      type="button"
                      role="option"
                      aria-selected={timeframe === slug}
                      className={`${styles.dropdownItem} ${
                        timeframe === slug ? styles.dropdownItemActive : ""
                      }`}
                      onClick={() => handleTimeframeChange(slug)}
                    >
                      <span>{option.label}</span>
                      {timeframe === slug && (
                        <svg
                          className={styles.activeCheck}
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          aria-hidden="true"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {canExport && onExportSummary && (
              <button
                type="button"
                className={styles.exportButton}
                onClick={onExportSummary}
                disabled={isPending}
              >
                <svg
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
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                <span>Export Summary</span>
              </button>
            )}
          </>
        }
      />
      <NumbersStrip items={stripItems} />
    </div>
  );
}

/**
 * Strips the "Root Admin" honorific from the greeting so the desk opens with
 * the operator's name, falling back to the house name for service accounts.
 */
function displayGreetingName(userName: string): string {
  return userName.replace(/Root Admin/i, "").trim() || "Marca Ubi";
}

export default ExecutiveTelemetryMasthead;
