'use client';

import React, { useEffect } from 'react';
import { HubRecovery } from '../components/HubRecovery';

export default function ClientHubDetailError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.ReactElement {
  useEffect(() => {
    console.error('[client-hub-detail] Rendering failed', {
      digest: error.digest ?? 'unavailable',
    });
  }, [error]);

  return <HubRecovery project reset={reset} digest={error.digest} />;
}
