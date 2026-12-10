import { expect, test } from '@playwright/test';
import { ensureAuthenticatedSession } from './auth-helper';

test.describe('Admin route boundaries', () => {
  test('signed-out requests for protected routes reach sign-in', async ({ page }) => {
    for (const route of ['/admin', '/admin/client-hub']) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/admin\/login(?:\?|$)/);
      await expect(page.getByRole('textbox', { name: /email/i })).toBeVisible();
    }
  });

  test('an authenticated admin can reload valid routes and sees an in-workspace 404 for an unknown route', async ({ page }) => {
    test.setTimeout(120_000);
    await ensureAuthenticatedSession(page, '/admin');
    for (const route of ['/admin', '/admin/client-hub']) {
      await page.goto(route);
      await expect(page).toHaveURL(new RegExp(`${route.replaceAll('/', '\\/')}(?:\\?.*)?$`));
      await expect(page.getByRole('navigation', { name: 'Commercial Desk navigation sections' })).toBeVisible();
      await expect(page.getByText("We couldn't find that page")).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole('navigation', { name: 'Commercial Desk navigation sections' })).toBeVisible();
      await expect(page.getByText("We couldn't find that page")).toHaveCount(0);
    }

    await page.goto('/admin/route-that-does-not-exist-for-test');
    await expect(page.getByRole('heading', { name: "We couldn't find that page" })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to Overview' })).toBeVisible();
  });
});
