/** Takes the kept favourites of an account out of this browser. */
import { parseFavourites } from './favourites.ts';

const prefix = 'notesapp.favourites:';

type Storage = Pick<
  globalThis.Storage,
  'length' | 'key' | 'getItem' | 'removeItem'
>;

function forget(
  storage: Storage,
  goes: (accountId: string, source: string | null) => boolean,
): void {
  const keys = Array.from({ length: storage.length }, (_, at) =>
    storage.key(at),
  );
  for (const key of keys) {
    if (key === null || !key.startsWith(prefix)) continue;
    const accountId = key.slice(prefix.length).split(':')[0] ?? '';
    if (goes(accountId, storage.getItem(key))) storage.removeItem(key);
  }
}

/** Forgets every favourite of an account that was removed. */
export function forgetFavourites(
  accountId: string,
  storage: Storage = window.localStorage,
): void {
  forget(storage, (owner) => owner === accountId);
}

/**
 * Forgets the favourites of each account but the signed in one, `null` for
 * none. A copy with a change that the server does not have yet stays for the
 * next sign-in of its account.
 */
export function forgetIdleFavourites(
  signedIn: string | null,
  storage: Storage = window.localStorage,
): void {
  forget(
    storage,
    (owner, source) =>
      owner !== signedIn &&
      (parseFavourites(source)?.pending.length ?? 0) === 0,
  );
}
