'use client';

/**
 * @file VoiceRecorderComposer.tsx
 * @description Cross-browser voice note recorder control for the Hub message composer.
 *              Reserves an 800 MiB quota-guarded slot via `POST /api/hub/media/upload-url`,
 *              uploads the audio blob, and posts a `voice_note` message via `sendHubMessageAction`.
 * @module hub/components/VoiceRecorderComposer
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useRef, useState } from 'react';
import { sendHubMessageAction } from '@/app/actions/client-hub-messaging';
import { createClient } from '@/app/lib/supabase/client';
import {
  startVoiceRecorder,
  type VoiceRecorderSession,
  type VoiceRecordingResult,
} from '@/app/hub/lib/voice-recorder';
import styles from './VoiceRecorderComposer.module.scss';

export interface VoiceRecorderComposerProps {
  workId: string;
  channelId: string;
  parentMessageId?: string | null;
  onVoiceSent: () => void;
}

function formatSeconds(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function VoiceRecorderComposer({
  workId,
  channelId,
  parentMessageId = null,
  onVoiceSent,
}: VoiceRecorderComposerProps): React.ReactElement {
  const sessionRef = useRef<VoiceRecorderSession | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isWarning, setIsWarning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function uploadAndSendVoice(result: VoiceRecordingResult): Promise<void> {
    setIsUploading(true);
    setErrorMsg(null);
    try {
      const slotRes = await fetch('/api/hub/media/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workId,
          channelId,
          filename: `voice-note.${result.mimeType.startsWith('audio/mp4') ? 'm4a' : result.mimeType.startsWith('audio/ogg') ? 'ogg' : 'webm'}`,
          mimeType: result.mimeType,
          byteSize: result.blob.size,
          durationMs: result.durationMs,
        }),
      });

      const slotJson = (await slotRes.json()) as {
        error?: string;
        storagePath?: string;
        token?: string;
      };

      if (slotRes.status === 413) {
        setErrorMsg(
          slotJson.error ??
            'Storage quota exceeded (800 MiB limit). Contact Marca Ubi Support or clear old media.'
        );
        return;
      }

      if (!slotRes.ok || !slotJson.storagePath || !slotJson.token) {
        setErrorMsg(slotJson.error ?? 'Voice upload slot denied.');
        return;
      }

      const supabase = createClient();
      const { error: upErr } = await supabase.storage
        .from('hub-media')
        .uploadToSignedUrl(slotJson.storagePath, slotJson.token, result.blob, {
          contentType: result.mimeType,
        });

      if (upErr) {
        setErrorMsg(upErr.message || 'Failed to upload voice note.');
        return;
      }

      const sendRes = await sendHubMessageAction({
        workId,
        channelId,
        messageKind: 'voice_note',
        body: `Voice note (${formatSeconds(result.durationMs)})`,
        parentMessageId: parentMessageId ?? null,
        clientNonce: crypto.randomUUID(),
        voiceNote: {
          storagePath: slotJson.storagePath,
          mimeType: result.mimeType,
          byteSize: result.blob.size,
          durationMs: result.durationMs,
          waveformPeaks: result.waveformPeaks,
        },
      });

      if (!sendRes.success) {
        setErrorMsg(sendRes.error ?? 'Failed to attach voice note.');
        return;
      }

      onVoiceSent();
    } finally {
      setIsUploading(false);
    }
  }

  async function handleStart(): Promise<void> {
    setErrorMsg(null);
    try {
      setElapsedMs(0);
      setIsWarning(false);
      const session = await startVoiceRecorder({
        channelId,
        onTick: (ms, warn) => {
          setElapsedMs(ms);
          setIsWarning(warn);
        },
        onAutoStop: (result) => {
          setIsRecording(false);
          sessionRef.current = null;
          void uploadAndSendVoice(result);
        },
        onError: (msg) => {
          setIsRecording(false);
          sessionRef.current = null;
          setErrorMsg(msg);
        },
      });
      sessionRef.current = session;
      setIsRecording(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Microphone access denied.');
    }
  }

  async function handleStopAndSend(): Promise<void> {
    if (!sessionRef.current) return;
    const session = sessionRef.current;
    sessionRef.current = null;
    setIsRecording(false);
    const result = await session.stop();
    await uploadAndSendVoice(result);
  }

  async function handleCancel(): Promise<void> {
    if (!sessionRef.current) return;
    const session = sessionRef.current;
    sessionRef.current = null;
    setIsRecording(false);
    await session.cancel();
  }

  return (
    <div className={styles.recorderBox}>
      {!isRecording ? (
        <button
          type="button"
          className={styles.recordBtn}
          disabled={isUploading}
          onClick={() => void handleStart()}
          aria-label="Record voice note"
        >
          {isUploading ? 'Uploading Voice...' : 'Record Voice'}
        </button>
      ) : (
        <>
          <button
            type="button"
            className={`${styles.recordBtn} ${styles.recordingActive} ${
              isWarning ? styles.warningPulse : ''
            }`}
            onClick={() => void handleStopAndSend()}
          >
            Stop &amp; Send
          </button>
          <span className={styles.timerLabel}>
            {formatSeconds(elapsedMs)} / 2:00 {isWarning ? '· Wrapping up' : ''}
          </span>
          <button
            type="button"
            className={styles.recordBtn}
            onClick={() => void handleCancel()}
          >
            Cancel
          </button>
        </>
      )}

      {errorMsg && (
        <span role="alert" className={styles.errorNote}>
          {errorMsg}
        </span>
      )}
    </div>
  );
}
