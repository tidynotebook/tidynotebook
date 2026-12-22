import { isLocalStorageError } from '@tidynotebook/sync';
import type { NoteSource, OpenNote } from './open-note.ts';

/**
 * How a move of the open note to Trash ended. `absent` states that this device
 * does not hold the note yet, so it cannot state the deletion.
 */
export type TrashOutcome = 'trashed' | 'absent' | 'failed';

/**
 * Moves the open note to Trash.
 *
 * The write is the store operation that the sidebar runs, so one deletion path
 * serves every surface (record 0032). It marks every working copy of the note
 * deleted, so this editor cannot bring the note back.
 */
export function createNoteTrash({
  note,
  source,
  cancelWrites,
  writeFailed,
  readStore,
}: {
  readonly note: Pick<OpenNote, 'deleted'>;
  readonly source: () => Pick<
    NoteSource,
    'store' | 'accountId' | 'workspaceId' | 'fileId'
  >;
  /** Drops the draft and the version that wait. */
  readonly cancelWrites: () => void;
  readonly writeFailed: (failure: unknown) => void;
  readonly readStore: (join: boolean) => void;
}): () => Promise<TrashOutcome> {
  let running: Promise<TrashOutcome> | null = null;

  const move = async (): Promise<TrashOutcome> => {
    const { store, accountId, workspaceId, fileId } = source();
    try {
      await store.trashFiles(accountId, workspaceId, [fileId]);
    } catch (failure: unknown) {
      note.deleted = false;
      if (isLocalStorageError(failure) && failure.kind === 'stale')
        return 'absent';
      writeFailed(failure);
      return 'failed';
    }
    readStore(true);
    return 'trashed';
  };

  return () => {
    if (running !== null) return running;
    note.deleted = true;
    cancelWrites();
    const run = move();
    running = run;
    void run.finally(() => {
      if (running === run) running = null;
    });
    return run;
  };
}
