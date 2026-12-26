/**
 * The unsent words of a note that the server has in Trash.
 *
 * Only a restore brings such a note back, so a save of its text must not wait in
 * the queue. The words go back into the document of the note, which is in Trash on
 * this device too. A restore then sends them one time, and a permanent deletion
 * moves them to Needs attention. A new name still goes to the server, which gives
 * it to the note in Trash.
 */
import { readDocumentText } from '@tidynotebook/note-document';
import type { LocalChange } from '@tidynotebook/sync';
import { guard, type FileRow, type QueueRow } from '../database.ts';
import { validateAcceptedFile } from '../migrations.ts';
import {
  deletedFileTables,
  draftWords,
  forgetUnlisted,
  isLostText,
  keptCopies,
  queuedTexts,
  textBreak,
} from './deleted-words.ts';
import { discardSave } from './discarded-work.ts';
import {
  readDocumentRow,
  writeDocumentRow,
  type DocumentKey,
} from './documents.ts';
import { joinDraftWork } from './draft-work.ts';
import { queueRowsOf } from './parked.ts';
import { showRestored } from './restored-name.ts';
import {
  canHoldLostWords,
  draftsOfFile,
  unknownPath,
  writeRecovery,
  type LocalStoreContext,
} from './shared.ts';

type Revision = QueueRow['input']['revisions'][number];

const isText = ({ content }: Revision): boolean =>
  content.kind === 'markdown' && content.document.work.kind === 'update';

const isRename = (revision: Revision): boolean =>
  !revision.deleted && revision.restoredFrom === null && !isText(revision);

async function readFile(
  { tables }: LocalStoreContext,
  { serverOrigin, accountId, workspaceId, fileId }: DocumentKey,
): Promise<FileRow | null> {
  const stored: unknown = await tables.acceptedFiles.get([
    serverOrigin,
    accountId,
    workspaceId,
    fileId,
  ]);
  return stored === undefined ? null : validateAcceptedFile(stored);
}

type WaitingSaves = {
  /**
   * The waiting saves of one note, the newest first, so that few have to move
   * to another parent when they leave. A save of several notes is not one of
   * them, because its other notes must still go to the server.
   */
  readonly saves: readonly QueueRow[];
  /**
   * Whether the server can hold one of them already, because the answer to a
   * request was lost. A request can carry saves that follow its first one.
   */
  readonly canBeSent: boolean;
};

async function savesOf(
  ctx: LocalStoreContext,
  { accountId, workspaceId, fileId }: DocumentKey,
): Promise<WaitingSaves> {
  const rows = await queueRowsOf(ctx, accountId, workspaceId);
  const saves = rows
    .filter(
      ({ state, input }) =>
        state !== 'conflict' &&
        input.revisions.every((revision) => revision.fileId === fileId),
    )
    .toReversed();
  const last = saves[0]?.sequence ?? -1;
  return {
    saves,
    canBeSent: rows.some(
      ({ state, sequence }) => state === 'sending' && sequence <= last,
    ),
  };
}

/**
 * Whether the answer of the server must come before the words leave the queue.
 * A restore of this device can still bring the note back, and a deletion alone
 * has no words to keep.
 */
const isDecidedByServer = ({ saves, canBeSent }: WaitingSaves): boolean => {
  const revisions = saves.flatMap(({ input }) => input.revisions);
  return (
    canBeSent ||
    revisions.some(({ restoredFrom }) => restoredFrom !== null) ||
    (revisions.length > 0 && revisions.every(({ deleted }) => deleted))
  );
};

/**
 * Whether a waiting save can still name the note: a new name of this device, or
 * a restore of the newest deletion. A name of another device must not come back
 * to the older one with any other save.
 */
const namesNote = (
  { saves }: WaitingSaves,
  { acceptedHeadRevisionId }: FileRow,
): boolean =>
  saves.some(({ input }) =>
    input.revisions.some(
      (revision) =>
        isRename(revision) ||
        (revision.restoredFrom !== null &&
          revision.restoredFrom === acceptedHeadRevisionId),
    ),
  );

/** Marks the document, so that the next version after a restore has the words. */
async function markWords(
  ctx: LocalStoreContext,
  key: DocumentKey,
  hadSave: boolean,
): Promise<void> {
  const row = await readDocumentRow(ctx.tables, key);
  if (row !== null)
    await writeDocumentRow(ctx.tables, {
      ...row,
      unversioned: true,
      // Words that the person gave up do not go out with a restore.
      discarded: !hadSave && row.discarded === true,
    });
}

/**
 * Moves the words of the saves and the drafts of one note to the place that
 * keeps them. The drafts leave, because a draft would show the note live, and
 * so does each save that is not a new name alone. Answers the newest name that
 * still waits.
 */
async function takeWork(
  ctx: LocalStoreContext,
  key: DocumentKey,
  file: FileRow | null,
  saves: readonly QueueRow[],
): Promise<string | null> {
  const { serverOrigin, accountId, workspaceId, fileId } = key;
  const renames = saves.filter(({ input }) => input.revisions.every(isRename));
  await joinDraftWork(ctx, key);
  // The words are read first. A restore that leaves makes each draft a deleted
  // one, and the words of a deleted draft count for nothing.
  const drafts = await draftsOfFile(ctx, accountId, workspaceId, fileId);
  const row = await readDocumentRow(ctx.tables, key);
  const words = await draftWords(ctx, drafts, row, file);
  const saved = await queuedTexts(ctx, key, row);
  // A draft can name no document state, although the document has its text.
  const text = row === null ? null : readDocumentText(row.bytes);
  const outside = words.outside.filter((draft) => draft !== text);
  const areInDocument =
    words.areInDocument || outside.length < words.outside.length;
  const kept = new Set([
    ...saved.flatMap((save) => (save.text === text ? [] : (save.text ?? []))),
    ...outside,
  ]);
  if (kept.size > 0)
    await writeRecovery(ctx, accountId, workspaceId, {
      fileId,
      path: file?.path ?? drafts[0]?.path ?? unknownPath,
      text: [...kept].join(textBreak),
      reason: 'save_refused',
      code: 'in_trash',
    });
  await ctx.tables.drafts.bulkDelete(
    drafts.map(({ workingCopyId }) => [
      serverOrigin,
      accountId,
      workspaceId,
      workingCopyId,
    ]),
  );
  const hadSave = saves.some(({ input }) => input.revisions.some(isText));
  for (const save of saves)
    if (!renames.includes(save)) await discardSave(ctx, save, 'keep');
  if (areInDocument || hadSave) await markWords(ctx, key, hadSave);
  return renames[0]?.input.revisions.at(-1)?.id ?? null;
}

/**
 * Puts one note in Trash here when the server has it there, and keeps its
 * unsent words in its document. The caller runs inside a transaction over
 * `deletedFileTables` and has written the newest head of the server.
 *
 * The server decides first on some saves, unless it `refused` one of them.
 * `servedPath` is the name that the server has for the note.
 */
export async function keepWordsInTrash(
  ctx: LocalStoreContext,
  key: DocumentKey,
  {
    refused = false,
    servedPath: newestPath,
  }: { readonly refused?: boolean; readonly servedPath?: string } = {},
): Promise<boolean> {
  const stored = await readFile(ctx, key);
  if (stored === null || stored.acceptedPath !== null) return false;
  const servedPath = newestPath ?? stored.trashPath;
  const waiting = await savesOf(ctx, key);
  const before =
    servedPath === undefined
      ? stored
      : {
          ...stored,
          trashPath: servedPath,
          // An older deletion of the feed can have changed the name before.
          path:
            (namesNote(waiting, stored)
              ? waiting.saves[0]?.input.revisions.at(-1)?.path
              : undefined) ?? servedPath,
        };
  if (before !== stored) await ctx.tables.acceptedFiles.put(before);
  if (!refused && isDecidedByServer(waiting)) return false;
  const renamed = await takeWork(ctx, key, before, waiting.saves);
  const file = (await readFile(ctx, key)) ?? before;
  await ctx.tables.acceptedFiles.put({
    ...file,
    deleted: true,
    localHeadRevisionId: renamed ?? file.acceptedHeadRevisionId,
  });
  return true;
}

/**
 * Keeps the words of each note that the answer to a save shows to be in Trash,
 * and answers what the open screens read again. No later page of the feed names
 * a deletion that this device read before the answer.
 */
export async function keepAnswered(
  ctx: LocalStoreContext,
  notes: readonly DocumentKey[],
): Promise<readonly LocalChange[]> {
  const { db, tables } = ctx;
  return guard('keeping the words of a note in Trash', () =>
    db.transaction('rw', deletedFileTables(tables), async () => {
      const changes: LocalChange[] = [];
      for (const key of notes)
        if (await keepWordsInTrash(ctx, key))
          changes.push(
            ...trashChanges(key.accountId, key.workspaceId, key.fileId),
          );
      return changes;
    }),
  );
}

/**
 * Moves the words of one deleted note that only its drafts have to Needs
 * attention, after the server took the deletion. Answers `false` when a save of
 * the note still waits, because the note can come back with its drafts.
 *
 * It has its own transaction. A full browser can refuse this copy, and it must
 * not refuse the answer of the server with it. The drafts stay then.
 */
export async function keepLostWords(
  ctx: LocalStoreContext,
  key: DocumentKey,
): Promise<boolean> {
  const { serverOrigin, db, tables, publish } = ctx;
  const { accountId, workspaceId, fileId } = key;
  let hasEntry = false;
  const isDone = await guard('keeping the words of a deleted note', () =>
    db.transaction('rw', deletedFileTables(tables), async () => {
      const saves = await queueRowsOf(ctx, accountId, workspaceId);
      if (
        saves.some(({ input }) =>
          input.revisions.some((revision) => revision.fileId === fileId),
        )
      )
        return false;
      const drafts = (
        await draftsOfFile(ctx, accountId, workspaceId, fileId)
      ).filter(canHoldLostWords);
      const row = await readDocumentRow(tables, key);
      const copies = await keptCopies(tables, key);
      const texts: string[] = [];
      for (const draft of drafts)
        if (
          (await isLostText(ctx, draft, row)) &&
          ![...texts, ...copies.map(({ text }) => text)].some((text) =>
            text.includes(draft.text),
          )
        )
          texts.push(draft.text);
      if (texts.length > 0) {
        const file = await readFile(ctx, key);
        await writeRecovery(ctx, accountId, workspaceId, {
          fileId,
          path: file?.path ?? drafts[0]?.path ?? unknownPath,
          text: texts.join(textBreak),
          ...(file?.deleted === false
            ? { reason: 'stale_draft' }
            : { reason: 'save_refused', code: 'in_trash' }),
        });
        hasEntry = true;
      }
      await tables.drafts.bulkDelete(
        drafts.map(({ workingCopyId }) => [
          serverOrigin,
          accountId,
          workspaceId,
          workingCopyId,
        ]),
      );
      return true;
    }),
  );
  if (hasEntry)
    for (const kind of ['draft', 'conflict'] as const)
      publish({ accountId, workspaceId, fileId, kind });
  return isDone;
}

/**
 * Keeps the words of one note that the server refuses as a note in Trash for a
 * deletion that this device cannot know, because a snapshot leaves a note in
 * Trash out. The note leaves the list, and the server does its next restore.
 */
async function forgetTrashed(
  ctx: LocalStoreContext,
  key: DocumentKey,
): Promise<void> {
  const { accountId, workspaceId, fileId } = key;
  const { saves } = await savesOf(ctx, key);
  await takeWork(ctx, key, await readFile(ctx, key), saves);
  const rows = await queueRowsOf(ctx, accountId, workspaceId);
  // A new name and a save of several notes must still go to the server. A save
  // that waits for the person does not go, and its words have a copy.
  if (
    !rows.some(
      ({ state, input }) =>
        input.revisions.some((revision) => revision.fileId === fileId) &&
        (state !== 'conflict' ||
          input.revisions.some((revision) => revision.fileId !== fileId)),
    )
  )
    await forgetUnlisted(ctx, accountId, workspaceId, fileId);
}

/**
 * Follows the notes of a full download, after their rows are written. Answers
 * the notes that came back from Trash. `before` holds the rows of this device
 * as they were.
 */
export async function followSnapshot(
  ctx: LocalStoreContext,
  partition: Omit<DocumentKey, 'fileId'>,
  items: Iterable<{
    readonly fileId: string;
    readonly deleted: boolean;
    readonly path: string;
  }>,
  before: ReadonlyMap<string, FileRow>,
): Promise<string[]> {
  const restored: string[] = [];
  for (const { fileId, deleted, path } of items) {
    const file = before.get(fileId);
    if (file === undefined) continue;
    if (!deleted) {
      if (!file.deleted) continue;
      restored.push(fileId);
      await showRestored(
        ctx,
        partition.accountId,
        partition.workspaceId,
        fileId,
      );
      continue;
    }
    const key = { ...partition, fileId };
    const now = await readFile(ctx, key);
    // Only a note with work of this device keeps its own state.
    if (
      now !== null &&
      (!now.deleted || now.localHeadRevisionId !== now.acceptedHeadRevisionId)
    )
      await keepWordsInTrash(ctx, key, { servedPath: path });
  }
  return restored;
}

/**
 * Whether the server refused the restore of the newest deletion that this
 * device knows. Each later restore here would name the same deletion.
 */
async function isDeletedAgain(
  ctx: LocalStoreContext,
  key: DocumentKey,
): Promise<boolean> {
  const head = (await readFile(ctx, key))?.acceptedHeadRevisionId ?? null;
  const { saves } = await savesOf(ctx, key);
  return (
    head !== null &&
    saves.some(({ input }) =>
      input.revisions.some(({ restoredFrom }) => restoredFrom === head),
    )
  );
}

/** `LocalStore.keepInTrash`, which states the rules. */
export async function keepInTrash(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileIds: readonly string[],
  unknownDeletion: boolean,
): Promise<boolean> {
  const { serverOrigin, db, tables, publish } = ctx;
  const kept = await guard('keeping the words of a note in Trash', () =>
    db.transaction('rw', deletedFileTables(tables), async () => {
      const taken: string[] = [];
      for (const fileId of fileIds) {
        const key = { serverOrigin, accountId, workspaceId, fileId };
        if (await isDeletedAgain(ctx, key)) await forgetTrashed(ctx, key);
        else if (!(await keepWordsInTrash(ctx, key, { refused: true }))) {
          if (!unknownDeletion) continue;
          await forgetTrashed(ctx, key);
        }
        taken.push(fileId);
      }
      return taken;
    }),
  );
  for (const change of kept.flatMap((fileId) =>
    trashChanges(accountId, workspaceId, fileId),
  ))
    publish(change);
  return kept.length === fileIds.length;
}

/** What the open screens read again after a note went to Trash with words. */
export const trashChanges = (
  accountId: string,
  workspaceId: string,
  fileId: string,
): readonly LocalChange[] =>
  (['file', 'draft', 'queue', 'conflict'] as const).map((kind) => ({
    accountId,
    workspaceId,
    fileId,
    kind,
  }));
