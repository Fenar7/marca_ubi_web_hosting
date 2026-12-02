/**
 * @file verify-hub-sprint-2.ts
 * @description 4-Block CTO Delivery Gate for Client Hub Sprint 2:
 *              Block 1: Next.js Server Action Boundary Gate (`npm run test:boundaries`)
 *              Block 2: Zero-Slop, Zero `any`, Zero negative `'viewer'`, Zero `#2563eb` static scan
 *              Block 3: Sprint 2 Unit + Auth Suites + Sprint 0/CRM Auth Regression Suites
 *              Block 4: Strict TypeScript Compiler (`npm run typecheck`) & ESLint Zero-Warnings Gate
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function assertCondition(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function runCommand(command: string, label: string): void {
  console.log(`\n[EXEC] ${label}: ${command}`);
  execSync(command, { stdio: 'inherit' });
}

function main(): void {
  console.log('================================================================');
  console.log('CLIENT HUB SPRINT 2: 4-BLOCK CTO DELIVERY GATE');
  console.log('================================================================');

  const requiredFiles = [
    'src/app/lib/hub-email-relay.ts',
    'src/app/actions/client-hub-admin.ts',
    'src/app/actions/auth.ts',
    'src/app/actions/team.ts',
    'src/app/api/auth/callback/route.ts',
    'src/app/hub/layout.tsx',
    'src/app/hub/HubRootClientProvider.tsx',
    'src/app/hub/styles/hub-tokens.scss',
    'src/app/hub/styles/hub-status.module.scss',
    'src/app/hub/components/HubStatusSignOutButton.tsx',
    'src/app/hub/login/page.tsx',
    'src/app/hub/login/HubLoginForm.tsx',
    'src/app/hub/login/hub-login.module.scss',
    'src/app/hub/reset-password/page.tsx',
    'src/app/hub/unavailable/page.tsx',
    'src/app/hub/revoked/page.tsx',
    'tests/unit/hub-email-relay.test.ts',
    'tests/auth/hub-provisioning-and-killswitch.test.ts',
  ];

  for (const rel of requiredFiles) {
    assertCondition(
      fs.existsSync(path.resolve(process.cwd(), rel)),
      `Missing Sprint 2 deliverable: ${rel}`
    );
  }

  // Block 1: Server Action Boundary Invariants
  runCommand('npm run test:boundaries', 'Block 1: Server Action Boundary Gate');

  // Block 2: Static Zero-Slop, Zero 'any', Zero negative 'viewer', Zero #2563eb
  const codeFiles = requiredFiles.filter((f) => f.endsWith('.ts') || f.endsWith('.tsx') || f.endsWith('.scss'));
  for (const rel of codeFiles) {
    const raw = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    const noComments = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assertCondition(
      !/:\s*any\b|\bas\s+any\b|<any>|Array<any>/.test(noComments),
      `Forbidden explicit 'any' type detected in ${rel}`
    );
    assertCondition(
      !/@ts-ignore|@ts-expect-error/.test(raw),
      `Forbidden TypeScript suppression directive detected in ${rel}`
    );
    assertCondition(
      !/!==\s*['"]viewer['"]|!=\s*['"]viewer['"]/.test(noComments),
      `Forbidden negative 'viewer' check detected in ${rel}`
    );
    assertCondition(!/#2563eb/i.test(raw), `Forbidden generic blue #2563eb detected in ${rel}`);
    assertCondition(!/\/\/\s*={4,}|\/\/\s*-{4,}/.test(raw), `Decorative AI-slop separator detected in ${rel}`);
  }
  console.log('  [PASS] Block 2: Zero explicit any, suppressions, negative viewer checks, #2563eb, or AI-slop separators.');

  // Block 3: Sprint 2 Unit & Auth + Sprint 0/CRM Auth Regression Suites
  runCommand(
    'npx tsx --test tests/unit/hub-email-relay.test.ts tests/auth/hub-provisioning-and-killswitch.test.ts tests/auth/middleware_and_login.test.ts tests/auth/partition_firewall.test.ts tests/auth/ssr_session.test.ts',
    'Block 3: Sprint 2 & Auth Regression Test Suites'
  );

  // Block 4: Strict TypeScript & ESLint Zero-Warnings
  runCommand('npm run typecheck', 'Block 4a: Strict TypeScript Compiler Gate');
  const lintTargets = requiredFiles.filter((f) => f.endsWith('.ts') || f.endsWith('.tsx')).join(' ');
  runCommand(`npx eslint --max-warnings=0 ${lintTargets}`, 'Block 4b: ESLint Zero-Warnings Gate');

  console.log('\n✅ SPRINT 2 4-BLOCK CTO GATE: ALL CHECKS PASSED.');
}

main();
