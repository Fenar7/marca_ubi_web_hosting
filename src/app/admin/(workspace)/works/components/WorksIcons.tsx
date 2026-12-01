import React from 'react';

export type WorksIconName =
  | 'folder'
  | 'alert'
  | 'clock'
  | 'wallet'
  | 'plus'
  | 'search'
  | 'close'
  | 'external'
  | 'table'
  | 'board'
  | 'accounts'
  | 'archive'
  | 'check'
  | 'up'
  | 'down'
  | 'trash'
  | 'chevron';

const ICON_PATHS: Record<WorksIconName, string> = {
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z',
  alert: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 6v4m0 4h.01',
  clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 4v6l4 2',
  wallet: 'M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4',
  plus: 'M12 5v14M5 12h14',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm4.5 11 5 5',
  close: 'M18 6 6 18M6 6l12 12',
  external: 'M7 17 17 7M9 7h8v8',
  table: 'M3 6h18M3 12h18M3 18h18',
  board: 'M4 5h4v14H4zM10 5h4v10h-4zM16 5h4v12h-4z',
  accounts: 'M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9v.01M9 12v.01M9 15v.01M9 18v.01',
  archive: 'M3 4h18v4H3zM5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4',
  check: 'M20 6 9 17l-5-5',
  up: 'm18 15-6-6-6 6',
  down: 'm6 9 6 6 6-6',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  chevron: 'm6 9 6 6 6-6',
};

export function WorksIcon({
  name,
  size = 16,
  className,
}: {
  name: WorksIconName;
  size?: number;
  className?: string;
}): React.ReactElement {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
