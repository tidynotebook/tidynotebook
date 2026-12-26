/**
 * Copies of the note work that a page writes while it ends.
 *
 * A browser can drop a write of the database that starts in a page that ends.
 * WebKit drops each one that starts in `pagehide`. The settings of the browser
 * take a value before the call returns, so they hold the work until a page that
 * runs puts it in the database.
 */
import { base64, type LocalStore } from '@tidynotebook/sync';
import type { DocumentUpdateRow } from '../database.ts';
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

/** How long an open waits for the work of an earlier page. */
const restoreLimitMs = 3000;

/** The wait for the tab that wrote a copy, which removes it after its write. */
const otherTabMs = 2000;

/** The reads that decide what stays and what goes to the server. */
type LastWorkReads = Pick<
  LocalStore,
  'waitingWords' | 'clearIdleAccounts' | 'workspaceAccessCopies'
>;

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
  const restore = async (): Promise<void> => {
    if (copies.all().length === 0) return;
    const { restoreExitCopies } = await import('./restore-exit-copies.ts');
    await restoreExitCopies(ctx, copies);
  };
  // The copies stay after a failure, and the next restore tries again.
  const tryRestore = (): Promise<void> => restore().catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopHearing = copies.onWrite(() => {
    clearTimeout(timer);
    timer = setTimeout(() => void tryRestore(), otherTabMs);
  });
  if (copies.all().length > 0) {
    // Each reader must see this work, and a blocked database must not keep the
    // application closed.
    let limit: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      tryRestore(),
      new Promise((resolve) => {
        limit = setTimeout(resolve, restoreLimitMs);
      }),
    ]);
    clearTimeout(limit);
  }
  return {
    before: (reads) => ({
      async waitingWords(...args) {
        await tryRestore();
        return reads.waitingWords(...args);
      },
      async clearIdleAccounts(...args) {
        await restore();
        return reads.clearIdleAccounts(...args);
      },
      async workspaceAccessCopies(...args) {
        await restore();
        return reads.workspaceAccessCopies(...args);
      },
    }),
    stop: () => {
      clearTimeout(timer);
      stopHearing();
    },
  };
}
