/**
 * The words of a note that is deleted for good.
 *
 * A permanent deletion leaves no note to save into. Words that only this device
 * holds then go to the recovery area, one text for each note, so that they do
 * not leave without a message. A person who deletes the note for good on this
 * device gives those words up too.
 */
import {
  documentStateVector,
  observeDocument,
  observedCovers,
  readDocumentText,
  stateVectorCovers,
} from '@tidynotebook/note-document';
import {
  observedOf,
  type LocalStore,
  type RecoveryRecord,
  type RemoteChange,
} from '@tidynotebook/sync';
import {
  guard,
  partitionRange,
  type DocumentRow,
  type DraftRow,
  type FileRow,
} from '../database.ts';
import {
  validateAcceptedFile,
  validateCheckpoint,
  validatePreference,
  validateRecovery,
  validateSnapshotItem,
} from '../migrations.ts';
import {
  coverageAfter,
  holdsUnversionedWork,
  pendingDocumentUpdates,
  readDocumentRow,
  writeDocumentRow,
  type DocumentKey,
} from './documents.ts';
import { queueRowsOf } from './parked.ts';
import {
  bodyOfDigest,
  draftHoldsWork,
  draftsOfFile,
  forgetFileRows,
  writeRecovery,
  type LocalStoreContext,
} from './shared.ts';

type Tables = LocalStoreContext['tables'];

const inNote = '[serverOrigin+accountId+workspaceId+fileId]';

/** Separates the texts of one record. */
const textBreak = '\n\n---\n\n';

/** The name of a kept text when this device knows no name of its note. */
const unknownPath = 'Deleted note.md';

/** The tables that `forgetDeletedFile` reads and writes. */
export const deletedFileTables = (tables: Tables) => [
  tables.acceptedFiles,
  tables.checkpoints,
  tables.contents,
  tables.documents,
  tables.documentUpdates,
  tables.drafts,
  tables.preferences,
  tables.queue,
  tables.recovery,
  tables.reviews,
  tables.snapshotItems,
];

type PreferenceKey = [string, string, string, string];

const deletedHereKey = (key: DocumentKey): PreferenceKey => [
  key.serverOrigin,
  key.accountId,
  key.workspaceId,
  `deleted-for-good:${key.fileId}`,
];

const fileOf = (tables: Tables, key: DocumentKey): Promise<FileRow | null> =>
  tables.acceptedFiles
    .get([key.serverOrigin, key.accountId, key.workspaceId, key.fileId])
    .then((stored: unknown) =>
      stored === undefined ? null : validateAcceptedFile(stored),
    );

/**
 * Whether the person deleted this note for good on this device.
 *
 * A restore ends that choice, and it gives the note a new head. A live note
 * with the head of the choice was not restored: this device has not heard yet
 * that the note is in Trash.
 */
async function wasDeletedHere(
  tables: Tables,
  key: DocumentKey,
  file: FileRow | null,
): Promise<boolean> {
  const stored: unknown = await tables.preferences.get(deletedHereKey(key));
  if (stored === undefined) return false;
  if (file === null || file.deleted || file.acceptedPath === null) return true;
  return validatePreference(stored).value === file.acceptedHeadRevisionId;
}

/** The texts of the queued saves of one note, and whether `row` holds each. */
async function queuedTexts(
  ctx: LocalStoreContext,
  { accountId, workspaceId, fileId }: DocumentKey,
  row: DocumentRow | null,
): Promise<{ readonly mutationId: string; readonly text: string | null }[]> {
  const held =
    row === null
      ? null
      : { epoch: row.epoch, state: observeDocument(row.bytes) };
  const texts = [];
  for (const { mutationId, input } of await queueRowsOf(
    ctx,
    accountId,
    workspaceId,
  ))
    for (const revision of input.revisions) {
      if (
        revision.fileId !== fileId ||
        revision.content.kind !== 'markdown' ||
        revision.content.document.work.kind === 'none'
      )
        continue;
      const saved = observedOf(revision);
      if (held !== null && saved !== null && observedCovers(held, saved)) {
        texts.push({ mutationId, text: null });
        continue;
      }
      const stored: unknown = await ctx.tables.checkpoints.get([
        ctx.serverOrigin,
        accountId,
        workspaceId,
        revision.id,
      ]);
      texts.push({
        mutationId,
        text:
          stored === undefined
            ? null
            : await bodyOfDigest(
                ctx,
                accountId,
                workspaceId,
                validateCheckpoint(stored).digest,
              ),
      });
    }
  return texts;
}

/** The texts of the recovery area that belong to one note. */
async function keptCopies(
  tables: Tables,
  { serverOrigin, accountId, workspaceId, fileId }: DocumentKey,
): Promise<RecoveryRecord[]> {
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const stored: unknown[] = await tables.recovery
    .where('[serverOrigin+accountId+workspaceId+createdAt]')
    .between(range.lower, range.upper, true, true)
    .toArray();
  return stored
    .map((value) => validateRecovery(value))
    .filter((copy) => copy.fileId === fileId);
}

/** The text of the document, when a mark or a save says that it holds words. */
async function documentText(
  { tables }: LocalStoreContext,
  key: DocumentKey,
  row: DocumentRow | null,
  isSaved: boolean,
): Promise<string | null> {
  if (row === null) return null;
  const isMarked = holdsUnversionedWork(
    row,
    await pendingDocumentUpdates(tables, key),
  );
  const isAccepted = stateVectorCovers(
    coverageAfter(row, []),
    documentStateVector(row.bytes),
  );
  return (isSaved || isMarked) && !isAccepted
    ? readDocumentText(row.bytes)
    : null;
}

/** The texts of `drafts` that hold work outside the document `row`. */
async function draftTextsOutside(
  ctx: LocalStoreContext,
  drafts: readonly DraftRow[],
  row: DocumentRow | null,
  file: FileRow | null,
): Promise<string[]> {
  const vector = row === null ? null : documentStateVector(row.bytes);
  const texts: string[] = [];
  for (const draft of drafts) {
    const isInDocument =
      vector !== null &&
      draft.documentVector != null &&
      stateVectorCovers(vector, draft.documentVector);
    if (
      !draft.deleted &&
      !isInDocument &&
      (await draftHoldsWork(ctx, draft, file))
    )
      texts.push(draft.text);
  }
  return texts;
}

type UnsentWords = {
  /** The texts with words of this device that the server does not hold. */
  readonly texts: readonly string[];
  /** Those of the drafts that no document holds. */
  readonly draftTexts: readonly string[];
  readonly path: string;
};

/**
 * The words of one note that only this device holds.
 *
 * A document can hold more than the accepted state with no work of this
 * device, because a live session brings the keys of another device before the
 * feed does. It counts only with a mark or a save of this device.
 */
async function unsentWords(
  ctx: LocalStoreContext,
  key: DocumentKey,
): Promise<UnsentWords> {
  const { tables } = ctx;
  const { accountId, workspaceId, fileId } = key;
  const file = await fileOf(tables, key);
  const row = await readDocumentRow(tables, key);
  const saves = await queuedTexts(ctx, key, row);
  const drafts = await draftsOfFile(ctx, accountId, workspaceId, fileId);
  const draftTexts = await draftTextsOutside(ctx, drafts, row, file);
  const copies = await keptCopies(tables, key);
  const queued = new Set(saves.map(({ mutationId }) => mutationId));
  const found = [
    await documentText(ctx, key, row, saves.length > 0),
    ...saves.map((save) => save.text),
    ...draftTexts,
    ...copies.map(({ mutationId, text }) =>
      mutationId !== null && queued.has(mutationId) ? null : text,
    ),
  ];

  const digest = file?.acceptedHeadDigest ?? null;
  const accepted =
    digest === null
      ? null
      : await bodyOfDigest(ctx, accountId, workspaceId, digest);
  const texts: string[] = [];
  for (const text of found) {
    if (
      text === null ||
      text === accepted ||
      text.trim() === '' ||
      texts.some((other) => other.includes(text))
    )
      continue;
    texts.push(text);
  }
  return {
    texts,
    draftTexts: draftTexts.filter((text) => texts.includes(text)),
    path: file?.path ?? drafts[0]?.path ?? copies[0]?.path ?? unknownPath,
  };
}

/** Removes the stored texts of `digests` that no row of the workspace names. */
async function removeUnusedTexts(
  tables: Tables,
  { serverOrigin, accountId, workspaceId }: DocumentKey,
  digests: Iterable<string>,
): Promise<void> {
  const place = [serverOrigin, accountId, workspaceId] as const;
  const { lower, upper } = partitionRange(...place);
  const used = new Set<string | null>();
  const files: unknown[] = await tables.acceptedFiles
    .where(inNote)
    .between(lower, upper, true, true)
    .toArray();
  for (const row of files)
    used.add(validateAcceptedFile(row).acceptedHeadDigest);
  const versions: unknown[] = await tables.checkpoints
    .where(inNote)
    .between(lower, upper, true, true)
    .toArray();
  for (const row of versions) used.add(validateCheckpoint(row).digest);
  const staged: unknown[] = await tables.snapshotItems
    .where('[serverOrigin+accountId+workspaceId+token]')
    .between(lower, upper, true, true)
    .toArray();
  for (const row of staged) used.add(validateSnapshotItem(row).digest);
  for (const digest of digests)
    if (!used.has(digest)) await tables.contents.delete([...place, digest]);
}

/** Removes one note with its document and each text that only it used. */
async function removeFile(
  ctx: LocalStoreContext,
  key: DocumentKey,
): Promise<void> {
  const { tables } = ctx;
  const place = [
    key.serverOrigin,
    key.accountId,
    key.workspaceId,
    key.fileId,
  ] as const;
  const digests = new Set<string>();
  const accepted = (await fileOf(tables, key))?.acceptedHeadDigest;
  if (accepted != null) digests.add(accepted);
  const versions: unknown[] = await tables.checkpoints
    .where(inNote)
    .equals([...place])
    .toArray();
  for (const row of versions) digests.add(validateCheckpoint(row).digest);
  await forgetFileRows(ctx, key.accountId, key.workspaceId, key.fileId);
  await tables.documents.delete([...place]);
  await tables.documentUpdates
    .where(inNote)
    .equals([...place])
    .delete();
  await removeUnusedTexts(tables, key, digests);
}

/**
 * Forgets one note that is deleted for good, and keeps the words of it that
 * only this device holds. Answers whether it kept words.
 *
 * The caller runs inside a transaction that covers `deletedFileTables`.
 */
async function forgetDeletedFile(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileId: string,
): Promise<boolean> {
  const { serverOrigin, tables } = ctx;
  const key = { serverOrigin, accountId, workspaceId, fileId };
  const file = await fileOf(tables, key);
  const isDeletedHere = await wasDeletedHere(tables, key, file);
  await tables.preferences.delete(deletedHereKey(key));
  if (isDeletedHere) {
    await removeFile(ctx, key);
    return false;
  }
  const { texts, path } = await unsentWords(ctx, key);
  if (texts.length === 0) {
    await forgetFileRows(ctx, accountId, workspaceId, fileId);
    return false;
  }
  const earlier = (await keptCopies(tables, key)).find(
    ({ reason }) => reason === 'purged',
  );
  await removeFile(ctx, key);
  await writeRecovery(ctx, accountId, workspaceId, {
    fileId,
    path,
    text: texts.join(textBreak),
    reason: 'purged',
    ...(earlier === undefined
      ? {}
      : { recoveryId: earlier.recoveryId, createdAt: earlier.createdAt }),
  });
  return true;
}

/** The notes of one workspace that one read or answer names as deleted. */
export function createDeletedFiles(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
) {
  const deleted = new Map<string, boolean>();
  return {
    /** The tables that a transaction over `changes` needs for `forget`. */
    tablesFor: (changes: readonly RemoteChange[]) =>
      changes.some((change) => change.purgedFileId !== null)
        ? deletedFileTables(ctx.tables)
        : [],
    /**
     * Forgets one note, inside a transaction over `deletedFileTables`. A change
     * that names no deleted note forgets nothing.
     */
    forget: async (fileId: string | null): Promise<void> => {
      if (fileId === null) return;
      deleted.set(
        fileId,
        await forgetDeletedFile(ctx, accountId, workspaceId, fileId),
      );
    },
    /**
     * Tells the open screens after the transaction. A screen of the note closes
     * on it, and Needs attention lists the words.
     */
    announce: (): void => {
      for (const fileId of deleted.keys())
        ctx.publish({ accountId, workspaceId, fileId, kind: 'purge' });
      for (const [fileId, keptWords] of deleted)
        if (keptWords)
          ctx.publish({ accountId, workspaceId, fileId, kind: 'conflict' });
    },
  };
}

/**
 * Forgets one note that a full snapshot leaves out. It is in Trash or deleted
 * for good, and the snapshot does not tell which, so the words of this device
 * stay: in the document, which a restore needs, and in the recovery area.
 *
 * The caller runs inside the transaction of the snapshot.
 */
export async function forgetUnlisted(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileId: string,
): Promise<void> {
  const { serverOrigin, tables } = ctx;
  const key = { serverOrigin, accountId, workspaceId, fileId };
  const { texts, draftTexts, path } = await unsentWords(ctx, key);
  const copies = await keptCopies(tables, key);
  await forgetFileRows(ctx, accountId, workspaceId, fileId);
  await tables.recovery.bulkPut(copies);
  for (const text of draftTexts)
    await writeRecovery(ctx, accountId, workspaceId, {
      fileId,
      path,
      text,
      reason: 'save_refused',
      code: 'not_found',
    });
  if (texts.length > 0) return;
  // The accepted head goes, and without it nothing tells later that the marked
  // work of this device has no words that the server lacks.
  const row = await readDocumentRow(tables, key);
  if (row !== null) await writeDocumentRow(tables, row, true);
}

export type DeletedWords = Pick<LocalStore, 'setDeletedHere'>;

export function createDeletedWords({
  serverOrigin,
  db,
  tables,
}: LocalStoreContext): DeletedWords {
  return {
    setDeletedHere: (accountId, workspaceId, fileIds, isDeleted) =>
      guard('noting a permanent deletion of this device', () =>
        db.transaction(
          'rw',
          tables.preferences,
          tables.acceptedFiles,
          async () => {
            for (const fileId of fileIds) {
              const key = { serverOrigin, accountId, workspaceId, fileId };
              const [, , , name] = deletedHereKey(key);
              if (isDeleted)
                await tables.preferences.put({
                  serverOrigin,
                  accountId,
                  workspaceId,
                  name,
                  value:
                    (await fileOf(tables, key))?.acceptedHeadRevisionId ?? '',
                });
              else await tables.preferences.delete(deletedHereKey(key));
            }
          },
        ),
      ),
  };
}
