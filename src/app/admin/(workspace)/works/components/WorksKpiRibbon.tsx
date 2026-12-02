'use client';

import React, { useRef } from 'react';
import type { WorksWorkspaceSummary } from '@/types/crm';
import { formatCrmCurrency } from '@/app/admin/lib/currency';
import { WorksIcon, type WorksIconName } from './WorksIcons';
import type { WorksKpiFilter } from './worksModels';
import styles from '../WorksWorkspaceClient.module.scss';

export interface WorksKpiRibbonProps {
  summary: WorksWorkspaceSummary | null;
  canViewFinancials: boolean;
  activeCard: WorksKpiFilter | null;
  onSelectCard: (card: WorksKpiFilter) => void;
}

interface KpiDescriptor {
  id: WorksKpiFilter;
  label: string;
  value: string;
  subtext: string;
  icon: WorksIconName;
  tintClass: string;
  isAlert?: boolean;
  isRestricted?: boolean;
}

/**
 * Interactive 4-card KPI filter strip for /admin/works.
 * Uses sibling Clear buttons (never nested <button>) and focus restoration on dismissal.
 */
export function WorksKpiRibbon({
  summary,
  canViewFinancials,
  activeCard,
  onSelectCard,
}: WorksKpiRibbonProps): React.ReactElement {
  const cardButtonRefs = useRef<Partial<Record<WorksKpiFilter, HTMLButtonElement | null>>>({});

  const hasAttention = (summary?.needs_attention ?? 0) > 0;
  const hasDueSoon = (summary?.due_soon_or_overdue ?? 0) > 0;

  const cards: KpiDescriptor[] = [
    {
      id: 'all',
      label: 'Active Projects',
      value: summary ? summary.total_active.toLocaleString('en-IN') : 'Unavailable',
      subtext: summary
        ? `${summary.distinct_accounts_count.toLocaleString('en-IN')} active client accounts`
        : 'Summary unavailable',
      icon: 'folder',
      tintClass: styles.kpiIconIndigo,
    },
    {
      id: 'attention',
      label: 'Needs Attention',
      value: summary ? summary.needs_attention.toLocaleString('en-IN') : 'Unavailable',
      subtext: hasAttention ? 'At risk or blocked projects' : 'All active delivery on track',
      icon: 'alert',
      tintClass: styles.kpiIconRose,
      isAlert: hasAttention || activeCard === 'attention',
    },
    {
      id: 'due_soon',
      label: 'Due Soon / Overdue',
      value: summary ? summary.due_soon_or_overdue.toLocaleString('en-IN') : 'Unavailable',
      subtext: hasDueSoon ? 'Target delivery within 14 days' : 'No upcoming deadlines',
      icon: 'clock',
      tintClass: styles.kpiIconAmber,
    },
    {
      id: 'value',
      label: 'Portfolio Value',
      value: !canViewFinancials
        ? 'Restricted'
        : summary
        ? formatCrmCurrency(summary.total_contract_value)
        : 'Unavailable',
      subtext: !canViewFinancials
        ? 'Financial values hidden by role'
        : activeCard === 'value'
        ? 'Sorted high to low'
        : `${summary ? summary.delivered_count.toLocaleString('en-IN') : '0'} delivered projects`,
      icon: 'wallet',
      tintClass: styles.kpiIconEmerald,
      isRestricted: !canViewFinancials || !summary,
    },
  ];

  return (
    <div className={styles.kpiRibbon} role="group" aria-label="Client works summary filters">
      {cards.map((card) => {
        const isInteractive = !card.isRestricted && summary !== null;
        const isActive = isInteractive && activeCard === card.id;
        const showClearButton = isActive && card.id !== 'all';

        const cardClasses = [
          styles.kpiCard,
          isInteractive ? styles.kpiCardInteractive : styles.kpiCardRestricted,
          isActive && !card.isAlert ? styles.kpiCardActive : '',
          isActive && card.isAlert ? styles.kpiCardActiveRose : '',
        ]
          .filter(Boolean)
          .join(' ');

        const cardInner = (
          <>
            <div className={`${styles.kpiCardHeader} ${showClearButton ? styles.kpiHeaderWithClear : ''}`}>
              <span className={`${styles.kpiLabel} ${isActive && card.isAlert ? styles.kpiLabelRose : ''}`}>
                {card.label}
              </span>
              {isActive && (
                <span className={`${styles.kpiActiveChip} ${card.isAlert ? styles.kpiActiveChipRose : ''}`}>
                  Active
                </span>
              )}
              <span
                className={`${styles.kpiIconBadge} ${card.tintClass} ${showClearButton ? styles.kpiIconHidden : ''}`}
                aria-hidden="true"
              >
                <WorksIcon name={card.icon} size={18} />
              </span>
            </div>
            <strong className={`${styles.kpiValue} ${card.isAlert && hasAttention ? styles.kpiValueRose : ''}`}>
              {card.value}
            </strong>
            <span className={styles.kpiSubtext}>{card.subtext}</span>
          </>
        );

        if (!isInteractive) {
          return (
            <div key={card.id} className={styles.kpiCardWrapper}>
              <div className={cardClasses}>{cardInner}</div>
            </div>
          );
        }

        return (
          <div key={card.id} className={styles.kpiCardWrapper}>
            <button
              ref={(node) => {
                cardButtonRefs.current[card.id] = node;
              }}
              type="button"
              aria-pressed={isActive}
              onClick={() => onSelectCard(card.id)}
              className={cardClasses}
            >
              {cardInner}
            </button>
            {showClearButton && (
              <button
                type="button"
                className={`${styles.kpiClearBtn} ${card.isAlert ? styles.kpiClearBtnRose : ''}`}
                aria-label={`Clear ${card.label} filter`}
                onClick={() => {
                  onSelectCard(card.id);
                  cardButtonRefs.current[card.id]?.focus();
                }}
              >
                <span>Clear</span>
                <WorksIcon name="close" size={12} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
