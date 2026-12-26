import { useCallback, useEffect, useRef } from 'react';
import { updateSharedItem } from '../../pwa/shared-items.ts';
import type { SharedDraft } from './shared-draft.ts';

/** How long after a key the typed words go to the storage of the item. */
const keepEditMs = 400;

/**
 * Keeps the typed words with the item, so a reload does not lose them. The last
 * words also go there when the person leaves the page before the wait ends.
 */
export function useKeptEdit(
  { item, first }: SharedDraft,
  name: string,
  text: string,
): void {
  const { id, saved } = item;
  const kept = useRef(first);
  const typed = useRef(first);
  typed.current = { name, text };
  const keep = useCallback((): void => {
    const now = typed.current;
    if (kept.current.name === now.name && kept.current.text === now.text)
      return;
    kept.current = now;
    const edit = { saved, ...now };
    updateSharedItem(window.caches, id, { edit }).catch(() => {
      // The page still shows the words.
    });
  }, [id, saved]);
  useEffect(() => {
    const timer = window.setTimeout(keep, keepEditMs);
    return () => window.clearTimeout(timer);
  }, [keep, name, text]);
  useEffect(() => {
    const onHidden = (): void => {
      if (document.visibilityState === 'hidden') keep();
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      keep();
    };
  }, [keep]);
}
