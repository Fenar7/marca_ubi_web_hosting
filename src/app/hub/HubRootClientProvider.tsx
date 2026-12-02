'use client';

/**
 * @file HubRootClientProvider.tsx
 * @description Client root boundary for `/hub/*` routes. Binds Marca Ubi font CSS variables,
 *              applies `data-hub-root="true"`, and exposes `purgeHubClientCaches()` to wipe
 *              `localStorage`, `sessionStorage`, and IndexedDB `marca-hub-drafts` on logout or
 *              Kill Switch eviction (PRD Edge Case #8).
 * @module hub/HubRootClientProvider
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect } from 'react';
import { circularXX, graphik, helveticaNeue } from '@/app/fonts';
import { adminMono } from '@/app/admin/fonts';

const HUB_DRAFT_DB_NAME = 'marca-hub-drafts';

/**
 * Purges all Client Hub browser storage caches (`localStorage` keys prefixed `marca-hub-` / `hub-`,
 * `sessionStorage`, and IndexedDB `marca-hub-drafts`) to prevent credential/draft leakage on shared
 * conference-room devices.
 */
export async function purgeHubClientCaches(): Promise<void> {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && (k.startsWith('marca-hub-') || k.startsWith('hub-'))) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      window.localStorage.removeItem(k);
    }
    window.sessionStorage.clear();
  } catch {
    // Storage access may be restricted in hardened browser privacy modes
  }

  try {
    if (typeof window.indexedDB !== 'undefined') {
      await new Promise<void>((resolve) => {
        const req = window.indexedDB.deleteDatabase(HUB_DRAFT_DB_NAME);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      });
    }
  } catch {
    // Non-fatal fallback
  }
}

export function HubRootClientProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  useEffect(() => {
    document.documentElement.setAttribute('data-hub-route', 'true');
    return () => {
      document.documentElement.removeAttribute('data-hub-route');
    };
  }, []);

  const fontClasses = `${circularXX.variable} ${graphik.variable} ${helveticaNeue.variable} ${adminMono.variable}`;

  return (
    <div data-hub-root="true" className={fontClasses}>
      {children}
    </div>
  );
}
