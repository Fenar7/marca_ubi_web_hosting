/**
 * @file hub-02-my-desk-and-isolation.spec.ts
 * @description Sprint 7 E2E: Verifies unauthenticated route isolation redirects across
 *              `/hub`, `/admin/my-desk`, and `/admin/hub-inbox`.
 */

import { test, expect } from '@playwright/test';

test.describe('Client Hub & Delivery Desk Route Isolation', () => {
  test('Unauthenticated /hub redirects strictly to /hub/login', async ({ page }) => {
    await page.goto('/hub');
    await expect(page).toHaveURL(/\/hub\/login/);
  });

  test('Unauthenticated /admin/my-desk redirects strictly to /admin/login', async ({ page }) => {
    await page.goto('/admin/my-desk');
    await expect(page).toHaveURL(/\/admin\/login/);
  });

  test('Unauthenticated /admin/hub-inbox redirects strictly to /admin/login', async ({ page }) => {
    await page.goto('/admin/hub-inbox');
    await expect(page).toHaveURL(/\/admin\/login/);
  });
});
