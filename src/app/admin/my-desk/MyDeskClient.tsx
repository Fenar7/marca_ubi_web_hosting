'use client';

/**
 * @file MyDeskClient.tsx
 * @description Interactive client workbench for Delivery Personnel (`employee` / `freelancer`)
 *              on `/admin/my-desk`. Allows updating assigned task status (`todo`, `in_progress`,
 *              `in_review`, `client_approval`), submitting Google Drive deliverable links, and
 *              posting internal agency-only task notes.
 * @module admin/my-desk/MyDeskClient
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useTransition } from 'react';
import {
  addTaskInternalNoteAction,
  updateMyDeskTaskStatusAction,
} from '@/app/actions/client-hub-tasks';
import type {
  HubProjectSafe,
  HubTaskInternalNoteItem,
  WorkTaskItem,
  WorkTaskStatus,
} from '@/types/client-hub';
import styles from './MyDesk.module.scss';

export type MyDeskProjectSummary = Pick<
  HubProjectSafe,
  | 'work_id'
  | 'project_code'
  | 'client_display_name'
  | 'company'
  | 'delivery_stage'
  | 'client_progress_percent'
  | 'milestones'
>;

export interface MyDeskClientProps {
  initialProjects: MyDeskProjectSummary[];
  initialTasks: WorkTaskItem[];
  initialNotes: HubTaskInternalNoteItem[];
}

type ContributorStatus = 'todo' | 'in_progress' | 'in_review' | 'client_approval';

const CONTRIBUTOR_STATUS_OPTIONS: ReadonlyArray<{ value: ContributorStatus; label: string }> = [
  { value: 'todo', label: 'To Do' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'in_review', label: 'Internal Review' },
  { value: 'client_approval', label: 'Ready for Client Approval' },
];

function isLockedStatus(status: WorkTaskStatus): boolean {
  return status === 'client_approved' || status === 'completed';
}

function getMilestoneTitle(project: MyDeskProjectSummary | undefined, milestoneId: string): string {
  if (!project) return milestoneId;
  const match = project.milestones.find((m) => m.id === milestoneId);
  return match ? match.title : milestoneId;
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function MyDeskClient({
  initialProjects,
  initialTasks,
  initialNotes,
}: MyDeskClientProps): React.ReactElement {
  const [tasks, setTasks] = useState<WorkTaskItem[]>(initialTasks);
  const [notes, setNotes] = useState<HubTaskInternalNoteItem[]>(initialNotes);
  const [draftStatus, setDraftStatus] = useState<Record<string, ContributorStatus>>({});
  const [draftDriveUrl, setDraftDriveUrl] = useState<Record<string, string>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const projectMap = new Map<string, MyDeskProjectSummary>();
  for (const proj of initialProjects) {
    projectMap.set(proj.work_id, proj);
  }

  const tasksByWork = new Map<string, WorkTaskItem[]>();
  for (const task of tasks) {
    const list = tasksByWork.get(task.work_id) ?? [];
    list.push(task);
    tasksByWork.set(task.work_id, list);
  }

  const pendingReviewCount = tasks.filter(
    (t) => t.status === 'todo' || t.status === 'in_progress' || t.status === 'revision_requested'
  ).length;
  const approvedCount = tasks.filter(
    (t) => t.status === 'client_approved' || t.status === 'completed'
  ).length;

  function handleSaveTask(task: WorkTaskItem): void {
    const nextStatus =
      draftStatus[task.id] ??
      (task.status === 'revision_requested'
        ? 'in_progress'
        : isLockedStatus(task.status)
          ? 'in_review'
          : (task.status as ContributorStatus));
    const driveUrl = (draftDriveUrl[task.id] ?? task.deliverable_drive_url ?? '').trim();

    setErrorMsg(null);
    setSuccessMsg(null);
    setActiveTaskId(task.id);

    startTransition(async () => {
      const res = await updateMyDeskTaskStatusAction({
        taskId: task.id,
        workId: task.work_id,
        status: nextStatus,
        deliverableDriveUrl: driveUrl || null,
      });

      setActiveTaskId(null);

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to update task status.');
        return;
      }

      setTasks((prev) => prev.map((item) => (item.id === task.id ? res.data! : item)));
      setSuccessMsg(`Updated "${task.title}" to ${res.data.status.replace(/_/g, ' ')}.`);
    });
  }

  function handleAddNote(event: React.FormEvent, task: WorkTaskItem): void {
    event.preventDefault();
    const noteBody = (draftNotes[task.id] ?? '').trim();
    if (!noteBody) return;

    setErrorMsg(null);
    setSuccessMsg(null);
    setActiveTaskId(task.id);

    startTransition(async () => {
      const res = await addTaskInternalNoteAction({
        taskId: task.id,
        workId: task.work_id,
        internalNote: noteBody,
      });

      setActiveTaskId(null);

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to add internal note.');
        return;
      }

      setNotes((prev) => [...prev, res.data!]);
      setDraftNotes((prev) => ({ ...prev, [task.id]: '' }));
      setSuccessMsg('Internal agency note posted.');
    });
  }

  return (
    <div>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>My Delivery Desk</h1>
          <p className={styles.pageSubtitle}>
            Assigned Hub deliverables, Google Drive handoffs, and internal squad notes.
          </p>
        </div>
        <div className={styles.summaryStrip}>
          <div className={styles.summaryStat}>
            <span className={styles.summaryLabel}>Projects</span>
            <span className={styles.summaryValue}>{tasksByWork.size}</span>
          </div>
          <div className={styles.summaryStat}>
            <span className={styles.summaryLabel}>Active</span>
            <span className={styles.summaryValue}>{pendingReviewCount}</span>
          </div>
          <div className={styles.summaryStat}>
            <span className={styles.summaryLabel}>Signed Off</span>
            <span className={styles.summaryValue}>{approvedCount}</span>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className={styles.alertBanner}>
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div role="status" className={styles.successBanner}>
          {successMsg}
        </div>
      )}

      {tasks.length === 0 ? (
        <section className={styles.emptyState}>
          <h2 className={styles.emptyTitle}>No assigned deliverables yet</h2>
          <p className={styles.emptyBody}>
            When a Project Manager assigns tasks to your squad seat, they will appear here.
          </p>
        </section>
      ) : (
        <div className={styles.projectList}>
          {Array.from(tasksByWork.entries()).map(([workId, workTasks]) => {
            const project = projectMap.get(workId);
            return (
              <section key={workId} className={styles.projectSection}>
                <header className={styles.projectHeader}>
                  <div>
                    <div className={styles.projectCode}>
                      {project?.project_code ?? 'HUB-WORK'}
                    </div>
                    <h2 className={styles.projectName}>
                      {project?.client_display_name ?? 'Assigned Project'}
                      {project?.company ? ` · ${project.company}` : ''}
                    </h2>
                  </div>
                  <div className={styles.projectMeta}>
                    <span>Stage: {project?.delivery_stage.replace(/_/g, ' ') ?? 'active'}</span>
                    <span>•</span>
                    <span>{project?.client_progress_percent ?? 0}% complete</span>
                  </div>
                </header>

                <div className={styles.taskList}>
                  {workTasks.map((task) => {
                    const locked = isLockedStatus(task.status);
                    const selectedStatus: ContributorStatus =
                      draftStatus[task.id] ??
                      (task.status === 'revision_requested'
                        ? 'in_progress'
                        : locked
                          ? 'in_review'
                          : (task.status as ContributorStatus));
                    const driveValue =
                      draftDriveUrl[task.id] ?? task.deliverable_drive_url ?? '';
                    const taskNotes = notes.filter((n) => n.task_id === task.id);
                    const isSavingThis = isPending && activeTaskId === task.id;

                    return (
                      <article key={task.id} className={styles.taskRow}>
                        <div className={styles.taskRowTop}>
                          <div>
                            <h3 className={styles.taskTitle}>{task.title}</h3>
                            <div className={styles.taskMetaLine}>
                              <span>
                                Milestone: {getMilestoneTitle(project, task.milestone_id)}
                              </span>
                              <span>•</span>
                              <span>Current: {task.status.replace(/_/g, ' ')}</span>
                              {task.due_date && (
                                <>
                                  <span>•</span>
                                  <span>Due {task.due_date.slice(0, 10)}</span>
                                </>
                              )}
                            </div>
                          </div>

                          {locked && (
                            <span className={styles.lockedBadge}>
                              {task.status === 'completed' ? 'Completed (Locked)' : 'Client Approved (Locked)'}
                            </span>
                          )}
                        </div>

                        {(task.description?.trim() || task.client_summary?.trim()) && (
                          <div className={styles.taskBrief}>
                            {task.description?.trim() && (
                              <div className={styles.briefField}>
                                <span className={styles.briefLabel}>Task Brief</span>
                                <p className={styles.briefText}>{task.description.trim()}</p>
                              </div>
                            )}
                            {task.client_summary?.trim() && (
                              <div className={styles.briefField}>
                                <span className={styles.briefLabel}>Client Summary</span>
                                <p className={styles.briefText}>{task.client_summary.trim()}</p>
                              </div>
                            )}
                          </div>
                        )}

                        {task.revision_feedback && (
                          <div role="note" className={styles.alertBanner}>
                            <strong>Client Revision Request:</strong> {task.revision_feedback}
                          </div>
                        )}

                        {task.deliverable_drive_url?.trim() &&
                          isSafeHttpUrl(task.deliverable_drive_url.trim()) && (
                            <div className={styles.deliverableLinkRow}>
                              <a
                                href={task.deliverable_drive_url.trim()}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={styles.deliverableLink}
                              >
                                Open Submitted Deliverable ↗
                              </a>
                            </div>
                          )}

                        {!locked && (
                          <div className={styles.taskControls}>
                            <select
                              aria-label={`Status for ${task.title}`}
                              className={styles.selectInput}
                              value={selectedStatus}
                              onChange={(e) =>
                                setDraftStatus((prev) => ({
                                  ...prev,
                                  [task.id]: e.target.value as ContributorStatus,
                                }))
                              }
                            >
                              {CONTRIBUTOR_STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>

                            <input
                              type="url"
                              aria-label={`Google Drive link for ${task.title}`}
                              className={styles.urlInput}
                              placeholder="https://drive.google.com/file/d/... (optional)"
                              value={driveValue}
                              onChange={(e) =>
                                setDraftDriveUrl((prev) => ({
                                  ...prev,
                                  [task.id]: e.target.value,
                                }))
                              }
                            />

                            <button
                              type="button"
                              className={styles.saveBtn}
                              disabled={isSavingThis}
                              onClick={() => handleSaveTask(task)}
                            >
                              {isSavingThis ? 'Saving...' : 'Update Deliverable'}
                            </button>
                          </div>
                        )}

                        <div className={styles.notesPanel}>
                          {taskNotes.length > 0 &&
                            taskNotes.map((note) => (
                              <div key={note.id} className={styles.noteItem}>
                                <strong>Agency Note:</strong> {note.internal_note}{' '}
                                <span className={styles.noteTimestamp}>
                                  ({note.created_at.slice(0, 10)})
                                </span>
                              </div>
                            ))}

                          <form
                            className={styles.noteForm}
                            onSubmit={(e) => handleAddNote(e, task)}
                          >
                            <input
                              type="text"
                              aria-label={`Internal agency note for ${task.title}`}
                              className={styles.noteInput}
                              placeholder="Add internal agency note (hidden from client)..."
                              value={draftNotes[task.id] ?? ''}
                              onChange={(e) =>
                                setDraftNotes((prev) => ({
                                  ...prev,
                                  [task.id]: e.target.value,
                                }))
                              }
                              maxLength={2000}
                            />
                            <button
                              type="submit"
                              className={styles.saveBtn}
                              disabled={isSavingThis || !(draftNotes[task.id] ?? '').trim()}
                            >
                              Post Note
                            </button>
                          </form>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
