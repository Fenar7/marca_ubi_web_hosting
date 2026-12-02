'use client';

/**
 * @file HubMilestonesView.tsx
 * @description Milestone & Deliverable Sign-Off view for `/hub/[projectCode]`.
 *              Exposes `Approve Deliverable` and `Request Revision` actions for `client_primary`
 *              seats via `clientRespondDeliverableAction`.
 * @module hub/components/HubMilestonesView
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { clientRespondDeliverableAction } from '@/app/actions/client-hub-tasks';
import type { HubProjectSafe, WorkTaskItem } from '@/types/client-hub';
import styles from './HubMilestonesView.module.scss';

export interface HubMilestonesViewProps {
  project: HubProjectSafe;
  tasks: WorkTaskItem[];
  canApproveDeliverables: boolean;
}

export function HubMilestonesView({
  project,
  tasks,
  canApproveDeliverables,
}: HubMilestonesViewProps): React.ReactElement {
  const router = useRouter();
  const [feedbackByTask, setFeedbackByTask] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const milestones =
    project.milestones.length > 0
      ? project.milestones
      : [{ id: 'general', title: 'Project Deliverables', status: 'in_progress' as const }];

  function handleRespond(taskId: string, decision: 'client_approved' | 'revision_requested'): void {
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await clientRespondDeliverableAction({
        taskId,
        workId: project.work_id,
        decision,
        revisionFeedback:
          decision === 'revision_requested' ? (feedbackByTask[taskId] ?? '').trim() : null,
      });

      if (!res.success) {
        setErrorMsg(res.error ?? 'Failed to record deliverable response.');
        return;
      }

      setSuccessMsg(
        decision === 'client_approved'
          ? 'Deliverable approved and posted to #general.'
          : 'Revision request sent to the agency squad.'
      );
      router.refresh();
    });
  }

  return (
    <div className={styles.container}>
      <section className={styles.summaryCard}>
        <h2 className={styles.summaryTitle}>
          Deliverable Progress: {project.client_progress_percent}%
        </h2>
        <div className={styles.progressTrack} aria-hidden="true">
          <div
            className={styles.progressFill}
            style={{ width: `${project.client_progress_percent}%` }}
          />
        </div>
      </section>

      {errorMsg && (
        <div role="alert" className={styles.alertError}>
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div role="status" className={styles.alertSuccess}>
          {successMsg}
        </div>
      )}

      {milestones.map((ms) => {
        const msTasks = tasks.filter((t) => t.milestone_id === ms.id);
        return (
          <section key={ms.id} className={styles.milestoneCard}>
            <header className={styles.milestoneHeader}>
              <h3 className={styles.milestoneTitle}>{ms.title}</h3>
              <span className={styles.statusPill}>{ms.status.replace(/_/g, ' ')}</span>
            </header>

            <div>
              {msTasks.length === 0 ? (
                <div className={styles.taskRow}>
                  <span className={styles.emptyText}>
                    No client-visible deliverables under this milestone yet.
                  </span>
                </div>
              ) : (
                msTasks.map((task) => (
                  <article key={task.id} className={styles.taskRow}>
                    <div className={styles.taskTop}>
                      <h4 className={styles.taskTitle}>{task.title}</h4>
                      <span className={styles.statusPill}>{task.status.replace(/_/g, ' ')}</span>
                    </div>

                    {task.client_summary && (
                      <p className={styles.clientSummary}>{task.client_summary}</p>
                    )}

                    {task.deliverable_drive_url && (
                      <a
                        href={task.deliverable_drive_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={styles.driveLink}
                      >
                        Open Deliverable on Google Drive ↗
                      </a>
                    )}

                    {canApproveDeliverables && task.status === 'client_approval' && (
                      <div className={styles.actionRow}>
                        <button
                          type="button"
                          className={styles.approveBtn}
                          disabled={isPending}
                          onClick={() => handleRespond(task.id, 'client_approved')}
                        >
                          Approve Deliverable
                        </button>
                        <input
                          type="text"
                          aria-label={`Revision notes for ${task.title}`}
                          className={styles.feedbackInput}
                          placeholder="Revision notes (required to request revision)..."
                          value={feedbackByTask[task.id] ?? ''}
                          onChange={(e) =>
                            setFeedbackByTask((prev) => ({ ...prev, [task.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          className={styles.revisionBtn}
                          disabled={isPending}
                          onClick={() => handleRespond(task.id, 'revision_requested')}
                        >
                          Request Revision
                        </button>
                      </div>
                    )}
                  </article>
                ))
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
