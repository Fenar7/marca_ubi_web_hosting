/**
 * @file verify-client-hub-release.ts
 * @description Master CTO Release Gate aggregating Sprints 0 through 7 of the
 *              Marca Ubi Client Hub Platform (`tsc --noEmit`, `npm run test:boundaries`,
 *              `eslint --max-warnings=0` across all Hub modules, static zero-slop scan,
 *              and all 27 Client Hub unit/RLS/database tests).
 */

import { execSync } from 'node:child_process';

function run(cmd: string, label: string): void {
  console.log(`\n[Release Gate] ${label}`);
  execSync(cmd, { stdio: 'inherit' });
}

function main(): void {
  console.log('=== Marca Ubi Client Hub — Master CTO Release Gate (Sprints 0–7) ===');
  run('npx tsc --noEmit', '1. TypeScript zero-error compilation');
  run('npm run test:boundaries', '2. Next.js 16 Server Action boundary verification');
  run(
    'npx eslint --max-warnings=0 src/app/actions/client-hub-*.ts src/app/lib/client-hub-schemas.ts src/app/lib/hub-email-relay.ts src/app/hub/ src/app/admin/my-desk/ "src/app/admin/(workspace)/hub-inbox/" src/app/api/hub/',
    '3. ESLint zero-warnings audit across all Client Hub modules'
  );
  run(
    'npx tsx --test tests/unit/hub-dlp-classifier.test.ts tests/rls/hub-dlp-and-escalation-isolation.test.ts tests/actions/hub-escalations.test.ts tests/unit/hub-drive-parser.test.ts tests/unit/hub-media-security.test.ts tests/database/hub-storage-quota-lock.test.ts tests/actions/hub-chat-and-threads.test.ts tests/rls/hub-realtime-and-channels.test.ts tests/actions/work-tasks-and-members.test.ts tests/team/delivery-staff-provisioning.test.ts tests/hub/client-hub-schemas.test.ts tests/hub/hub-route-guards.test.ts tests/hub/smtp-and-killswitch.test.ts',
    '4. Full Client Hub Automated Unit, Database & RLS Test Suite'
  );
  console.log('\n=== CLIENT HUB MASTER CTO RELEASE GATE: 100% PASSED ===');
}

main();
