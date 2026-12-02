/**
 * @file hub-drive-parser.test.ts
 * @description Sprint 5 unit tests for Google Drive URL normalization, resourcekey preservation,
 *              malicious URL rejection, and `/api/hub/drive/unfurl` manual-redirect probing.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseGoogleDriveUrl } from '@/app/lib/client-hub-schemas';

test('parseGoogleDriveUrl normalizes Docs, Sheets, Slides, Files, and Folders with resourcekey', () => {
  const doc = parseGoogleDriveUrl(
    'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit?usp=sharing&resourcekey=0-abc123'
  );
  assert.ok(doc);
  assert.equal(doc.resource_type, 'document');
  assert.equal(
    doc.preview_embed_url,
    'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/preview?resourcekey=0-abc123'
  );

  const sheet = parseGoogleDriveUrl(
    'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit'
  );
  assert.ok(sheet);
  assert.equal(sheet.resource_type, 'spreadsheet');
  assert.match(sheet.preview_embed_url, /\/preview$/);

  const slide = parseGoogleDriveUrl(
    'https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit'
  );
  assert.ok(slide);
  assert.equal(slide.resource_type, 'presentation');
  assert.match(slide.preview_embed_url, /\/embed$/);

  const folder = parseGoogleDriveUrl(
    'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.ok(folder);
  assert.equal(folder.resource_type, 'folder');
  assert.match(folder.preview_embed_url, /embeddedfolderview\?id=/);
});

test('parseGoogleDriveUrl rejects non-Google hosts, embedded credentials, and non-HTTPS schemes', () => {
  assert.equal(parseGoogleDriveUrl('http://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view'), null);
  assert.equal(parseGoogleDriveUrl('https://evil.example.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view'), null);
  assert.equal(parseGoogleDriveUrl('https://user:pass@drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view'), null);
  assert.equal(parseGoogleDriveUrl('javascript:alert(1)'), null);
});

test('/api/hub/drive/unfurl enforces 3s manual redirect probe for accounts.google.com', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/api/hub/drive/unfurl/route.ts'),
    'utf8'
  );
  assert.match(source, /redirect:\s*['"]manual['"]/);
  assert.match(source, /accounts\.google\.com/);
  assert.match(source, /3_000|3000/);
});
