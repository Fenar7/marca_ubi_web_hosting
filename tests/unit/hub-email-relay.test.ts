/**
 * @file hub-email-relay.test.ts
 * @description Unit verification for Custom SMTP Relay (`src/app/lib/hub-email-relay.ts`),
 *              masked sender identity (`notifications@hub.marcaubi.com`), CRLF header injection
 *              prevention, HTML entity escaping, and zero-PII audit logging.
 */

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  HUB_MASKED_SENDER_EMAIL,
  dispatchHubInviteEmail,
  dispatchHubKillSwitchNotice,
  dispatchHubPasswordResetEmail,
  dispatchHubSecurityAlert,
  escapeEmailHtml,
  maskRecipientForAudit,
  sanitizeSmtpHeaderValue,
} from '@/app/lib/hub-email-relay';

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

afterEach(() => {
  process.env = { ...originalEnv };
  globalThis.fetch = originalFetch;
});

describe('Client Hub Sprint 2: Custom SMTP Relay & Masked Notifications', () => {
  it('enforces masked sender identity and neutralizes CRLF header & HTML injections', () => {
    assert.equal(HUB_MASKED_SENDER_EMAIL, 'notifications@hub.marcaubi.com');

    const crlfAttempt = sanitizeSmtpHeaderValue('PRJ-1001\r\nBcc: attacker@evil.com');
    assert.equal(crlfAttempt.includes('\r'), false);
    assert.equal(crlfAttempt.includes('\n'), false);

    const escaped = escapeEmailHtml('<script>alert("xss")</script> & \'quote\'');
    assert.equal(escaped, '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;quote&#39;');

    assert.equal(maskRecipientForAudit('Client.CEO@AcmeCorp.com'), 'c***@acmecorp.com');
  });

  it('dispatches invite, reset, kill-switch, and security alerts via console_audit fallback with zero secret leakage', async () => {
    delete process.env.HUB_SMTP_WEBHOOK_URL;
    delete process.env.SMTP_HOST;

    const capturedLogs: string[] = [];
    const origInfo = console.info;
    console.info = (...args: unknown[]) => {
      capturedLogs.push(JSON.stringify(args));
    };

    try {
      const inviteRes = await dispatchHubInviteEmail({
        recipientEmail: 'chris@alphacorp.com',
        recipientName: 'Chris <Admin>',
        projectCode: 'PRJ-2040',
        projectTitle: 'Alpha Brand Launch',
        temporaryPassword: 'TopSecretTempPassword!99',
        hubLoginUrl: 'https://marcaubi.com/hub/login',
      });
      assert.equal(inviteRes.delivered, true);
      assert.equal(inviteRes.channel, 'console_audit');
      assert.equal(inviteRes.sanitizedRecipient, 'c***@alphacorp.com');

      const resetRes = await dispatchHubPasswordResetEmail({
        recipientEmail: 'chris@alphacorp.com',
        recipientName: 'Chris',
        projectCode: 'PRJ-2040',
        temporaryPassword: 'AnotherTempPassword!88',
        hubLoginUrl: 'https://marcaubi.com/hub/login',
      });
      assert.equal(resetRes.delivered, true);

      const ksRes = await dispatchHubKillSwitchNotice({
        recipientEmail: 'chris@alphacorp.com',
        recipientName: 'Chris',
        projectCode: 'PRJ-2040',
        projectTitle: 'Alpha Brand Launch',
      });
      assert.equal(ksRes.delivered, true);

      const alertRes = await dispatchHubSecurityAlert({
        recipientEmail: 'chris@alphacorp.com',
        projectCode: 'PRJ-2040',
        summary: 'DLP threshold triggered',
      });
      assert.equal(alertRes.delivered, true);

      const combinedLogs = capturedLogs.join('\n');
      assert.equal(combinedLogs.includes('TopSecretTempPassword!99'), false);
      assert.equal(combinedLogs.includes('chris@alphacorp.com'), false);
      assert.equal(combinedLogs.includes('notifications@hub.marcaubi.com'), true);
    } finally {
      console.info = origInfo;
    }
  });

  it('dispatches via HUB_SMTP_WEBHOOK_URL with masked sender and escaped HTML payload', async () => {
    process.env.HUB_SMTP_WEBHOOK_URL = 'https://relay.example.test/send';
    process.env.HUB_SMTP_WEBHOOK_TOKEN = 'test-relay-token';

    const capturedPayloads: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedPayloads.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    const res = await dispatchHubInviteEmail({
      recipientEmail: 'founder@acme.com',
      recipientName: 'Alex <CEO>',
      projectCode: 'PRJ-9001\r\nBcc: leak@evil.com',
      projectTitle: 'Acme Rebrand',
      temporaryPassword: 'TempPass!2026Alpha',
      hubLoginUrl: 'https://marcaubi.com/hub/login',
    });

    assert.equal(res.delivered, true);
    assert.equal(res.channel, 'webhook');
    const capturedBody = capturedPayloads[0];
    assert.ok(capturedBody);
    assert.equal(String(capturedBody.from).includes('notifications@hub.marcaubi.com'), true);
    assert.equal(String(capturedBody.subject).includes('\r'), false);
    assert.equal(String(capturedBody.subject).includes('\n'), false);
    assert.equal(String(capturedBody.html).includes('&lt;CEO&gt;'), true);
  });
});
