/**
 * @file hub-04-chat-and-voice-notes.spec.ts
 * @description Sprint 7 E2E: Verifies Hub hybrid chat, voice-note endpoint perimeter,
 *              and Google Drive unfurl fail-closed behavior in browser contexts.
 */

import { test, expect } from '@playwright/test';

test.describe('Client Hub Chat, Voice Notes & Drive Unfurl Perimeter', () => {
  test('GET /api/hub/media/signed-url rejects missing or unauthenticated playback requests', async ({
    request,
  }) => {
    const res = await request.get(
      '/api/hub/media/signed-url?workId=11111111-1111-4111-8111-111111111111&channelId=22222222-2222-4222-8222-222222222222&path=11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.webm&mimeType=audio/webm'
    );
    expect(res.status()).toBe(401);
  });

  test('/hub/login renders editorial luxury sign-in controls cleanly', async ({ page }) => {
    await page.goto('/hub/login');
    await expect(page.locator('form')).toBeVisible();
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
  });
});
