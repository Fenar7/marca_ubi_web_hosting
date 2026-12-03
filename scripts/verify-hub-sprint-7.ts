/**
 * @file verify-hub-sprint-7.ts
 * @description 4-Block CTO Delivery Gate for Client Hub Sprint 7:
 *              Block 1: TypeScript (`tsc --noEmit`) & ESLint (`eslint --max-warnings=0`)
 *              Block 2: Server Action boundary verification (`npm run test:boundaries`)
 *              Block 3: Static zero-slop, security & ops artifact presence scan
 *              Block 4: Full Hub Unit/RLS/Database Test Suite
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SPRINT_7_CODE_FILES = [
  'src/app/api/hub/cron/keepalive-and-sweep/route.ts',
  'scripts/verify-hub-sprint-7.ts',
  'scripts/verify-client-hub-release.ts',
];

const SPRINT_7_REQUIRED_ARTIFACTS = [
  '.github/workflows/hub-continuity-and-backup.yml',
  'docs/client_hub/runbooks/supabase_free_tier_continuity_and_backup.md',
  'docs/client_hub/cto_release_audit_report.md',
  'tests/e2e/hub-01-portal-auth-and-a11y.spec.ts',
  'tests/e2e/hub-02-my-desk-and-isolation.spec.ts',
  'tests/e2e/hub-03-media-and-cron-security.spec.ts',
  'tests/e2e/hub-04-chat-and-voice-notes.spec.ts',
  'tests/e2e/hub-05-project-portal-and-escalation.spec.ts',
  'tests/load/k6-hub-realtime-and-quota.js',
];

function run(cmd: string, label: string): void {
  console.log(`\n[Gate] Running: ${label} (${cmd})`);
  execSync(cmd, { stdio: 'inherit' });
}

function main(): void {
  console.log('=== Client Hub Sprint 7: 4-Block CTO Delivery Gate ===');

  for (const relPath of [...SPRINT_7_CODE_FILES, ...SPRINT_7_REQUIRED_ARTIFACTS]) {
    if (!fs.existsSync(path.resolve(process.cwd(), relPath))) {
      throw new Error(`Missing required Sprint 7 deliverable: ${relPath}`);
    }
  }

  run('npx tsc --noEmit', 'TypeScript typecheck');
  run(
    `npx eslint --max-warnings=0 ${SPRINT_7_CODE_FILES.map((f) => `"${f}"`).join(' ')}`,
    'ESLint zero-warnings check on Sprint 7 files'
  );
  run('npm run test:boundaries', 'Next.js boundary verification');

  for (const relPath of ['src/app/api/hub/cron/keepalive-and-sweep/route.ts']) {
    const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    if (/\b:\s*any\b|\bas\s+any\b|<any>/.test(content)) {
      throw new Error(`Forbidden explicit \`any\` type found in ${relPath}`);
    }
    if (/#2563eb/i.test(content)) {
      throw new Error(`Forbidden generic blue #2563eb found in ${relPath}`);
    }
  }

  run(
    'npx tsx --test tests/unit/hub-dlp-classifier.test.ts tests/rls/hub-dlp-and-escalation-isolation.test.ts tests/actions/hub-escalations.test.ts tests/unit/hub-drive-parser.test.ts tests/unit/hub-media-security.test.ts tests/database/hub-storage-quota-lock.test.ts tests/actions/hub-chat-and-threads.test.ts tests/rls/hub-realtime-and-channels.test.ts tests/actions/work-tasks-and-members.test.ts tests/team/delivery-staff-provisioning.test.ts tests/hub/client-hub-schemas.test.ts tests/hub/hub-route-guards.test.ts',
    'Full Client Hub Regression Suite'
  );

  console.log('\n=== ALL 4 SPRINT 7 DELIVERY GATE BLOCKS PASSED ===');
}

main();
