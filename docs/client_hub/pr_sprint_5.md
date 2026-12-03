# Client Hub Sprint 5: Voice Notes, Storage Quota Lock & Google Drive Modal

## Summary
Implements Sprint 5 of `docs/client_hub/marca_ubi_client_hub_master_prd.md` on `client-hub-sprint-5/voice-notes-quota-drive-modal` targeting `client-hub`:

1. **Cross-Browser Voice Recorder & IndexedDB Draft Persistence (`src/app/hub/lib/voice-recorder.ts`, `src/app/hub/lib/voiceDraftStorage.ts`, `package.json`, `src/types/fix-webm-duration.d.ts`)**
   - `audio/mp4` iOS-first -> `audio/webm;codecs=opus` (+ `fix-webm-duration`) -> `audio/ogg;codecs=opus` fallback.
   - Capture-time 64-bar `AnalyserNode` waveform sampling, `110s` red pulse warning, `120s` / `2.5 MiB` hard cap, `1s` IndexedDB chunk persistence, and `visibilitychange` / `track.onended` auto-flush.

2. **800 MiB Storage Quota Lock & Spoofed Media Protection (`src/app/api/hub/media/{upload-url,signed-url}/route.ts`, `src/app/actions/client-hub-messaging.ts`)**
   - `POST /api/hub/media/upload-url`: calls `reserve_hub_media_slot()` (`pg_advisory_xact_lock`, `650 MiB` warning, `800 MiB` `HTTP 413` hard lock, `HTTP 429` pending upload cap) and issues a signed upload URL for `hub-media`.
   - `GET /api/hub/media/signed-url`: authenticates caller & `can_read_hub_channel()`, verifies first-256-byte audio binary magic signature via `verifyAudioMagicBytes()` (removing spoofed SVGs/HTMLs with `HTTP 415`), and serves `206` Range audio streaming with `X-Content-Type-Options: nosniff` (or `mode=json` 300s signed URL).
   - `sendHubMessageAction`: persists `hub_voice_notes` metadata, committing the reserved storage slot via DB trigger.

3. **Google Drive Unfurl & Embedded Preview Modal (`src/app/api/hub/drive/unfurl/route.ts`, `GoogleDriveCard.tsx`, `GoogleDrivePreviewModal.tsx`, `VoiceRecorderComposer.tsx`, `VoiceWaveformPlayer.tsx`)**
   - `POST /api/hub/drive/unfurl`: normalizes Drive/Docs/Sheets/Slides/Folder URLs and runs a `3s` `redirect: 'manual'` probe catching `accounts.google.com` auth walls (`isRestrictedHint`).
   - `GoogleDrivePreviewModal`: uses `UnifiedModal.module.scss`, zero `sandbox` attribute on the Google `<iframe>`, `Open in Google Drive ↗`, `Copy Link`, `Discuss in Thread`, and `403` / Safari fallback callout.

## Verification Evidence
- `npx tsx scripts/verify-hub-sprint-5.ts` (`tsc --noEmit`, `eslint --max-warnings=0`, `npm run test:boundaries`, static zero-slop/security scan, 16/16 unit/database/security tests) — **PASSED**
- `npm run build` (58/58 static pages + `/api/hub/media/{upload-url,signed-url}` and `/api/hub/drive/unfurl`) — **PASSED**
