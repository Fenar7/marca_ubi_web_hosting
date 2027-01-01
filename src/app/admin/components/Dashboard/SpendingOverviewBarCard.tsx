"use client";

/**
 * @file SpendingOverviewBarCard.tsx
 * @description Master Spending Overview Card: Swiss Helvetica Neue 300 Light
 *              numerals, dynamic active deals badge, ranked practice ledger
 *              beside a 38px segmented categorical capsule bar where each
 *              practice line rides its --admin-data-hue-* role token (zero
 *              generic blue, zero ink gradients), accessible timeframe
 *              dropdown, and zero vertical table lists.
 * @module admin/components/Dashboard/SpendingOverviewBarCard
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useRef, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { formatCrmCurrency } from "@/app/admin/lib/currency";
import {
  type CardTimeframe,
  CARD_TIMEFRAME_OPTIONS,
  type SpendingCategoryData,
  type TimeframeSlug,
} from "@/app/admin/lib/timeframeUtils";
import styles from "./SpendingOverviewBarCard.module.scss";

function toCardTimeframe(slug?: TimeframeSlug): CardTimeframe | undefined {
  switch (slug) {
    case "7d":
      return "this_week";
    case "30d":
      return "this_month";
    case "quarter":
      return "this_quarter";
    case "year":
      return "this_year";
    default:
      return undefined;
  }
}

export interface SpendingOverviewBarCardProps {
  totalValue?: number | null;
  dealCount?: number | null;
  timeframe?: TimeframeSlug;
  categories?: { name: string; value: number; count: number }[];
  financials?: boolean;
  recordRoute?: string | null;
  onTimeframeChange?: (timeframe: CardTimeframe) => void;
}

export const SpendingOverviewBarCard: React.FC<SpendingOverviewBarCardProps> = ({
  totalValue = null,
  dealCount = 0,
  timeframe,
  categories,
  financials = true,
  recordRoute = "/admin/deals",
  onTimeframeChange,
}) => {
  const router = useRouter();
  const dropdownRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const [localTimeframe, setLocalTimeframe] = useState<CardTimeframe>("this_month");
  const selectedTimeframe = toCardTimeframe(timeframe) ?? localTimeframe;
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  // Click outside and keyboard event handlers
  useEffect(() => {
    if (!isDropdownOpen) return;

    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsDropdownOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isDropdownOpen]);

  const handleSelectTimeframe = (slug: CardTimeframe) => {
    setLocalTimeframe(slug);
    setIsDropdownOpen(false);
    triggerRef.current?.focus();
    if (onTimeframeChange) {
      onTimeframeChange(slug);
    }
  };

  // Categorical role map: each practice line owns one data hue token, and the
  // ranked list repeats the same hue as a dot beside the name, so hue never
  // works alone. React style objects resolve custom properties, unlike SVG
  // attributes.
  const { activeTotal, activeDeals, resolvedList } = useMemo(() => {
    const rawTotal = typeof totalValue === "number" ? totalValue : 0;
    const rawDeals = typeof dealCount === "number" ? dealCount : 0;

    if (categories && categories.length > 0) {
      const HUE_ROLES: Record<string, string> = {
        "Web & Digital": "var(--admin-data-hue-primary, #6366f1)",
        "Full-Suite Advisory": "var(--admin-data-hue-teal, #14b8a6)",
        "UI/UX Design": "var(--admin-data-hue-violet, #8b5cf6)",
        Branding: "var(--admin-data-hue-amber, #f59e0b)",
      };
      const HUE_CYCLE = [
        "var(--admin-data-hue-primary, #6366f1)",
        "var(--admin-data-hue-teal, #14b8a6)",
        "var(--admin-data-hue-violet, #8b5cf6)",
        "var(--admin-data-hue-amber, #f59e0b)",
      ];
      const neutral = "var(--admin-data-hue-neutral, #8c8c86)";
      const topItems: SpendingCategoryData[] = categories.slice(0, 4).map((cat, idx) => {
        const hue = HUE_ROLES[cat.name] ?? HUE_CYCLE[idx % HUE_CYCLE.length];
        return {
          name: cat.name,
          value: financials ? cat.value : cat.count,
          color: hue,
          gradient: hue,
        };
      });
      const remainderSum = categories
        .slice(4)
        .reduce((sum, c) => sum + (financials ? c.value : c.count), 0);
      const list =
        remainderSum > 0
          ? [
              ...topItems,
              {
                name: "Others",
                value: remainderSum,
                color: neutral,
                gradient: neutral,
              },
            ]
          : topItems;
      return {
        activeTotal: rawTotal,
        activeDeals: rawDeals,
        resolvedList: list,
      };
    }

    return {
      activeTotal: rawTotal,
      activeDeals: rawDeals,
      resolvedList: [],
    };
  }, [totalValue, dealCount, categories, financials]);

  const displayTotal =
    financials && activeTotal !== null ? formatCrmCurrency(activeTotal) : "Confidential";

  const totalSum = resolvedList.reduce((acc, curr) => acc + curr.value, 0) || 1;

  const currentOption =
    CARD_TIMEFRAME_OPTIONS.find((opt) => opt.slug === selectedTimeframe) ||
    CARD_TIMEFRAME_OPTIONS[1];

  return (
    <article
      className={styles.cardContainer}
      aria-label="Spending Overview Segmented Categorical Breakdown Card"
    >
      {/* Header: Title and Timeframe dropdown */}
      <header className={styles.cardHeader}>
        <div className={styles.titleRow}>
          <h2 className={styles.title}>Practice Allocation</h2>
          <span
            className={styles.infoIcon}
            title="Categorical allocation and volume distribution across active advisory accounts"
            aria-label="Information regarding practice allocation"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
          </span>
        </div>

        <div className={styles.dropdownContainer} ref={dropdownRef}>
          <button
            ref={triggerRef}
            type="button"
            id="spending-timeframe-trigger"
            className={`${styles.dropdownButton} ${isDropdownOpen ? styles.dropdownButtonActive : ""}`}
            onClick={() => setIsDropdownOpen((prev) => !prev)}
            aria-haspopup="listbox"
            aria-expanded={isDropdownOpen}
            aria-controls="spending-timeframe-menu"
            aria-label={`Timeframe filter, currently set to ${currentOption.label}`}
          >
            <span>{currentOption.label}</span>
            <svg
              className={`${styles.dropdownArrow} ${isDropdownOpen ? styles.dropdownArrowOpen : ""}`}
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

          {isDropdownOpen && (
            <ul
              id="spending-timeframe-menu"
              className={styles.dropdownMenu}
              role="listbox"
              aria-labelledby="spending-timeframe-trigger"
            >
              {CARD_TIMEFRAME_OPTIONS.map((opt) => (
                <li key={opt.slug} role="presentation">
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedTimeframe === opt.slug}
                    className={`${styles.dropdownItem} ${
                      selectedTimeframe === opt.slug ? styles.dropdownItemActive : ""
                    }`}
                    onClick={() => handleSelectTimeframe(opt.slug)}
                  >
                    <div>
                      <span className={styles.optionLabel}>{opt.label}</span>
                      <span className={styles.optionSubtext}>{opt.subLabel}</span>
                    </div>
                    {selectedTimeframe === opt.slug && (
                      <svg className={styles.activeCheck} width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </header>

      {/* Hero Metric & Dynamic Deal Count Badge */}
      <div className={styles.heroRow}>
        <span className={styles.heroValuation}>{displayTotal}</span>
        {recordRoute !== null ? (
          <button
            type="button"
            className={styles.trendPill}
            onClick={() => router.push(recordRoute ?? "/admin/deals")}
            aria-label={`${activeDeals} active deals, inspect in deals ledger`}
          >
            <span>{activeDeals} Active Deals</span>
            <svg className={styles.trendArrow} width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <line x1="7" y1="17" x2="17" y2="7" />
              <polyline points="7 7 17 7 17 17" />
            </svg>
          </button>
        ) : (
          <span className={styles.trendPill}>{activeDeals} Active Deals</span>
        )}
      </div>

      {/* Breakdown Section: Ranked Practice List + Segmented Categorical Bar */}
      <div className={styles.breakdownSection}>
        <h3 className={styles.breakdownTitle}>Practice Breakdown</h3>

        {resolvedList.length === 0 ? (
          <p className={styles.emptyNotice}>No active deals allocated across practices.</p>
        ) : (
        <>
        {/* Ranked list beside the capsule: dot + name, ₹ amount tabular
            right-aligned, share %. Sorted by value descending so rank order
            reads top-down; segment colours repeat the dot hue (double-encoded). */}
        <div className={styles.allocationRow}>
          <ul className={styles.rankedLedger} aria-label="Practice allocation ranking">
            {[...resolvedList]
              .sort((a, b) => b.value - a.value)
              .map((item) => {
                const targetHref =
                  recordRoute === null
                    ? null
                    : item.name === "Others"
                      ? recordRoute
                      : `${recordRoute}?service_category=${encodeURIComponent(item.name)}`;
                const sharePct = Math.round((item.value / totalSum) * 100);
                const rowBody = (
                  <>
                    <span
                      className={styles.rankDot}
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <span className={styles.rankName}>{item.name}</span>
                    <span className={styles.rankAmount}>
                      {financials ? formatCrmCurrency(item.value) : "Confidential"}
                    </span>
                    <span className={styles.rankShare}>{sharePct}%</span>
                  </>
                );
                return (
                  <li key={item.name}>
                    {targetHref ? (
                      <button
                        type="button"
                        className={styles.rankRow}
                        onClick={() => router.push(targetHref)}
                        aria-label={`View deals for ${item.name}`}
                      >
                        {rowBody}
                      </button>
                    ) : (
                      <div className={styles.rankRow}>{rowBody}</div>
                    )}
                  </li>
                );
              })}
          </ul>

          {/* 44px Segmented Categorical Capsule Bar (material tones, editorial discipline) */}
          <div
            className={styles.gradientPillTrack}
            role="group"
            aria-label="Spending breakdown proportions"
          >
            {resolvedList.map((item) => {
              const pct = Math.max(8, (item.value / totalSum) * 100);
              const targetHref =
                recordRoute === null
                  ? null
                  : item.name === "Others"
                    ? recordRoute
                    : `${recordRoute}?service_category=${encodeURIComponent(item.name)}`;
              return (
                <div
                  key={item.name}
                  className={styles.gradientSegment}
                  role={targetHref ? "button" : undefined}
                  tabIndex={targetHref ? 0 : undefined}
                  onClick={targetHref ? () => router.push(targetHref) : undefined}
                  onKeyDown={
                    targetHref
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            router.push(targetHref);
                          }
                        }
                      : undefined
                  }
                  aria-label={targetHref ? `Filter deals by ${item.name}` : `${item.name} allocation`}
                  style={{
                    width: `${pct}%`,
                    background: item.color,
                    cursor: targetHref ? "pointer" : "default",
                  }}
                >
                  {/* Dot glyph double-encodes every segment; the ranked list
                      beside repeats hue as dot + name. */}
                  <span className={styles.segmentGlyph} aria-hidden="true" />
                  <div className={styles.segmentTooltip}>
                    {item.name}: {financials ? formatCrmCurrency(item.value) : "Confidential"} ({Math.round((item.value / totalSum) * 100)}%)
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        </>
        )}
      </div>
    </article>
  );
};
