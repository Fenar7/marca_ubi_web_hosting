/**
 * @file page.tsx
 * @description Server page for `/admin/hub-inbox`. Uses the authenticated SSR client
 *              (`createClient()`) so PostgreSQL RLS strictly isolates `super_admin_only`
 *              escalations (`0` rows to Project Managers) into the Super-Admin-exclusive
 *              Confidential Executive Escalations section.
 * @module app/admin/(workspace)/hub-inbox/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import { redirect } from 'next/navigation';
import { createClient, getCachedCallerProfile } from '@/app/lib/supabase/server';
import { isCrmWriteRole } from '@/app/lib/team-permissions-config';
import type { HubEscalationItem } from '@/types/client-hub';
import {
  HubInboxClient,
  type HubDlpIncidentRow,
  type HubInboxProjectSummary,
} from './HubInboxClient';

export const dynamic = 'force-dynamic';

export default async function HubInboxPage(): Promise<React.ReactElement> {
  const { user, profile } = await getCachedCallerProfile();
  if (!user || !profile || profile.status !== 'active') {
    redirect('/admin/login?next=%2Fadmin%2Fhub-inbox');
  }

  if (!isCrmWriteRole(profile.role)) {
    redirect('/admin');
  }

  const isSuperAdmin = profile.role === 'admin';
  const supabase = await createClient();

  let escQuery = supabase
    .from('hub_escalations')
    .select('*')
    .order('sla_due_at', { ascending: true })
    .limit(100);
  if (!isSuperAdmin) {
    escQuery = escQuery.neq('target_scope', 'super_admin_only');
  }

  const [escRes, incRes, projRes] = await Promise.all([
    escQuery,
    supabase
      .from('hub_dlp_incidents')
      .select(
        'id, work_id, channel_id, message_id, detection_layer, incident_type, action_taken, raw_excerpt, matched_pattern, reviewed_at, review_notes, created_at'
      )
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('hub_projects_safe')
      .select('work_id, project_code, client_display_name')
      .limit(100),
  ]);

  return (
    <HubInboxClient
      isSuperAdmin={profile.role === 'admin'}
      initialEscalations={(escRes.data ?? []) as HubEscalationItem[]}
      initialIncidents={(incRes.data ?? []) as HubDlpIncidentRow[]}
      projects={(projRes.data ?? []) as HubInboxProjectSummary[]}
    />
  );
}
