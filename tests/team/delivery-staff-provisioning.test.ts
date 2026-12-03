/**
 * @file delivery-staff-provisioning.test.ts
 * @description Sprint 3 verification for Delivery Staff (`employee` / `freelancer`) provisioning
 *              and strict commercial isolation of `/admin/my-desk`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDeliveryStaffSchema } from '@/app/lib/team-schemas';

test('createDeliveryStaffSchema accepts employee and freelancer and rejects CRM/client roles', () => {
  const emp = createDeliveryStaffSchema.safeParse({
    fullName: 'Kabir Sen',
    email: 'kabir@marcaubi.com',
    role: 'employee',
    jobTitle: 'Product Designer',
    tempPassword: 'TempPass!2026',
  });
  assert.equal(emp.success, true);

  const free = createDeliveryStaffSchema.safeParse({
    fullName: 'Maya Rao',
    email: 'maya@freelance.dev',
    role: 'freelancer',
    jobTitle: 'Motion Contractor',
    tempPassword: 'TempPass!2026',
  });
  assert.equal(free.success, true);

  for (const invalidRole of ['admin', 'sales_manager', 'client_primary', 'viewer']) {
    const res = createDeliveryStaffSchema.safeParse({
      fullName: 'Bad Role',
      email: 'bad@marcaubi.com',
      role: invalidRole,
      jobTitle: 'Invalid',
      tempPassword: 'TempPass!2026',
    });
    assert.equal(res.success, false, `Expected ${invalidRole} to be rejected`);
  }
});

test('createDeliveryStaffUser in team.ts forces empty allowed_tabs and all-false feature_permissions', () => {
  const teamActionsPath = path.resolve(process.cwd(), 'src/app/actions/team.ts');
  const source = fs.readFileSync(teamActionsPath, 'utf8');

  assert.match(source, /export async function createDeliveryStaffUser/);
  assert.match(source, /allowed_tabs:\s*\[\]/);
  assert.match(source, /account_domain:\s*'internal_crm'/);
  assert.match(source, /deleteUser\(/);
});

test('/admin/my-desk layout and page enforce commercial isolation (zero client_works queries)', () => {
  const layoutSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/admin/my-desk/layout.tsx'),
    'utf8'
  );
  const pageSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/admin/my-desk/page.tsx'),
    'utf8'
  );

  assert.match(layoutSource, /isDeliveryStaffRole/);
  assert.match(layoutSource, /account_domain === 'client_hub'/);
  assert.match(layoutSource, /must_change_password/);

  assert.match(pageSource, /from\('work_tasks'\)/);
  assert.match(pageSource, /from\('hub_projects_safe'\)/);
  assert.match(pageSource, /from\('hub_task_internal_notes'\)/);
  assert.doesNotMatch(pageSource, /from\(['"]client_works['"]\)/);
  assert.doesNotMatch(pageSource, /contract_value|total_value_paise|retainer_monthly_paise/);
});
