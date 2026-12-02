/**
 * @file verify-hub-sprint-5.ts
 * @description 4-Block CTO Delivery Gate for Client Hub Sprint 5:
 *              Block 1: TypeScript (`tsc --noEmit`) & ESLint (`eslint --max-warnings=0`)
 *              Block 2: Server Action boundary verification (`npm run test:boundaries`)
 *              Block 3: Static zero-slop & security scan (zero `any`, zero negative `'viewer'`, zero `#2563eb`)
 *              Block 4: Sprint 5 + Hub Regression Tests
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SPRINT_5_FILES = [
  'src/app/api/hub/media/upload-url/route.ts',
  'src/app/api/hub/media/signed-url/route.ts',
  'src/app/api/hub/drive/unfurl/route.ts',
  'src/app/hub/lib/voice-recorder.ts',
  'src/app/hub/lib/voiceDraftStorage.ts',
  'src/app/hub/[projectCode]/components/VoiceRecorderComposer.tsx',
  'src/app/hub/[projectCode]/components/VoiceWaveformPlayer.tsx',
  'src/app/hub/[projectCode]/components/GoogleDriveCard.tsx',
  'src/app/hub/[projectCode]/components/GoogleDrivePreviewModal.tsx',
  'src/app/hub/[projectCode]/components/HubMessageFeed.tsx',
  'src/app/hub/[projectCode]/components/HubMessageItem.tsx',
  'src/app/actions/client-hub-messaging.ts',
];

function run(cmd: string, label: string): void {
  console.log(`\n[Gate] Running: ${label} (${cmd})`);
  execSync(cmd, { stdio: 'inherit' });
}

function main(): void {
  console.log('=== Client Hub Sprint 5: 4-Block CTO Delivery Gate ===');

  // Block 1: Static TypeScript & ESLint
  run('npx tsc --noEmit', 'TypeScript typecheck');
  run(
    `npx eslint --max-warnings=0 ${SPRINT_5_FILES.map((f) => `"${f}"`).join(' ')}`,
    'ESLint zero-warnings check on Sprint 5 files'
  );

  // Block 2: Server boundary check
  run('npm run test:boundaries', 'Next.js boundary verification');

  // Block 3: Zero-slop / security static scan
  console.log('\n[Gate] Running: Zero-slop & security static scan on Sprint 5 files');
  for (const relPath of SPRINT_5_FILES) {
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

  // Block 4: Sprint 5 + Regression Tests
  run(
    'npx tsx --test tests/unit/hub-drive-parser.test.ts tests/unit/hub-media-security.test.ts tests/database/hub-storage-quota-lock.test.ts tests/actions/hub-chat-and-threads.test.ts tests/rls/hub-realtime-and-channels.test.ts',
    'Sprint 5 + Hub Regression Tests'
  );

  console.log('\n=== ALL 4 DELIVERY GATE BLOCKS PASSED ===');
}

main();
