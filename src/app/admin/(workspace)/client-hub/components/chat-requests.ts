/** A closed request can still resolve on the network after navigation or revocation. */
export function chatRequestQueue() {
  let version = 0;
  return {
    invalidate() { version++; },
    begin() {
      const request = ++version;
      return () => request === version;
    },
  };
}

/** Keep earlier pages only while their boundary overlaps the authoritative latest page. */
export function refreshChatPage<T extends { id: string }>(current: T[], incoming: T[], limit: number): T[] {
  if (incoming.length < limit || !incoming.length) return incoming;
  const boundary = current.findIndex((item) => item.id === incoming[0].id);
  return boundary > 0 ? [...current.slice(0, boundary), ...incoming] : incoming;
}

/** A concurrent refresh can include rows from a page that was requested just before it. */
export function prependChatPage<T extends { id: string }>(current: T[], older: T[]): T[] {
  const known = new Set(current.map((item) => item.id));
  return [...older.filter((item) => !known.has(item.id)), ...current];
}
