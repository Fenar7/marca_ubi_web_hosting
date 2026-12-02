/**
 * @file hub-dlp-classifier.test.ts
 * @description Sprint 6 unit tests for the anti-bypass DLP classifier (`scanHubTextForDlp`):
 *              NFKC normalization, zero-width stripping, `[at]`/`[dot]` obfuscation,
 *              spelled-out digits, WhatsApp/Telegram/Calendly links, and whitelist exemptions.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { scanHubTextForDlp } from '@/app/lib/client-hub-schemas';

test('scanHubTextForDlp detects raw emails, phone numbers, and WhatsApp/Telegram links', () => {
  const email = scanHubTextForDlp('Email: founder.personal@gmail.com');
  assert.equal(email.flagged, true);
  assert.equal(email.incidentType, 'email_address');

  const phone = scanHubTextForDlp('Call me on +91 98765 43210 directly');
  assert.equal(phone.flagged, true);
  assert.equal(phone.incidentType, 'phone_number');

  const wa = scanHubTextForDlp('Ping me at https://wa.me/919876543210');
  assert.equal(wa.flagged, true);
  assert.equal(wa.incidentType, 'whatsapp_link');

  const tg = scanHubTextForDlp('Join t.me/private_handle_chat');
  assert.equal(tg.flagged, true);
  assert.equal(tg.incidentType, 'telegram_link');
});

test('scanHubTextForDlp catches obfuscated contacts (zero-width, [at]/[dot], spelled digits)', () => {
  const obfuscatedEmail = scanHubTextForDlp('ceo\u200B [at] acme [dot] io');
  assert.equal(obfuscatedEmail.flagged, true);
  assert.equal(obfuscatedEmail.incidentType, 'obfuscated_contact');

  const spelledDigits = scanHubTextForDlp('My number is nine eight seven six five four three two one zero');
  assert.equal(spelledDigits.flagged, true);
  assert.equal(spelledDigits.incidentType, 'obfuscated_contact');
});

test('scanHubTextForDlp respects curated project hub_dlp_whitelist patterns', () => {
  const whitelisted = scanHubTextForDlp(
    'Add support@clientbrand.com to the footer contact card.',
    ['support@clientbrand.com']
  );
  assert.equal(whitelisted.flagged, false);
});
