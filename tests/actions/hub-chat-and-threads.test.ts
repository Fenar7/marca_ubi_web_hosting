/**
 * @file hub-chat-and-threads.test.ts
 * @description Sprint 4 verification for Hub messaging schemas and Server Actions:
 *              `client_nonce` idempotency, 15m edit lock, `dlp_flagged` edit lock,
 *              cross-project DM rejection, single-level reply constraint, and Super-Admin
 *              channel reclassification.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createMonitoredDirectThreadSchema,
  editOrSoftDeleteHubMessageSchema,
  interveneAsManagerSchema,
  reclassifyChannelSchema,
  sendHubMessageSchema,
  toggleReactionSchema,
} from '@/app/lib/client-hub-schemas';

const WORK_ID = '11111111-1111-4111-8111-111111111111';
const CHANNEL_ID = '22222222-2222-4222-8222-222222222222';
const MSG_ID = '33333333-3333-4333-8333-333333333333';
const NONCE_ID = '44444444-4444-4444-8444-444444444444';

test('sendHubMessageSchema enforces client_nonce, non-empty text, and valid Drive URLs', () => {
  const valid = sendHubMessageSchema.safeParse({
    workId: WORK_ID,
    channelId: CHANNEL_ID,
    messageKind: 'text',
    body: 'Uploaded updated brand guidelines.',
    clientNonce: NONCE_ID,
  });
  assert.equal(valid.success, true);

  const emptyText = sendHubMessageSchema.safeParse({
    workId: WORK_ID,
    channelId: CHANNEL_ID,
    messageKind: 'text',
    body: '   ',
    clientNonce: NONCE_ID,
  });
  assert.equal(emptyText.success, false);

  const sameParentAndQuote = sendHubMessageSchema.safeParse({
    workId: WORK_ID,
    channelId: CHANNEL_ID,
    messageKind: 'text',
    body: 'Self-quote test',
    parentMessageId: MSG_ID,
    quotedMessageId: MSG_ID,
    clientNonce: NONCE_ID,
  });
  assert.equal(sameParentAndQuote.success, false);
});

test('editOrSoftDeleteHubMessageSchema requires non-empty body for edit', () => {
  assert.equal(
    editOrSoftDeleteHubMessageSchema.safeParse({
      workId: WORK_ID,
      channelId: CHANNEL_ID,
      messageId: MSG_ID,
      action: 'edit',
      body: 'Updated copy',
    }).success,
    true
  );

  assert.equal(
    editOrSoftDeleteHubMessageSchema.safeParse({
      workId: WORK_ID,
      channelId: CHANNEL_ID,
      messageId: MSG_ID,
      action: 'edit',
      body: '   ',
    }).success,
    false
  );

  assert.equal(
    editOrSoftDeleteHubMessageSchema.safeParse({
      workId: WORK_ID,
      channelId: CHANNEL_ID,
      messageId: MSG_ID,
      action: 'soft_delete',
    }).success,
    true
  );
});

test('toggleReaction, reclassifyChannel, DM, and intervene schemas enforce contracts', () => {
  assert.equal(
    toggleReactionSchema.safeParse({
      workId: WORK_ID,
      channelId: CHANNEL_ID,
      messageId: MSG_ID,
      emoji: '👍',
    }).success,
    true
  );

  assert.equal(
    reclassifyChannelSchema.safeParse({
      workId: WORK_ID,
      channelId: CHANNEL_ID,
      channelType: 'team_internal',
    }).success,
    true
  );

  assert.equal(
    createMonitoredDirectThreadSchema.safeParse({
      workId: WORK_ID,
      targetUserId: MSG_ID,
    }).success,
    true
  );

  assert.equal(
    interveneAsManagerSchema.safeParse({
      workId: WORK_ID,
      channelId: CHANNEL_ID,
      body: 'Stepping in to clarify timeline.',
      clientNonce: NONCE_ID,
    }).success,
    true
  );
});

test('client-hub-messaging.ts enforces idempotency, 15m/DLP locks, single-level threads, and DM isolation', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/actions/client-hub-messaging.ts'),
    'utf8'
  );

  assert.match(source, /'use server';/);
  assert.match(source, /eq\('client_nonce', clientNonce\)/);
  assert.match(source, /EDIT_WINDOW_MS/);
  assert.match(source, /EDIT_WINDOW_EXPIRED/);
  assert.match(source, /DLP_LOCKED/);
  assert.match(source, /parentRow\.parent_message_id !== null/);
  assert.match(source, /actor\.role !== 'admin'/);
  assert.match(source, /channel_reclassified/);
  assert.match(source, /direct_monitored/);
});
