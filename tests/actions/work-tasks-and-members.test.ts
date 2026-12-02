/**
 * @file work-tasks-and-members.test.ts
 * @description Sprint 3 unit & static boundary tests for Hub squad assignment, deliverable tasks,
 *              My Desk contributor transitions, client sign-off, and internal agency notes.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  addTaskInternalNoteSchema,
  assignWorkMemberSchema,
  clientRespondDeliverableSchema,
  updateMyDeskTaskStatusSchema,
  upsertWorkTaskSchema,
} from '@/app/lib/client-hub-schemas';

const WORK_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const TASK_ID = '33333333-3333-4333-8333-333333333333';

test('assignWorkMemberSchema enforces role-permission boundaries', () => {
  const validStaff = assignWorkMemberSchema.safeParse({
    workId: WORK_ID,
    userId: USER_ID,
    memberRole: 'freelancer',
    disciplineTag: 'design',
    publicDisplayAlias: 'Riya K.',
    canAccessFinancials: false,
    canDirectMessageClient: true,
  });
  assert.equal(validStaff.success, true);

  const invalidStaffFinancials = assignWorkMemberSchema.safeParse({
    workId: WORK_ID,
    userId: USER_ID,
    memberRole: 'employee',
    publicDisplayAlias: 'Arjun M.',
    canAccessFinancials: true,
  });
  assert.equal(invalidStaffFinancials.success, false);

  const invalidClientDm = assignWorkMemberSchema.safeParse({
    workId: WORK_ID,
    userId: USER_ID,
    memberRole: 'client_primary',
    publicDisplayAlias: 'Client Lead',
    canDirectMessageClient: true,
  });
  assert.equal(invalidClientDm.success, false);
});

test('upsertWorkTaskSchema validates Drive URLs and strict calendar dates', () => {
  const validTask = upsertWorkTaskSchema.safeParse({
    workId: WORK_ID,
    milestoneId: 'ms-1',
    assigneeId: USER_ID,
    title: 'Homepage Hero Figma Handoff',
    status: 'in_progress',
    isClientVisible: true,
    deliverableDriveUrl: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view',
    dueDate: '2026-12-20',
  });
  assert.equal(validTask.success, true);

  const badDriveUrl = upsertWorkTaskSchema.safeParse({
    workId: WORK_ID,
    milestoneId: 'ms-1',
    title: 'Bad Link',
    deliverableDriveUrl: 'https://evil.example.com/payload.exe',
  });
  assert.equal(badDriveUrl.success, false);

  const badDate = upsertWorkTaskSchema.safeParse({
    workId: WORK_ID,
    milestoneId: 'ms-1',
    title: 'Invalid Date',
    dueDate: '2026-02-30',
  });
  assert.equal(badDate.success, false);
});

test('updateMyDeskTaskStatusSchema restricts contributors to pre-approval stages', () => {
  for (const status of ['todo', 'in_progress', 'in_review', 'client_approval'] as const) {
    const res = updateMyDeskTaskStatusSchema.safeParse({
      taskId: TASK_ID,
      workId: WORK_ID,
      status,
    });
    assert.equal(res.success, true, `Expected status ${status} to be allowed`);
  }

  for (const forbiddenStatus of ['client_approved', 'completed', 'revision_requested']) {
    const res = updateMyDeskTaskStatusSchema.safeParse({
      taskId: TASK_ID,
      workId: WORK_ID,
      status: forbiddenStatus,
    });
    assert.equal(res.success, false, `Expected status ${forbiddenStatus} to be rejected`);
  }
});

test('clientRespondDeliverableSchema requires feedback on revision_requested', () => {
  const missingFeedback = clientRespondDeliverableSchema.safeParse({
    taskId: TASK_ID,
    workId: WORK_ID,
    decision: 'revision_requested',
    revisionFeedback: 'ok',
  });
  assert.equal(missingFeedback.success, false);

  const validApproval = clientRespondDeliverableSchema.safeParse({
    taskId: TASK_ID,
    workId: WORK_ID,
    decision: 'client_approved',
  });
  assert.equal(validApproval.success, true);
});

test('addTaskInternalNoteSchema requires non-empty internalNote and valid UUIDs', () => {
  assert.equal(
    addTaskInternalNoteSchema.safeParse({
      taskId: TASK_ID,
      workId: WORK_ID,
      internalNote: 'Verify typography kerning before client_approval.',
    }).success,
    true
  );
  assert.equal(
    addTaskInternalNoteSchema.safeParse({
      taskId: TASK_ID,
      workId: WORK_ID,
      internalNote: '   ',
    }).success,
    false
  );
});

test('client-hub-tasks Server Actions enforce active actor, positive allowlists, and audit logs', () => {
  const filePath = path.resolve(process.cwd(), 'src/app/actions/client-hub-tasks.ts');
  const source = fs.readFileSync(filePath, 'utf8');

  assert.match(source, /'use server';/);
  assert.match(source, /resolveActiveActor/);
  assert.match(source, /isActiveProjectManager/);
  assert.match(source, /hub_audit_logs/);
  assert.match(source, /milestone_card/);
  assert.match(source, /parseGoogleDriveUrl/);
  assert.doesNotMatch(source, /!==\s*['"]viewer['"]/);
});
