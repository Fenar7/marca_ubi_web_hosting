/**
 * @file voiceDraftStorage.ts
 * @description IndexedDB persistence layer for in-progress Hub voice recordings.
 *              Persists audio chunks every ~1s so accidental reloads or mobile backgrounding
 *              do not lose recorded client/staff voice notes.
 * @module hub/lib/voiceDraftStorage
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

const DB_NAME = 'marca_ubi_hub_voice_drafts';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';

export interface VoiceDraftRecord {
  channelId: string;
  mimeType: string;
  chunks: Blob[];
  durationMs: number;
  waveformPeaks: number[];
  updatedAt: number;
}

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'channelId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

export async function saveVoiceDraft(draft: VoiceDraftRecord): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(draft);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
  });
}

export async function loadVoiceDraft(channelId: string): Promise<VoiceDraftRecord | null> {
  const db = await openDraftDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(channelId);
    req.onsuccess = () => {
      db.close();
      resolve((req.result as VoiceDraftRecord | undefined) ?? null);
    };
    req.onerror = () => {
      db.close();
      resolve(null);
    };
  });
}

export async function clearVoiceDraft(channelId: string): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(channelId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
  });
}
