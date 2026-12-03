/**
 * @file layout.tsx
 * @description Root App Router layout for the external Marca Ubi Client Hub (`/hub/*`).
 *              Strictly non-indexed (`noindex, nofollow`) and isolated from internal `/admin` chrome.
 */

import React from 'react';
import type { Metadata } from 'next';
import { HubRootClientProvider } from './HubRootClientProvider';
import './styles/hub-tokens.scss';

export const metadata: Metadata = {
  title: 'Client Hub | Marca Ubi',
  description: 'Private client project workspace for Marca Ubi engagements.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function HubRootLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return <HubRootClientProvider>{children}</HubRootClientProvider>;
}
