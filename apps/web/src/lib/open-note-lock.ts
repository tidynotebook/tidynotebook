/**
 * One browser lock for each note, which tells every tab that an editor has the
 * note open. Editors share it, so two tabs can have one note open.
 */

const lockOf = (fileId: string): string => `notesapp-open-note:${fileId}`;

function browserLocks(): LockManager | null {
  return globalThis.navigator?.locks ?? null;
}

/** Holds the lock for one editor. The answer gives it back. */
export function holdOpenNote(
  fileId: string,
  locks: LockManager | null = browserLocks(),
): () => void {
  const { promise, resolve } = Promise.withResolvers<void>();
  void locks
    ?.request(lockOf(fileId), { mode: 'shared' }, () => promise)
    .catch(() => {
      // The note then counts as closed, which can cost one more version.
    });
  return resolve;
}

/**
 * Runs `run` one time with those of the notes that no editor has open, and
 * keeps them closed until it ends. With no such note, and in a browser with no
 * locks, it does not run.
 */
export async function whileNotesAreClosed(
  fileIds: readonly string[],
  run: (closed: readonly string[]) => Promise<void>,
  locks: LockManager | null = browserLocks(),
): Promise<void> {
  const closed: string[] = [];
  const next = async (index: number): Promise<void> => {
    const fileId = fileIds[index];
    if (fileId === undefined) {
      if (closed.length > 0) await run(closed);
      return;
    }
    await locks?.request(lockOf(fileId), { ifAvailable: true }, (lock) => {
      if (lock !== null) closed.push(fileId);
      return next(index + 1);
    });
  };
  await next(0);
}

/**
 * Waits until no editor has the note open. The answer is `false` when `signal`
 * aborts first, and in a browser with no locks.
 */
export async function untilNoteCloses(
  fileId: string,
  signal: AbortSignal,
  locks: LockManager | null = browserLocks(),
): Promise<boolean> {
  let isClosed = false;
  await locks
    ?.request(lockOf(fileId), { signal }, () => {
      isClosed = true;
    })
    .catch(() => {});
  return isClosed;
}

/** Runs `run` while no editor has the note open, as `whileNotesAreClosed`. */
export const whileNoteIsClosed = (
  fileId: string,
  run: () => Promise<void>,
  locks: LockManager | null = browserLocks(),
): Promise<void> => whileNotesAreClosed([fileId], run, locks);
