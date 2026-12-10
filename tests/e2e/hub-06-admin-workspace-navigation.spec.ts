import { expect, test } from '@playwright/test';
import { ensureAuthenticatedSession } from './auth-helper';

test.describe('Client Hub admin workspace navigation', () => {
  test('listed project workspaces open and survive a direct reload', async ({ page }) => {
    test.setTimeout(120_000);
    await ensureAuthenticatedSession(page, '/admin/client-hub');
    await expect(page).toHaveURL(/\/admin\/client-hub(?:\?.*)?$/);

    const links = page.getByRole('link', { name: /^Open workspace for /i });
    await expect(links.first(), 'Seed at least one Client Hub project in the isolated E2E database').toBeVisible();
    const count = await links.count();
    expect(count, 'Seed at least one Client Hub project in the isolated E2E database').toBeGreaterThan(0);
    const hrefs = await links.evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('href'))
    );

    for (const href of hrefs) {
      expect(href).toMatch(/^\/admin\/client-hub\/[0-9a-f-]{36}$/i);
      await page.getByRole('link', { name: /^Open workspace for /i }).and(page.locator(`a[href="${href}"]`)).first().click();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByText('Users & Passwords', { exact: true }).first()).toBeVisible();
      await page.reload();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByText('Users & Passwords', { exact: true }).first()).toBeVisible();
      await page.goto('/admin/client-hub');
    }
  });
});
