/**
 * @file route.ts
 * @description `POST /api/hub/drive/unfurl`
 *              Normalizes Google Drive / Docs / Sheets / Slides / Folder links via
 *              `parseGoogleDriveUrl()` and performs a 3-second `redirect: 'manual'` probe
 *              to detect `accounts.google.com` auth walls (`isRestrictedHint: true`).
 * @module api/hub/drive/unfurl
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/app/lib/supabase/server';
import { parseGoogleDriveUrl } from '@/app/lib/client-hub-schemas';

const unfurlSchema = z.object({
  url: z.string().trim().min(1).max(1000),
});

export async function POST(request: Request): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsedInput = unfurlSchema.safeParse(body);
  if (!parsedInput.success) {
    return NextResponse.json({ error: 'A valid Google Drive URL is required.' }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();

  if (authErr || !user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const parsedDrive = parseGoogleDriveUrl(parsedInput.data.url);
  if (!parsedDrive) {
    return NextResponse.json(
      { error: 'URL must be a supported Google Drive, Docs, Sheets, or Slides link.' },
      { status: 400 }
    );
  }

  let isRestrictedHint = false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3_000);

  try {
    const probeRes = await fetch(parsedDrive.canonical_url, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
    });
    const location = probeRes.headers.get('location') ?? '';
    if (
      probeRes.status === 401 ||
      probeRes.status === 403 ||
      location.includes('accounts.google.com')
    ) {
      isRestrictedHint = true;
    }
  } catch {
    // Timeout or network probe failure conservatively hints that external access may be restricted.
    isRestrictedHint = true;
  } finally {
    clearTimeout(timeout);
  }

  return NextResponse.json({
    driveFileId: parsedDrive.drive_file_id,
    resourceType: parsedDrive.resource_type,
    canonicalUrl: parsedDrive.canonical_url,
    previewEmbedUrl: parsedDrive.preview_embed_url,
    title: `Google ${parsedDrive.resource_type.charAt(0).toUpperCase() + parsedDrive.resource_type.slice(1)}`,
    isRestrictedHint,
  });
}
