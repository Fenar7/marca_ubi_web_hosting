/**
 * @file verify-hub-sprint-0.ts
 * @description 4-Block Senior CTO Delivery Gate Verifier for Client Hub Sprint 0
 *              (Security Baseline, Edge Partition Firewall & Positive Role Guards).
 *              Block 1: Deliverable Presence & Next.js 16 Server Action Boundaries
 *              Block 2: Static Anti-Slop, Positive Allowlist & Migration Contract Scan
 *              Block 3: Live PostgreSQL Migration 1 Deployment + Multi-Role Isolation Matrix + Unit Tests
 *              Block 4: Strict TypeScript Typecheck & Scoped ESLint Zero-Warnings Check
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

function assertCondition(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`[SPRINT-0 GATE FAILED] ${message}`);
  }
}

function runCommand(command: string, label: string): void {
  console.log(`\n[EXEC] ${label}: ${command}`);
  execSync(command, { stdio: 'inherit' });
}

async function verifyMigration1InPostgres(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  assertCondition(Boolean(connectionString), 'DATABASE_URL must be configured in .env.local');

  const client = new pg.Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  console.log('[DB] Connected to PostgreSQL for Migration 1 deployment & isolation matrix.');

  const testIds = {
    admin: randomUUID(),
    salesExec: randomUUID(),
    viewer: randomUUID(),
    client: randomUUID(),
    employee: randomUUID(),
    freelancer: randomUUID(),
  };
  const workFixtureIds: { leadId?: string; unassignedLeadId?: string; workId?: string } = {};

  try {
    // Serialize with other DB suites using dedicated session advisory lock
    await client.query('SELECT pg_advisory_lock(881020260);');

    const migrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261202000001_client_hub_identity_and_crm_isolation.sql'),
      'utf8'
    );
    await client.query(migrationSql);
    console.log('  [PASS] Applied Migration 20261202000001 cleanly.');

    // Verify helper functions security attributes and execution ACLs
    const fnRes = await client.query(`
      SELECT
        proname,
        prosecdef,
        provolatile,
        array_to_string(proconfig, ',') AS cfg,
        COALESCE(array_to_string(proacl, ','), '') AS acl,
        has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND proname IN (
          'is_super_admin',
          'is_active_crm_staff',
          'is_active_profile_self',
          'self_update_preserves_locked_fields',
          'current_user_role',
          'current_user_has_tab',
          'validate_client_isolation',
          'batch_update_lead_status',
          'inquiry_staff_role',
          'inquiry_can_access_leads',
          'get_works_workspace_summary'
        )
      ORDER BY proname;
    `);
    assertCondition(fnRes.rows.length === 11, `All 11 Sprint 0 security functions must exist, got ${fnRes.rows.length}`);
    for (const row of fnRes.rows) {
      assertCondition(String(row.cfg).includes('search_path='), `${row.proname} must pin search_path`);
      assertCondition(row.anon_exec === false, `${row.proname} must revoke EXECUTE from anon/PUBLIC`);
      if (['is_super_admin', 'is_active_crm_staff', 'is_active_profile_self', 'current_user_role', 'current_user_has_tab'].includes(row.proname)) {
        assertCondition(row.prosecdef === true && row.provolatile === 's', `${row.proname} must be STABLE SECURITY DEFINER`);
      }
    }

    // Create isolated auth.users + public.profiles test fixtures
    const fixtures = [
      { id: testIds.admin, email: `s0_admin_${testIds.admin.slice(0, 8)}@marcaubi.test`, role: 'admin', domain: 'internal_crm' },
      { id: testIds.salesExec, email: `s0_exec_${testIds.salesExec.slice(0, 8)}@marcaubi.test`, role: 'sales_executive', domain: 'internal_crm' },
      { id: testIds.viewer, email: `s0_view_${testIds.viewer.slice(0, 8)}@marcaubi.test`, role: 'viewer', domain: 'internal_crm' },
      { id: testIds.client, email: `s0_client_${testIds.client.slice(0, 8)}@marcaubi.test`, role: 'client', domain: 'client_hub' },
      { id: testIds.employee, email: `s0_emp_${testIds.employee.slice(0, 8)}@marcaubi.test`, role: 'employee', domain: 'internal_crm' },
      { id: testIds.freelancer, email: `s0_free_${testIds.freelancer.slice(0, 8)}@marcaubi.test`, role: 'freelancer', domain: 'internal_crm' },
    ];

    for (const fx of fixtures) {
      await client.query(
        `INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
         VALUES ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, 'test-hash', now(), $3::jsonb, '{}'::jsonb, now(), now())
         ON CONFLICT (id) DO NOTHING;`,
        [fx.id, fx.email, JSON.stringify({ role: fx.role, account_domain: fx.domain, status: 'active' })]
      );
      await client.query(
        `INSERT INTO public.profiles (id, email, full_name, role, account_domain, status, allowed_tabs)
         VALUES ($1, $2, $3, $4, $5, 'active', CASE WHEN $4 = 'admin' THEN ARRAY['command_center','leads','deals','works','tasks','users','analytics','ingestion','settings'] ELSE '{}'::TEXT[] END)
         ON CONFLICT (id) DO NOTHING;`,
        [fx.id, fx.email, `Sprint0 ${fx.role}`, fx.role, fx.domain]
      );
    }

    // Test 1: Elevated feature_permissions on client must raise SQLSTATE 23514
    let clientEscalationBlocked = false;
    try {
      await client.query(
        `UPDATE public.profiles SET feature_permissions = '{"can_view_financials": true}'::jsonb WHERE id = $1;`,
        [testIds.client]
      );
    } catch (err: unknown) {
      clientEscalationBlocked = (err as { code?: string }).code === '23514';
    }
    assertCondition(clientEscalationBlocked, 'validate_client_isolation must block elevated feature_permissions for client (23514)');

    // Test 2: Granting CRM allowed_tabs to employee must raise SQLSTATE 23514
    let employeeTabsBlocked = false;
    try {
      await client.query(
        `UPDATE public.profiles SET allowed_tabs = ARRAY['leads']::TEXT[] WHERE id = $1;`,
        [testIds.employee]
      );
    } catch (err: unknown) {
      employeeTabsBlocked = (err as { code?: string }).code === '23514';
    }
    assertCondition(employeeTabsBlocked, 'validate_client_isolation must block CRM allowed_tabs for employee (23514)');

    // Helper for running authenticated RLS checks
    const queryAs = async (uid: string, sql: string) => {
      await client.query('BEGIN;');
      try {
        await client.query('SET LOCAL ROLE authenticated;');
        await client.query(`SELECT set_config('request.jwt.claims', $1, true);`, [
          JSON.stringify({ sub: uid, role: 'authenticated' }),
        ]);
        const result = await client.query(sql);
        await client.query('COMMIT;');
        return result;
      } catch (err) {
        await client.query('ROLLBACK;');
        throw err;
      }
    };

    // Test 3: Client, Employee & Freelancer receive 0 rows on crm_team_directory, lead_sources, funnel_statuses, agency_settings
    for (const isolatedId of [testIds.client, testIds.employee, testIds.freelancer]) {
      for (const table of ['crm_team_directory', 'lead_sources', 'funnel_statuses', 'agency_settings']) {
        const res = await queryAs(isolatedId, `SELECT count(*)::int AS cnt FROM public.${table};`);
        assertCondition(
          res.rows[0].cnt === 0,
          `Isolated role ${isolatedId} must read 0 rows from public.${table}, got ${res.rows[0].cnt}`
        );
      }

      // Active commercial CRM staff can still read lead_sources & crm_team_directory
      const adminDir = await queryAs(testIds.admin, `SELECT public.is_active_crm_staff() AS ok;`);
      assertCondition(adminDir.rows[0].ok === true, 'is_active_crm_staff() must return true for active admin');
    }

    // Test 4: Self-update allows mutable display fields (full_name) without 42P17 recursion, while WITH CHECK blocks tampering (42501)
    await queryAs(
      testIds.client,
      `UPDATE public.profiles SET full_name = 'Sprint0 Client Updated' WHERE id = '${testIds.client}';`
    );

    for (const colExpr of [
      `client_temp_password_expires_at = now() + interval '30 days'`,
      `last_login_at = now() - interval '10 days'`,
      `email = 'tampered@marcaubi.test'`,
      `job_title = 'Forcibly Elevated'`,
    ]) {
      let rlsBlocked = false;
      try {
        await queryAs(
          testIds.client,
          `UPDATE public.profiles SET ${colExpr} WHERE id = '${testIds.client}';`
        );
      } catch (err: unknown) {
        rlsBlocked = (err as { code?: string }).code === '42501';
      }
      assertCondition(rlsBlocked, `profiles_update_policy WITH CHECK must raise 42501 for client altering ${colExpr}`);
    }

    // Test 5: Non-object JSONB feature_permissions ('null'::jsonb, '[]'::jsonb) must fail CHECK (23514) without 22023 crash
    for (const invalidJson of [`'null'::jsonb`, `'[]'::jsonb`]) {
      let jsonRejected = false;
      try {
        await client.query(
          `UPDATE public.profiles SET feature_permissions = ${invalidJson} WHERE id = $1;`,
          [testIds.viewer]
        );
      } catch (err: unknown) {
        jsonRejected = (err as { code?: string }).code === '23514';
      }
      assertCondition(jsonRejected, `Non-object JSONB ${invalidJson} must raise 23514 CHECK violation`);
    }

    // Test 6: Cross-role downgrade from sales_manager (with CRM tabs/features) -> employee -> client must auto-scrub cleanly
    const tempDowngradeId = randomUUID();
    try {
      await client.query(
        `INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
         VALUES ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, 'test-hash', now(), '{"role":"sales_manager","account_domain":"internal_crm"}'::jsonb, '{}'::jsonb, now(), now());`,
        [tempDowngradeId, `s0_downgrade_${tempDowngradeId.slice(0, 8)}@marcaubi.test`]
      );
      await client.query(
        `INSERT INTO public.profiles (id, email, full_name, role, account_domain, status, allowed_tabs, feature_permissions)
         VALUES ($1, $2, 'Downgrade Probe', 'sales_manager', 'internal_crm', 'active', ARRAY['leads','deals']::TEXT[], '{"can_view_financials": true}'::jsonb);`,
        [tempDowngradeId, `s0_downgrade_${tempDowngradeId.slice(0, 8)}@marcaubi.test`]
      );
      await client.query(
        `UPDATE public.profiles SET role = 'employee' WHERE id = $1;`,
        [tempDowngradeId]
      );
      const afterEmp = await client.query(
        `SELECT role, account_domain, allowed_tabs, feature_permissions FROM public.profiles WHERE id = $1;`,
        [tempDowngradeId]
      );
      assertCondition(afterEmp.rows[0].role === 'employee', 'Downgrade to employee must succeed');
      assertCondition(afterEmp.rows[0].allowed_tabs.length === 0, 'Downgrade to employee must scrub CRM allowed_tabs');

      await client.query(
        `UPDATE public.profiles SET role = 'client', account_domain = 'client_hub' WHERE id = $1;`,
        [tempDowngradeId]
      );
      const afterClient = await client.query(
        `SELECT role, account_domain, feature_permissions FROM public.profiles WHERE id = $1;`,
        [tempDowngradeId]
      );
      assertCondition(afterClient.rows[0].role === 'client', 'Downgrade to client must succeed');
      assertCondition(afterClient.rows[0].feature_permissions.can_view_financials !== true, 'Downgrade to client must scrub elevated permissions');
    } finally {
      await client.query(`DELETE FROM public.profiles WHERE id = $1;`, [tempDowngradeId]).catch(() => {});
      await client.query(`DELETE FROM auth.users WHERE id = $1;`, [tempDowngradeId]).catch(() => {});
    }

    // Test 7: batch_update_lead_status + client_works + work_activities positive CRM allowlist enforcement
    const statusRow = await client.query(`SELECT id FROM public.funnel_statuses WHERE bucket = 'open' LIMIT 1;`);
    const sourceRow = await client.query(`SELECT id FROM public.lead_sources LIMIT 1;`);
    assertCondition(statusRow.rows.length === 1 && sourceRow.rows.length === 1, 'Baseline funnel_statuses & lead_sources must exist');
    const activeStatusId = statusRow.rows[0].id as string;
    const sourceId = sourceRow.rows[0].id as string;

    const leadInsert = await client.query(
      `INSERT INTO public.leads (lead_id, name, company, email, phone, lead_source_id, status_id, assigned_to)
       VALUES ($1, 'Sprint0 Probe Lead', 'Sprint0 Co', $2, '+97150009999', $3, $4, $5)
       RETURNING id;`,
      [`S0-PROBE-${testIds.admin.slice(0, 6)}`, `s0_lead_${testIds.admin.slice(0, 6)}@marcaubi.test`, sourceId, activeStatusId, testIds.admin]
    );
    workFixtureIds.leadId = leadInsert.rows[0].id as string;

    const unassignedInsert = await client.query(
      `INSERT INTO public.leads (lead_id, name, company, email, phone, lead_source_id, status_id, assigned_to)
       VALUES ($1, 'Sprint0 Unassigned Lead', 'Sprint0 Unassigned', $2, '+97150008888', $3, $4, NULL)
       RETURNING id;`,
      [`S0-UNAS-${testIds.admin.slice(0, 6)}`, `s0_unas_${testIds.admin.slice(0, 6)}@marcaubi.test`, sourceId, activeStatusId]
    );
    workFixtureIds.unassignedLeadId = unassignedInsert.rows[0].id as string;

    const workInsert = await client.query(
      `INSERT INTO public.client_works (lead_id, client_name, company, service_scope, account_lead_id, creative_lead_id, tech_lead_id, is_sample)
       VALUES ($1, 'Sprint0 Client', 'Sprint0 Co', 'Audit Probe', $2, $3, $4, true)
       ON CONFLICT (lead_id) DO UPDATE SET creative_lead_id = EXCLUDED.creative_lead_id, tech_lead_id = EXCLUDED.tech_lead_id
       RETURNING id;`,
      [workFixtureIds.leadId, testIds.admin, testIds.employee, testIds.freelancer]
    );
    workFixtureIds.workId = workInsert.rows[0].id as string;

    await client.query(
      `INSERT INTO public.work_activities (work_id, actor_id, event_type, metadata)
       VALUES ($1, $2, 'created', '{"probe": true}'::jsonb);`,
      [workFixtureIds.workId, testIds.admin]
    );

    for (const blockedActor of [
      { label: 'client', id: testIds.client, targetLeadId: workFixtureIds.leadId },
      { label: 'employee', id: testIds.employee, targetLeadId: workFixtureIds.leadId },
      { label: 'freelancer', id: testIds.freelancer, targetLeadId: workFixtureIds.leadId },
      { label: 'viewer', id: testIds.viewer, targetLeadId: workFixtureIds.leadId },
      { label: 'sales_executive (unassigned lead)', id: testIds.salesExec, targetLeadId: workFixtureIds.unassignedLeadId },
    ]) {
      let rpcDenied = false;
      try {
        await queryAs(
          blockedActor.id,
          `SELECT public.batch_update_lead_status(ARRAY['${blockedActor.targetLeadId}']::uuid[], '${activeStatusId}'::uuid, '${blockedActor.id}'::uuid, NULL, 'unauthorized probe');`
        );
      } catch (err: unknown) {
        rpcDenied = (err as { code?: string }).code === '42501';
      }
      assertCondition(rpcDenied, `batch_update_lead_status must raise 42501 for ${blockedActor.label}`);
    }

    for (const isolatedId of [testIds.client, testIds.employee, testIds.freelancer]) {
      for (const table of ['client_works', 'leads', 'lead_activities', 'team_audit_logs', 'inquiries']) {
        const res = await queryAs(isolatedId, `SELECT count(*)::int AS cnt FROM public.${table};`);
        assertCondition(
          res.rows[0].cnt === 0,
          `Isolated role ${isolatedId} must read 0 rows from public.${table}, got ${res.rows[0].cnt}`
        );
      }
      const waRes = await queryAs(isolatedId, `SELECT count(*)::int AS cnt FROM public.work_activities WHERE work_id = '${workFixtureIds.workId}';`);
      assertCondition(waRes.rows[0].cnt === 0, `Isolated role ${isolatedId} must read 0 rows from public.work_activities`);

      let summaryDenied = false;
      try {
        await queryAs(isolatedId, `SELECT public.get_works_workspace_summary();`);
      } catch (err: unknown) {
        summaryDenied = (err as { code?: string }).code === '42501';
      }
      assertCondition(summaryDenied, `get_works_workspace_summary must raise 42501 for isolated role ${isolatedId}`);
    }

    console.log('  [PASS] All Migration 1 constraints, triggers, RPCs, helpers & RLS isolation assertions passed.');
  } finally {
    if (workFixtureIds.workId) {
      await client.query(`DELETE FROM public.work_activities WHERE work_id = $1;`, [workFixtureIds.workId]).catch(() => {});
      await client.query(`DELETE FROM public.client_works WHERE id = $1;`, [workFixtureIds.workId]).catch(() => {});
    }
    const leadCleanupIds = [workFixtureIds.leadId, workFixtureIds.unassignedLeadId].filter(Boolean) as string[];
    if (leadCleanupIds.length > 0) {
      await client.query(`DELETE FROM public.lead_activities WHERE lead_id = ANY($1::uuid[]);`, [leadCleanupIds]).catch(() => {});
      await client.query(`DELETE FROM public.leads WHERE id = ANY($1::uuid[]);`, [leadCleanupIds]).catch(() => {});
    }
    const ids = Object.values(testIds);
    await client.query(`DELETE FROM public.profiles WHERE id = ANY($1::uuid[]);`, [ids]).catch(() => {});
    await client.query(`DELETE FROM auth.users WHERE id = ANY($1::uuid[]);`, [ids]).catch(() => {});
    await client.query('SELECT pg_advisory_unlock(881020260);').catch(() => {});
    await client.end();
  }
}

async function main(): Promise<void> {
  console.log('================================================================');
  console.log('CLIENT HUB SPRINT 0: 4-BLOCK CTO DELIVERY GATE');
  console.log('================================================================');

  // Block 1: Deliverables & Server Action Boundaries
  const requiredFiles = [
    'supabase/migrations/20261202000001_client_hub_identity_and_crm_isolation.sql',
    'src/app/lib/team-permissions-config.ts',
    'src/app/lib/auth-redirect.ts',
    'src/types/crm.ts',
    'src/proxy.ts',
    'next.config.ts',
    'tests/auth/partition_firewall.test.ts',
  ];
  for (const rel of requiredFiles) {
    assertCondition(fs.existsSync(path.resolve(process.cwd(), rel)), `Missing deliverable: ${rel}`);
  }
  runCommand('npm run test:boundaries', 'Block 1: Server Action Boundary Check');

  // Block 2: Static Zero-Slop & Positive Allowlist Scan
  const actionFiles = fs
    .readdirSync(path.resolve(process.cwd(), 'src/app/actions'))
    .filter((f) => f.endsWith('.ts'));
  for (const file of actionFiles) {
    const full = path.resolve(process.cwd(), 'src/app/actions', file);
    const text = fs.readFileSync(full, 'utf8');
    assertCondition(
      !/(?:!==|===|!=|==)\s*['"]viewer['"]/.test(text),
      `Negative viewer guard detected in src/app/actions/${file}`
    );
  }
  const sprint0TsFiles = [
    'src/proxy.ts',
    'src/types/crm.ts',
    'src/app/lib/team-permissions-config.ts',
    'src/app/lib/auth-redirect.ts',
    'src/app/actions/works.ts',
    'src/app/actions/leads.ts',
    'src/app/actions/leadInlineActions.ts',
    'src/app/actions/leadActivityActions.ts',
    'src/app/actions/schedulerActions.ts',
    'src/app/actions/stageTransitionActions.ts',
    'src/app/actions/batchLeads.ts',
    'src/app/actions/inquiries.ts',
    'src/app/api/sales-funnel/kpis/route.ts',
    'src/app/admin/(workspace)/deals/dealPresentation.ts',
    'tests/auth/partition_firewall.test.ts',
  ];
  for (const rel of sprint0TsFiles) {
    const codeNoComments = fs
      .readFileSync(path.resolve(process.cwd(), rel), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assertCondition(
      !/:\s*any\b|\bas\s+any\b|<any>|Array<any>/.test(codeNoComments),
      `Forbidden explicit 'any' type detected in ${rel}`
    );
  }
  console.log('  [PASS] Block 2: Zero negative viewer guards and zero explicit any types across Sprint 0 scope.');

  // Block 3: Live DB Migration 1 + Security Test Suites
  await verifyMigration1InPostgres();
  runCommand(
    'npx tsx --test tests/auth/partition_firewall.test.ts tests/auth/middleware_and_login.test.ts tests/unit/phase-1-database-and-permissions.test.ts tests/unit/phase-2-navigation-and-routes.test.ts tests/unit/phase-3-user-management-and-permissions.test.ts tests/unit/inquiries-works-production-rebuild.test.ts tests/team/team-navigation-404-remediation.test.ts',
    'Block 3a: Sprint 0 Firewall & Phase Regression Unit Matrix'
  );
  runCommand(
    'npx tsx --test --test-concurrency=1 tests/rls/client-works-isolation.test.ts tests/database/rls_matrix.test.ts',
    'Block 3b: Serialized PostgreSQL RLS Regression Matrix'
  );

  // Block 4: Strict Typecheck & Scoped ESLint (Zero Warnings)
  runCommand('npm run typecheck', 'Block 4a: Strict TypeScript Compiler Gate');
  runCommand(
    'npx eslint --max-warnings=0 src/proxy.ts src/types/crm.ts src/app/lib/team-permissions-config.ts src/app/lib/auth-redirect.ts src/app/lib/supabase/server.ts src/app/api/sales-funnel/kpis/route.ts src/app/admin/lib/dashboardContracts.ts src/app/admin/lib/crmDirectory.ts src/app/admin/components/layout/navigationConfig.tsx src/app/actions/works.ts src/app/actions/leads.ts src/app/actions/leadInlineActions.ts src/app/actions/leadActivityActions.ts src/app/actions/schedulerActions.ts src/app/actions/stageTransitionActions.ts src/app/actions/batchLeads.ts src/app/actions/inquiries.ts src/app/actions/team.ts src/app/actions/avatarActions.ts src/app/actions/settings.ts src/app/actions/workloadActions.ts "src/app/admin/(workspace)/layout.tsx" "src/app/admin/(workspace)/page.tsx" "src/app/admin/(workspace)/analytics/page.tsx" "src/app/admin/(workspace)/deals/page.tsx" "src/app/admin/(workspace)/deals/[id]/page.tsx" "src/app/admin/(workspace)/deals/dealPresentation.ts" "src/app/admin/(workspace)/ingestion/page.tsx" "src/app/admin/(workspace)/ingestion/[id]/page.tsx" "src/app/admin/(workspace)/leads/page.tsx" "src/app/admin/(workspace)/leads/[id]/page.tsx" "src/app/admin/(workspace)/leads/LeadsWorkspaceClient.tsx" "src/app/admin/(workspace)/leads/NewLeadHeaderButton.tsx" "src/app/admin/(workspace)/settings/page.tsx" "src/app/admin/(workspace)/tasks/page.tsx" "src/app/admin/(workspace)/team/page.tsx" "src/app/admin/(workspace)/team/[id]/page.tsx" "src/app/admin/(workspace)/works/page.tsx" "src/app/admin/(workspace)/works/[id]/page.tsx" "src/app/admin/(workspace)/works/components/worksModels.ts" "src/app/admin/(workspace)/works/WorksWorkspaceClient.tsx" src/app/admin/components/DossierWorkspace/LeadDossierWorkspaceClient.tsx src/app/admin/components/layout/AdminWorkspaceShell.tsx src/app/admin/components/layout/WorkspaceLauncher.tsx src/app/admin/components/LeadsTable/LeadMobileCard.tsx src/app/admin/components/LeadsTable/LeadsDataGrid.tsx tests/auth/partition_firewall.test.ts tests/unit/phase-4-redesign-funnel-workspaces.test.ts scripts/verify-hub-sprint-0.ts',
    'Block 4b: ESLint Zero-Warnings Gate'
  );

  console.log('\n✅ SPRINT 0 4-BLOCK CTO GATE: ALL CHECKS PASSED.');
}

main().catch((err) => {
  console.error('\n❌ SPRINT 0 GATE FAILED:', err);
  process.exit(1);
});
