/**
 * What Retry, Save as new note and Discard of Needs attention write.
 *
 * Each action drops the parked queue entry first. The entry, its checkpoints
 * and the local head they set go together, and every row of the device that
 * named one of those checkpoints moves to the revision below it, so the note
 * returns to its accepted state before anything is written on top of it. A
 * kept copy that is the only one goes last, after the action that follows
 * succeeded, so a failure never leaves the person with neither.
 *
 * The screen calls no network operation. Everything runs through the local
 * store, and the sync engine sends the save that an action queues.
 */
import { generateUUID } from '@tidynotebook/core';
import type { CheckpointSource, Draft, LocalStore } from '@tidynotebook/sync';
import { storageNotePath } from '../../lib/note-name.ts';
import { recoveredNoteName, type ParkedSave } from '../../lib/parked-saves.ts';

/** The store, the account and the workspace that one action writes to. */
export type ParkedPlace = {
  readonly store: Pick<
    LocalStore,
    | 'checkpoint'
    | 'discardQueueEntry'
    | 'dropDraft'
    | 'listAcceptedFiles'
    | 'listHeldPaths'
    | 'removeRecovery'
    | 'takeParked'
    | 'restoreFile'
    | 'trashFiles'
  >;
  readonly accountId: string;
  readonly workspaceId: string;
};

/**
 * Writes one version on top of the accepted head that the device knows.
 *
 * `text` writes the text as the work of the version. A `document` source
 * saves the document of the note as it stands. The checkpoint writes the draft
 * with the document, so a retry that stops early leaves no draft that hides it.
 */
async function queueVersion(
  place: ParkedPlace,
  fileId: string,
  path: string,
  text: string,
  source: CheckpointSource,
): Promise<void> {
  const { store, accountId, workspaceId } = place;
  const files = await store.listAcceptedFiles(accountId, workspaceId);
  const accepted =
    files.find((file) => file.fileId === fileId)?.acceptedHeadRevisionId ??
    null;
  const draft: Draft = {
    accountId,
    workspaceId,
    workingCopyId: generateUUID(),
    fileId,
    baseRevisionId: accepted,
    text,
    path,
    deleted: false,
    sequence: 1,
  };
  await store.checkpoint(draft, null, source);
  await store.dropDraft(accountId, workspaceId, draft.workingCopyId);
}

/** Drops the parked queue entry of one kept text, and its name. */
async function dropParked(place: ParkedPlace, save: ParkedSave): Promise<void> {
  if (save.mutationId === null) return;
  await place.store.discardQueueEntry(place.accountId, save.mutationId, 'drop');
}

/** Removes the kept copy of one text. */
async function removeKept(place: ParkedPlace, save: ParkedSave): Promise<void> {
  await place.store.removeRecovery(
    place.accountId,
    place.workspaceId,
    save.recoveryId,
  );
}

/**
 * Retry: the work of the parked save goes to the server again.
 *
 * The document of the note holds that work when it observed the save. The
 * retry then saves the document as it stands, which carries the work of the
 * parked save and of every later save of the note. A kept text written over it
 * would remove the words of each later parked save of the note, which an
 * earlier release left as rows of their own, and the save that removed them
 * would end those rows. A document that lacks the work, such as one of a new
 * generation, takes the kept text.
 *
 * The answer is `gone` when the queue does not hold the save any more, for
 * example after a Retry that stopped. The note can have later words. It is
 * `trashed` when the note is in Trash, which takes no new version. In both
 * cases the kept text stays in the list and nothing is written.
 */
export async function retryParked(
  place: ParkedPlace,
  save: ParkedSave,
): Promise<'queued' | 'gone' | 'trashed'> {
  const { store, accountId, workspaceId } = place;
  const { mutationId, fileId, recoveryId, path, text } = save;
  if (mutationId === null) {
    const files = await store.listAcceptedFiles(accountId, workspaceId);
    if (files.some((file) => file.fileId === fileId && file.deleted))
      return 'trashed';
  }
  const work =
    mutationId === null
      ? ({ kind: 'text' } as const)
      : await store.takeParked(accountId, workspaceId, {
          mutationId,
          fileId,
          recoveryId,
        });
  switch (work.kind) {
    case 'gone':
    case 'trashed':
      return work.kind;
    case 'deletion':
      await store.trashFiles(accountId, workspaceId, [fileId]);
      return 'queued';
    case 'restore':
      await store.restoreFile(accountId, workspaceId, fileId);
      return 'queued';
    case 'text':
      await queueVersion(place, fileId, path, text, 'text');
      await removeKept(place, save);
      return 'queued';
    case 'name':
    case 'document':
      await queueVersion(place, fileId, path, text, {
        kind: 'document',
        epoch: work.epoch,
      });
      return 'queued';
  }
}

/** Runs a Retry, and answers what the person reads after it. */
export async function retryWords(
  place: ParkedPlace,
  save: ParkedSave,
): Promise<{ readonly problem: string | null; readonly done: string }> {
  try {
    switch (await retryParked(place, save)) {
      case 'queued':
        return {
          problem: null,
          done: `The save of ${save.name} is queued again.`,
        };
      case 'gone':
        return {
          problem: `The save of ${save.name} is not in the queue now. To keep this text, select Save as new note.`,
          done: '',
        };
      case 'trashed':
        return {
          problem:
            'The note is in Trash. Restore it, or select Save as new note.',
          done: '',
        };
    }
  } catch {
    return {
      problem: `The retry of ${save.name} did not work. Your words stay on this device.`,
      done: '',
    };
  }
}

/**
 * Save as new note: the kept text becomes a note of its own.
 *
 * The new name avoids every path that the server holds or may hold. The answer
 * is that name.
 */
export async function keepParkedAsNote(
  place: ParkedPlace,
  save: ParkedSave,
): Promise<string> {
  const held = await place.store.listHeldPaths(
    place.accountId,
    place.workspaceId,
  );
  const name = recoveredNoteName(
    save.name,
    held.map((entry) => entry.path),
  );
  await dropParked(place, save);
  // A new note has no document yet, so the kept text becomes its work.
  await queueVersion(
    place,
    generateUUID(),
    storageNotePath(name),
    save.text,
    'text',
  );
  await removeKept(place, save);
  return name;
}

/**
 * Whether the note of a refused save stays live when the save goes.
 *
 * A note that this device or the server moved to Trash does not, and neither
 * does one that the server never held or deleted for good.
 */
export async function noteStays(
  { store, accountId, workspaceId }: ParkedPlace,
  { fileId, mutationId }: ParkedSave,
): Promise<boolean> {
  if (mutationId === null) return false;
  const files = await store.listAcceptedFiles(accountId, workspaceId);
  const file = files.find((candidate) => candidate.fileId === fileId);
  return file !== undefined && !file.deleted && file.acceptedPath !== null;
}

/**
 * Discard: the refused save and its kept text go. The note keeps its text. The
 * answer states what the person reads.
 */
export async function discardParked(
  place: ParkedPlace,
  save: ParkedSave,
): Promise<string> {
  const stays = await noteStays(place, save);
  await dropParked(place, save);
  await removeKept(place, save);
  return stays
    ? `The refused save of ${save.name} is discarded. The note keeps its text.`
    : `The kept text of ${save.name} is discarded.`;
}
