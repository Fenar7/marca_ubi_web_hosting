'use client';

/**
 * @file WorkTasksAccordion.tsx
 * @description Milestone-grouped `work_tasks` accordion for Works Detail Governance.
 *              Allows Super Admins & Managers to create tasks linked to project milestones,
 *              assign squad contributors, toggle client visibility, and post agency-only
 *              internal notes (`hub_task_internal_notes`).
 * @module admin/works/components/WorkTasksAccordion
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  addTaskInternalNoteAction,
  upsertWorkTaskAction,
} from '@/app/actions/client-hub-tasks';
import type {
  HubTaskInternalNoteItem,
  WorkMemberItem,
  WorkTaskItem,
  WorkTaskStatus,
} from '@/types/client-hub';
import type { AllProfileRole, ClientWorkMilestone } from '@/types/crm';
import styles from './WorkTasksAccordion.module.scss';

export interface WorkTasksAccordionProps {
  workId: string;
  userId: string;
  userRole: AllProfileRole;
  milestones: ClientWorkMilestone[];
  members: WorkMemberItem[];
  initialTasks: WorkTaskItem[];
  initialNotes: HubTaskInternalNoteItem[];
}

export function WorkTasksAccordion({
  workId,
  userId,
  userRole,
  milestones,
  members,
  initialTasks,
  initialNotes,
}: WorkTasksAccordionProps): React.ReactElement {
  const router = useRouter();
  const [tasks, setTasks] = useState<WorkTaskItem[]>(initialTasks);
  const [notes, setNotes] = useState<HubTaskInternalNoteItem[]>(initialNotes);
  const [title, setTitle] = useState('');
  const [milestoneId, setMilestoneId] = useState(milestones[0]?.id ?? 'general');
  const [assigneeId, setAssigneeId] = useState('');
  const [status, setStatus] = useState<WorkTaskStatus>('todo');
  const [isClientVisible, setIsClientVisible] = useState(true);
  const [driveUrl, setDriveUrl] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState<WorkTaskStatus>('todo');
  const [editAssigneeId, setEditAssigneeId] = useState('');
  const [editDriveUrl, setEditDriveUrl] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editClientVisible, setEditClientVisible] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const isProjectManager = members.some(
    (m) => m.user_id === userId && m.member_role === 'manager' && m.status === 'active'
  );
  const canManageTasks = userRole === 'admin' || isProjectManager;
  const internalSquadMembers = members.filter(
    (m) =>
      m.status === 'active' &&
      (m.member_role === 'manager' || m.member_role === 'employee' || m.member_role === 'freelancer')
  );

  function handleCreateTask(event: React.FormEvent): void {
    event.preventDefault();
    if (!title.trim()) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await upsertWorkTaskAction({
        workId,
        milestoneId: milestoneId || 'general',
        assigneeId: assigneeId || null,
        title: title.trim(),
        status,
        isClientVisible,
        deliverableDriveUrl: driveUrl.trim() || null,
        dueDate: dueDate || null,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to create Hub task.');
        return;
      }

      setTasks((prev) => [res.data!, ...prev]);
      setTitle('');
      setDriveUrl('');
      setDueDate('');
      setSuccessMsg(`Created task "${res.data.title}".`);
      router.refresh();
    });
  }

  function startEditingTask(task: WorkTaskItem): void {
    setEditingTaskId(task.id);
    setEditStatus(task.status);
    setEditAssigneeId(task.assignee_id ?? '');
    setEditDriveUrl(task.deliverable_drive_url ?? '');
    setEditDueDate(task.due_date ? task.due_date.slice(0, 10) : '');
    setEditClientVisible(task.is_client_visible);
    setErrorMsg(null);
    setSuccessMsg(null);
  }

  function handleSaveTaskEdit(event: React.FormEvent, task: WorkTaskItem): void {
    event.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await upsertWorkTaskAction({
        taskId: task.id,
        workId,
        milestoneId: task.milestone_id,
        assigneeId: editAssigneeId || null,
        title: task.title,
        status: editStatus,
        isClientVisible: editClientVisible,
        deliverableDriveUrl: editDriveUrl.trim() || null,
        dueDate: editDueDate || null,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to update task.');
        return;
      }

      setTasks((prev) => prev.map((t) => (t.id === task.id ? res.data! : t)));
      setEditingTaskId(null);
      setSuccessMsg(`Updated "${res.data.title}".`);
      router.refresh();
    });
  }

  function handlePostNote(event: React.FormEvent, taskId: string): void {
    event.preventDefault();
    const internalNote = (draftNotes[taskId] ?? '').trim();
    if (!internalNote) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    startTransition(async () => {
      const res = await addTaskInternalNoteAction({
        taskId,
        workId,
        internalNote,
      });

      if (!res.success || !res.data) {
        setErrorMsg(res.error ?? 'Failed to post internal note.');
        return;
      }

      setNotes((prev) => [...prev, res.data!]);
      setDraftNotes((prev) => ({ ...prev, [taskId]: '' }));
      setSuccessMsg('Posted internal agency note.');
    });
  }

  const milestoneBuckets = milestones.length > 0 ? milestones : [{ id: 'general', title: 'General Deliverables', status: 'pending' as const }];

  return (
    <section className={styles.panel} aria-labelledby="work-tasks-heading">
      <div className={styles.header}>
        <div>
          <h2 id="work-tasks-heading" className={styles.title}>
            Deliverable Tasks &amp; Client Sign-Off Queue
          </h2>
          <p className={styles.subtitle}>
            Tasks grouped by milestone; internal notes remain strictly hidden from clients.
          </p>
        </div>
      </div>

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

      {canManageTasks && (
        <form onSubmit={handleCreateTask} className={styles.createForm}>
          <input
            type="text"
            required
            aria-label="New task title"
            className={styles.input}
            placeholder="Deliverable task title..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />

          <select
            aria-label="Milestone"
            className={styles.select}
            value={milestoneId}
            onChange={(e) => setMilestoneId(e.target.value)}
          >
            {milestoneBuckets.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>

          <select
            aria-label="Assignee"
            className={styles.select}
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
          >
            <option value="">Unassigned</option>
            {internalSquadMembers.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.public_display_alias} ({m.member_role})
              </option>
            ))}
          </select>

          <select
            aria-label="Initial status"
            className={styles.select}
            value={status}
            onChange={(e) => setStatus(e.target.value as WorkTaskStatus)}
          >
            <option value="todo">To Do</option>
            <option value="in_progress">In Progress</option>
            <option value="in_review">Internal Review</option>
            <option value="client_approval">Ready for Client Approval</option>
          </select>

          <input
            type="url"
            aria-label="Google Drive URL"
            className={styles.input}
            placeholder="https://drive.google.com/..."
            value={driveUrl}
            onChange={(e) => setDriveUrl(e.target.value)}
          />

          <input
            type="date"
            aria-label="Due date"
            className={styles.input}
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />

          <label className={styles.checkLabel}>
            <input
              type="checkbox"
              checked={isClientVisible}
              onChange={(e) => setIsClientVisible(e.target.checked)}
            />
            <span>Client Visible</span>
          </label>

          <button type="submit" className={styles.primaryBtn} disabled={isPending}>
            {isPending ? 'Adding...' : 'Add Deliverable Task'}
          </button>
        </form>
      )}

      {milestoneBuckets.map((milestone) => {
        const bucketTasks = tasks.filter((t) => t.milestone_id === milestone.id);
        return (
          <details key={milestone.id} className={styles.accordionGroup} open>
            <summary className={styles.accordionSummary}>
              <span>{milestone.title}</span>
              <span className={styles.statusBadge}>{bucketTasks.length} tasks</span>
            </summary>

            <div className={styles.taskStack}>
              {bucketTasks.length === 0 ? (
                <div className={styles.taskCard}>
                  <span className={styles.subtitle}>No tasks under this milestone yet.</span>
                </div>
              ) : (
                bucketTasks.map((task) => {
                  const taskNotes = notes.filter((n) => n.task_id === task.id);
                  return (
                    <div key={task.id} className={styles.taskCard}>
                      <div className={styles.taskTop}>
                        <h3 className={styles.taskTitle}>{task.title}</h3>
                        <div className={styles.taskTopActions}>
                          <span className={styles.statusBadge}>
                            {task.status.replace(/_/g, ' ')}
                          </span>
                          {canManageTasks && (
                            <button
                              type="button"
                              className={styles.editBtn}
                              onClick={() =>
                                editingTaskId === task.id
                                  ? setEditingTaskId(null)
                                  : startEditingTask(task)
                              }
                            >
                              {editingTaskId === task.id ? 'Cancel' : 'Edit'}
                            </button>
                          )}
                        </div>
                      </div>
                      {editingTaskId === task.id && canManageTasks && (
                        <form
                          className={styles.editRow}
                          onSubmit={(e) => handleSaveTaskEdit(e, task)}
                        >
                          <select
                            aria-label={`Edit status for ${task.title}`}
                            className={styles.select}
                            value={editStatus}
                            onChange={(e) => setEditStatus(e.target.value as WorkTaskStatus)}
                          >
                            <option value="todo">To Do</option>
                            <option value="in_progress">In Progress</option>
                            <option value="in_review">Internal Review</option>
                            <option value="client_approval">Ready for Client Approval</option>
                            <option value="completed">Completed</option>
                          </select>

                          <select
                            aria-label={`Edit assignee for ${task.title}`}
                            className={styles.select}
                            value={editAssigneeId}
                            onChange={(e) => setEditAssigneeId(e.target.value)}
                          >
                            <option value="">Unassigned</option>
                            {internalSquadMembers.map((m) => (
                              <option key={m.user_id} value={m.user_id}>
                                {m.public_display_alias} ({m.member_role})
                              </option>
                            ))}
                          </select>

                          <input
                            type="url"
                            aria-label={`Edit Drive link for ${task.title}`}
                            className={styles.input}
                            placeholder="https://drive.google.com/..."
                            value={editDriveUrl}
                            onChange={(e) => setEditDriveUrl(e.target.value)}
                          />

                          <input
                            type="date"
                            aria-label={`Edit due date for ${task.title}`}
                            className={styles.input}
                            value={editDueDate}
                            onChange={(e) => setEditDueDate(e.target.value)}
                          />

                          <label className={styles.checkLabel}>
                            <input
                              type="checkbox"
                              checked={editClientVisible}
                              onChange={(e) => setEditClientVisible(e.target.checked)}
                            />
                            <span>Client Visible</span>
                          </label>

                          <button type="submit" className={styles.primaryBtn} disabled={isPending}>
                            {isPending ? 'Saving...' : 'Save Changes'}
                          </button>
                        </form>
                      )}
                      <div className={styles.taskMeta}>
                        <span>Assignee: {task.assignee_alias ?? 'Unassigned'}</span>
                        <span>• {task.is_client_visible ? 'Client Visible' : 'Internal Only'}</span>
                        {task.due_date && <span>• Due {task.due_date.slice(0, 10)}</span>}
                        {task.deliverable_drive_url && (
                          <a
                            href={task.deliverable_drive_url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Drive Link
                          </a>
                        )}
                      </div>

                      <div className={styles.notesBox}>
                        {taskNotes.map((n) => (
                          <div key={n.id} className={styles.noteLine}>
                            <strong>Internal Note:</strong> {n.internal_note}
                          </div>
                        ))}
                        <form
                          className={styles.noteForm}
                          onSubmit={(e) => handlePostNote(e, task.id)}
                        >
                            <input
                              type="text"
                              aria-label={`Internal note for ${task.title}`}
                              className={`${styles.input} ${styles.noteInput}`}
                              placeholder="Add agency-only note..."
                            value={draftNotes[task.id] ?? ''}
                            onChange={(e) =>
                              setDraftNotes((prev) => ({
                                ...prev,
                                [task.id]: e.target.value,
                              }))
                            }
                          />
                          <button
                            type="submit"
                            className={styles.primaryBtn}
                            disabled={isPending || !(draftNotes[task.id] ?? '').trim()}
                          >
                            Note
                          </button>
                        </form>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </details>
        );
      })}
    </section>
  );
}
