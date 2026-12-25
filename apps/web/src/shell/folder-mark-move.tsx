import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Toast } from '@tidynotebook/ui';
import {
  addReadOnlyFolder,
  listReadOnlyFolders,
  type ReadOnlyFolders,
} from '@tidynotebook/api-client';
import { useLocalStore } from '../app/store.ts';
import { isInsideFolder } from '../lib/folder-selection.ts';
import { settingsAnswer } from '../lib/member-settings.ts';
import { baseNameOf, folderOf } from '../lib/note-name.ts';
import { notesUploaded, type FolderMove } from '../lib/read-only-folders.ts';
import {
  createFolderMarkQueue,
  type FolderMarkQueue,
} from './folder-mark-queue.ts';
import { useFiles } from './files-context.ts';
import {
  folderMovesKey,
  keepFolderMoves,
  loadFolderMoves,
} from './folder-moves-kept.ts';

/** A request with no answer must not hold the lock of the other tabs. */
const answerLimitMs = 20_000;

const foldersOf = (answer: ReadOnlyFolders) => answer.folders;

/** Sends the marks of moved folders, and shows one that the server refused. */
export function FolderMarkMoves({
  accountId,
  workspaceId,
  added,
}: {
  readonly accountId: string;
  readonly workspaceId: string;
  /** Grows with each move of a folder. */
  readonly added: number;
}): ReactNode {
  const { store } = useLocalStore();
  const files = useFiles();
  const { notes, complete } = files;
  const listed = useRef(files);
  useEffect(() => {
    listed.current = files;
  }, [files]);
  const [failed, setFailed] = useState<FolderMove | null>(null);
  const queue = useRef<FolderMarkQueue | null>(null);

  useEffect(() => {
    if (store === null) return;
    const key = folderMovesKey(accountId, workspaceId);
    const request = () => ({
      path: { workspaceId },
      signal: AbortSignal.timeout(answerLimitMs),
    });
    const opened = createFolderMarkQueue({
      load: () => loadFolderMoves(key),
      keep: (kept) => keepFolderMoves(key, kept),
      // A parked change waits for the person, so it does not hold the queue.
      uploaded: async (folders) =>
        !(await store.pending(accountId, workspaceId)).some(
          ({ state, input }) =>
            state !== 'conflict' &&
            input.revisions.some(({ path }) =>
              folders.some((folder) => isInsideFolder(folderOf(path), folder)),
            ),
        ),
      holds: (folder) =>
        [
          ...listed.current.paths.map(folderOf),
          ...listed.current.emptyFolders,
        ].some((held) => isInsideFolder(held, folder)),
      read: async () =>
        settingsAnswer(await listReadOnlyFolders(request()), foldersOf),
      mark: async (path, movedFrom) =>
        settingsAnswer(
          await addReadOnlyFolder({
            ...request(),
            body: { path, ...(movedFrom === null ? {} : { movedFrom }) },
          }),
          foldersOf,
        ),
      alone: (work) =>
        navigator.locks === undefined
          ? work()
          : navigator.locks.request(key, work),
      showFailed: setFailed,
    });
    queue.current = opened;
    const onOnline = (): void => {
      if (listed.current.complete) opened.start();
    };
    const onStorage = (event: StorageEvent): void => {
      if (event.key === key) onOnline();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('storage', onStorage);
    return () => {
      opened.close();
      setFailed(null);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('storage', onStorage);
    };
  }, [store, accountId, workspaceId]);

  // A folder can be missing from an incomplete list, and its mark would go.
  useEffect(() => {
    if (complete) queue.current?.start();
  }, [store, accountId, workspaceId, added, complete]);

  useEffect(() => {
    const { moves } = loadFolderMoves(folderMovesKey(accountId, workspaceId));
    if (moves.length > 0 && notesUploaded(notes, moves))
      queue.current?.notesUploaded();
  }, [notes, accountId, workspaceId]);

  if (failed === null) return null;
  return (
    <Toast
      message={`The folder ${baseNameOf(failed.to)} is not read-only for AI apps under its new name.`}
      onDismiss={() => queue.current?.skip()}
    >
      <Button
        variant="secondary"
        size="compact"
        onClick={() => queue.current?.retry()}
      >
        Try again
      </Button>
    </Toast>
  );
}
