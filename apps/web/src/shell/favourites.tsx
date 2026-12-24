import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  changeFavorites,
  listFavorites,
  type Favorites,
} from '@tidynotebook/api-client';
import {
  favoriteKey,
  followMovedFolder,
  maxFavorites,
} from '@tidynotebook/core';
import { useSession } from '../app/session.ts';
import { parseFavourites } from '../lib/favourites.ts';
import { memberSettingsKey, settingsAnswer } from '../lib/member-settings.ts';
import { onWindowReturn } from '../lib/page-return.ts';
import {
  FavouritesContext,
  type FavouritesValue,
} from './favourites-context.ts';
import {
  createFavouritesStore,
  type FavouritesStore,
} from './favourites-store.ts';

const fullMessage = `You can have ${String(maxFavorites)} favourites. Remove one to add another.`;

const itemsOf = (answer: Favorites) => answer.items;

function openStore(key: string, workspaceId: string) {
  const path = { workspaceId };
  return createFavouritesStore({
    load() {
      try {
        return parseFavourites(window.localStorage.getItem(key));
      } catch {
        return null;
      }
    },
    keep(held) {
      try {
        window.localStorage.setItem(key, JSON.stringify(held));
        return true;
      } catch {
        return false;
      }
    },
    read: async () => settingsAnswer(await listFavorites({ path }), itemsOf),
    send: async (changes) =>
      settingsAnswer(
        await changeFavorites({ path, body: { changes: [...changes] } }),
        itemsOf,
      ),
    alone: (work) =>
      navigator.locks === undefined
        ? work()
        : navigator.locks.request(key, work),
  });
}

/** Holds the favourites of the member in the open workspace for the frame. */
export function FavouritesProvider({
  workspaceId,
  children,
}: {
  readonly workspaceId: string;
  readonly children: ReactNode;
}): ReactNode {
  const accountId = useSession().account?.accountId ?? '';
  const key = memberSettingsKey('favourites', accountId, workspaceId);
  const store = useMemo(() => openStore(key, workspaceId), [key, workspaceId]);
  useEffect(() => {
    if (accountId === '') return;
    const sync = (): void => void store.sync();
    const onStorage = (event: StorageEvent): void => {
      if (event.key === key) store.reload();
    };
    const close = store.open();
    const stopReturns = onWindowReturn(sync);
    window.addEventListener('online', sync);
    window.addEventListener('storage', onStorage);
    return () => {
      close();
      stopReturns();
      window.removeEventListener('online', sync);
      window.removeEventListener('storage', onStorage);
    };
  }, [store, accountId, key]);
  const list = useSyncExternalStore(store.subscribe, store.list);
  const [full, setFull] = useState<FavouritesStore | null>(null);
  const followFolder = useCallback(
    (from: string, to: string): void =>
      store.change(followMovedFolder(store.list(), from, to)),
    [store],
  );
  const value = useMemo((): FavouritesValue => {
    const keys = new Set(list.map(favoriteKey));
    const holds: FavouritesValue['holds'] = (items) =>
      items.every((item) => keys.has(favoriteKey(item)));
    return {
      list,
      change: (changes) => store.change(changes),
      holds,
      toggle(items) {
        const type = holds(items) ? 'remove' : 'add';
        const added = items.filter((item) => !keys.has(favoriteKey(item)));
        const tooMany = list.length + added.length > maxFavorites;
        setFull(tooMany ? store : null);
        if (!tooMany) store.change(items.map((item) => ({ type, item })));
      },
      followFolder,
      problem: full === store ? fullMessage : null,
    };
  }, [list, store, followFolder, full]);
  return (
    <FavouritesContext.Provider value={value}>
      {children}
    </FavouritesContext.Provider>
  );
}
