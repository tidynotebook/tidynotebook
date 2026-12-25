/**
 * What Retry, Save as new note and Discard of Needs attention write.
 *
 * Each action drops the parked queue entry first. The entry, its checkpoints
 * and the local head they set go together, and every row of the device that
 * named one of those checkpoints moves to the revision below it, so the note
 * returns to its accepted state before anything is written on top of it. The
 * kept copy goes last, after the action that follows succeeded, so a failure
 * never leaves the person with neither.
 *
 * The screen calls no network operation. Everything runs through the local
 * store, and the sync engine sends the save that an action queues.
 */
import { generateUUID } from '@tidynotebook/core';
import type {
  CheckpointSource,
  Draft,
  LocalStore,
  ParkedWork,
} from '@tidynotebook/sync';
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
    | 'parkedWork'
    | 'removeRecovery'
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

/** Drops the parked queue entry of one kept text, and its name on `drop`. */
async function dropParked(
  place: ParkedPlace,
  save: ParkedSave,
  name: 'keep' | 'drop',
): Promise<void> {
  if (save.mutationId === null) return;
  await place.store.discardQueueEntry(place.accountId, save.mutationId, name);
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
 * The kept text of a deletion is empty, and the kept text of a new name is an
 * older text of the note. Neither is work of the save, and a second Retry after
 * a failure would write it over the note, so it goes before the new save.
 */
export async function retryParked(
  place: ParkedPlace,
  save: ParkedSave,
): Promise<void> {
  const { store, accountId, workspaceId } = place;
  const { mutationId, fileId, path, text } = save;
  const work: ParkedWork =
    mutationId === null
      ? { kind: 'text' }
      : await store.parkedWork(accountId, workspaceId, mutationId, fileId);
  await dropParked(place, save, 'keep');
  const keepsText = work.kind === 'text' || work.kind === 'document';
  if (!keepsText) await removeKept(place, save);
  if (work.kind === 'deletion')
    await store.trashFiles(accountId, workspaceId, [fileId]);
  else
    await queueVersion(
      place,
      fileId,
      path,
      text,
      work.kind === 'text' ? 'text' : { kind: 'document', epoch: work.epoch },
    );
  if (keepsText) await removeKept(place, save);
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
  await dropParked(place, save, 'drop');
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
  await dropParked(place, save, 'drop');
  await removeKept(place, save);
  return stays
    ? `The refused save of ${save.name} is discarded. The note keeps its text.`
    : `The kept text of ${save.name} is discarded.`;
}
