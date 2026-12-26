import { isLocalStorageError, type RemoteChange } from '@tidynotebook/sync';
import {
  guard,
  partitionRange,
  type DocumentRow,
  type DraftRow,
  type FileRow,
} from '../database.ts';
import { validateAcceptedFile } from '../migrations.ts';
import type { DocumentKey } from './documents.ts';
import { hidesNote, showDrafts, showRestored } from './restored-name.ts';
import { canHoldLostWords, type LocalStoreContext } from './shared.ts';

export type TrashFeed = {
  /**
   * Follows one note of the feed after its row is written. `current` is the row
   * before, and `isDirty` tells that work of this device waited on it.
   */
  readonly follow: (
    file: {
      readonly fileId: string;
      readonly deleted: boolean;
      readonly path: string;
    },
    current: FileRow | null,
    isDirty: boolean,
    document: DocumentRow | null,
  ) => Promise<void>;
  /** Tells the screens about the notes, after the transaction. */
  readonly announce: () => Promise<void>;
};

/** The code that keeps unsent words. Few pages have a deletion that meets some. */
export const loadTrashWords = () =>
  guard('loading the code of Trash', () => import('./trash-words.ts'));

/** The deleted notes whose drafts can hold words that have no copy yet. */
const lostIn = new WeakMap<LocalStoreContext, Map<string, DocumentKey>>();

/**
 * Moves the lost words of each deleted note to Needs attention. A full browser
 * can refuse a copy, and the next answer, the next read of the feed with no
 * change or the next start then tries again. One refused copy does not hold
 * back the others.
 */
export async function keepLost(
  ctx: LocalStoreContext,
  withLostWords: readonly DocumentKey[],
): Promise<void> {
  const notes = lostIn.get(ctx) ?? new Map<string, DocumentKey>();
  for (const key of withLostWords) notes.set(JSON.stringify(key), key);
  lostIn.set(ctx, notes);
  for (const [id, key] of notes)
    try {
      const { keepLostWords } = await loadTrashWords();
      if (await keepLostWords(ctx, key)) notes.delete(id);
    } catch (failure: unknown) {
      if (!isLocalStorageError(failure)) throw failure;
    }
}

/** The notes of one workspace with a draft that `isMeant` takes. */
async function notesWithDraft(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  isMeant: (draft: DraftRow) => boolean,
): Promise<DocumentKey[]> {
  const { serverOrigin, tables } = ctx;
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const drafts = await guard('finding the drafts of deleted notes', () =>
    tables.drafts
      .where('[serverOrigin+accountId+workspaceId+fileId]')
      .between(range.lower, range.upper, true, true)
      .filter(isMeant)
      .toArray(),
  );
  return [...new Set(drafts.map((draft) => draft.fileId))].map((fileId) => ({
    serverOrigin,
    accountId,
    workspaceId,
    fileId,
  }));
}

/**
 * Makes the drafts of live notes live. An earlier version of the app left the
 * mark of the deletion on them, and such a draft hides its note. A deletion of
 * this device marks the note and its drafts in one transaction, so no deletion
 * that waits looks like this.
 */
async function showLiveNotes(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<void> {
  const { db, tables, publish } = ctx;
  const show = ({ serverOrigin, fileId }: DocumentKey): Promise<boolean> =>
    guard('showing the drafts of a live note', () =>
      db.transaction('rw', [tables.drafts, tables.acceptedFiles], async () => {
        const stored: unknown = await tables.acceptedFiles.get([
          serverOrigin,
          accountId,
          workspaceId,
          fileId,
        ]);
        const file = stored === undefined ? null : validateAcceptedFile(stored);
        if (file?.deleted !== false || file.acceptedPath === null) return false;
        await showDrafts(ctx, file);
        return true;
      }),
    );
  for (const key of await notesWithDraft(
    ctx,
    accountId,
    workspaceId,
    hidesNote,
  ))
    try {
      if (await show(key))
        publish({
          accountId,
          workspaceId,
          fileId: key.fileId,
          kind: 'file',
          restored: true,
        });
    } catch (failure: unknown) {
      // One damaged row must not hold back the other notes.
      if (!isLocalStorageError(failure)) throw failure;
    }
}

/** The workspaces that this store has compared with Trash. */
const comparedIn = new WeakMap<LocalStoreContext, Set<string>>();

/**
 * Takes each note off the list that the server has in Trash. An earlier
 * version of the app kept a note in the list when it had unsent words, and the
 * feed is past its deletion. It also moves the words that a full browser left
 * in the drafts of a deleted note. One time for each start is sufficient.
 */
async function leaveListed(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<void> {
  const { serverOrigin, tables, publish } = ctx;
  const compared = comparedIn.get(ctx) ?? new Set();
  const place = JSON.stringify([accountId, workspaceId]);
  if (compared.has(place)) return;
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const notes = await guard('finding the listed notes of Trash', () =>
    tables.acceptedFiles
      .where('[serverOrigin+accountId+workspaceId+fileId]')
      .between(range.lower, range.upper, true, true)
      .filter(
        (file) =>
          !file.deleted &&
          file.acceptedHeadRevisionId !== null &&
          file.acceptedPath === null,
      )
      .toArray(),
  );
  if (notes.length > 0) {
    const { keepAnswered } = await loadTrashWords();
    for (const change of await keepAnswered(ctx, notes)) publish(change);
  }
  await showLiveNotes(ctx, accountId, workspaceId);
  await keepLost(
    ctx,
    await notesWithDraft(ctx, accountId, workspaceId, canHoldLostWords),
  );
  comparedIn.set(ctx, compared.add(place));
}

/** The notes that one page of the feed moves to Trash or brings back. */
export async function createTrashFeed(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  changes: readonly RemoteChange[],
): Promise<TrashFeed> {
  const { serverOrigin, publish } = ctx;
  // An import cannot run inside the transaction.
  const words = changes.some((change) => change.file?.deleted)
    ? await loadTrashWords()
    : null;
  const trashed: string[] = [];
  const restored: string[] = [];
  return {
    async follow({ fileId, deleted, path }, current, isDirty, document) {
      if (!deleted) {
        // This device can keep words of a note that it does not list.
        const hasWords =
          document?.unversioned === true && document.discarded !== true;
        if (current?.deleted ?? hasWords) restored.push(fileId);
        if (current?.deleted === true && isDirty)
          await showRestored(ctx, accountId, workspaceId, fileId);
        return;
      }
      const key = { serverOrigin, accountId, workspaceId, fileId };
      if (
        isDirty &&
        (await words?.keepWordsInTrash(ctx, key, { servedPath: path }))
      )
        trashed.push(fileId);
    },
    async announce() {
      for (const fileId of trashed)
        for (const change of words?.trashChanges(
          accountId,
          workspaceId,
          fileId,
        ) ?? [])
          publish(change);
      for (const fileId of restored)
        publish({
          accountId,
          workspaceId,
          fileId,
          kind: 'file',
          restored: true,
        });
      try {
        if (restored.length > 0)
          await keepLost(
            ctx,
            await notesWithDraft(ctx, accountId, workspaceId, canHoldLostWords),
          );
        // A page with changes can have a later one, which brings a note back.
        if (changes.length > 0) return;
        await keepLost(ctx, []);
        await leaveListed(ctx, accountId, workspaceId);
      } catch (failure: unknown) {
        // The page is stored, so its read does not fail. The next read of the
        // feed with no change tries again.
        if (!isLocalStorageError(failure)) throw failure;
      }
    },
  };
}
