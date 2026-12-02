'use client';

/**
 * @file AdminRootClientProvider.tsx
 * @description Master client boundary establishing native cursor behavior and disabling
 *              brand smooth scrolling across all authenticated and unauthenticated /admin surfaces.
 *              Sets data-admin-route="true" on <html> during mount, restores standard system cursor,
 *              and purges any residual Lenis smooth scroll engine classes.
 * @module app/admin/components/layout/AdminRootClientProvider
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useEffect } from 'react';
import { CrmToastHost } from './CrmToastHost';

interface AdminRootClientProviderProps {
  children: React.ReactNode;
  fontVariables?: string;
}

/**
 * Master client boundary for `/admin` routes. Propagates `fontVariables` onto `document.body`
 * alongside `data-admin-root="true"` so portaled modals, drawers, and dialogs outside the inner
 * wrapper resolve all `--font-*` and `--admin-*` CSS variables, while cleaning up only the classes
 * added by this provider on unmount.
 */
export function AdminRootClientProvider({
  children,
  fontVariables,
}: AdminRootClientProviderProps): React.ReactElement {
  useEffect(() => {
    if (typeof document === 'undefined') return;

    // Flag documentElement & body so portaled modals/drawers inherit --admin-* tokens without escape
    document.documentElement.setAttribute('data-admin-route', 'true');
    document.body.setAttribute('data-admin-root', 'true');

    const fontClasses = fontVariables
      ? fontVariables
          .split(/\s+/)
          .map((cls) => cls.trim())
          .filter(Boolean)
      : [];
    const addedFontClasses: string[] = [];

    for (const cls of fontClasses) {
      if (!document.body.classList.contains(cls)) {
        document.body.classList.add(cls);
        addedFontClasses.push(cls);
      }
    }

    // Purge any residual Lenis smooth-scroll class names that could impact admin scroll containers
    document.documentElement.classList.remove(
      'lenis',
      'lenis-smooth',
      'lenis-scrolling',
      'lenis-stopped'
    );

    return () => {
      if (typeof document === 'undefined') return;
      document.documentElement.removeAttribute('data-admin-route');
      document.body.removeAttribute('data-admin-root');
      for (const cls of addedFontClasses) {
        document.body.classList.remove(cls);
      }
    };
  }, [fontVariables]);

  return (
    <div
      data-admin-root="true"
      className={fontVariables ? `min-h-screen w-full ${fontVariables}` : 'min-h-screen w-full'}
    >
      {children}
      <CrmToastHost />
    </div>
  );
}
