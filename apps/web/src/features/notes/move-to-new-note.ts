import { generateUUID } from '@tidynotebook/core';
import type { MovingText } from '@tidynotebook/editor';
import {
  createNote,
  isLocalStorageError,
  type LocalStore,
} from '@tidynotebook/sync';
import { standardNoteLink } from '@tidynotebook/markdown';
import {
  copiedOutMessage,
  movedMessage,
  notMovedMessage,
} from '../../lib/block-rows.ts';
import { freeNamedPath, newNoteDraft } from '../../lib/new-note-draft.ts';
import { nameOfText } from '../../lib/note-auto-name.ts';
import { baseNameOf, displayNoteName, folderOf } from '../../lib/note-name.ts';

export type MoveToNewNote = {
  readonly message: string;
  /** The new note, or null when this device could not save it. */
  readonly fileId: string | null;
  readonly isMoved: boolean;
};

/**
 * Moves text of an open note to a new note in the same folder, so relative
 * links and pictures stay correct, and leaves a link to it. The text leaves the open note only after
 * this device has the new one: a stop between the two steps leaves it in both.
 */
export async function moveToNewNote(
  store: Pick<LocalStore, 'listHeldPaths' | 'checkpoint'>,
  input: {
    readonly accountId: string;
    readonly workspaceId: string;
    /** The path of the open note. */
    readonly path: string;
    readonly moving: Pick<MovingText, 'text' | 'replace'>;
  },
): Promise<MoveToNewNote> {
  const { accountId, workspaceId, moving } = input;
  const fileId = generateUUID();
  let path: string;
  try {
    const held = await store.listHeldPaths(accountId, workspaceId);
    path = freeNamedPath(
      held.map((entry) => entry.path),
      folderOf(input.path),
      nameOfText(moving.text),
    );
    await createNote(
      store,
      newNoteDraft({
        accountId,
        workspaceId,
        path,
        ids: { fileId, workingCopyId: generateUUID() },
        text: moving.text,
      }),
    );
  } catch (failure: unknown) {
    const isFull = isLocalStorageError(failure) && failure.kind === 'quota';
    return { message: notMovedMessage(isFull), fileId: null, isMoved: false };
  }
  const name = displayNoteName(baseNameOf(path));
  const isMoved = moving.replace(standardNoteLink(input.path, path, name));
  return {
    message: isMoved ? movedMessage(name) : copiedOutMessage(name),
    fileId,
    isMoved,
  };
}
