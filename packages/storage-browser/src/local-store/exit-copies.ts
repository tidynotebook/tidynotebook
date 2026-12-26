/**
 * Copies of the note work that a page writes while it ends.
 *
 * A browser can drop a write of the database that starts in a page that ends.
 * WebKit drops each one that starts in `pagehide`. The settings of the browser
 * take a value before the call returns, so they hold the work until a page that
 * runs puts it in the database.
 */
import { base64 } from '@tidynotebook/sync';
import type { DocumentUpdateRow } from '../database.ts';

/** The settings of the browser, as this store uses them. */
export type ExitCopies = {
  readonly all: () => readonly {
    readonly key: string;
    readonly value: string;
  }[];
  /** Answers the key, or `null` when the browser does not take the copy. */
  readonly write: (
    place: Pick<DocumentUpdateRow, 'accountId' | 'workspaceId'>,
    id: string,
    value: string,
  ) => string | null;
  readonly remove: (key: string) => void;
  /** Hears a copy of another tab. Answers how to stop that. */
  readonly onWrite: (listener: () => void) => () => void;
};

export const noExitCopies: ExitCopies = {
  all: () => [],
  write: () => null,
  remove: () => {},
  onWrite: () => () => {},
};

/** The settings hold about 5 MB for the whole application. */
export const largestCopy = 256 * 1024;

/** Copies the updates of one note. Answers as `ExitCopies.write` does. */
export function writeExitCopy(
  copies: ExitCopies,
  id: string,
  key: Omit<DocumentUpdateRow, 'updateId' | 'bytes'>,
  updates: readonly Uint8Array[],
): string | null {
  let bytes = 0;
  for (const update of updates) bytes += update.byteLength;
  if (bytes > largestCopy) return null;
  return copies.write(
    key,
    id,
    JSON.stringify({ ...key, updates: updates.map(base64) }),
  );
}
