'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import type { ClientWorkItem } from '@/types/crm';
import { formatCrmCurrency } from '@/app/admin/lib/currency';
import { WorksIcon } from './WorksIcons';
import {
  getMilestoneStats,
  getStageLabel,
  getUpsellHref,
  HEALTH_LABELS,
} from './worksModels';
import styles from '../WorksWorkspaceClient.module.scss';

export interface WorksAccountsViewProps {
  works: ClientWorkItem[];
  totalMatchingCount?: number;
  canViewFinancials: boolean;
  canCreateUpsell: boolean;
  onOpenWork: (workId: string) => void;
  onFilterByAccount: (accountName: string) => void;
}

interface AccountRollup {
  accountName: string;
  contactNames: string[];
  accountLeads: string[];
  projects: ClientWorkItem[];
  totalValue: number;
  attentionCount: number;
}

/**
 * Client Account Rollup view grouping active projects by organization/client name,
 * surfacing Account Lead ownership, combined value, and direct + New Offer / Upsell triggers.
 */
export function WorksAccountsView({
  works,
  totalMatchingCount,
  canViewFinancials,
  canCreateUpsell,
  onOpenWork,
  onFilterByAccount,
}: WorksAccountsViewProps): React.ReactElement {
  const accounts = useMemo<AccountRollup[]>(() => {
    const groups = new Map<string, AccountRollup>();

    for (const work of works) {
      const accountName = (work.company || '').trim() || work.client_name.trim();
      const key = accountName.toLowerCase();
      let existing = groups.get(key);
      if (!existing) {
        existing = {
          accountName,
          contactNames: [],
          accountLeads: [],
          projects: [],
          totalValue: 0,
          attentionCount: 0,
        };
        groups.set(key, existing);
      }

      existing.projects.push(work);
      if (canViewFinancials) {
        existing.totalValue += work.contract_value || 0;
      }
      if (work.health_status === 'at_risk' || work.health_status === 'blocked') {
        existing.attentionCount += 1;
      }
      if (work.client_name && !existing.contactNames.includes(work.client_name)) {
        existing.contactNames.push(work.client_name);
      }
      const leadName = work.account_lead?.full_name;
      if (leadName && !existing.accountLeads.includes(leadName)) {
        existing.accountLeads.push(leadName);
      }
    }

    return [...groups.values()].sort((a, b) =>
      a.accountName.localeCompare(b.accountName)
    );
  }, [works, canViewFinancials]);

  const showPageScopeNote =
    typeof totalMatchingCount === 'number' && totalMatchingCount > works.length;

  return (
    <div className={styles.accountsSection}>
      {showPageScopeNote && (
        <p className={styles.accountsScopeNote}>
          Showing accounts from current page ({works.length} of{' '}
          {totalMatchingCount.toLocaleString('en-IN')} matching projects).
        </p>
      )}
      <div className={styles.accountsGrid}>
        {accounts.map((account) => {
          const upsellHref = getUpsellHref(account.accountName);

          return (
            <article key={account.accountName} className={styles.accountCard}>
              <div className={styles.accountHeader}>
                <div>
                  <h3 className={styles.accountName}>{account.accountName}</h3>
                  <p className={styles.accountMeta}>
                    Contacts: {account.contactNames.join(', ')}
                  </p>
                </div>
                {canCreateUpsell && (
                  <Link href={upsellHref} className={`${styles.secondaryBtn} ${styles.upsellLink}`}>
                    <WorksIcon name="plus" size={14} />
                    <span>New Offer / Upsell</span>
                  </Link>
                )}
              </div>

            <dl className={styles.accountStatsRow}>
              <div>
                <dt>Projects</dt>
                <dd>{account.projects.length.toLocaleString('en-IN')}</dd>
              </div>
              <div>
                <dt>Combined Value</dt>
                <dd>
                  {canViewFinancials
                    ? formatCrmCurrency(account.totalValue)
                    : 'Restricted'}
                </dd>
              </div>
              <div>
                <dt>Account Lead</dt>
                <dd>
                  {account.accountLeads.length > 0
                    ? account.accountLeads.join(', ')
                    : 'Unassigned'}
                </dd>
              </div>
              <div>
                <dt>Attention</dt>
                <dd className={account.attentionCount > 0 ? styles.overdueDate : undefined}>
                  {account.attentionCount > 0
                    ? `${account.attentionCount} flagged`
                    : 'Healthy'}
                </dd>
              </div>
            </dl>

            <ul className={styles.accountProjectList}>
              {account.projects.map((project) => {
                const stats = getMilestoneStats(project);
                return (
                  <li key={project.id} className={styles.accountProjectRow}>
                    <button
                      type="button"
                      className={styles.accountProjectBtn}
                      onClick={() => onOpenWork(project.id)}
                    >
                      <span className={styles.projectCode}>{project.project_code}</span>
                      <span className={styles.accountProjectScope}>
                        {project.service_scope}
                      </span>
                      <span className={styles.accountProjectStage}>
                        {getStageLabel(project.delivery_stage)}
                      </span>
                      <span className={styles.accountProjectStatus}>
                        {HEALTH_LABELS[project.health_status]}
                      </span>
                      <span className={styles.accountProjectMilestones}>
                        {stats.completed}/{stats.total}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className={styles.accountFooter}>
              <button
                type="button"
                className={styles.filterAccountBtn}
                onClick={() => onFilterByAccount(account.accountName)}
              >
                Filter table to this account
              </button>
            </div>
          </article>
        );
      })}
      </div>
    </div>
  );
}
