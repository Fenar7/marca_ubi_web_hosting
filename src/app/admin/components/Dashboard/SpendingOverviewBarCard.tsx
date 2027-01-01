"use client";

/**
 * @file SpendingOverviewBarCard.tsx
 * @description Master Spending Overview Card modeled 1:1 after the Fundora benchmark archetype.
 *              Features Swiss Helvetica Neue 300 Light numerals, dynamic active deals badge,
 *              horizontal category legend, 38px continuous rounded gradient capsule bar
 *              with the Marca Ubi Editorial Luxury palette (zero generic blue),
 *              accessible timeframe dropdown, and zero vertical table lists.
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

  // Tonal allocation ladder: allocation steps from ledger ink to paper tone
  // so relative weight reads from darkness, never from a hue rainbow. React
  // style objects resolve custom properties, unlike SVG attributes.
  const { activeTotal, activeDeals, resolvedList } = useMemo(() => {
    const rawTotal = typeof totalValue === "number" ? totalValue : 0;
    const rawDeals = typeof dealCount === "number" ? dealCount : 0;

    if (categories && categories.length > 0) {
      const TONAL_LADDER = [
        {
          color: "var(--admin-viz-tone-1, #111111)",
          gradient:
            "linear-gradient(90deg, var(--admin-viz-tone-1, #111111) 0%, var(--admin-viz-tone-2, #454542) 100%)",
        },
        {
          color: "var(--admin-viz-tone-2, #454542)",
          gradient:
            "linear-gradient(90deg, var(--admin-viz-tone-2, #454542) 0%, var(--admin-viz-tone-3, #8c8c86) 100%)",
        },
        {
          color: "var(--admin-viz-tone-3, #8c8c86)",
          gradient:
            "linear-gradient(90deg, var(--admin-viz-tone-3, #8c8c86) 0%, var(--admin-viz-tone-4, #c4c4c0) 100%)",
        },
        {
          color: "var(--admin-viz-tone-4, #c4c4c0)",
          gradient:
            "linear-gradient(90deg, var(--admin-viz-tone-4, #c4c4c0) 0%, var(--admin-viz-tone-5, #e7e7e4) 100%)",
        },
      ];
      const lightest = TONAL_LADDER[TONAL_LADDER.length - 1];
      const topItems: SpendingCategoryData[] = categories.slice(0, 4).map((cat, idx) => ({
        name: cat.name,
        value: financials ? cat.value : cat.count,
        color: TONAL_LADDER[idx]?.color ?? lightest.color,
        gradient: TONAL_LADDER[idx]?.gradient ?? lightest.gradient,
      }));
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
                color: "var(--admin-viz-tone-5, #e7e7e4)",
                gradient:
                  "linear-gradient(90deg, var(--admin-viz-tone-5, #e7e7e4) 0%, var(--admin-viz-grid, rgba(0, 0, 0, 0.07)) 100%)",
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
      aria-label="Spending Overview Continuous Gradient Breakdown Card"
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

      {/* Breakdown Section: Horizontal Legend + Continuous Capsule Bar */}
      <div className={styles.breakdownSection}>
        <h3 className={styles.breakdownTitle}>Practice Breakdown</h3>

        {resolvedList.length === 0 ? (
          <p className={styles.emptyNotice}>No active deals allocated across practices.</p>
        ) : (
        <>
        {/* Horizontal Legend */}
        <div className={styles.legendRow}>
          {resolvedList.map((item) => {
            const targetHref =
              recordRoute === null
                ? null
                : item.name === "Others"
                  ? recordRoute
                  : `${recordRoute}?service_category=${encodeURIComponent(item.name)}`;
            const legendBody = (
              <>
                <div className={styles.legendHeader}>
                  <span
                    className={styles.legendDot}
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  <span className={styles.legendLabel}>{item.name}</span>
                </div>
                <span className={styles.legendAmount}>
                  {financials ? formatCrmCurrency(item.value) : "Confidential"}
                </span>
              </>
            );
            return targetHref ? (
              <button
                key={item.name}
                type="button"
                className={styles.legendItem}
                onClick={() => router.push(targetHref)}
                aria-label={`View deals for ${item.name}`}
              >
                {legendBody}
              </button>
            ) : (
              <div key={item.name} className={styles.legendItem}>
                {legendBody}
              </div>
            );
          })}
        </div>

        {/* 44px Continuous Rounded Gradient Pill Bar (Marca Ubi Editorial Palette) */}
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
                  background: item.gradient,
                  cursor: targetHref ? "pointer" : "default",
                }}
              >
                <div className={styles.segmentTooltip}>
                  {item.name}: {financials ? formatCrmCurrency(item.value) : "Confidential"} ({Math.round((item.value / totalSum) * 100)}%)
                </div>
              </div>
            );
          })}
        </div>
        </>
        )}
      </div>
    </article>
  );
};
