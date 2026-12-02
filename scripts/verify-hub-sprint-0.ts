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
    client: randomUUID(),
    employee: randomUUID(),
    freelancer: randomUUID(),
  };

  try {
    // Serialize with other DB suites using dedicated session advisory lock
    await client.query('SELECT pg_advisory_lock(881020260);');

    const migrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261202000001_client_hub_identity_and_crm_isolation.sql'),
      'utf8'
    );
    await client.query(migrationSql);
    console.log('  [PASS] Applied Migration 20261202000001 cleanly.');

    // Verify helper functions security attributes
    const fnRes = await client.query(`
      SELECT proname, prosecdef, provolatile, array_to_string(proconfig, ',') AS cfg
      FROM pg_proc
      JOIN pg_namespace n ON n.oid = pg_proc.pronamespace
      WHERE n.nspname = 'public'
        AND proname IN ('is_super_admin', 'is_active_crm_staff', 'validate_client_isolation')
      ORDER BY proname;
    `);
    assertCondition(fnRes.rows.length === 3, 'All 3 Sprint 0 functions must exist in public schema');
    for (const row of fnRes.rows) {
      assertCondition(String(row.cfg).includes('search_path='), `${row.proname} must pin search_path`);
    }

    // Create isolated auth.users + public.profiles test fixtures
    const fixtures = [
      { id: testIds.admin, email: `s0_admin_${testIds.admin.slice(0, 8)}@marcaubi.test`, role: 'admin', domain: 'internal_crm' },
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

    // Test 4: Self-update policy blocks mutating account_domain or client_temp_password_expires_at
    let selfDomainTamperBlocked = false;
    try {
      await queryAs(
        testIds.client,
        `UPDATE public.profiles SET account_domain = 'internal_crm' WHERE id = '${testIds.client}';`
      );
    } catch {
      selfDomainTamperBlocked = true;
    }
    assertCondition(selfDomainTamperBlocked, 'profiles_update_policy must prevent client from changing account_domain');

    console.log('  [PASS] All Migration 1 constraints, triggers, helpers & RLS isolation assertions passed.');
  } finally {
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
    'npx eslint --max-warnings=0 src/proxy.ts src/types/crm.ts src/app/lib/team-permissions-config.ts src/app/lib/auth-redirect.ts src/app/lib/supabase/server.ts src/app/api/sales-funnel/kpis/route.ts src/app/admin/lib/dashboardContracts.ts src/app/admin/lib/crmDirectory.ts src/app/admin/components/layout/navigationConfig.tsx src/app/actions/works.ts src/app/actions/leads.ts src/app/actions/leadInlineActions.ts src/app/actions/leadActivityActions.ts src/app/actions/schedulerActions.ts src/app/actions/stageTransitionActions.ts src/app/actions/batchLeads.ts src/app/actions/inquiries.ts "src/app/admin/(workspace)/layout.tsx" "src/app/admin/(workspace)/page.tsx" "src/app/admin/(workspace)/deals/page.tsx" "src/app/admin/(workspace)/deals/[id]/page.tsx" "src/app/admin/(workspace)/leads/page.tsx" "src/app/admin/(workspace)/leads/[id]/page.tsx" "src/app/admin/(workspace)/leads/LeadsWorkspaceClient.tsx" "src/app/admin/(workspace)/leads/NewLeadHeaderButton.tsx" "src/app/admin/(workspace)/tasks/page.tsx" "src/app/admin/(workspace)/works/components/worksModels.ts" "src/app/admin/(workspace)/works/WorksWorkspaceClient.tsx" src/app/admin/components/DossierWorkspace/LeadDossierWorkspaceClient.tsx src/app/admin/components/layout/AdminWorkspaceShell.tsx src/app/admin/components/layout/WorkspaceLauncher.tsx src/app/admin/components/LeadsTable/LeadMobileCard.tsx src/app/admin/components/LeadsTable/LeadsDataGrid.tsx tests/auth/partition_firewall.test.ts tests/unit/phase-4-redesign-funnel-workspaces.test.ts scripts/verify-hub-sprint-0.ts',
    'Block 4b: ESLint Zero-Warnings Gate'
  );

  console.log('\n✅ SPRINT 0 4-BLOCK CTO GATE: ALL CHECKS PASSED.');
}

main().catch((err) => {
  console.error('\n❌ SPRINT 0 GATE FAILED:', err);
  process.exit(1);
});
