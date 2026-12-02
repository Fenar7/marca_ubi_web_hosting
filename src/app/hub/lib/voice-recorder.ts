/**
 * @file voice-recorder.ts
 * @description Cross-browser MediaRecorder utility for Marca Ubi Client Hub voice notes.
 *              Selects `audio/mp4` (iOS-first) -> `audio/webm;codecs=opus` (+ `fix-webm-duration`)
 *              -> `audio/ogg;codecs=opus`, samples 64-bar `AnalyserNode` peaks, enforces 110s warning
 *              and 120s / 2.5 MiB hard cap, and auto-flushes on `visibilitychange` / `track.onended`.
 * @module hub/lib/voice-recorder
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import fixWebmDuration from 'fix-webm-duration';
import {
  MAX_VOICE_BYTES,
  VOICE_WARNING_AT_MS,
  VOICE_WAVEFORM_BAR_COUNT,
} from '@/app/lib/client-hub-schemas';
import type { HubVoiceMimeType } from '@/types/client-hub';
import { clearVoiceDraft, saveVoiceDraft } from './voiceDraftStorage';

export const HARD_STOP_DURATION_MS = 120_000;

export interface VoiceRecordingResult {
  blob: Blob;
  mimeType: HubVoiceMimeType;
  durationMs: number;
  waveformPeaks: number[];
}

const MIME_PRIORITY: ReadonlyArray<HubVoiceMimeType> = [
  'audio/mp4',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

export function selectSupportedVoiceMime(): HubVoiceMimeType | null {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return null;
  }
  for (const candidate of MIME_PRIORITY) {
    if (MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function normalizeWaveformBars(samples: number[]): number[] {
  if (samples.length === 0) {
    return Array.from({ length: VOICE_WAVEFORM_BAR_COUNT }, () => 12);
  }
  const bars: number[] = [];
  const step = samples.length / VOICE_WAVEFORM_BAR_COUNT;
  for (let i = 0; i < VOICE_WAVEFORM_BAR_COUNT; i++) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let peak = 0;
    for (let j = start; j < end && j < samples.length; j++) {
      if (samples[j] > peak) peak = samples[j];
    }
    bars.push(Math.min(100, Math.max(4, Math.round(peak))));
  }
  return bars;
}

export interface VoiceRecorderSession {
  stop: () => Promise<VoiceRecordingResult>;
  cancel: () => Promise<void>;
}

export interface StartVoiceRecorderOptions {
  channelId: string;
  onTick?: (elapsedMs: number, isWarning: boolean) => void;
  onAutoStop?: (result: VoiceRecordingResult) => void;
  onError?: (message: string) => void;
}

export async function startVoiceRecorder({
  channelId,
  onTick,
  onAutoStop,
  onError,
}: StartVoiceRecorderOptions): Promise<VoiceRecorderSession> {
  const mimeType = selectSupportedVoiceMime();
  if (!mimeType) {
    throw new Error('Voice recording is not supported in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const recorder = new MediaRecorder(stream, {
    mimeType,
    audioBitsPerSecond: 48_000,
  });

  const chunks: Blob[] = [];
  let totalBytes = 0;
  const rawSamples: number[] = [];
  const startedAt = Date.now();
  let stopped = false;

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
  source.connect(analyser);
  const freqBuf = new Uint8Array(analyser.frequencyBinCount);

  let resolveStop: ((res: VoiceRecordingResult) => void) | null = null;
  let tickTimer: ReturnType<typeof setInterval> | null = null;

  const cleanup = () => {
    if (tickTimer) clearInterval(tickTimer);
    document.removeEventListener('visibilitychange', handleVisibility);
    for (const track of stream.getTracks()) {
      track.stop();
    }
    void audioCtx.close().catch(() => undefined);
  };

  const finalizeRecording = async (): Promise<VoiceRecordingResult> => {
    const durationMs = Math.min(HARD_STOP_DURATION_MS, Math.max(800, Date.now() - startedAt));
    let finalBlob = new Blob(chunks, { type: mimeType });
    if (mimeType.startsWith('audio/webm')) {
      try {
        finalBlob = await fixWebmDuration(finalBlob, durationMs, { logger: false });
      } catch {
        // Fallback to raw WebM blob if duration patching fails.
      }
    }
    await clearVoiceDraft(channelId);
    return {
      blob: finalBlob,
      mimeType,
      durationMs,
      waveformPeaks: normalizeWaveformBars(rawSamples),
    };
  };

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
      totalBytes += ev.data.size;
      const elapsed = Date.now() - startedAt;
      void saveVoiceDraft({
        channelId,
        mimeType,
        chunks: [...chunks],
        durationMs: elapsed,
        waveformPeaks: normalizeWaveformBars(rawSamples),
        updatedAt: Date.now(),
      });

      if (totalBytes >= MAX_VOICE_BYTES && !stopped) {
        stopped = true;
        recorder.stop();
      }
    }
  };

  recorder.onstop = () => {
    cleanup();
    void finalizeRecording().then((result) => {
      if (resolveStop) {
        resolveStop(result);
      } else if (onAutoStop) {
        onAutoStop(result);
      }
    });
  };

  recorder.onerror = () => {
    cleanup();
    onError?.('Microphone recording interrupted.');
  };

  function handleVisibility(): void {
    if (document.visibilityState === 'hidden' && !stopped && recorder.state === 'recording') {
      stopped = true;
      recorder.stop();
    }
  }

  document.addEventListener('visibilitychange', handleVisibility);
  for (const track of stream.getAudioTracks()) {
    track.onended = () => {
      if (!stopped && recorder.state === 'recording') {
        stopped = true;
        recorder.stop();
      }
    };
  }

  tickTimer = setInterval(() => {
    analyser.getByteFrequencyData(freqBuf);
    let maxVal = 0;
    for (let i = 0; i < freqBuf.length; i++) {
      if (freqBuf[i] > maxVal) maxVal = freqBuf[i];
    }
    rawSamples.push((maxVal / 255) * 100);

    const elapsed = Date.now() - startedAt;
    onTick?.(elapsed, elapsed >= VOICE_WARNING_AT_MS);
    if (elapsed >= HARD_STOP_DURATION_MS && !stopped && recorder.state === 'recording') {
      stopped = true;
      recorder.stop();
    }
  }, 200);

  recorder.start(1000);

  return {
    stop: () =>
      new Promise<VoiceRecordingResult>((resolve) => {
        resolveStop = resolve;
        if (!stopped && recorder.state === 'recording') {
          stopped = true;
          recorder.stop();
        } else if (stopped && chunks.length > 0) {
          void finalizeRecording().then(resolve);
        }
      }),
    cancel: async () => {
      stopped = true;
      if (recorder.state === 'recording') {
        recorder.stop();
      }
      cleanup();
      await clearVoiceDraft(channelId);
    },
  };
}
