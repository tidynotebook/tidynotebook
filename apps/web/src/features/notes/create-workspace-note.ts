import { generateUUID, type CalendarDate } from '@notesapp/core';
import {
  createNote,
  isLocalStorageError,
  type LocalStore,
} from '@notesapp/sync';
import {
  freeNamedPath,
  freeNotePath,
  newNoteDraft,
  newNoteTemplateText,
} from '../../lib/new-note-draft.ts';
import { cleanNoteBaseName } from '../../lib/note-name.ts';

export async function writeNewNote(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
  path: string,
  template: string | undefined,
  date?: CalendarDate,
): Promise<string> {
  const fileId = generateUUID();
  await createNote(
    store,
    newNoteDraft({
      accountId,
      workspaceId,
      path,
      ids: { fileId, workingCopyId: generateUUID() },
      text: newNoteTemplateText(template, path, new Date(), date),
    }),
  );
  return fileId;
}

export async function createWorkspaceNote(input: {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly folder: string;
  readonly template: string | undefined;
  readonly name: string | undefined;
  readonly exactPath: string | undefined;
}): Promise<
  | {
      readonly fileId: string;
      readonly path: string;
      readonly created: boolean;
    }
  | { readonly error: string }
> {
  const { store, accountId, workspaceId, folder, template, name, exactPath } =
    input;
  // Queued changes and kept text can also reserve a note's name (record 0184).
  const held = await store
    .listHeldPaths(accountId, workspaceId)
    .catch(() => []);
  const taken = held.map((entry) => entry.path);
  const path =
    exactPath ??
    (name === undefined
      ? freeNotePath(taken, folder)
      : freeNamedPath(taken, folder, cleanNoteBaseName(name)));
  if (
    exactPath !== undefined &&
    taken.some((entry) => entry.toLowerCase() === path.toLowerCase())
  ) {
    const files = await store.listLocalFiles(accountId, workspaceId);
    const found = files.find(
      (file) =>
        file.kind === 'note' &&
        !file.deleted &&
        file.path.toLowerCase() === path.toLowerCase(),
    );
    if (found === undefined) return { error: 'This note name is in use.' };
    return { fileId: found.fileId, path: found.path, created: false };
  }
  try {
    const fileId = await writeNewNote(
      store,
      accountId,
      workspaceId,
      path,
      template,
    );
    return { fileId, path, created: true };
  } catch (failure: unknown) {
    return {
      error:
        isLocalStorageError(failure) && failure.kind === 'quota'
          ? 'This device is full, so the note was not made. Free space and try again.'
          : 'The note could not be made on this device.',
    };
  }
}
