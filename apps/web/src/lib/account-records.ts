/**
 * What the app stores in the browser, and what goes when an account leaves.
 *
 * Each name of a store is in one of these lists. The test
 * `tools/checks/browser-records.test.mjs` reads the source and fails for a name
 * that is in none of them, so a new record needs a decision about the sign-out.
 */
import { importedFamilyPrefix, themeFamilyStorageKey } from '@tidynotebook/ui';
import { parseFavourites } from './favourites.ts';
import { takeOldLists } from './folder-lists.ts';
import { cachedObject } from './member-settings.ts';

/**
 * The records of one account in the local storage. A key is
 * `notesapp.<name>:<account>`, and a workspace can follow the account.
 */
export const accountRecords = [
  'closed-sections',
  'daily-notes',
  'empty-folders',
  'favourites',
  'first-note-dismissed',
  'folder-moves',
  'has-tags',
  'note-places',
  'open-folders',
  'opened-notes',
  'plan-storage',
  'recent-folders',
  'returned-notes',
  'returned-words',
  'setup-hint',
  'templates',
  'workspace',
  'workspaces',
] as const;

export type AccountRecord = (typeof accountRecords)[number];

/** The changes of display settings that wait, by account in one record. */
export const unsentDisplayKey = 'notesapp.display-unsent';

/** The records with no account in their key that go with each sign-out. */
export const signedInRecords = [
  'notesapp.cached-account',
  'notesapp.slash-recent',
  'notesapp.theme-imported',
] as const;

/** The look and the state of the device. They name no account. */
export const deviceRecords = [
  'notesapp.display',
  'notesapp.folder-counts',
  'notesapp.note-order',
  // Names the account that the tabs have open, and after a sign-out none.
  'notesapp.open-account',
  'notesapp.persistence-asked',
  'notesapp.persistence-notice-closed',
  'notesapp.reading-time',
  'notesapp.sidebar',
  'notesapp.sidebar-view',
  'notesapp.sideRegion',
  'notesapp.theme',
  // An imported theme goes, see `forgetSignedIn`.
  'notesapp.theme-family',
  // `endLeftSession` removes the channel with the session.
  'tidy-notebook.push-channel',
] as const;

/** The records of one tab that go with the account, before their variable part. */
export const accountTabRecords = [
  'notesapp.last-route.',
  'notesapp.returned-notes:',
] as const;

/** The records of one tab that a sign-out leaves. */
export const tabRecords = [
  // The path that the address bar of the tab shows too.
  'notesapp:open-address',
  'notesapp.sync-worker',
  // An invitation that a person opened can be for their other account.
  'notesapp:workspace-invite-return',
] as const;

/** The caches, and what removes the data of an account from each of them. */
export const cacheNames = {
  'notesapp-account-v1': 'rememberAccount',
  'notesapp-app-': 'holds the files of the app',
  'notesapp-failed-updates': 'holds the names of builds',
  'notesapp-pinned-v1': 'clearDevice',
  'notesapp-shared-v1': 'clearAccount',
} as const;

/** The databases, and what removes the data of an account from each of them. */
export const databaseNames = {
  notesapp: 'clearPrivateData and clearIdleAccounts of the local store',
  'tidy-notebook-reminder-displays': 'clearDevice',
} as const;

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
  'setup-hint',
  'workspace',
];

/** The records of work that the server does not have yet. */
const unsentWork: readonly AccountRecord[] = [
  'folder-moves',
  'returned-notes',
  'returned-words',
];

/** Whether a record stays for the next sign-in of its account. */
function stays(name: AccountRecord, source: string | null): boolean {
  if (unsentWork.includes(name) || choices.includes(name)) return true;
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
