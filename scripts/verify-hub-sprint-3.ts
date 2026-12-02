/**
 * @file verify-hub-sprint-3.ts
 * @description 4-Block CTO Delivery Gate for Client Hub Sprint 3:
 *              Block 1: TypeScript (`tsc --noEmit`) & ESLint (`eslint --max-warnings=0`)
 *              Block 2: Server Action & `client-hub-schemas` boundary checks (`npm run test:boundaries`)
 *              Block 3: Static security/slop audit (zero `any`, zero negative `'viewer'`, zero `#2563eb`)
 *              Block 4: Sprint 3 unit tests + Sprint 0/1/2 regression tests
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SPRINT_3_FILES = [
  'src/app/actions/client-hub-tasks.ts',
  'src/app/actions/team.ts',
  'src/app/lib/team-schemas.ts',
  'src/app/admin/components/modals/AddTeamMemberModal.tsx',
  'src/app/admin/my-desk/layout.tsx',
  'src/app/admin/my-desk/page.tsx',
  'src/app/admin/my-desk/MyDeskClient.tsx',
  'src/app/admin/my-desk/MyDeskSignOutButton.tsx',
  'src/app/admin/(workspace)/works/[id]/page.tsx',
  'src/app/admin/(workspace)/works/[id]/WorkDetailWorkspaceClient.tsx',
  'src/app/admin/(workspace)/works/[id]/components/HubProvisioningDrawer.tsx',
  'src/app/admin/(workspace)/works/[id]/components/SquadRosterPanel.tsx',
  'src/app/admin/(workspace)/works/[id]/components/WorkTasksAccordion.tsx',
];

function run(cmd: string, label: string): void {
  console.log(`\n[Gate] Running: ${label} (${cmd})`);
  execSync(cmd, { stdio: 'inherit' });
}

function main(): void {
  console.log('=== Client Hub Sprint 3: 4-Block CTO Delivery Gate ===');

  // Block 1: Static TypeScript & ESLint
  run('npx tsc --noEmit', 'TypeScript typecheck');
  run(
    `npx eslint --max-warnings=0 ${SPRINT_3_FILES.map((f) => `"${f}"`).join(' ')}`,
    'ESLint zero-warnings check on Sprint 3 files'
  );

  // Block 2: Server boundary check
  run('npm run test:boundaries', 'Next.js boundary verification');

  // Block 3: Zero-slop / security static scan
  console.log('\n[Gate] Running: Zero-slop & security static scan on Sprint 3 files');
  for (const relPath of SPRINT_3_FILES) {
    const absPath = path.resolve(process.cwd(), relPath);
    const content = fs.readFileSync(absPath, 'utf8');
    if (/\b:\s*any\b|\bas\s+any\b|<any>/.test(content)) {
      throw new Error(`Forbidden explicit \`any\` type found in ${relPath}`);
    }
    if (/!==\s*['"]viewer['"]|!=\s*['"]viewer['"]/.test(content)) {
      throw new Error(`Forbidden negative 'viewer' check found in ${relPath}`);
    }
    if (/#2563eb/i.test(content)) {
      throw new Error(`Forbidden generic blue #2563eb found in ${relPath}`);
    }
  }
  console.log('Static scan passed: 0 explicit any, 0 negative viewer checks, 0 #2563eb.');

  // Block 4: Unit & Regression Tests
  run(
    'npx tsx --test tests/actions/work-tasks-and-members.test.ts tests/team/delivery-staff-provisioning.test.ts tests/hub/client-hub-schemas.test.ts tests/hub/hub-route-guards.test.ts tests/hub/smtp-and-killswitch.test.ts',
    'Sprint 3 + Hub Regression Tests'
  );

  console.log('\n=== ALL 4 DELIVERY GATE BLOCKS PASSED ===');
}

main();
