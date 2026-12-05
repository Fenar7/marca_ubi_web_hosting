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
import { parseGoogleDriveUrl } from '@/app/lib/client-hub-schemas';
import type { HubDriveLinkMetadata, HubProjectSafe, WorkTaskItem } from '@/types/client-hub';
import { GoogleDrivePreviewModal } from './GoogleDrivePreviewModal';
import styles from './HubMilestonesView.module.scss';

function buildDrivePreviewMetadata(rawUrl: string, title: string): HubDriveLinkMetadata | null {
  const parsed = parseGoogleDriveUrl(rawUrl);
  if (!parsed) {
    return null;
  }
  return {
    id: parsed.drive_file_id,
    drive_file_id: parsed.drive_file_id,
    resource_type: parsed.resource_type,
    canonical_url: parsed.canonical_url,
    preview_embed_url: parsed.preview_embed_url,
    title,
    is_restricted_hint: false,
  };
}

function getStatusToneClass(status: string): string {
  const normalized = status.toLowerCase();
  if (
    normalized === 'completed' ||
    normalized === 'client_approved' ||
    normalized === 'approved'
  ) {
    return styles.statusEmerald;
  }
  if (
    normalized === 'in_progress' ||
    normalized === 'client_approval' ||
    normalized === 'in_review'
  ) {
    return styles.statusSky;
  }
  if (normalized === 'revision_requested' || normalized === 'blocked') {
    return styles.statusCrimson;
  }
  return styles.statusAmber;
}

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
  const [previewDriveLink, setPreviewDriveLink] = useState<HubDriveLinkMetadata | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const knownMilestoneIds = new Set(project.milestones.map((m) => m.id));
  const unmatchedTasks = tasks.filter((t) => !knownMilestoneIds.has(t.milestone_id));
  const milestoneSections = [
    ...project.milestones.map((ms) => ({
      id: ms.id,
      title: ms.title,
      status: ms.status,
      tasks: tasks.filter((t) => t.milestone_id === ms.id),
    })),
    ...(project.milestones.length === 0 || unmatchedTasks.length > 0
      ? [
          {
            id: '__general_deliverables__',
            title: 'General Deliverables',
            status: 'in_progress' as const,
            tasks: unmatchedTasks,
          },
        ]
      : []),
  ];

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
        <div className={styles.summaryTop}>
          <h2 className={styles.summaryTitle}>
            Deliverable Progress: {project.client_progress_percent}%
          </h2>
          {!canApproveDeliverables && (
            <span className={styles.readOnlyBadge}>
              Read-Only View · Sign-off reserved for Client Primary
            </span>
          )}
        </div>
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

      {milestoneSections.map((ms) => {
        const msTasks = ms.tasks;
        const msStatusClass = getStatusToneClass(ms.status);

        if (msTasks.length === 0) {
          return (
            <section key={ms.id} className={styles.milestoneEmptyRow}>
              <div className={styles.milestoneTitleGroup}>
                <h3 className={styles.milestoneTitle}>{ms.title}</h3>
                <span className={styles.deliverableCountTag}>0 deliverables</span>
              </div>
              <span className={`${styles.statusPill} ${msStatusClass}`}>
                {ms.status.replace(/_/g, ' ')}
              </span>
            </section>
          );
        }

        return (
          <section key={ms.id} className={styles.milestoneCard}>
            <header className={styles.milestoneHeader}>
              <div className={styles.milestoneTitleGroup}>
                <h3 className={styles.milestoneTitle}>{ms.title}</h3>
                <span className={styles.deliverableCountTag}>
                  {msTasks.length} {msTasks.length === 1 ? 'deliverable' : 'deliverables'}
                </span>
              </div>
              <span className={`${styles.statusPill} ${msStatusClass}`}>
                {ms.status.replace(/_/g, ' ')}
              </span>
            </header>

            <div>
              {msTasks.map((task) => {
                const previewMeta = task.deliverable_drive_url
                  ? buildDrivePreviewMetadata(task.deliverable_drive_url, task.title)
                  : null;
                const taskStatusClass = getStatusToneClass(task.status);
                return (
                  <article key={task.id} className={styles.taskRow}>
                    <div className={styles.taskTop}>
                      <h4 className={styles.taskTitle}>{task.title}</h4>
                      <span className={`${styles.statusPill} ${taskStatusClass}`}>
                        {task.status.replace(/_/g, ' ')}
                      </span>
                    </div>

                      {task.client_summary && (
                        <p className={styles.clientSummary}>{task.client_summary}</p>
                      )}

                      {task.deliverable_drive_url && (
                        <div className={styles.driveActions}>
                          {previewMeta && (
                            <button
                              type="button"
                              className={styles.previewDriveBtn}
                              onClick={() => setPreviewDriveLink(previewMeta)}
                            >
                              Preview Deliverable
                            </button>
                          )}
                          <a
                            href={task.deliverable_drive_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={styles.driveLink}
                          >
                            Open in Drive ↗
                          </a>
                        </div>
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
                );
              })}
            </div>
          </section>
        );
      })}

      <GoogleDrivePreviewModal
        driveLink={previewDriveLink}
        onClose={() => setPreviewDriveLink(null)}
      />
    </div>
  );
}
