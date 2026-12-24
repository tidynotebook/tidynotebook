/**
 * The notes that a person opened on this device, by account and workspace.
 *
 * The search ranks these notes a little higher, and a list can offer them for
 * a quick return. The record stays in the browser: no server reads it.
 */
import { memberSettingsKey } from './member-settings.ts';
import { readStored, writeStored } from '../app/stored-value.ts';

export type OpenedNote = {
  /** The time of the last open, in milliseconds. */
  readonly openedAt: number;
  /** How often the note was opened. */
  readonly opens: number;
};

/** The opened notes by file, the last opened first. */
export type OpenedNotes = ReadonlyMap<string, OpenedNote>;

const prefix = 'notesapp.opened-notes:';

const mostNotes = 200;

/** A return to a note in this time is the same open. */
const sameOpenMs = 60_000;

const keyOf = (accountId: string, workspaceId: string): string =>
  memberSettingsKey('opened-notes', accountId, workspaceId);

/** Reads a stored record. A record of another shape is no record. */
export function parseOpenedNotes(stored: string | null): OpenedNotes {
  if (stored === null) return new Map();
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return new Map();
  }
  if (!Array.isArray(value)) return new Map();
  const rows: readonly unknown[] = value;
  return new Map(
    rows.flatMap((row): [string, OpenedNote][] => {
      if (!Array.isArray(row)) return [];
      const fields: readonly unknown[] = row;
      const [fileId, openedAt, opens] = fields;
      return typeof fileId === 'string' &&
        typeof openedAt === 'number' &&
        typeof opens === 'number'
        ? [[fileId, { openedAt, opens }]]
        : [];
    }),
  );
}

/** The record after one more open. */
export function withOpenedNote(
  opened: OpenedNotes,
  fileId: string,
  now: number,
): OpenedNotes {
  const before = opened.get(fileId);
  const again =
    before !== undefined && now - before.openedAt < sameOpenMs ? 0 : 1;
  const rest = [...opened].filter(([id]) => id !== fileId);
  return new Map(
    [
      [fileId, { openedAt: now, opens: (before?.opens ?? 0) + again }] as const,
      ...rest,
    ].slice(0, mostNotes),
  );
}

export function readOpenedNotes(
  accountId: string,
  workspaceId: string,
): OpenedNotes {
  return parseOpenedNotes(readStored(keyOf(accountId, workspaceId)));
}

/** Records that a person opened a note. */
export function recordOpenedNote(
  accountId: string,
  workspaceId: string,
  fileId: string,
  now: number = Date.now(),
): void {
  const opened = withOpenedNote(
    readOpenedNotes(accountId, workspaceId),
    fileId,
    now,
  );
  writeStored(
    keyOf(accountId, workspaceId),
    JSON.stringify(
      [...opened].map(([id, note]) => [id, note.openedAt, note.opens]),
    ),
  );
}

type RecordStorage = Pick<Storage, 'length' | 'key' | 'removeItem'>;

function forget(
  storage: RecordStorage,
  goes: (accountId: string) => boolean,
): void {
  const keys = Array.from({ length: storage.length }, (_, at) =>
    storage.key(at),
  );
  for (const key of keys) {
    if (key === null || !key.startsWith(prefix)) continue;
    if (goes(key.slice(prefix.length).split(':')[0] ?? ''))
      storage.removeItem(key);
  }
}

/** Forgets the opened notes of one account. */
export function forgetOpenedNotes(
  accountId: string,
  storage: RecordStorage = window.localStorage,
): void {
  forget(storage, (owner) => owner === accountId);
}

/** Forgets the opened notes of each account but the signed in one, `null` for none. */
export function forgetIdleOpenedNotes(
  signedIn: string | null,
  storage: RecordStorage = window.localStorage,
): void {
  forget(storage, (owner) => owner !== signedIn);
}
