/**
 * What this device keeps of the notes that a person had open, by account and
 * workspace: the closed sections, the last place, and the second notes of a day.
 *
 * Each record stays in the browser: no server reads it, and it holds keys and
 * no words of a note (`fold-memory.ts` and `place-memory.ts` of the editor).
 */
import { readStored, writeStored } from '../app/stored-value.ts';
import { forgetRecords, type RecordStorage } from './account-records.ts';
import { memberSettingsKey } from './member-settings.ts';

/** The keys by file, the last changed note first. */
export type KeptNoteKeys = ReadonlyMap<string, readonly string[]>;

const records = ['closed-sections', 'note-places', 'second-day-notes'] as const;

export type KeptNoteRecord = (typeof records)[number];

const mostNotes = 100;

const mostKeys = 200;

/** Reads a stored record. A record of another shape is no record. */
export function parseKeptNoteKeys(stored: string | null): KeptNoteKeys {
  let value: unknown;
  try {
    value = JSON.parse(stored ?? '[]');
  } catch {
    return new Map();
  }
  const rows: readonly unknown[] = Array.isArray(value) ? value : [];
  return new Map(
    rows.flatMap((row): [string, readonly string[]][] => {
      const fields: readonly unknown[] = Array.isArray(row) ? row : [];
      const [fileId, ...keys] = fields.filter(
        (field) => typeof field === 'string',
      );
      return fileId === undefined || keys.length === 0 ? [] : [[fileId, keys]];
    }),
  );
}

/** The record after a change in one note. The oldest notes leave it. */
export function withKeptNoteKeys(
  kept: KeptNoteKeys,
  fileId: string,
  keys: readonly string[],
): KeptNoteKeys {
  const rest = [...kept].filter(([id]) => id !== fileId);
  return new Map(
    keys.length === 0
      ? rest
      : [[fileId, keys.slice(0, mostKeys)] as const, ...rest].slice(
          0,
          mostNotes,
        ),
  );
}

export function readKeptNoteKeys(
  name: KeptNoteRecord,
  accountId: string,
  workspaceId: string,
): KeptNoteKeys {
  return parseKeptNoteKeys(
    readStored(memberSettingsKey(name, accountId, workspaceId)),
  );
}

export function writeKeptNoteKeys(
  name: KeptNoteRecord,
  accountId: string,
  workspaceId: string,
  kept: KeptNoteKeys,
): void {
  writeStored(
    memberSettingsKey(name, accountId, workspaceId),
    JSON.stringify([...kept].map(([fileId, keys]) => [fileId, ...keys])),
  );
}

/** Forgets the kept keys of one account. */
export function forgetKeptNoteKeys(
  accountId: string,
  storage: RecordStorage = window.localStorage,
): void {
  for (const name of records)
    forgetRecords(name, storage, (owner) => owner === accountId);
}

/** Forgets the kept keys of each account but the signed in one, `null` for none. */
export function forgetIdleKeptNoteKeys(
  signedIn: string | null,
  storage: RecordStorage = window.localStorage,
): void {
  for (const name of records)
    forgetRecords(name, storage, (owner) => owner !== signedIn);
}
