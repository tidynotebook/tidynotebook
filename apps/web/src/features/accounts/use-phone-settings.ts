import { useSyncExternalStore } from 'react';

const phoneQuery = '(pointer: coarse) and (max-width: 1023px)';

function subscribePhone(change: () => void): () => void {
  const query = window.matchMedia(phoneQuery);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}

/** One phone layout boundary for every Settings row. */
export function usePhoneSettings(): boolean {
  return useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(phoneQuery).matches,
    () => false,
  );
}
