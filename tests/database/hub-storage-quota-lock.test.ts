/**
 * @file hub-storage-quota-lock.test.ts
 * @description Sprint 5 verification for `reserve_hub_media_slot()` advisory lock concurrency
 *              protection, 650 MiB warning threshold, 800 MiB HTTP 413 hard lock, and
 *              `/api/hub/media/upload-url` RPC integration.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  HUB_STORAGE_ALERT_BYTES,
  HUB_STORAGE_SOFT_CAP_BYTES,
  MAX_VOICE_BYTES,
} from '@/app/lib/client-hub-schemas';

test('Storage quota constants match 650 MiB warning, 800 MiB cap, and 2.5 MiB max file', () => {
  assert.equal(HUB_STORAGE_ALERT_BYTES, 650 * 1024 * 1024);
  assert.equal(HUB_STORAGE_SOFT_CAP_BYTES, 800 * 1024 * 1024);
  assert.equal(MAX_VOICE_BYTES, 2.5 * 1024 * 1024);
});

test('Migration 4 reserve_hub_media_slot enforces pg_advisory_xact_lock and HTTP 413 / 429', () => {
  const migration4 = fs.readFileSync(
    path.resolve(
      process.cwd(),
      'supabase/migrations/20261202000004_client_hub_dlp_escalations_quota_audit.sql'
    ),
    'utf8'
  );

  assert.match(migration4, /pg_advisory_xact_lock\(hashtextextended\('marca_hub_media_quota_lock'/);
  assert.match(migration4, /c_warn_bytes CONSTANT BIGINT := 681574400/);
  assert.match(migration4, /c_cap_bytes\s+CONSTANT BIGINT := 838860800/);
  assert.match(migration4, /'http_status', 413/);
  assert.match(migration4, /'http_status', 429/);
  assert.match(migration4, /commit_hub_media_slot_on_voice_note/);
});

test('/api/hub/media/upload-url calls reserve_hub_media_slot RPC and propagates 413 status', () => {
  const routeSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/api/hub/media/upload-url/route.ts'),
    'utf8'
  );
  assert.match(routeSource, /rpc\('reserve_hub_media_slot'/);
  assert.match(routeSource, /413/);
  assert.match(routeSource, /createSignedUploadUrl/);
});
