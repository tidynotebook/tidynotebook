/**
 * The open folders and the empty folders of the sidebar, and the last targets
 * of a move, on this device.
 *
 * Each list belongs to one account in one workspace. No server has them, so
 * an empty folder lives only here. The folder moves that wait for the server
 * (`shell/folder-moves-kept.ts`) and the messages that wait for the person
 * (`app-access-kept.ts`) have keys of the same form and go with them.
 */
import { memberSettingsKey } from './member-settings.ts';

type ListName = 'open-folders' | 'empty-folders' | 'recent-folders';

/** The older keys name the workspace alone: `notesapp.open-folders:<workspace>`. */
const listKey =
  /^notesapp\.(open-folders|empty-folders|recent-folders|folder-moves|app-access):([^:]+)(:[^:]+)?$/;

type ListStorage = Pick<
  Storage,
  'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'
>;

/** Reads a stored list, without trusting its shape. */
function parseList(stored: string | null): readonly string[] {
  if (stored === null) return [];
  try {
    const value: unknown = JSON.parse(stored);
    return Array.isArray(value)
      ? value.filter((entry) => typeof entry === 'string')
      : [];
  } catch {
    return [];
  }
}

function listKeys(storage: ListStorage) {
  return Array.from({ length: storage.length }, (_, at) =>
    storage.key(at),
  ).flatMap((key) => {
    const [, name, owner, workspace] = listKey.exec(key ?? '') ?? [];
    return key !== null && name !== undefined && owner !== undefined
      ? [{ key, name, owner, old: workspace === undefined }]
      : [];
  });
}

/** The list of the account, with the one of the older version while it exists. */
function bothLists(
  name: string,
  accountId: string,
  workspaceId: string,
  storage: ListStorage,
): readonly string[] {
  const keys = [
    memberSettingsKey(name, accountId, workspaceId),
    `notesapp.${name}:${workspaceId}`,
  ];
  return [...new Set(keys.flatMap((key) => parseList(storage.getItem(key))))];
}

/**
 * Gives the lists of an older version to the account that is signed in.
 *
 * A tab of the older version can still write its key, so both lists count. An
 * old key goes only after the account has its folders.
 */
function takeOldLists(accountId: string, storage: ListStorage): void {
  for (const { key, name, owner: workspaceId, old } of listKeys(storage)) {
    if (!old) continue;
    storage.setItem(
      memberSettingsKey(name, accountId, workspaceId),
      JSON.stringify(bothLists(name, accountId, workspaceId, storage)),
    );
    storage.removeItem(key);
  }
}

export function readFolderList(
  name: ListName,
  accountId: string | null,
  workspaceId: string,
  storage?: ListStorage,
): readonly string[] {
  if (accountId === null) return [];
  try {
    const from = storage ?? window.localStorage;
    try {
      takeOldLists(accountId, from);
    } catch {
      // A full storage keeps the old key, and the next read tries again.
    }
    return bothLists(name, accountId, workspaceId, from);
  } catch {
    return [];
  }
}

export function writeFolderList(
  name: ListName,
  accountId: string | null,
  workspaceId: string,
  folders: Iterable<string>,
): void {
  if (accountId === null) return;
  try {
    window.localStorage.setItem(
      memberSettingsKey(name, accountId, workspaceId),
      JSON.stringify([...folders]),
    );
  } catch {
    // The tree still works when browser preference storage fails.
  }
}

/** Forgets the folder lists of one account. */
export function forgetFolderLists(
  accountId: string,
  storage: ListStorage = window.localStorage,
): void {
  for (const { key, owner, old } of listKeys(storage))
    if (!old && owner === accountId) storage.removeItem(key);
}

/** Forgets the folder lists of each account but the signed in one, `null` for none. */
export function forgetIdleFolderLists(
  signedIn: string | null,
  storage: ListStorage = window.localStorage,
): void {
  if (signedIn !== null) takeOldLists(signedIn, storage);
  for (const { key, owner, old } of listKeys(storage))
    if (old || owner !== signedIn) storage.removeItem(key);
}
