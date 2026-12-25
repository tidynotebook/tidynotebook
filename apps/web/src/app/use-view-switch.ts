import { useSyncExternalStore } from 'react';
import type { createViewSwitch } from '../lib/view-switch.ts';

export function useViewSwitch({
  subscribe,
  read,
}: ReturnType<typeof createViewSwitch>): boolean {
  return useSyncExternalStore(subscribe, read);
}
