import { useSyncExternalStore } from 'react';
import { narrowCoarseWidth } from './spacing.ts';

const query = `(width < ${narrowCoarseWidth}px) and (pointer: coarse)`;

// Each row of a list has a menu, so all menus share one query.
let shared: MediaQueryList | undefined;
const phoneMedia = (): MediaQueryList => (shared ??= window.matchMedia(query));

function subscribe(update: () => void): () => void {
  const media = phoneMedia();
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

export function usePhonePicker(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => phoneMedia().matches,
    () => false,
  );
}
