/**
 * Copies of the note work that a page writes while it ends.
 *
 * A browser can drop a write of the database that starts in a page that ends.
 * WebKit drops each one that starts in `pagehide`. The settings of the browser
 * take a value before the call returns, so they hold the work until a page that
 * runs puts it in the database.
 */
import { base64, LocalStorageError, type LocalStore } from '@tidynotebook/sync';
import type { DocumentUpdateRow } from '../database.ts';
import type { RecoverySlice } from './recovery.ts';
import type { LocalStoreContext } from './shared.ts';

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

/** The largest work of one note that gets a copy, in bytes. */
export const largestCopy = 256 * 1024;

/**
 * The most characters of all copies. The settings hold about 5 MB, and other
 * parts of the application need them too.
 */
export const largestCopies = 1024 * 1024;

type CopyPlace = Omit<DocumentUpdateRow, 'updateId' | 'bytes'>;

type HeldCopy = {
  readonly place: string;
  readonly key: string;
  readonly value: string;
  readonly turn: number;
};

/**
 * Copies the work of this page. A new copy of an editor replaces its older one,
 * because `updates` holds all of its work that no write confirmed. Answers
 * what to call when the database holds the updates.
 */
export function createExitCopyWriter(copies: ExitCopies, newId: () => string) {
  const held = new WeakMap<object, HeldCopy>();
  let turns = 0;
  return (
    place: CopyPlace,
    updates: readonly Uint8Array[],
    editor: object,
  ): (() => void) => {
    const turn = (turns += 1);
    const inPlace = JSON.stringify(place);
    const write = (value: string, from: number): boolean => {
      let size = value.length;
      for (const copy of copies.all()) size += copy.value.length;
      const key =
        size > largestCopies ? null : copies.write(place, newId(), value);
      if (key === null) return false;
      held.set(editor, { place: inPlace, key, value, turn: from });
      return true;
    };
    let bytes = 0;
    for (const update of updates) bytes += update.byteLength;
    if (bytes <= largestCopy) {
      const last = held.get(editor);
      const older = last?.place === inPlace ? last : undefined;
      const value = JSON.stringify({ ...place, updates: updates.map(base64) });
      if (older === undefined) write(value, turn);
      else if (older.value !== value) {
        const isKept = write(value, turn);
        copies.remove(older.key);
        // The older copy can hold the space that this one needs.
        if (!isKept && !write(value, turn)) write(older.value, older.turn);
      }
    }
    return () => {
      const copy = held.get(editor);
      if (copy?.place !== inPlace || copy.turn > turn) return;
      copies.remove(copy.key);
      held.delete(editor);
    };
  };
}

/** Copies the new name of a note that its page did not write yet. */
export const createKeepNoteName =
  (
    { serverOrigin, newId }: Pick<LocalStoreContext, 'serverOrigin' | 'newId'>,
    copies: ExitCopies,
  ): LocalStore['keepNoteName'] =>
  (name) => {
    const value = JSON.stringify({ ...name, serverOrigin });
    const key = copies.write(name, newId(), value);
    return () => {
      if (key !== null) copies.remove(key);
    };
  };

/** How long an open waits for the work of an earlier page. */
const restoreLimitMs = 3000;

/** The wait for the tab that wrote a copy, which removes it after its write. */
const otherTabMs = 2000;

/** Whether the last work of a page waits outside of the database. */
export type CopyWaits = (accountId: string, workspaceId: string) => boolean;

/** The reads that decide what stays and what goes to the server. */
type LastWorkReads = Pick<
  LocalStore,
  'waitingWords' | 'workspaceAccessCopies'
> &
  Pick<RecoverySlice, 'clearIdleAccounts'>;

/**
 * Puts the copies of earlier pages into the database, and later those of the
 * other tabs. Settles when the first readers can start.
 */
export async function takeExitCopies(
  ctx: LocalStoreContext,
  copies: ExitCopies,
): Promise<{
  /** The same reads, which first take the last work of each page. */
  readonly before: (reads: LastWorkReads) => LastWorkReads;
  readonly stop: () => void;
}> {
  // A copy stays after a failure, and the next restore tries again.
  const restore = async (): Promise<void> => {
    try {
      if (copies.all().length === 0) return;
      const { restoreExitCopies } = await import('./restore-exit-copies.ts');
      await restoreExitCopies(ctx, copies);
    } catch {
      // The code did not load.
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopHearing = copies.onWrite(() => {
    clearTimeout(timer);
    timer = setTimeout(() => void restore(), otherTabMs);
  });
  if (copies.all().length > 0) {
    // Each reader must see this work, and a blocked database must not keep the
    // application closed.
    let limit: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      restore(),
      new Promise((resolve) => {
        limit = setTimeout(resolve, restoreLimitMs);
      }),
    ]);
    clearTimeout(limit);
  }
  return {
    before: (reads) => ({
      async waitingWords(...args) {
        await restore();
        return reads.waitingWords(...args);
      },
      async clearIdleAccounts(signedInAccountId, stillSignedIn) {
        await restore();
        return reads.clearIdleAccounts(
          signedInAccountId,
          stillSignedIn,
          waitsFor(copies),
        );
      },
      async workspaceAccessCopies(...args) {
        await restore();
        if (waitsFor(copies)(...args))
          throw new LocalStorageError(
            'aborted',
            'the last words of a page still wait for the database',
          );
        return reads.workspaceAccessCopies(...args);
      },
    }),
    stop: () => {
      clearTimeout(timer);
      stopHearing();
    },
  };
}

/** Whether a copy still waits for a place of the database. */
function waitsFor(copies: ExitCopies): CopyWaits {
  return (accountId, workspaceId) =>
    copies.all().some(({ value }) => {
      try {
        const copy: unknown = JSON.parse(value);
        return (
          copy !== null &&
          typeof copy === 'object' &&
          'accountId' in copy &&
          copy.accountId === accountId &&
          'workspaceId' in copy &&
          copy.workspaceId === workspaceId
        );
      } catch {
        return false;
      }
    });
}
