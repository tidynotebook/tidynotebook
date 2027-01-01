/**
 * What the server said about files that left a read-only folder, until the
 * person has the message.
 *
 * Another tab can send the changes of this one, and the person can close the
 * app before the message, so the answers wait in the browser settings.
 */
import type { AppAccessNews } from '@tidynotebook/sync';
import { isWorkRemoved } from '../app/kept-account.ts';
import { keptMoves, listOf } from './kept-moves.ts';
import { cachedObject, memberSettingsKey } from './member-settings.ts';

export const noAppAccess: AppAccessNews = { opened: [], markedFolders: [] };

export function parseAppAccess(source: string | null): AppAccessNews {
  const kept = cachedObject(source);
  return kept === null
    ? noAppAccess
    : {
        opened: listOf(kept['opened']).flatMap((entry) =>
          entry !== null &&
          typeof entry === 'object' &&
          'fileId' in entry &&
          'path' in entry &&
          typeof entry.fileId === 'string' &&
          typeof entry.path === 'string'
            ? [{ fileId: entry.fileId, path: entry.path }]
            : [],
        ),
        markedFolders: listOf(kept['markedFolders']).filter(
          (folder) => typeof folder === 'string',
        ),
      };
}

export const appAccessKey = (accountId: string, workspaceId: string): string =>
  memberSettingsKey('app-access', accountId, workspaceId);

export const { load: loadAppAccess, keep: keepAppAccess } = keptMoves(
  parseAppAccess,
  ({ opened, markedFolders }) => opened.length + markedFolders.length === 0,
);

/** Adds later news. A file that moved again has its last path. */
export function withAppAccess(
  kept: AppAccessNews,
  next: AppAccessNews,
): AppAccessNews {
  const again = new Set(next.opened.map(({ fileId }) => fileId));
  return {
    opened: [
      ...kept.opened.filter(({ fileId }) => !again.has(fileId)),
      ...next.opened,
    ],
    markedFolders: [...new Set([...kept.markedFolders, ...next.markedFolders])],
  };
}

/** The news that stay after the person closed the message of some of them. */
export function withoutAppAccess(
  kept: AppAccessNews,
  closed: AppAccessNews,
): AppAccessNews {
  const files = new Set(closed.opened.map(({ fileId }) => fileId));
  return {
    opened: kept.opened.filter(({ fileId }) => !files.has(fileId)),
    markedFolders: kept.markedFolders.filter(
      (folder) => !closed.markedFolders.includes(folder),
    ),
  };
}

const listeners = new Set<() => void>();

export function addAppAccess(
  accountId: string,
  workspaceId: string,
  news: AppAccessNews,
): void {
  if (isWorkRemoved(accountId)) return;
  const key = appAccessKey(accountId, workspaceId);
  keepAppAccess(key, withAppAccess(loadAppAccess(key), news));
  for (const listener of [...listeners]) listener();
}

/**
 * Hears news of this tab and of the others, and a message that another tab
 * closed. Answers what stops it.
 */
export function onAppAccess(key: string, listener: () => void): () => void {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === key || event.key === null) listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}
