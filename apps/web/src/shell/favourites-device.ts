/**
 * The favourites of the open workspace, from this device and the server.
 *
 * The frame loads this module after its first paint, so the code of the
 * favourites is no part of the start of the application.
 */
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
import { isRecordGone } from '../app/kept-account.ts';
import { parseFavourites } from '../lib/favourites.ts';
import { memberSettingsKey, settingsAnswer } from '../lib/member-settings.ts';
import { onWindowReturn } from '../lib/page-return.ts';
import type { FavouritesValue } from './favourites-context.ts';
import { createFavouritesStore } from './favourites-store.ts';

const fullMessage = `You can have ${String(maxFavorites)} favourites. Remove one to add another.`;

const itemsOf = (answer: Favorites) => answer.items;

/** A request with no answer must not hold the lock of the other tabs. */
const answerLimitMs = 20_000;

function storeOf(key: string, accountId: string, workspaceId: string) {
  const request = () => ({
    path: { workspaceId },
    query: { accountId },
    signal: AbortSignal.timeout(answerLimitMs),
  });
  return createFavouritesStore({
    load() {
      try {
        return parseFavourites(window.localStorage.getItem(key));
      } catch {
        return null;
      }
    },
    keep(held) {
      if (isRecordGone(accountId, key)) return true;
      try {
        window.localStorage.setItem(key, JSON.stringify(held));
        return true;
      } catch {
        return false;
      }
    },
    read: async () => settingsAnswer(await listFavorites(request()), itemsOf),
    send: async (batchId, changes) =>
      settingsAnswer(
        await changeFavorites({
          ...request(),
          body: { batchId, changes: [...changes] },
        }),
        itemsOf,
      ),
    alone: (work) =>
      navigator.locks === undefined
        ? work()
        : navigator.locks.request(key, work),
  });
}

/**
 * Opens the favourites of one member in one workspace. `show` gets each new
 * value, the first one at once, until the returned function runs.
 */
export function openFavourites(
  accountId: string,
  workspaceId: string,
  show: (value: FavouritesValue) => void,
): () => void {
  const key = memberSettingsKey('favourites', accountId, workspaceId);
  const store = storeOf(key, accountId, workspaceId);

  let problem: string | null = null;
  const change: FavouritesValue['change'] = (changes) => {
    problem = null;
    store.change(changes);
  };

  function publish(): void {
    const list = store.list();
    const keys = new Set(list.map(favoriteKey));
    const holds: FavouritesValue['holds'] = (items) =>
      items.every((item) => keys.has(favoriteKey(item)));
    show({
      list,
      change,
      holds,
      toggle(items) {
        const type = holds(items) ? 'remove' : 'add';
        const added = items.filter((item) => !keys.has(favoriteKey(item)));
        const full = list.length + added.length > maxFavorites;
        if (full) {
          problem = fullMessage;
          publish();
        } else change(items.map((item) => ({ type, item })));
      },
      followFolder,
      problem,
    });
  }
  const followFolder = (from: string, to: string): void =>
    store.change(followMovedFolder(store.list(), from, to));

  const sync = (): void => void store.sync();
  const onStorage = (event: StorageEvent): void => {
    if (event.key === key) store.reload();
  };
  publish();
  const unsubscribe = store.subscribe(publish);
  const close = store.open();
  const stopReturns = onWindowReturn(sync);
  window.addEventListener('online', sync);
  window.addEventListener('storage', onStorage);
  return () => {
    unsubscribe();
    close();
    stopReturns();
    window.removeEventListener('online', sync);
    window.removeEventListener('storage', onStorage);
  };
}
