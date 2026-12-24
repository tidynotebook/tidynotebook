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
 * Runs `run` while no editor has the note open. An open note, and a browser
 * with no locks, run nothing.
 */
export async function whileNoteIsClosed(
  fileId: string,
  run: () => Promise<void>,
  locks: LockManager | null = browserLocks(),
): Promise<void> {
  await locks?.request(lockOf(fileId), { ifAvailable: true }, async (lock) => {
    if (lock !== null) await run();
  });
}
