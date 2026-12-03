/**
 * @file route.ts
 * @description `POST /api/hub/media/upload-url`
 *              Reserves a project/channel-scoped voice note slot via `reserve_hub_media_slot()`
 *              (PostgreSQL advisory lock, 650 MiB warning, 800 MiB HTTP 413 hard lock) and
 *              issues a Supabase Storage signed upload URL for the private `hub-media` bucket.
 * @module api/hub/media/upload-url
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { NextResponse } from 'next/server';
import { createClient } from '@/app/lib/supabase/server';
import { getAdminClient } from '@/app/lib/supabase/admin';
import { requestVoiceUploadSlotSchema } from '@/app/lib/client-hub-schemas';
import type { HubVoiceMimeType } from '@/types/client-hub';

function extensionForMime(mime: HubVoiceMimeType): 'm4a' | 'webm' | 'ogg' {
  if (mime.startsWith('audio/mp4')) return 'm4a';
  if (mime.startsWith('audio/ogg')) return 'ogg';
  return 'webm';
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = requestVoiceUploadSlotSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid voice upload request.' },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();

  if (authErr || !user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const { workId, channelId, mimeType, byteSize } = parsed.data;
  const { data: canWrite } = await supabase.rpc('can_write_hub_channel', {
    p_channel_id: channelId,
  });
  if (!canWrite) {
    return NextResponse.json({ error: 'Forbidden: channel write access denied.' }, { status: 403 });
  }

  const ext = extensionForMime(mimeType);
  const storagePath = `${workId.toLowerCase()}/${channelId.toLowerCase()}/${crypto.randomUUID()}.${ext}`;

  const { data: reservation, error: rpcErr } = await supabase.rpc('reserve_hub_media_slot', {
    p_work_id: workId,
    p_channel_id: channelId,
    p_storage_path: storagePath,
    p_byte_size: byteSize,
  });

  if (rpcErr || !reservation || typeof reservation !== 'object') {
    return NextResponse.json(
      { error: rpcErr?.message || 'Unable to reserve voice storage slot.' },
      { status: 403 }
    );
  }

  const resObj = reservation as Record<string, unknown>;
  if (!resObj.allowed) {
    const httpStatus = typeof resObj.http_status === 'number' ? resObj.http_status : 413;
    return NextResponse.json(
      {
        error:
          httpStatus === 413
            ? 'Client Hub 800 MiB storage cap reached. Contact Marca Ubi Support.'
            : 'Too many pending uploads; please wait a moment.',
        code: resObj.code ?? 'HUB_MEDIA_QUOTA_EXCEEDED',
        usedBytes: resObj.used_bytes ?? null,
        capBytes: resObj.cap_bytes ?? null,
      },
      { status: httpStatus }
    );
  }

  const adminClient = getAdminClient();
  const { data: signed, error: signErr } = await adminClient.storage
    .from('hub-media')
    .createSignedUploadUrl(storagePath);

  if (signErr || !signed) {
    return NextResponse.json(
      { error: signErr?.message || 'Failed to generate upload URL.' },
      { status: 500 }
    );
  }

  return NextResponse.json({
    signedUrl: signed.signedUrl,
    token: signed.token,
    storagePath,
    reservationId: resObj.reservation_id ?? null,
    warnThresholdReached: Boolean(resObj.warn_threshold_reached),
  });
}
