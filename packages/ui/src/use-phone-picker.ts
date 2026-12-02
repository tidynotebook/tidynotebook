import { useSyncExternalStore } from 'react';

const query = '(max-width: 767px) and (pointer: coarse)';

function subscribe(update: () => void): () => void {
  const media = window.matchMedia(query);
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

export function usePhonePicker(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
