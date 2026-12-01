'use client';

import React from 'react';
import Link from 'next/link';
import type { ClientWorkDeliveryStage, ClientWorkItem } from '@/types/crm';
import { formatCrmCurrency } from '@/app/admin/lib/currency';
import { WorksIcon } from './WorksIcons';
import {
  canEditWorkItem,
  formatWorkDate,
  getMilestoneStats,
  getStageLabel,
  HEALTH_CLASS_MAP,
  HEALTH_LABELS,
  isOverdueWork,
  WORK_STAGES,
} from './worksModels';
import styles from '../WorksWorkspaceClient.module.scss';

export interface WorksTableViewProps {
  works: ClientWorkItem[];
  userRole?: string;
  userId?: string;
  canOpenDeals: boolean;
  canOpenLeads: boolean;
  canViewFinancials: boolean;
  pendingWorkIds: Set<string>;
  referenceNowMs: number | null;
  onOpenWork: (workId: string) => void;
  onStageChange: (workId: string, nextStage: ClientWorkDeliveryStage) => void;
}

/**
 * Responsive Client Works directory: crisp editorial table on desktop (>= 760px)
 * and structured operational cards on mobile (< 760px).
 */
export function WorksTableView({
  works,
  userRole,
  userId,
  canOpenDeals,
  canOpenLeads,
  canViewFinancials,
  pendingWorkIds,
  referenceNowMs,
  onOpenWork,
  onStageChange,
}: WorksTableViewProps): React.ReactElement {
  return (
    <div className={styles.tableSurface}>
      <div className={styles.desktopTableWrap}>
        <table className={styles.worksTable}>
          <thead>
            <tr>
              <th scope="col">Project</th>
              <th scope="col">Scope &amp; Linked Deal</th>
              <th scope="col">Contract Value</th>
              <th scope="col">Account &amp; Delivery Team</th>
              <th scope="col">Stage</th>
              <th scope="col">Health</th>
              <th scope="col">Milestones</th>
              <th scope="col">Target Delivery</th>
              <th scope="col" className={styles.actionsColHeader}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {works.map((work) => {
              const editable = canEditWorkItem(work, userRole, userId);
              const isPending = pendingWorkIds.has(work.id);
              const stats = getMilestoneStats(work);
              const overdue = isOverdueWork(work, referenceNowMs);

              return (
                <tr
                  key={work.id}
                  className={work.archived_at ? styles.archivedRow : undefined}
                >
                  <td>
                    <div className={styles.projectIdentityCell}>
                      <button
                        type="button"
                        className={styles.projectTriggerBtn}
                        onClick={() => onOpenWork(work.id)}
                      >
                        <span className={styles.projectCode}>{work.project_code}</span>
                        <span className={styles.clientName}>
                          {work.company ? `${work.company}` : work.client_name}
                        </span>
                      </button>
                      <span className={styles.clientContactSub}>
                        {work.company ? work.client_name : 'Direct account'}
                      </span>
                      {work.archived_at && (
                        <span className={styles.archivedTag}>Archived</span>
                      )}
                    </div>
                  </td>

                  <td>
                    <div className={styles.scopeCell}>
                      <span className={styles.scopeText}>{work.service_scope}</span>
                      {work.lead_id && (canOpenDeals || canOpenLeads) ? (
                        <Link
                          href={
                            canOpenDeals
                              ? `/admin/deals/${encodeURIComponent(work.lead_id)}`
                              : `/admin/leads/${encodeURIComponent(work.lead_id)}`
                          }
                          className={styles.dealLink}
                        >
                          <span>
                            {work.linked_lead?.lead_id
                              ? `${canOpenDeals ? 'Deal' : 'Lead'} ${work.linked_lead.lead_id}`
                              : canOpenDeals
                              ? 'Lead / Deal'
                              : 'Linked Lead'}
                          </span>
                          <WorksIcon name="external" size={12} />
                        </Link>
                      ) : work.lead_id ? (
                        <span className={styles.mutedMeta}>
                          {work.linked_lead?.lead_id || 'Linked deal'}
                        </span>
                      ) : (
                        <span className={styles.mutedMeta}>Direct project</span>
                      )}
                    </div>
                  </td>

                  <td className={styles.numericCell}>
                    {canViewFinancials ? (
                      <span className={styles.valueText}>
                        {formatCrmCurrency(work.contract_value)}
                      </span>
                    ) : (
                      <span className={styles.restrictedText}>Restricted</span>
                    )}
                  </td>

                  <td>
                    <div className={styles.teamCell}>
                      <span>
                        <strong>Acct:</strong>{' '}
                        {work.account_lead?.full_name ?? 'Unassigned'}
                      </span>
                      <span className={styles.teamSubRow}>
                        <span>
                          CR: {work.creative_lead?.full_name ?? 'Unassigned'}
                        </span>
                        <span>
                          Tech: {work.tech_lead?.full_name ?? 'Unassigned'}
                        </span>
                      </span>
                    </div>
                  </td>

                  <td>
                    {editable ? (
                      <select
                        aria-label={`Delivery stage for ${work.project_code}`}
                        className={styles.inlineStageSelect}
                        value={work.delivery_stage}
                        disabled={isPending}
                        onChange={(e) =>
                          onStageChange(
                            work.id,
                            e.target.value as ClientWorkDeliveryStage
                          )
                        }
                      >
                        {WORK_STAGES.map((stage) => (
                          <option key={stage.key} value={stage.key}>
                            {stage.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className={styles.readOnlyStage}>
                        {getStageLabel(work.delivery_stage)}
                      </span>
                    )}
                  </td>

                  <td>
                    <span
                      className={`${styles.healthBadge} ${
                        HEALTH_CLASS_MAP[work.health_status]
                      }`}
                    >
                      <span className={styles.healthDot} aria-hidden="true" />
                      <span>{HEALTH_LABELS[work.health_status]}</span>
                    </span>
                  </td>

                  <td>
                    <div className={styles.milestoneCell}>
                      <div className={styles.milestoneNumbers}>
                        <span>
                          {stats.completed} / {stats.total}
                        </span>
                        <span className={styles.milestonePct}>{stats.percent}%</span>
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
                  </td>

                  <td className={styles.dateCell}>
                    <span className={overdue ? styles.overdueDate : undefined}>
                      {formatWorkDate(work.target_delivery_date, 'Not recorded')}
                    </span>
                    {overdue && (
                      <span className={styles.overdueTag}>Overdue</span>
                    )}
                  </td>

                  <td className={styles.actionsCell}>
                    <button
                      type="button"
                      className={styles.manageBtn}
                      onClick={() => onOpenWork(work.id)}
                    >
                      Manage
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className={styles.mobileCardsList}>
        {works.map((work) => {
          const editable = canEditWorkItem(work, userRole, userId);
          const isPending = pendingWorkIds.has(work.id);
          const stats = getMilestoneStats(work);
          const overdue = isOverdueWork(work, referenceNowMs);

          return (
            <article
              key={work.id}
              className={`${styles.mobileWorkCard} ${
                work.archived_at ? styles.archivedRow : ''
              }`}
            >
              <div className={styles.mobileCardTop}>
                <div>
                  <button
                    type="button"
                    className={styles.projectTriggerBtn}
                    onClick={() => onOpenWork(work.id)}
                  >
                    <span className={styles.projectCode}>{work.project_code}</span>
                    <span className={styles.clientName}>
                      {work.company || work.client_name}
                    </span>
                  </button>
                  <div className={styles.clientContactSub}>
                    {work.company ? work.client_name : 'Direct account'}
                    {work.archived_at && (
                      <span className={styles.archivedTag}>Archived</span>
                    )}
                  </div>
                </div>
                <span
                  className={`${styles.healthBadge} ${
                    HEALTH_CLASS_MAP[work.health_status]
                  }`}
                >
                  <span className={styles.healthDot} aria-hidden="true" />
                  <span>{HEALTH_LABELS[work.health_status]}</span>
                </span>
              </div>

              <p className={styles.mobileScope}>{work.service_scope}</p>

              <div className={styles.mobileMetaGrid}>
                <div>
                  <span className={styles.mobileMetaLabel}>Contract Value</span>
                  <strong className={styles.mobileMetaValue}>
                    {canViewFinancials
                      ? formatCrmCurrency(work.contract_value)
                      : 'Restricted'}
                  </strong>
                </div>
                <div>
                  <span className={styles.mobileMetaLabel}>Target Delivery</span>
                  <strong
                    className={`${styles.mobileMetaValue} ${
                      overdue ? styles.overdueDate : ''
                    }`}
                  >
                    {formatWorkDate(work.target_delivery_date, 'Not recorded')}
                  </strong>
                  {overdue && (
                    <span className={styles.overdueTag}>Overdue</span>
                  )}
                </div>
                <div>
                  <span className={styles.mobileMetaLabel}>Team Leads</span>
                  <span className={styles.mobileMetaText}>
                    Account: {work.account_lead?.full_name ?? 'Unassigned'}
                  </span>
                  <span className={styles.mobileMetaText}>
                    Creative: {work.creative_lead?.full_name ?? 'Unassigned'}
                  </span>
                  <span className={styles.mobileMetaText}>
                    Tech: {work.tech_lead?.full_name ?? 'Unassigned'}
                  </span>
                </div>
                <div>
                  <span className={styles.mobileMetaLabel}>Milestones</span>
                  <span className={styles.mobileMetaText}>
                    {stats.completed} / {stats.total} ({stats.percent}%)
                  </span>
                </div>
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

              <div className={styles.mobileCardActions}>
                {editable ? (
                  <select
                    aria-label={`Delivery stage for ${work.project_code}`}
                    className={styles.inlineStageSelect}
                    value={work.delivery_stage}
                    disabled={isPending}
                    onChange={(e) =>
                      onStageChange(
                        work.id,
                        e.target.value as ClientWorkDeliveryStage
                      )
                    }
                  >
                    {WORK_STAGES.map((stage) => (
                      <option key={stage.key} value={stage.key}>
                        {stage.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className={styles.readOnlyStage}>
                    {getStageLabel(work.delivery_stage)}
                  </span>
                )}

                {work.lead_id && (canOpenDeals || canOpenLeads) && (
                  <Link
                    href={
                      canOpenDeals
                        ? `/admin/deals/${encodeURIComponent(work.lead_id)}`
                        : `/admin/leads/${encodeURIComponent(work.lead_id)}`
                    }
                    className={styles.dealLink}
                  >
                    <span>{canOpenDeals ? 'Lead / Deal' : 'Linked Lead'}</span>
                    <WorksIcon name="external" size={12} />
                  </Link>
                )}

                <button
                  type="button"
                  className={styles.manageBtn}
                  onClick={() => onOpenWork(work.id)}
                >
                  Manage
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
