'use client';

/**
 * @file useHubRealtime.ts
 * @description Private Supabase Broadcast subscription hook for `/hub/[projectCode]`.
 *              Enforces the strict 2-topic-per-tab cap (`hub:project:{workId}` and active
 *              `hub:channel:{channelId}`) with `config: { private: true }`, zero
 *              `postgres_changes`, zero keystroke presence, and instant eviction on
 *              `access_revoked` or `channel_reclassified` (EC #9, #13, #31).
 * @module hub/lib/useHubRealtime
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { useEffect, useMemo, useRef } from 'react';
import { createClient } from '@/app/lib/supabase/client';
import type { RealtimeChannel } from '@supabase/supabase-js';

export interface UseHubRealtimeOptions {
  workId: string;
  activeChannelId: string | null;
  currentUserId: string;
  onChannelEvent: () => void;
  onProjectUpdated: () => void;
  onAccessRevoked: () => void;
  onChannelReclassified: (channelId: string) => void;
}

export function useHubRealtime({
  workId,
  activeChannelId,
  currentUserId,
  onChannelEvent,
  onProjectUpdated,
  onAccessRevoked,
  onChannelReclassified,
}: UseHubRealtimeOptions): void {
  const supabase = useMemo(() => createClient(), []);
  const callbacksRef = useRef({
    onChannelEvent,
    onProjectUpdated,
    onAccessRevoked,
    onChannelReclassified,
  });

  useEffect(() => {
    callbacksRef.current = {
      onChannelEvent,
      onProjectUpdated,
      onAccessRevoked,
      onChannelReclassified,
    };
  });

  // Topic 1: Project-wide governance & security broadcast channel (`hub:project:{workId}`).
  useEffect(() => {
    if (!workId) return;

    const projectTopic = `hub:project:${workId}`;
    const channel: RealtimeChannel = supabase
      .channel(projectTopic, { config: { private: true } })
      .on('broadcast', { event: 'project_updated' }, () => {
        callbacksRef.current.onProjectUpdated();
      })
      .on('broadcast', { event: 'access_revoked' }, (msg) => {
        const targetId =
          msg?.payload && typeof msg.payload === 'object'
            ? (msg.payload as Record<string, unknown>).targetUserId
            : null;
        if (!targetId || targetId === currentUserId) {
          callbacksRef.current.onAccessRevoked();
        }
      })
      .on('broadcast', { event: 'channel_reclassified' }, (msg) => {
        const reclassifiedId =
          msg?.payload && typeof msg.payload === 'object'
            ? String((msg.payload as Record<string, unknown>).channelId ?? '')
            : '';
        if (reclassifiedId) {
          callbacksRef.current.onChannelReclassified(reclassifiedId);
        } else {
          callbacksRef.current.onProjectUpdated();
        }
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, workId, currentUserId]);

  // Topic 2: Active channel message & reaction broadcast channel (`hub:channel:{activeChannelId}`).
  useEffect(() => {
    if (!activeChannelId) return;

    const channelTopic = `hub:channel:${activeChannelId}`;
    const channel: RealtimeChannel = supabase
      .channel(channelTopic, { config: { private: true } })
      .on('broadcast', { event: 'message_created' }, () => {
        callbacksRef.current.onChannelEvent();
      })
      .on('broadcast', { event: 'message_updated' }, () => {
        callbacksRef.current.onChannelEvent();
      })
      .on('broadcast', { event: 'reaction_toggled' }, () => {
        callbacksRef.current.onChannelEvent();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, activeChannelId]);
}
