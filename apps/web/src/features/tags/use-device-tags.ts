import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../../app/session.ts';
import { useLocalStore } from '../../app/store.ts';
import type { DeviceTags } from '../../shell/device-search.ts';
import { tellHasTags } from '../../shell/tag-knowledge.ts';
import {
  deviceNotesOf,
  loadDeviceSearch,
} from '../../shell/device-search-loader.ts';

export type TagsState =
  | { readonly kind: 'reading' }
  | { readonly kind: 'failed'; readonly retry: () => void }
  | ({ readonly kind: 'ready' } & DeviceTags);

/**
 * The tags of the notes that this device holds. They follow each change of a
 * note while the page is open.
 */
export function useDeviceTags(workspaceId: string): TagsState {
  const { store } = useLocalStore();
  const accountId = useSession().account?.accountId ?? null;
  const [state, setState] = useState<TagsState>({ kind: 'reading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  useEffect(() => {
    setState({ kind: 'reading' });
    if (store === null || accountId === null) return;
    let ended = false;
    let asked = 0;
    let unsubscribe = (): void => {};
    void loadDeviceSearch()
      .then(async (search) => {
        const source = deviceNotesOf(store, accountId, workspaceId);
        const ask = async (): Promise<void> => {
          const turn = (asked += 1);
          try {
            await search.prepareDeviceSearch(source);
            const answer = await search.deviceTags();
            if (ended || turn !== asked) return;
            setState({ kind: 'ready', ...answer });
            if (answer.complete || answer.tags.length > 0)
              tellHasTags(accountId, workspaceId, answer.tags.length > 0);
          } catch {
            if (!ended && turn === asked) setState({ kind: 'failed', retry });
          }
        };
        if (ended) return;
        unsubscribe = search.onDeviceSearchStale(() => void ask());
        await ask();
      })
      .catch(() => {
        if (!ended) setState({ kind: 'failed', retry });
      });
    return () => {
      ended = true;
      unsubscribe();
    };
  }, [store, accountId, workspaceId, attempt, retry]);
  return state;
}
