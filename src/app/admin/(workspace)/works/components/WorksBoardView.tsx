'use client';

import React from 'react';
import Link from 'next/link';
import type {
  ClientWorkDeliveryStage,
  ClientWorkItem,
  WorksWorkspaceSummary,
} from '@/types/crm';
import { formatCrmCurrency } from '@/app/admin/lib/currency';
import { WorksIcon } from './WorksIcons';
import {
  canEditWorkItem,
  formatWorkDate,
  getMilestoneStats,
  HEALTH_CLASS_MAP,
  HEALTH_LABELS,
  isOverdueWork,
  WORK_STAGES,
} from './worksModels';
import styles from '../WorksWorkspaceClient.module.scss';

export interface WorksBoardViewProps {
  works: ClientWorkItem[];
  summary: WorksWorkspaceSummary | null;
  userRole?: string;
  userId?: string;
  canOpenDeals: boolean;
  canOpenLeads: boolean;
  canViewFinancials: boolean;
  pendingWorkIds: Set<string>;
  referenceNowMs: number | null;
  onStageChange: (workId: string, nextStage: ClientWorkDeliveryStage) => void;
}

/**
 * Six-column flat Kanban delivery board grouped by production stage.
 */
export function WorksBoardView({
  works,
  summary,
  userRole,
  userId,
  canOpenDeals,
  canOpenLeads,
  canViewFinancials,
  pendingWorkIds,
  referenceNowMs,
  onStageChange,
}: WorksBoardViewProps): React.ReactElement {
  return (
    <div className={styles.boardGrid} role="region" aria-label="Delivery stage board">
      {WORK_STAGES.map((stage) => {
        const laneWorks = works.filter((w) => w.delivery_stage === stage.key);
        const serverCount = summary ? summary.stage_counts[stage.key] : laneWorks.length;

        return (
          <section
            key={stage.key}
            className={styles.boardColumn}
            aria-label={`${stage.label} stage`}
          >
            <header className={styles.boardColumnHeader}>
              <h3>{stage.label}</h3>
              <span className={styles.boardColumnCount}>
                {serverCount.toLocaleString('en-IN')}
              </span>
            </header>

            <div className={styles.boardColumnCards}>
              {laneWorks.length === 0 ? (
                <p className={styles.boardEmpty}>No projects in {stage.label}</p>
              ) : (
                laneWorks.map((work) => {
                  const editable = canEditWorkItem(work, userRole, userId);
                  const isPending = pendingWorkIds.has(work.id);
                  const stats = getMilestoneStats(work);
                  const overdue = isOverdueWork(work, referenceNowMs);
                  const seatCount = work.client_seat_count ?? 0;

                  return (
                    <article key={work.id} className={styles.boardCard}>
                      <div className={styles.boardCardTop}>
                        <Link
                          href={`/admin/works/${work.id}`}
                          className={styles.projectCodeLink}
                        >
                          {work.project_code}
                        </Link>
                        <span
                          className={`${styles.healthBadge} ${
                            HEALTH_CLASS_MAP[work.health_status]
                          }`}
                        >
                          <span className={styles.healthDot} aria-hidden="true" />
                          <span>{HEALTH_LABELS[work.health_status]}</span>
                        </span>
                      </div>

                      <Link
                        href={`/admin/works/${work.id}`}
                        className={styles.boardTitleLink}
                      >
                        {work.company || work.client_name}
                      </Link>

                      <p className={styles.boardScope}>{work.service_scope}</p>

                      <div className={styles.boardProgressRow}>
                        <div className={styles.milestoneNumbers}>
                          <span>Milestones</span>
                          <span>
                            {stats.completed}/{stats.total}
                          </span>
                        </div>
                        <div
                          className={styles.progressTrack}
                          role="progressbar"
                          aria-valuenow={stats.percent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`${work.project_code} milestone completion`}
                        >
                          <div
                            className={styles.progressFill}
                            style={{ width: `${stats.percent}%` }}
                          />
                        </div>
                      </div>

                      <div className={styles.boardMeta}>
                        <span>
                          {canViewFinancials
                            ? formatCrmCurrency(work.contract_value)
                            : 'Restricted'}
                        </span>
                        <span className={overdue ? styles.overdueDate : undefined}>
                          {formatWorkDate(work.target_delivery_date, 'Not recorded')}
                        </span>
                      </div>

                      <div className={styles.boardLeadLine}>
                        Lead: {work.account_lead?.full_name ?? work.creative_lead?.full_name ?? 'Unassigned'}
                      </div>

                      <div className={styles.boardHubRow}>
                        {work.hub_enabled ? (
                          <Link
                            href={`/admin/client-hub?tab=chat&workId=${work.id}`}
                            className={styles.hubActivePill}
                          >
                            <span className={styles.hubDotActive} aria-hidden="true" />
                            <span>
                              Hub Active · {seatCount} {seatCount === 1 ? 'seat' : 'seats'}
                            </span>
                          </Link>
                        ) : (
                          <span className={styles.hubOffPill}>Hub Off</span>
                        )}
                      </div>

                      <div className={styles.boardCardFooter}>
                        {editable ? (
                          <select
                            aria-label={`Move ${work.project_code} to stage`}
                            className={styles.boardStageSelect}
                            value={work.delivery_stage}
                            disabled={isPending}
                            onChange={(e) =>
                              onStageChange(
                                work.id,
                                e.target.value as ClientWorkDeliveryStage
                              )
                            }
                          >
                            {WORK_STAGES.map((opt) => (
                              <option key={opt.key} value={opt.key}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className={styles.mutedMeta}>{stage.label}</span>
                        )}

                        {work.lead_id && (canOpenDeals || canOpenLeads) && (
                          <Link
                            href={
                              canOpenDeals
                                ? `/admin/deals/${encodeURIComponent(work.lead_id)}`
                                : `/admin/leads/${encodeURIComponent(work.lead_id)}`
                            }
                            className={styles.dealLink}
                            aria-label={`Open linked ${canOpenDeals ? 'deal' : 'lead'} for ${work.project_code}`}
                          >
                            <span>{canOpenDeals ? 'Deal' : 'Lead'}</span>
                            <WorksIcon name="external" size={12} />
                          </Link>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
