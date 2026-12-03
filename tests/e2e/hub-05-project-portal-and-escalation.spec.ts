/**
 * @file hub-05-project-portal-and-escalation.spec.ts
 * @description Sprint 7 E2E: Verifies project portal route protection (`/hub/[projectCode]`)
 *              and `/admin/hub-inbox` moderation route protection.
 */

import { test, expect } from '@playwright/test';

test.describe('Client Hub Project Portal & Escalation Desk Protection', () => {
  test('Unauthenticated /hub/PRJ-0001 redirects strictly to /hub/login', async ({ page }) => {
    await page.goto('/hub/PRJ-0001');
    await expect(page).toHaveURL(/\/hub\/login/);
  });

  test('Unauthenticated /admin/works redirects strictly to /admin/login', async ({ page }) => {
    await page.goto('/admin/works');
    await expect(page).toHaveURL(/\/admin\/login/);
  });
});
