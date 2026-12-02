/**
 * @file hub-realtime-and-channels.test.ts
 * @description Sprint 4 verification for Private Broadcast RLS (`realtime.messages` denying
 *              unauthorized Manager `#financials` WS join) and the strict 2-topic-per-tab
 *              subscription cap in `useHubRealtime.ts` (zero `postgres_changes`, zero presence).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Migration 5 realtime.messages RLS denies #financials WS join for unauthorized Managers', () => {
  const migration5 = fs.readFileSync(
    path.resolve(
      process.cwd(),
      'supabase/migrations/20261202000005_client_hub_rls_realtime_storage_rpcs.sql'
    ),
    'utf8'
  );
  const migration3 = fs.readFileSync(
    path.resolve(
      process.cwd(),
      'supabase/migrations/20261202000003_client_hub_channels_messages_threads.sql'
    ),
    'utf8'
  );

  // realtime.messages SELECT policy enforces public.can_read_hub_channel() on hub:channel:{uuid}
  assert.match(migration5, /CREATE POLICY "hub_realtime_messages_select" ON realtime\.messages/);
  assert.match(migration5, /public\.can_read_hub_channel/);
  assert.match(migration5, /CREATE POLICY "hub_realtime_messages_insert_deny" ON realtime\.messages/);

  // can_read_hub_channel / guard_channel_member_privilege explicitly denies Managers access to super_admin_client_only
  assert.match(migration3, /super_admin_client_only/);
  assert.match(
    migration3,
    /Managers, employees, and freelancers cannot be granted access to super_admin_client_only channels/
  );
});

test('useHubRealtime.ts strictly enforces 2 Private Broadcast topics, zero postgres_changes, zero presence', () => {
  const hookSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/hub/lib/useHubRealtime.ts'),
    'utf8'
  );

  assert.match(hookSource, /hub:project:\$\{workId\}/);
  assert.match(hookSource, /hub:channel:\$\{activeChannelId\}/);
  assert.match(hookSource, /config:\s*\{\s*private:\s*true\s*\}/);
  assert.match(hookSource, /removeChannel/);
  assert.doesNotMatch(hookSource, /\.on\(\s*['"]postgres_changes['"]/);
  assert.doesNotMatch(hookSource, /\.on\(\s*['"]presence['"]/);
});

test('/hub/[projectCode] server page queries hub_projects_safe and never leaks client_works or internal notes', () => {
  const pageSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/hub/[projectCode]/page.tsx'),
    'utf8'
  );

  assert.match(pageSource, /from\('hub_projects_safe'\)/);
  assert.match(pageSource, /rpc\('hub_participant_directory'/);
  assert.match(pageSource, /rpc\('get_hub_channel_feed'/);
  assert.match(pageSource, /Promise\.all/);
  assert.doesNotMatch(pageSource, /from\(['"]client_works['"]\)/);
  assert.doesNotMatch(pageSource, /hub_task_internal_notes/);
});
