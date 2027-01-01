/**
 * @file hub-media-security.test.ts
 * @description Sprint 5 security tests for audio binary magic-byte verification (anti-SVG/HTML
 *              spoofing), `X-Content-Type-Options: nosniff` + 206 Range streaming, and zero
 *              sandbox attribute on GoogleDrivePreviewModal.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { verifyAudioMagicBytes } from '../../src/app/lib/client-hub-schemas.ts';

test('verifyAudioMagicBytes validates MP4, WebM, and OGG signatures and rejects spoofed SVG/HTML', () => {
  const mp4Header = new Uint8Array([
    0x00, 0x00, 0x00, 0x10, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 0x00, 0x00, 0x00, 0x00,
  ]);
  assert.equal(verifyAudioMagicBytes(mp4Header, 'audio/mp4'), true);

  const webmHeader = new Uint8Array([
    0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81,
  ]);
  assert.equal(verifyAudioMagicBytes(webmHeader, 'audio/webm;codecs=opus'), true);

  const oggHeader = new Uint8Array([
    0x4f, 0x67, 0x67, 0x53, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
  assert.equal(verifyAudioMagicBytes(oggHeader, 'audio/ogg;codecs=opus'), true);

  const spoofedSvg = new TextEncoder().encode('<svg onload=alert(1)>');
  assert.equal(verifyAudioMagicBytes(spoofedSvg, 'audio/webm'), false);
  assert.equal(verifyAudioMagicBytes(spoofedSvg, 'audio/mp4'), false);
  assert.equal(verifyAudioMagicBytes(spoofedSvg, 'audio/ogg'), false);

  const spoofedHtml = new TextEncoder().encode('<!DOCTYPE html><script>alert(1)</script>');
  assert.equal(verifyAudioMagicBytes(spoofedHtml, 'audio/webm;codecs=opus'), false);
});

test('/api/hub/media/signed-url validates stored voice metadata without mutating storage and preserves Range streaming', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/api/hub/media/signed-url/route.ts'),
    'utf8'
  );
  assert.match(source, /verifyAudioMagicBytes/);
  assert.doesNotMatch(source, /\.remove\(/);
  assert.match(source, /from\('hub_voice_notes'\)/);
  assert.match(source, /bytes.byteLength !== note.byte_size/);
  assert.match(source, /mimeParam !== matchedMime/);
  assert.match(source, /X-Content-Type-Options['"]?:\s*['"]nosniff['"]/);
  assert.match(source, /status:\s*206/);
});

test('GoogleDrivePreviewModal uses UnifiedModal styles and omits iframe sandbox attribute', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/hub/[projectCode]/components/GoogleDrivePreviewModal.tsx'),
    'utf8'
  );
  assert.match(source, /UnifiedModal\.module\.scss/);
  assert.match(source, /Open in Google Drive ↗/);
  assert.match(source, /Copy Link/);
  assert.match(source, /Discuss in Thread/);
  assert.doesNotMatch(source, /\bsandbox=/);
});
