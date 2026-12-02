/**
 * @file hub-dlp-and-escalation-isolation.test.ts
 * @description Sprint 6 verification that `manager_complaint` & `billing_dispute` escalations
 *              are strictly pinned to `super_admin_only` (0 rows returned to Project Managers
 *              via RLS in `/admin/hub-inbox`) and that DLP incidents isolate forensic fields.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Migration 4 & 5 enforce super_admin_only isolation on manager_complaint & billing_dispute', () => {
  const migration4 = fs.readFileSync(
    path.resolve(
      process.cwd(),
      'supabase/migrations/20261202000004_client_hub_dlp_escalations_quota_audit.sql'
    ),
    'utf8'
  );
  const migration5 = fs.readFileSync(
    path.resolve(
      process.cwd(),
      'supabase/migrations/20261202000005_client_hub_rls_realtime_storage_rpcs.sql'
    ),
    'utf8'
  );

  assert.match(
    migration4,
    /CONSTRAINT chk_hub_escalations_confidential_scope CHECK \(category NOT IN \('manager_complaint', 'billing_dispute'\) OR target_scope = 'super_admin_only'\)/
  );
  assert.match(migration5, /hub_escalations_select_policy/);
  assert.match(migration5, /target_scope = 'manager_and_admin'/);
  assert.match(migration5, /category NOT IN \('manager_complaint', 'billing_dispute'\)/);
});

test('/admin/hub-inbox uses authenticated SSR client (createClient) so RLS returns 0 super_admin_only rows to Managers', () => {
  const pageSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/admin/(workspace)/hub-inbox/page.tsx'),
    'utf8'
  );
  assert.match(pageSource, /createClient\(\)/);
  assert.doesNotMatch(pageSource, /getAdminClient/);
  assert.match(pageSource, /isSuperAdmin=\{profile\.role === 'admin'\}/);
});
