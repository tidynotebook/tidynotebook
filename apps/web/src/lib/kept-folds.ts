/**
 * The sections that a person closed in a note on this device, by account and
 * workspace.
 *
 * The record stays in the browser: no server reads it, and it holds no words
 * of a note (`fold-memory.ts` of the editor).
 */
import { readStored, writeStored } from '../app/stored-value.ts';
import { forgetRecords, type RecordStorage } from './account-records.ts';
import { memberSettingsKey } from './member-settings.ts';

/** The closed sections by file, the last changed note first. */
export type KeptFolds = ReadonlyMap<string, readonly string[]>;

const name = 'closed-sections';

const mostNotes = 100;

const mostSections = 200;

/** Reads a stored record. A record of another shape is no record. */
export function parseKeptFolds(stored: string | null): KeptFolds {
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
      const [fileId, ...closed] = fields.filter(
        (field) => typeof field === 'string',
      );
      return fileId === undefined || closed.length === 0
        ? []
        : [[fileId, closed]];
    }),
  );
}

/** The record after a change in one note. The oldest notes leave it. */
export function withKeptFolds(
  kept: KeptFolds,
  fileId: string,
  closed: readonly string[],
): KeptFolds {
  const rest = [...kept].filter(([id]) => id !== fileId);
  return new Map(
    closed.length === 0
      ? rest
      : [[fileId, closed.slice(0, mostSections)] as const, ...rest].slice(
          0,
          mostNotes,
        ),
  );
}

export function readKeptFolds(
  accountId: string,
  workspaceId: string,
): KeptFolds {
  return parseKeptFolds(
    readStored(memberSettingsKey(name, accountId, workspaceId)),
  );
}

export function writeKeptFolds(
  accountId: string,
  workspaceId: string,
  kept: KeptFolds,
): void {
  writeStored(
    memberSettingsKey(name, accountId, workspaceId),
    JSON.stringify([...kept].map(([fileId, closed]) => [fileId, ...closed])),
  );
}

/** Forgets the closed sections of one account. */
export function forgetKeptFolds(
  accountId: string,
  storage: RecordStorage = window.localStorage,
): void {
  forgetRecords(name, storage, (owner) => owner === accountId);
}

/** Forgets the closed sections of each account but the signed in one, `null` for none. */
export function forgetIdleKeptFolds(
  signedIn: string | null,
  storage: RecordStorage = window.localStorage,
): void {
  forgetRecords(name, storage, (owner) => owner !== signedIn);
}
