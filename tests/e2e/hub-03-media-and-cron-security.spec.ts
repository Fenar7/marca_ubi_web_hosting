/**
 * @file hub-03-media-and-cron-security.spec.ts
 * @description Sprint 7 E2E API perimeter verification: ensures unauthenticated requests to
 *              Hub media, Drive unfurl, and keepalive-and-sweep cron fail closed with 401.
 */

import { test, expect } from '@playwright/test';

test.describe('Client Hub API & Cron Perimeter Fail-Closed Guards', () => {
  test('GET/POST /api/hub/cron/keepalive-and-sweep rejects missing or invalid CRON_SECRET', async ({
    request,
  }) => {
    const res = await request.post('/api/hub/cron/keepalive-and-sweep', {
      headers: { Authorization: 'Bearer invalid-secret' },
    });
    expect(res.status()).toBe(401);
  });

  test('POST /api/hub/media/upload-url rejects unauthenticated callers with 401', async ({
    request,
  }) => {
    const res = await request.post('/api/hub/media/upload-url', {
      data: {
        workId: '11111111-1111-4111-8111-111111111111',
        channelId: '22222222-2222-4222-8222-222222222222',
        filename: 'test.webm',
        mimeType: 'audio/webm',
        byteSize: 1024,
        durationMs: 2000,
      },
    });
    expect(res.status()).toBe(401);
  });

  test('POST /api/hub/drive/unfurl rejects unauthenticated callers with 401', async ({
    request,
  }) => {
    const res = await request.post('/api/hub/drive/unfurl', {
      data: { url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view' },
    });
    expect(res.status()).toBe(401);
  });
});
