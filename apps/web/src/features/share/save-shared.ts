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

/** Makes one note for each entry at a free name, and answers their files. */
export async function createSharedNotes(
  place: {
    readonly store: LocalStore;
    readonly accountId: string;
    readonly workspaceId: string;
  },
  notes: readonly SharedNote[],
  images: readonly UploadedImage[],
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
  }
  return made;
}

export function saveProblem(failure: unknown): string {
  return isLocalStorageError(failure) && failure.kind === 'quota'
    ? 'This device is full, so the item was not saved. Free space and try again.'
    : 'The item could not be saved on this device. Try again.';
}
