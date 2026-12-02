/**
 * @file page.tsx
 * @description Server page for `/admin/my-desk`. Queries ONLY `work_tasks` assigned to the
 *              authenticated contributor, `hub_projects_safe` (zero commercial fields), and
 *              `hub_task_internal_notes` via `Promise.all`. Never queries `client_works`.
 * @module admin/my-desk/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import { redirect } from 'next/navigation';
import { createClient, getCachedCallerProfile } from '@/app/lib/supabase/server';
import { getAdminClient } from '@/app/lib/supabase/admin';
import type {
  HubTaskInternalNoteItem,
  WorkTaskItem,
} from '@/types/client-hub';
import { MyDeskClient, type MyDeskProjectSummary } from './MyDeskClient';

export const dynamic = 'force-dynamic';

export default async function MyDeskPage(): Promise<React.ReactElement> {
  const { user, profile } = await getCachedCallerProfile();
  if (!user || !profile) {
    redirect('/admin/login?next=%2Fadmin%2Fmy-desk');
  }

  // Query via user-scoped client first; fallback to strict user.id filter on admin client for
  // internal notes if needed while keeping zero commercial data exposure.
  const supabase = await createClient();
  const { data: rawTasks, error: tasksErr } = await supabase
    .from('work_tasks')
    .select(
      'id, work_id, milestone_id, assignee_id, assignee_alias, title, description, status, is_client_visible, client_summary, deliverable_drive_url, brand_assets_meta, revision_feedback, sort_order, due_date, client_approved_at, completed_at, created_at, updated_at'
    )
    .eq('assignee_id', user.id)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });

  if (tasksErr) {
    console.error('[MyDeskPage] Failed to load assigned tasks:', tasksErr.message);
  }

  const tasks = (rawTasks ?? []) as WorkTaskItem[];
  const workIds = Array.from(new Set(tasks.map((t) => t.work_id)));
  const taskIds = tasks.map((t) => t.id);

  let projects: MyDeskProjectSummary[] = [];
  let notes: HubTaskInternalNoteItem[] = [];

  if (workIds.length > 0 && taskIds.length > 0) {
    const adminClient = getAdminClient();
    const [projectsRes, notesRes] = await Promise.all([
      adminClient
        .from('hub_projects_safe')
        .select(
          'work_id, project_code, client_display_name, company, delivery_stage, client_progress_percent, milestones'
        )
        .in('work_id', workIds),
      supabase
        .from('hub_task_internal_notes')
        .select('id, task_id, work_id, author_id, internal_note, created_at')
        .in('task_id', taskIds)
        .order('created_at', { ascending: true }),
    ]);

    projects = (projectsRes.data ?? []) as MyDeskProjectSummary[];
    notes = (notesRes.data ?? []) as HubTaskInternalNoteItem[];
  }

  return (
    <MyDeskClient
      initialProjects={projects}
      initialTasks={tasks}
      initialNotes={notes}
    />
  );
}
