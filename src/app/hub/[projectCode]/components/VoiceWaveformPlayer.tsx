'use client';

/**
 * @file VoiceWaveformPlayer.tsx
 * @description 64-bar voice note waveform player with `1x / 1.5x / 2x` speed toggle,
 *              streaming via authenticated HTTP 206 Range endpoint `/api/hub/media/signed-url`.
 * @module hub/components/VoiceWaveformPlayer
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useRef, useState } from 'react';
import type { HubVoiceNoteMetadata } from '@/types/client-hub';
import styles from './VoiceWaveformPlayer.module.scss';

export interface VoiceWaveformPlayerProps {
  workId: string;
  channelId: string;
  voiceNote: HubVoiceNoteMetadata;
}

const SPEEDS = [1, 1.5, 2] as const;

export function VoiceWaveformPlayer({
  workId,
  channelId,
  voiceNote,
}: VoiceWaveformPlayerProps): React.ReactElement {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedIndex, setSpeedIndex] = useState(0);

  const srcUrl = `/api/hub/media/signed-url?workId=${encodeURIComponent(workId)}&channelId=${encodeURIComponent(channelId)}&path=${encodeURIComponent(voiceNote.storage_path)}&mimeType=${encodeURIComponent(voiceNote.mime_type)}`;
  const totalSecs = Math.max(1, Math.round(voiceNote.duration_ms / 1000));
  const label = `${Math.floor(totalSecs / 60)}:${String(totalSecs % 60).padStart(2, '0')}`;

  function togglePlay(): void {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio.playbackRate = SPEEDS[speedIndex];
      void audio.play().catch((err) => {
        console.error('[VoiceWaveformPlayer] Playback failed:', err);
        setIsPlaying(false);
      });
      setIsPlaying(true);
    }
  }

  function cycleSpeed(): void {
    const next = (speedIndex + 1) % SPEEDS.length;
    setSpeedIndex(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = SPEEDS[next];
    }
  }

  return (
    <div className={styles.playerBox}>
      <button
        type="button"
        className={styles.playBtn}
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pause voice note' : 'Play voice note'}
      >
        {isPlaying ? 'Pause' : 'Play'}
      </button>

      <div className={styles.bars} aria-hidden="true">
        {voiceNote.waveform_peaks.slice(0, 48).map((peak, idx) => (
          <span
            key={idx}
            className={styles.bar}
            style={{ height: `${Math.max(15, Math.min(100, peak))}%` }}
          />
        ))}
      </div>

      <span className={styles.duration}>{label}</span>
      <button
        type="button"
        className={styles.speedBtn}
        onClick={cycleSpeed}
        aria-label={`Playback speed ${SPEEDS[speedIndex]}x`}
      >
        {SPEEDS[speedIndex]}x
      </button>

      <audio
        ref={audioRef}
        src={srcUrl}
        preload="none"
        className={styles.hiddenAudio}
        onEnded={() => setIsPlaying(false)}
      />
    </div>
  );
}
