'use client';

import React, { useEffect } from 'react';
import { HubRecovery } from './components/HubRecovery';

export default function ClientHubError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.ReactElement {
  useEffect(() => {
    console.error('[client-hub] Control Center rendering failed', {
      digest: error.digest ?? 'unavailable',
    });
  }, [error]);

  return <HubRecovery reset={reset} digest={error.digest} />;
}
