/**
 * @file hub-01-portal-auth-and-a11y.spec.ts
 * @description Sprint 7 E2E: WCAG 2.1 AA (@axe-core/playwright) and responsive overflow sweep
 *              (320px, 375px, 768px, 1280px, 1440px) across Client Hub public/status routes.
 */

import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
] as const;

const HUB_PUBLIC_ROUTES = ['/hub/login', '/hub/revoked', '/hub/unavailable'] as const;

test.describe('Client Hub Accessibility & Responsive Overflow Matrix', () => {
  for (const route of HUB_PUBLIC_ROUTES) {
    test(`WCAG 2.1 AA audit passes on ${route}`, async ({ page }) => {
      await page.goto(route, { waitUntil: 'networkidle' });
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(results.violations).toEqual([]);
    });

    for (const vp of VIEWPORTS) {
      test(`Zero horizontal overflow on ${route} at ${vp.width}x${vp.height}`, async ({ page }) => {
        await page.setViewportSize(vp);
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        const hasOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(hasOverflow).toBe(false);
      });
    }
  }
});
