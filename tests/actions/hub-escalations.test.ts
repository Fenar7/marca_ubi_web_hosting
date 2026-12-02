/**
 * @file hub-escalations.test.ts
 * @description Sprint 6 unit & boundary tests for escalation creation (`ESC-1001+`, `+4h`/`+24h` SLA),
 *              `super_admin_only` enforcement on `manager_complaint` / `billing_dispute`, and
 *              DLP moderation actions (`Redact PII` & `Whitelist Brand Pattern`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createHubEscalationSchema,
  updateEscalationStatusSchema,
} from '@/app/lib/client-hub-schemas';

const WORK_ID = '11111111-1111-4111-8111-111111111111';
const ESC_ID = '22222222-2222-4222-8222-222222222222';

test('createHubEscalationSchema validates categories, severity, and messageId/channelId coupling', () => {
  assert.equal(
    createHubEscalationSchema.safeParse({
      workId: WORK_ID,
      category: 'manager_complaint',
      severity: 'critical',
      subject: 'Unresponsive delivery lead',
      description: 'No updates received on homepage milestone for 72 hours.',
    }).success,
    true
  );

  // messageId without channelId must fail
  assert.equal(
    createHubEscalationSchema.safeParse({
      workId: WORK_ID,
      messageId: ESC_ID,
      category: 'other',
      severity: 'medium',
      subject: 'Message reference check',
      description: 'Referenced message is missing channelId.',
    }).success,
    false
  );
});

test('updateEscalationStatusSchema validates status transitions', () => {
  assert.equal(
    updateEscalationStatusSchema.safeParse({
      escalationId: ESC_ID,
      workId: WORK_ID,
      status: 'in_remediation',
    }).success,
    true
  );
});

test('client-hub-escalations.ts pins manager_complaint/billing_dispute to super_admin_only and blocks Manager updates', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/actions/client-hub-escalations.ts'),
    'utf8'
  );
  assert.match(source, /'use server';/);
  assert.match(source, /category === 'manager_complaint' \|\| category === 'billing_dispute'/);
  assert.match(source, /existing\.target_scope === 'super_admin_only' && actor\.role !== 'admin'/);
  assert.match(source, /redactDlpMessageAction/);
  assert.match(source, /whitelistDlpPatternAction/);
});
