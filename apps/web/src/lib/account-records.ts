/** Removes what the app stores of an account in the browser. */
import { importedFamilyPrefix, themeFamilyStorageKey } from '@tidynotebook/ui';
import {
  accountRecords,
  accountTabRecords,
  signedInRecords,
  unsentDisplayKey,
  type AccountRecord,
} from './browser-records.ts';
import { parseFavourites } from './favourites.ts';
import { takeOldLists } from './folder-lists.ts';
import { cachedObject } from './member-settings.ts';

type RecordStorage = Pick<
  Storage,
  'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'
>;

/**
 * The choices of a person on this device. They hold only identifiers, so they
 * wait for the next sign-in: a closed hint stays closed, and the last workspace
 * opens again.
 */
const choices: readonly AccountRecord[] = [
  'first-note-dismissed',
  'plan-storage',
  'second-day-notes',
  'setup-hint',
  'workspace',
];

/** Work that the server does not have yet, and news that the person did not see. */
const waiting: readonly AccountRecord[] = [
  'app-access',
  'folder-moves',
  'note-words',
  'returned-kept',
  'returned-notes',
  'returned-tasks',
  'returned-words',
  'task-words',
];

/** Whether a record stays for the next sign-in of its account. */
function stays(name: AccountRecord, source: string | null): boolean {
  if (waiting.includes(name) || choices.includes(name)) return true;
  return (
    name === 'favourites' && (parseFavourites(source)?.pending.length ?? 0) > 0
  );
}

/** The dots stand in the keys of the notices, as in `setup-hint.<id>.<account>`. */
const recordKey = /^notesapp\.([a-z-]+)(?:\.[^.:]+)?[.:]([^.:]+)(?::|$)/;

function keysOf(storage: Pick<Storage, 'length' | 'key'>): readonly string[] {
  return Array.from({ length: storage.length }, (_, at) =>
    storage.key(at),
  ).filter((key) => key !== null);
}

function forgetRecords(
  storage: RecordStorage,
  goes: (accountId: string, kept: boolean) => boolean,
): void {
  for (const key of keysOf(storage)) {
    const [, found, accountId] = recordKey.exec(key) ?? [];
    const name = accountRecords.find((record) => record === found);
    if (name === undefined || accountId === undefined) continue;
    if (goes(accountId, stays(name, storage.getItem(key))))
      storage.removeItem(key);
  }
}

/** Forgets what the device keeps of the account that is open. */
function forgetSignedIn(storage: RecordStorage): void {
  for (const key of signedInRecords) storage.removeItem(key);
  if (storage.getItem(themeFamilyStorageKey)?.startsWith(importedFamilyPrefix))
    storage.removeItem(themeFamilyStorageKey);
}

/** Forgets every record of one account, also the work that waits. */
export function forgetAccountRecords(
  accountId: string,
  storage: RecordStorage = window.localStorage,
): void {
  forgetSignedIn(storage);
  forgetRecords(storage, (owner) => owner === accountId);
  const unsent = cachedObject(storage.getItem(unsentDisplayKey));
  if (unsent === null || !(accountId in unsent)) return;
  const { [accountId]: _, ...others } = unsent;
  if (Object.keys(others).length === 0) storage.removeItem(unsentDisplayKey);
  else storage.setItem(unsentDisplayKey, JSON.stringify(others));
}

/**
 * Forgets the records of each account but the signed in one, `null` for none.
 * Work that the server does not have yet and the choices of the person stay for
 * the next sign-in of their account.
 */
export function forgetIdleRecords(
  signedIn: string | null,
  storage: RecordStorage = window.localStorage,
): void {
  if (signedIn === null) forgetSignedIn(storage);
  else takeOldLists(signedIn, storage);
  forgetRecords(storage, (accountId, kept) => accountId !== signedIn && !kept);
}

/** Forgets the records of the account in this tab. */
export function forgetTabRecords(
  storage: RecordStorage = window.sessionStorage,
): void {
  for (const key of keysOf(storage))
    if (accountTabRecords.some((start) => key.startsWith(start)))
      storage.removeItem(key);
}
