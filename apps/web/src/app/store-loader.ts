import { useEffect, useMemo, useState } from 'react';
import { openLocalStore } from '@tidynotebook/storage-browser';
import type { LocalStore } from '@tidynotebook/sync';
import { whenIdle } from '../lib/when-idle.ts';
import { describeStorageFailure } from '../pwa/lifecycle.ts';
import { keptAccountId } from './kept-account.ts';
import type { SessionValue } from './session-context.ts';
import type { StoreValue } from './store-context.ts';

/** Opens the IndexedDB store of the page origin once. */
export function useStoreLoader(origin: string): StoreValue {
  const [store, setStore] = useState<LocalStore | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function open(): Promise<void> {
      try {
        const opened = await openLocalStore(origin);
        if (!cancelled) setStore(opened);
        else await opened.close();
      } catch (failure: unknown) {
        // The person reads one sentence about the cause and what to do, and
        // never the notice of the storage engine.
        if (!cancelled) setError(describeStorageFailure(failure));
      }
    }
    void open();
    return () => {
      cancelled = true;
    };
  }, [origin]);

  return useMemo(() => ({ origin, store, error }), [origin, store, error]);
}

/** Whether no other tab changed the account of this browser. */
function isStillOpen(accountId: string): boolean {
  const keptNow = keptAccountId();
  return keptNow === null || keptNow === accountId;
}

/**
 * Deletes the idle data of every account except the confirmed one.
 *
 * Another tab can change the account while this one waits, and the data of the
 * new account must stay. The device keeps the name of the account that is open
 * now, so another name stops the removal. The store asks for it immediately
 * before the removal, because the code of the removal loads first.
 */
export async function clearOtherAccounts(
  store: Pick<LocalStore, 'clearIdleAccounts'>,
  confirmedAccountId: string,
): Promise<void> {
  try {
    await store.clearIdleAccounts(confirmedAccountId, () =>
      isStillOpen(confirmedAccountId),
    );
  } catch {
    // The data stays until the next sign-in tries again. A failed reset takes
    // nothing from the person who is signed in.
  }
}

/**
 * Deletes the idle data of every other account when an account signs in.
 *
 * One browser profile serves the account of its session. The partitions of an
 * absent account that hold no work leave the device, and a partition with work
 * waits out of view for its own account. Only an account that the server
 * confirmed counts: a start with no connection reads the cached account, and
 * the cookie of the browser may name another one.
 */
export function useIdleAccountReset(
  store: LocalStore | null,
  { account, confirmed }: Pick<SessionValue, 'account' | 'confirmed'>,
): void {
  const confirmedAccountId = confirmed ? (account?.accountId ?? null) : null;
  useEffect(() => {
    if (store === null || confirmedAccountId === null) return;
    // The reset locks every table, so it waits until the page has read what it
    // shows.
    return whenIdle(() => {
      void clearOtherAccounts(store, confirmedAccountId);
      void Promise.all([
        import('../lib/forget-favourites.ts'),
        import('../lib/opened-notes.ts'),
        import('../lib/folder-lists.ts'),
        import('../lib/kept-note-keys.ts'),
        import('../lib/forget-task-words.ts'),
      ])
        .then(
          ([
            { forgetIdleFavourites },
            { forgetIdleOpenedNotes },
            { forgetIdleFolderLists },
            { forgetIdleKeptNoteKeys },
            { forgetIdleTaskWords },
          ]) => {
            if (!isStillOpen(confirmedAccountId)) return;
            forgetIdleFavourites(confirmedAccountId);
            forgetIdleOpenedNotes(confirmedAccountId);
            forgetIdleFolderLists(confirmedAccountId);
            forgetIdleKeptNoteKeys(confirmedAccountId);
            forgetIdleTaskWords(confirmedAccountId);
          },
        )
        .catch(() => {});
    });
  }, [store, confirmedAccountId]);
}
