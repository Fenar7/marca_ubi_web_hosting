import React, { useRef } from 'react';
import { formatCrmCurrency } from '@/app/admin/lib/currency';
import styles from './QuickMetricsRibbon.module.scss';

/**
 * Interactive KPI filter identifiers matching the `/admin/leads` workspace card filters.
 */
export type LeadSummaryCardFilter = 'all' | 'open_leads' | 'overdue' | 'pipeline_value';

/**
 * Props for the top-level lead summary strip on `/admin/leads`.
 * Financial fields may be masked by the server when `canViewFinancials` is false.
 * When `onSelectCard` is supplied, eligible cards act as accessible toggle filter buttons.
 */
export interface QuickMetricsRibbonProps {
  totalInquiries: number;
  activeTriageCount: number;
  overdueCount: number;
  totalPipelineValue: number;
  canViewFinancials?: boolean;
  /** Currently active summary card filter, or null when custom filters diverge from card presets */
  activeCard?: LeadSummaryCardFilter | null;
  /** Callback fired when an interactive summary card is selected */
  onSelectCard?: (card: LeadSummaryCardFilter) => void;
}

interface SummaryCardDescriptor {
  id: LeadSummaryCardFilter;
  label: string;
  value: string;
  subtext: string;
  iconClassName: string;
  isOverdue?: boolean;
  isRestricted?: boolean;
  icon: React.ReactNode;
}

/**
 * Displays the four summary KPIs for the leads workspace using tabular numerals
 * and soft-tinted icon badges instead of colored border stripes.
 * Enforces button-free non-interactive rendering when financial visibility is restricted.
 */
export const QuickMetricsRibbon: React.FC<QuickMetricsRibbonProps> = ({
  totalInquiries,
  activeTriageCount,
  overdueCount,
  totalPipelineValue,
  canViewFinancials = true,
  activeCard = null,
  onSelectCard,
}) => {
  const hasOverdue = overdueCount > 0;
  const isInteractiveMode = typeof onSelectCard === 'function';
  // Preserve focus on the originating card button when the sibling Clear button unmounts.
  const cardButtonRefs = useRef<Partial<Record<LeadSummaryCardFilter, HTMLButtonElement | null>>>({});

  const cards: SummaryCardDescriptor[] = [
    {
      id: 'all',
      label: 'All Leads',
      value: totalInquiries.toLocaleString('en-IN'),
      subtext: 'Total saved leads',
      iconClassName: styles.iconIndigo,
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      ),
    },
    {
      id: 'open_leads',
      label: 'Open Leads',
      value: activeTriageCount.toLocaleString('en-IN'),
      subtext: 'Currently in progress',
      iconClassName: styles.iconAmber,
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
          <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        </svg>
      ),
    },
    {
      id: 'overdue',
      label: 'Overdue Follow-ups',
      value: overdueCount.toLocaleString('en-IN'),
      subtext: hasOverdue ? 'Needs immediate follow-up' : 'All follow-ups on track',
      iconClassName: styles.iconRose,
      isOverdue: true,
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      ),
    },
    {
      id: 'pipeline_value',
      label: 'Pipeline Value',
      value: canViewFinancials ? formatCrmCurrency(totalPipelineValue) : 'Restricted',
      subtext: !canViewFinancials
        ? 'Financial values hidden by role'
        : isInteractiveMode && activeCard === 'pipeline_value'
        ? 'Sorted high to low'
        : 'Total value of open deals',
      iconClassName: styles.iconEmerald,
      isRestricted: !canViewFinancials,
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
          <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
        </svg>
      ),
    },
  ];

  return (
    <div className={styles.ribbonContainer} role="group" aria-label="Lead summary filters">
      {cards.map((card) => {
        const isInteractive = isInteractiveMode && !card.isRestricted;
        const isActive = isInteractive && activeCard === card.id;
        const showClearButton = isActive && card.id !== 'all';

        const podClasses = [
          styles.kpiPod,
          isInteractive ? styles.kpiPodInteractive : '',
          card.isRestricted ? styles.kpiPodRestricted : '',
          isActive && !card.isOverdue ? styles.kpiPodActive : '',
          isActive && card.isOverdue ? styles.kpiPodActiveOverdue : '',
          !isInteractiveMode && card.isOverdue && hasOverdue ? styles.overdueActivePod : '',
        ]
          .filter(Boolean)
          .join(' ');

        const cardBody = (
          <>
            <div className={`${styles.kpiHeader} ${showClearButton ? styles.kpiHeaderWithClear : ''}`}>
              <span
                className={`${styles.kpiLabel} ${
                  isActive && card.isOverdue ? styles.overdueActiveLabel : ''
                }`}
              >
                {card.label}
              </span>
              {isActive && (
                <span
                  className={`${styles.activeChip} ${
                    card.isOverdue ? styles.activeChipRose : ''
                  }`}
                >
                  Active
                </span>
              )}
              <span
                className={`${styles.iconBadge} ${card.iconClassName} ${
                  showClearButton ? styles.iconBadgeHidden : ''
                }`}
                aria-hidden="true"
              >
                {card.icon}
              </span>
            </div>
            <strong
              className={`${styles.kpiValue} ${
                card.isOverdue && (hasOverdue || isActive) ? styles.overdueText : ''
              }`}
            >
              {card.value}
            </strong>
            <span className={styles.kpiSub}>{card.subtext}</span>
          </>
        );

        if (isInteractive) {
          return (
            <div key={card.id} className={styles.kpiPodWrapper}>
              <button
                ref={(node) => {
                  cardButtonRefs.current[card.id] = node;
                }}
                type="button"
                aria-pressed={isActive}
                onClick={() => onSelectCard(card.id)}
                className={podClasses}
              >
                {cardBody}
              </button>

              {showClearButton && (
                <button
                  type="button"
                  className={`${styles.clearBtn} ${card.isOverdue ? styles.clearBtnRose : ''}`}
                  aria-label={`Clear ${card.label} filter`}
                  onClick={() => {
                    onSelectCard(card.id);
                    cardButtonRefs.current[card.id]?.focus();
                  }}
                >
                  <span>Clear</span>
                  <svg
                    width="12"
                    height="12"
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
                </button>
              )}
            </div>
          );
        }

        return (
          <div key={card.id} className={podClasses}>
            {cardBody}
          </div>
        );
      })}
    </div>
  );
};
