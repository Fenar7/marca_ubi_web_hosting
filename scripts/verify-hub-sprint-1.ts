/**
 * @file verify-hub-sprint-1.ts
 * @description 4-Block Senior CTO Delivery Gate Verifier for Client Hub Sprint 1
 *              (Core Relational Schema, Safe Projections, Channels & RLS Engine).
 *              Block 1: Deliverable Presence & Next.js 16 Server Action Boundaries
 *              Block 2: Static Anti-Slop, Zero explicit 'any', & SQL search_path Scan
 *              Block 3: Live PostgreSQL Migrations 2-5 Deployment + 16-Table RLS & Unit Suites
 *              Block 4: Strict TypeScript Typecheck & Scoped ESLint Zero-Warnings Check
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

function assertCondition(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`[SPRINT-1 GATE FAILED] ${message}`);
  }
}

function runCommand(command: string, label: string): void {
  console.log(`\n[EXEC] ${label}: ${command}`);
  execSync(command, { stdio: 'inherit' });
}

async function deployAndVerifyMigrations2To5(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  assertCondition(Boolean(connectionString), 'DATABASE_URL must be configured in .env.local');

  const client = new pg.Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  console.log('[DB] Connected to PostgreSQL for Migrations 2-5 deployment & verification.');

  const migrationFiles = [
    'supabase/migrations/20261202000002_client_hub_projects_safe_members_tasks.sql',
    'supabase/migrations/20261202000003_client_hub_channels_messages_threads.sql',
    'supabase/migrations/20261202000004_client_hub_dlp_escalations_quota_audit.sql',
    'supabase/migrations/20261202000005_client_hub_rls_realtime_storage_rpcs.sql',
  ];

  try {
    await client.query('SELECT pg_advisory_lock(881020262);');

    for (const rel of migrationFiles) {
      const sql = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      await client.query(sql);
      console.log(`  [PASS] Applied ${rel} cleanly.`);
    }

    // Verify all 16 Client Hub tables have Row Level Security enabled
    const hubTables = [
      'hub_projects_safe',
      'work_members',
      'work_tasks',
      'hub_task_internal_notes',
      'hub_channels',
      'hub_channel_members',
      'hub_messages',
      'hub_message_revisions',
      'hub_message_reactions',
      'hub_voice_notes',
      'hub_drive_links',
      'hub_dlp_whitelist',
      'hub_dlp_incidents',
      'hub_escalations',
      'hub_storage_usage',
      'hub_audit_logs',
    ];
    const rlsRes = await client.query(
      `SELECT c.relname, c.relrowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = ANY($1::text[]);`,
      [hubTables]
    );
    assertCondition(
      rlsRes.rows.length === hubTables.length,
      `Expected ${hubTables.length} Hub tables in public schema, found ${rlsRes.rows.length}`
    );
    for (const row of rlsRes.rows) {
      assertCondition(row.relrowsecurity === true, `Table public.${row.relname} must have RLS enabled`);
    }

    // Verify core Sprint 1 SQL functions pin search_path and revoke anon EXECUTE
    const expectedFns = [
      'can_access_hub_project',
      'is_active_work_manager',
      'is_active_work_staff',
      'can_read_hub_channel',
      'can_write_hub_channel',
      'compute_client_work_progress',
      'reserve_hub_media_slot',
      'sweep_stale_hub_media_reservations',
      'hub_participant_directory',
      'bootstrap_project_hub_channels',
      'get_hub_channel_feed',
      'hub_keepalive_ping',
    ];
    const fnRes = await client.query(
      `SELECT p.proname, array_to_string(p.proconfig, ',') AS cfg,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = ANY($1::text[]);`,
      [expectedFns]
    );
    assertCondition(
      fnRes.rows.length === expectedFns.length,
      `Expected ${expectedFns.length} Sprint 1 functions, found ${fnRes.rows.length}`
    );
    for (const row of fnRes.rows) {
      assertCondition(String(row.cfg).includes('search_path='), `${row.proname} must pin search_path`);
      assertCondition(row.anon_exec === false, `${row.proname} must revoke EXECUTE from anon/PUBLIC`);
    }

    const infraRlsRes = await client.query(
      `SELECT n.nspname || '.' || c.relname AS fq_name, c.relrowsecurity,
              (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname = n.nspname AND p.tablename = c.relname AND p.policyname LIKE 'hub_%') AS hub_pol_count
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE (n.nspname = 'realtime' AND c.relname = 'messages')
          OR (n.nspname = 'storage' AND c.relname = 'objects');`
    );
    for (const row of infraRlsRes.rows) {
      assertCondition(row.relrowsecurity === true, `${row.fq_name} must have RLS enabled`);
      if (row.hub_pol_count === 0) {
        console.warn(`  [WARN] ${row.fq_name} has 0 hub_* policies (requires Supabase owner role in SQL Editor).`);
      } else {
        console.log(`  [PASS] ${row.fq_name} has ${row.hub_pol_count} hub_* RLS policies active.`);
      }
    }

    console.log('  [PASS] All 16 Hub tables (RLS enabled) and 12 Sprint 1 SQL functions verified.');
  } finally {
    await client.query('SELECT pg_advisory_unlock(881020262);').catch(() => {});
    await client.end();
  }
}

async function main(): Promise<void> {
  console.log('================================================================');
  console.log('CLIENT HUB SPRINT 1: 4-BLOCK CTO DELIVERY GATE');
  console.log('================================================================');

  const requiredFiles = [
    'supabase/migrations/20261202000002_client_hub_projects_safe_members_tasks.sql',
    'supabase/migrations/20261202000003_client_hub_channels_messages_threads.sql',
    'supabase/migrations/20261202000004_client_hub_dlp_escalations_quota_audit.sql',
    'supabase/migrations/20261202000005_client_hub_rls_realtime_storage_rpcs.sql',
    'src/types/client-hub.ts',
    'src/app/lib/client-hub-schemas.ts',
    'tests/unit/hub-progress-and-schemas.test.ts',
    'tests/rls/hub-core-isolation.test.ts',
  ];
  for (const rel of requiredFiles) {
    assertCondition(fs.existsSync(path.resolve(process.cwd(), rel)), `Missing Sprint 1 deliverable: ${rel}`);
  }
  runCommand('npm run test:boundaries', 'Block 1: Server Action Boundary Check');

  // Block 2: Static Zero-Slop, Zero 'any', & SQL search_path Scan
  const sprint1TsFiles = [
    'src/types/crm.ts',
    'src/types/client-hub.ts',
    'src/app/lib/client-works-schemas.ts',
    'src/app/lib/client-hub-schemas.ts',
    'tests/unit/hub-progress-and-schemas.test.ts',
    'tests/rls/hub-core-isolation.test.ts',
  ];
  for (const rel of sprint1TsFiles) {
    const raw = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    const codeNoComments = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assertCondition(
      !/:\s*any\b|\bas\s+any\b|<any>|Array<any>/.test(codeNoComments),
      `Forbidden explicit 'any' type detected in ${rel}`
    );
    assertCondition(
      !/@ts-ignore|@ts-expect-error/.test(raw),
      `Forbidden TypeScript suppression directive detected in ${rel}`
    );
    assertCondition(
      !/!==\s*['"]viewer['"]|!=\s*['"]viewer['"]/.test(codeNoComments),
      `Forbidden negative 'viewer' check detected in ${rel}`
    );
    assertCondition(!/\/\/\s*={4,}|\/\/\s*-{4,}/.test(raw), `Decorative AI-slop separator detected in ${rel}`);
  }
  console.log('  [PASS] Block 2: Zero explicit any types and zero decorative separators across Sprint 1 deliverables.');

  // Block 3: Live Postgres Deployment + Unit & Serialized RLS Matrices
  await deployAndVerifyMigrations2To5();
  runCommand(
    'npx tsx --test tests/unit/hub-progress-and-schemas.test.ts',
    'Block 3a: Sprint 1 Unit, Progress, Drive, Media & DLP Suites'
  );
  runCommand(
    'npx tsx --test --test-concurrency=1 tests/rls/hub-core-isolation.test.ts tests/rls/client-works-isolation.test.ts',
    'Block 3b: Serialized PostgreSQL Hub + CRM Backward-Compat RLS Matrix'
  );

  // Block 4: Strict Typecheck & Scoped ESLint (Zero Warnings)
  runCommand('npm run typecheck', 'Block 4a: Strict TypeScript Compiler Gate');
  runCommand(
    'npx eslint --max-warnings=0 src/types/crm.ts src/types/client-hub.ts src/app/lib/client-works-schemas.ts src/app/lib/client-hub-schemas.ts tests/unit/hub-progress-and-schemas.test.ts tests/rls/hub-core-isolation.test.ts scripts/verify-hub-sprint-1.ts',
    'Block 4b: ESLint Zero-Warnings Gate'
  );

  console.log('\n✅ SPRINT 1 4-BLOCK CTO GATE: ALL CHECKS PASSED.');
}

main().catch((err) => {
  console.error('\n❌ SPRINT 1 GATE FAILED:', err);
  process.exit(1);
});
