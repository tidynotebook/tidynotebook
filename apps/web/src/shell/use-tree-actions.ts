import { useMemo, useRef } from 'react';
import { useNavigate } from 'react-router';
import { useLocalStore } from '../app/store.ts';
import { useRequestSync } from '../app/sync.ts';
import { deleteNotes } from '../features/editor/note-delete.ts';
import {
  applyMoves,
  type ChosenMoves,
  type MoveResult,
} from '../features/folders/apply-moves.ts';
import { useDeleteNotice } from '../features/trash/delete-notice-context.ts';
import { copyNoteLink, noteAddress } from '../lib/copy-link.ts';
import type { PathMove } from '../lib/folder-moves.ts';
import {
  dragItemOf,
  favouriteOf,
  type TreeAction,
  type TreeTarget,
} from '../lib/tree-actions.ts';
import type { TreeMessage } from '../lib/tree-state.ts';
import { useSendWords } from '../app/use-send-words.ts';
import { copyText } from '../platform.ts';
import { useFavourites } from './favourites-context.ts';
import { useFiles } from './files-context.ts';
import { createTreeCommands, type TreeDevice } from './tree-commands.ts';
import type { NoteTreeProps } from './use-note-tree.ts';

/** Downloads one note, and gives back why it did not start, or `null`. */
async function exportNote(
  workspaceId: string,
  fileId: string,
  sendWords: ReturnType<typeof useSendWords>,
): Promise<string | null> {
  const load = import('../features/export/export.ts');
  const module = await load.catch(() => null);
  if (module === null) return 'The download could not start. Try again.';
  try {
    const unsent = await sendWords([fileId]);
    if (unsent !== null) return unsent.message;
    await module.downloadNote(workspaceId, fileId);
    return null;
  } catch (failure: unknown) {
    return module.transferFailureMessage(failure);
  }
}

/** What the menu and the keys of the tree run on its rows. */
export function useTreeActions({
  workspaceId,
  activeFileId,
  accountId,
  say,
  openNote,
  clearSelection,
  returnFocus,
  onNavigate,
  onNewNoteIn,
  onNewFolderIn,
  onPublish,
  onAppAccess,
  onExportFolder,
  onMove,
}: NoteTreeProps & {
  readonly accountId: string | null;
  readonly say: (message: TreeMessage | null) => void;
  readonly openNote: (fileId: string) => void;
  readonly clearSelection: () => void;
  readonly returnFocus: () => void;
}) {
  const navigate = useNavigate();
  const { store } = useLocalStore();
  const files = useFiles();
  const sendWords = useSendWords(workspaceId);
  const favourites = useFavourites();
  const requestSync = useRequestSync();
  const { announce } = useDeleteNotice();
  const device = useMemo((): TreeDevice | null => {
    if (store === null || accountId === null) return null;
    return {
      trash: (items) => deleteNotes(store, accountId, workspaceId, items),
      move: (chosen) => applyMoves(store, accountId, workspaceId, chosen),
      read: async (fileId) =>
        (await store.readCachedNote(accountId, workspaceId, fileId))?.text ??
        null,
      async copy(path, text, takenPaths) {
        const { duplicateNote } =
          await import('../features/notes/duplicate-note.ts');
        return duplicateNote(store, {
          accountId,
          workspaceId,
          path,
          text,
          takenPaths,
        });
      },
    };
  }, [store, accountId, workspaceId]);
  const commands = createTreeCommands({ device, files });
  const fail = (text: string): void => say({ tone: 'problem', text });
  /** A move to Trash waits for the write before it. */
  const writing = useRef(false);

  async function trash(targets: readonly TreeTarget[]): Promise<void> {
    if (writing.current) return;
    writing.current = true;
    say(null);
    const result = await commands.trash(targets);
    writing.current = false;
    if (result.problem !== null) {
      fail(result.problem);
      return;
    }
    const { items } = result;
    clearSelection();
    if (items.length === 0) return;
    announce({ workspaceId, items });
    requestSync();
    if (items.some((item) => item.fileId === activeFileId))
      void navigate(`/w/${workspaceId}`);
  }

  async function duplicate(fileId: string, path: string): Promise<void> {
    const result = await commands.duplicate(fileId, path);
    if (result.problem === null) openNote(result.fileId);
    else fail(result.problem);
  }

  function runOnNote(action: TreeAction, fileId: string, path: string): void {
    switch (action) {
      case 'open':
        openNote(fileId);
        return;
      case 'history':
        clearSelection();
        onNavigate();
        void navigate(`/w/${workspaceId}/notes/${fileId}/history`);
        return;
      case 'publish':
        onPublish({ kind: 'note', fileId });
        return;
      case 'duplicate':
        void duplicate(fileId, path);
        return;
      case 'copy-link':
        void copyNoteLink(
          noteAddress(globalThis.location.origin, workspaceId, fileId),
          copyText,
        ).then((text) => say({ tone: 'status', text }));
        return;
      case 'export':
        say({ tone: 'status', text: 'Preparing the Markdown file…' });
        void exportNote(workspaceId, fileId, sendWords).then((problem) => {
          if (problem === null) say(null);
          else fail(problem);
        });
    }
  }

  return {
    renameFiles: async (
      chosen: Omit<ChosenMoves, 'emptyFolders'>,
    ): Promise<MoveResult> => {
      writing.current = true;
      const done = await commands.rename(chosen);
      writing.current = false;
      return done;
    },
    /** Runs one action. The first target counts for an action of one row. */
    run(action: TreeAction, targets: readonly TreeTarget[]): void {
      const first = targets[0];
      if (first === undefined) return;
      if (action === 'move-to-trash') void trash(targets);
      else if (action === 'favourite')
        favourites.toggle(targets.map(favouriteOf));
      else if (action === 'move') onMove(targets.map(dragItemOf), returnFocus);
      else if (first.kind === 'note')
        runOnNote(action, first.fileId, first.path);
      else if (action === 'publish')
        onPublish({ kind: 'folder', path: first.path });
      else if (action === 'app-access') onAppAccess(first.path);
      else if (action === 'export-folder') onExportFolder(first.path);
      else if (action === 'new-note') onNewNoteIn(first.path);
      else if (action === 'new-folder') onNewFolderIn(first.path);
    },
  };
}
