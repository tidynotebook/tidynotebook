import { useEffect, useState } from 'react';
import type { FramePage } from '../lib/breadcrumb.ts';
import { sharedCacheName, sharedItemGone } from '../pwa/app-entries.ts';

/** Whether an item of another app waits, on every page but its own. */
export function useSharedItemWaits(page: FramePage | null): boolean {
  const [waits, setWaits] = useState(false);
  useEffect(() => {
    const look = (): void =>
      void globalThis.caches
        ?.has(sharedCacheName)
        .then(setWaits, () => setWaits(false));
    look();
    window.addEventListener(sharedItemGone, look);
    return () => window.removeEventListener(sharedItemGone, look);
  }, [page]);
  return waits && page !== 'share';
}
