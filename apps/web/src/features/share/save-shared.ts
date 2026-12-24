/** Writes the notes of a shared item to this device. */
import { generateUUID } from '@tidynotebook/core';
import { markdownLimits, portableRelativePath } from '@tidynotebook/markdown';
import {
  createNote,
  isLocalStorageError,
  type LocalStore,
} from '@tidynotebook/sync';
import { freeNamedPath, newNoteDraft } from '../../lib/new-note-draft.ts';
import type { UploadedImage } from '../editor/upload-image.ts';

export type SharedNote = { readonly name: string; readonly text: string };

/** The text of a note with its pictures at the end. */
export function withImages(
  text: string,
  notePath: string,
  images: readonly UploadedImage[],
): string {
  return [
    ...(text.trim() === '' ? [] : [text.trimEnd()]),
    ...images.map(
      ({ name, path }) => `![${name}](${portableRelativePath(notePath, path)})`,
    ),
  ].join('\n\n');
}

/** Whether a note can hold a text. */
export function fitsNote(text: string): boolean {
  return new TextEncoder().encode(text).length <= markdownLimits.maxInputBytes;
}

/**
 * Makes one note for each entry at a free name, and answers their files.
 * `onMade` hears how many exist after each one.
 */
export async function createSharedNotes(
  place: {
    readonly store: LocalStore;
    readonly accountId: string;
    readonly workspaceId: string;
  },
  notes: readonly SharedNote[],
  images: readonly UploadedImage[],
  onMade: (made: number) => Promise<void>,
): Promise<readonly string[]> {
  const { store, accountId, workspaceId } = place;
  const taken = (await store.listHeldPaths(accountId, workspaceId)).map(
    (entry) => entry.path,
  );
  const made: string[] = [];
  for (const [index, note] of notes.entries()) {
    const path = freeNamedPath(taken, '', note.name);
    const fileId = generateUUID();
    await createNote(
      store,
      newNoteDraft({
        accountId,
        workspaceId,
        path,
        ids: { fileId, workingCopyId: generateUUID() },
        text: `${withImages(note.text, path, index === 0 ? images : [])}\n`,
      }),
    );
    taken.push(path);
    made.push(fileId);
    await onMade(made.length);
  }
  return made;
}

/** Why a save failed, after `saved` notes of the item were made. */
export function saveProblem(failure: unknown, saved = 0): string {
  const made =
    saved === 0
      ? 'The item was not saved.'
      : `${saved === 1 ? '1 note is' : `${String(saved)} notes are`} saved. The rest still waits here.`;
  return isLocalStorageError(failure) && failure.kind === 'quota'
    ? `${made} This device is full. Free space and try again.`
    : `${made} Try again.`;
}
