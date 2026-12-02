/**
 * @file route.ts
 * @description Protected maintenance gateway for Client Hub Free-Tier continuity & quota hygiene:
 *              1. Enforces cryptographic `CRON_SECRET` Bearer authorization.
 *              2. Executes `public.hub_keepalive_ping()` every 48h to prevent Supabase Free-Tier pause.
 *              3. Sweeps expired `reserved` rows via `public.sweep_stale_hub_media_reservations()`.
 *              4. Computes total committed/reserved media bytes against the 650 MiB warning threshold.
 * @route GET/POST /api/hub/cron/keepalive-and-sweep
 * @module api/hub/cron/keepalive-and-sweep
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminClient } from '@/app/lib/supabase/admin';
import { HUB_STORAGE_ALERT_BYTES } from '@/app/lib/client-hub-schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isAuthorizedCron(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim() ?? '';
  if (!secret) {
    return false;
  }
  const authHeader = request.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret}`;
  const hashA = crypto.createHash('sha256').update(authHeader, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function handleCron(request: NextRequest): Promise<NextResponse> {
  const startedAt = performance.now();

  if (!isAuthorizedCron(request)) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Invalid or missing CRON_SECRET.' },
      { status: 401 }
    );
  }

  try {
    const adminClient = getAdminClient();
    const [pingRes, sweepRes, usageRes] = await Promise.all([
      adminClient.rpc('hub_keepalive_ping'),
      adminClient.rpc('sweep_stale_hub_media_reservations'),
      adminClient
        .from('hub_storage_usage')
        .select('byte_size')
        .in('status', ['reserved', 'committed']),
    ]);

    if (pingRes.error || sweepRes.error || usageRes.error) {
      return NextResponse.json(
        {
          success: false,
          error:
            pingRes.error?.message ??
            sweepRes.error?.message ??
            usageRes.error?.message ??
            'Maintenance RPC or storage query failed.',
        },
        { status: 500 }
      );
    }

    const usedBytes = (usageRes.data ?? []).reduce(
      (acc, row) => acc + (Number((row as { byte_size?: unknown }).byte_size) || 0),
      0
    );

    return NextResponse.json({
      success: true,
      keepaliveAt: pingRes.data ?? null,
      sweptCount: sweepRes.data ?? 0,
      usedBytes,
      warnThresholdReached: usedBytes >= HUB_STORAGE_ALERT_BYTES,
      executedAt: new Date().toISOString(),
      durationMs: Math.round(performance.now() - startedAt),
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Unexpected cron failure.',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handleCron(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handleCron(request);
}
