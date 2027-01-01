import { NextResponse } from 'next/server';
import { createClient } from '@/app/lib/supabase/server';
import { getAdminClient } from '@/app/lib/supabase/admin';
import {
  HUB_VOICE_MIME_TYPES,
  verifyAudioMagicBytes,
} from '@/app/lib/client-hub-schemas';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The persisted voice note binds a readable, undeleted message to its storage object. */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const workId = url.searchParams.get('workId') ?? '';
  const channelId = url.searchParams.get('channelId') ?? '';
  const storagePath = url.searchParams.get('path') ?? '';
  const mimeParam = url.searchParams.get('mimeType');
  const mode = url.searchParams.get('mode') ?? 'stream';

  if (!UUID_REGEX.test(workId) || !UUID_REGEX.test(channelId)) {
    return NextResponse.json({ error: 'Invalid workId or channelId.' }, { status: 400 });
  }

  const expectedPrefix = `${workId.toLowerCase()}/${channelId.toLowerCase()}/`;
  if (!storagePath.startsWith(expectedPrefix) || storagePath.includes('..')) {
    return NextResponse.json({ error: 'Invalid storage path.' }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();

  if (authErr || !user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const { data: canRead } = await supabase.rpc('can_read_hub_channel', {
    p_channel_id: channelId,
  });
  if (!canRead) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  const { data: note, error: metadataError } = await supabase.from('hub_voice_notes')
    .select('mime_type,byte_size,hub_messages!fk_hub_voice_notes_msg!inner(deleted_at)')
    .eq('work_id', workId).eq('channel_id', channelId).eq('storage_path', storagePath)
    .is('hub_messages.deleted_at', null).maybeSingle();
  if (metadataError) {
    console.error('[hub-media] Voice metadata lookup failed', { code: metadataError.code });
    return NextResponse.json({ error: 'Playback unavailable.' }, { status: 503 });
  }
  if (!note) return NextResponse.json({ error: 'Voice note not found.' }, { status: 404 });
  const matchedMime = HUB_VOICE_MIME_TYPES.find((mime) => mime === note.mime_type);
  if (!matchedMime || (mimeParam !== null && mimeParam !== matchedMime)) {
    return NextResponse.json({ error: 'MIME type does not match this voice note.' }, { status: 415 });
  }

  const adminClient = getAdminClient();
  const { data: fileBlob, error: dlErr } = await adminClient.storage
    .from('hub-media')
    .download(storagePath);

  if (dlErr || !fileBlob) {
    return NextResponse.json({ error: 'Voice note not found.' }, { status: 404 });
  }

  const arrayBuffer = await fileBlob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.byteLength !== note.byte_size || !verifyAudioMagicBytes(bytes.subarray(0, Math.min(bytes.byteLength, 256)), matchedMime)) {
    return NextResponse.json(
      { error: 'Invalid audio binary signature.' },
      { status: 415 }
    );
  }

  if (mode === 'json') {
    const { data: signedData, error: signedErr } = await adminClient.storage
      .from('hub-media')
      .createSignedUrl(storagePath, 30);
    if (signedErr || !signedData) {
      return NextResponse.json({ error: 'Failed to create signed playback URL.' }, { status: 500 });
    }
    return NextResponse.json(
      { signedUrl: signedData.signedUrl, expiresInSeconds: 30 },
      { headers: { 'Cache-Control': 'private, no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' } }
    );
  }

  const totalSize = bytes.byteLength;
  const rangeHeader = request.headers.get('range');

  if (rangeHeader) {
    const match = rangeHeader.match(/^bytes=(\d+)-(\d*)$/);
    if (match) {
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;
      if (start >= 0 && start <= end && end < totalSize) {
        const chunk = bytes.slice(start, end + 1);
        return new Response(chunk, {
          status: 206,
          headers: {
            'Content-Type': matchedMime,
            'Content-Length': String(chunk.byteLength),
            'Content-Range': `bytes ${start}-${end}/${totalSize}`,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'private, no-store, max-age=0',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
    }
  }

  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': matchedMime,
      'Content-Length': String(totalSize),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
