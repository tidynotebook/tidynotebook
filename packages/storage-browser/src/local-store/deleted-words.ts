/**
 * The words of a note that is deleted for good.
 *
 * A permanent deletion leaves no note to save into. Words that only this device
 * holds then go to the recovery area, one text for each note, so that they do
 * not leave without a message. A person who deletes the note for good on this
 * device gives those words up too.
 */
import { Dexie } from 'dexie';
import { contentDigest } from '@tidynotebook/core';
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
  validateRecovery,
  validateSnapshotItem,
} from '../migrations.ts';
import {
  canHoldUnversionedWork,
  coverageAfter,
  pendingDocumentUpdates,
  readDocumentRow,
  writeDocumentRow,
  type DocumentKey,
} from './documents.ts';
import { withDraftWork, withoutWork } from './draft-work.ts';
import { proveWaitingVersion } from './new-names.ts';
import { queueRowsOf } from './parked.ts';
import {
  bodyOfDigest,
  draftHoldsWork,
  draftsOfFile,
  forgetFileRows,
  hasWork,
  unknownPath,
  writeRecovery,
  type LocalStoreContext,
} from './shared.ts';

type Tables = LocalStoreContext['tables'];

const inNote = '[serverOrigin+accountId+workspaceId+fileId]';

/** Separates the texts of one record. */
export const textBreak = '\n\n---\n\n';

/** The tables that a change of a file reads and writes. */
const changedFileTables = (tables: Tables) => [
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
];

/** The tables that `forgetDeletedFile` reads and writes. */
export const deletedFileTables = (tables: Tables) => [
  ...changedFileTables(tables),
  tables.snapshotItems,
];

type PreferenceKey = [string, string, string, string];
type WorkspaceKey = Omit<DocumentKey, 'fileId'>;

/** The choice of the person to delete a note for good on this device. */
const choiceKey = (
  { serverOrigin, accountId, workspaceId }: WorkspaceKey,
  fileId: string,
): PreferenceKey => [
  serverOrigin,
  accountId,
  workspaceId,
  `deleted-for-good:${fileId}`,
];

/**
 * Ends the choice to delete each live note of `served`, which the server gave
 * this device. Words that the person types after a restore are not part of the
 * choice.
 */
export async function endChoicesOfLiveNotes(
  tables: Pick<Tables, 'preferences'>,
  key: WorkspaceKey,
  served: Iterable<{ readonly fileId: string; readonly deleted: boolean }>,
): Promise<void> {
  const [first, last] = ['', '\uffff'].map((id) => choiceKey(key, id));
  const chosen = await tables.preferences
    .where('[serverOrigin+accountId+workspaceId+name]')
    .between(first, last)
    .primaryKeys();
  if (chosen.length === 0) return;
  const live = new Set<string>();
  for (const { fileId, deleted } of served)
    if (!deleted) live.add(choiceKey(key, fileId)[3]);
  await tables.preferences.bulkDelete(
    chosen.filter(([, , , name]) => live.has(name)),
  );
}

const fileOf = (tables: Tables, key: DocumentKey): Promise<FileRow | null> =>
  tables.acceptedFiles
    .get([key.serverOrigin, key.accountId, key.workspaceId, key.fileId])
    .then((stored: unknown) =>
      stored === undefined ? null : validateAcceptedFile(stored),
    );

/** The texts of the queued saves of one note, and whether `row` holds each. */
export async function queuedTexts(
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
export async function keptCopies(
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

type DraftWords = {
  /** The texts that the document does not hold. */
  readonly outside: readonly string[];
  /** Whether the document holds words of a draft that the server can lack. */
  readonly areInDocument: boolean;
};

/** The text of each version of one note that this device holds. */
async function versionTexts(
  ctx: LocalStoreContext,
  { serverOrigin, accountId, workspaceId, fileId }: DocumentKey,
): Promise<ReadonlySet<string | null>> {
  const versions: unknown[] = await ctx.tables.checkpoints
    .where(inNote)
    .equals([serverOrigin, accountId, workspaceId, fileId])
    .toArray();
  const texts = new Set<string | null>();
  for (const row of versions)
    texts.add(
      await bodyOfDigest(
        ctx,
        accountId,
        workspaceId,
        validateCheckpoint(row).digest,
      ),
    );
  return texts;
}

/** Whether only a draft of a deletion has its words. */
export const isLostText = async (
  ctx: LocalStoreContext,
  draft: DraftRow,
  row: DocumentRow | null,
): Promise<boolean> =>
  draft.text.trim() !== '' &&
  (row === null || !readDocumentText(row.bytes).includes(draft.text)) &&
  ![...(await versionTexts(ctx, draft))].some((held) =>
    held?.includes(draft.text),
  );

/** Where the words of `drafts` are that the server can lack. */
export async function draftWords(
  ctx: LocalStoreContext,
  drafts: readonly DraftRow[],
  row: DocumentRow | null,
  file: FileRow | null,
): Promise<DraftWords> {
  const held = row === null ? null : documentStateVector(row.bytes);
  const accepted = row === null ? null : coverageAfter(row, []);
  const outside: string[] = [];
  let areInDocument = false;
  for (const draft of drafts) {
    await proveWaitingVersion(ctx, file, draft.lastCheckpointId);
    if (!(await draftHoldsWork(ctx, draft, file))) continue;
    const vector = draft.documentVector ?? null;
    if (
      held === null ||
      accepted === null ||
      vector === null ||
      !stateVectorCovers(held, vector)
    ) {
      if (!draft.deleted || (await isLostText(ctx, draft, row)))
        outside.push(draft.text);
    } else if (!stateVectorCovers(accepted, vector)) areInDocument = true;
  }
  return { outside, areInDocument };
}

/**
 * Whether `text` is the text of the accepted head. The stored text of that head
 * is no proof, because it can include words that only this device holds.
 */
const isAcceptedText = async (
  text: string,
  digest: string | null,
): Promise<boolean> =>
  digest !== null && (await Dexie.waitFor(contentDigest(text))) === digest;

type UnsentWords = {
  /** The texts with words of this device that the server does not hold. */
  readonly texts: readonly string[];
  /** Those of the drafts that no document holds. */
  readonly draftTexts: readonly string[];
  readonly areDraftsInDocument: boolean;
  /** The digest of the accepted head, when this device knows one. */
  readonly digest: string | null;
  readonly path: string;
};

/**
 * The words of one note that only this device holds.
 *
 * A document can hold more than the accepted state with no work of this
 * device, because a live session brings the keys of another device before the
 * feed does. It counts when it can hold work of this device: it has a mark, a
 * save or a draft of this device, or an earlier release wrote it with no mark.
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
  // A full browser refuses the write of a document, and it must still take the
  // deletion. The words that only the work of a draft has go out as text.
  const joined = row && withDraftWork(row, drafts);
  const refused = joined === row ? null : joined;
  const others = drafts.flatMap((draft) => {
    if (!hasWork(draft)) return draft;
    const next = withoutWork(draft, joined);
    return refused && next.documentVector ? [] : next;
  });
  const words = await draftWords(ctx, others, row, file);
  const outside = [
    ...(refused ? [readDocumentText(refused.bytes)] : []),
    ...words.outside,
  ];
  const countsDocument =
    row !== null &&
    (saves.length > 0 ||
      words.areInDocument ||
      canHoldUnversionedWork(row, await pendingDocumentUpdates(tables, key))) &&
    !stateVectorCovers(coverageAfter(row, []), documentStateVector(row.bytes));
  const copies = await keptCopies(tables, key);
  const queued = new Set(saves.map(({ mutationId }) => mutationId));
  const found = [
    countsDocument && !refused ? readDocumentText(row.bytes) : null,
    ...saves.map((save) => save.text),
    ...outside,
    ...copies.map(({ mutationId, text }) =>
      mutationId !== null && queued.has(mutationId) ? null : text,
    ),
  ];

  const digest = file?.acceptedHeadDigest ?? null;
  const texts: string[] = [];
  for (const text of found) {
    if (
      text === null ||
      text.trim() === '' ||
      texts.some((other) => other.includes(text)) ||
      (await isAcceptedText(text, digest))
    )
      continue;
    texts.push(text);
  }
  return {
    texts,
    draftTexts: outside.filter((text) => texts.includes(text)),
    areDraftsInDocument: words.areInDocument,
    digest,
    path: file?.path ?? drafts[0]?.path ?? copies[0]?.path ?? unknownPath,
  };
}

/**
 * Removes each stored text of the workspace that no row names, so the texts of
 * the older versions of a deleted note go too. It reads every file of the
 * workspace, so it runs once for all deleted notes.
 */
async function removeUnusedTexts(
  tables: Tables,
  { serverOrigin, accountId, workspaceId }: WorkspaceKey,
): Promise<void> {
  const { lower, upper } = partitionRange(serverOrigin, accountId, workspaceId);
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
  const stored = await tables.contents
    .where('[serverOrigin+accountId+workspaceId+digest]')
    .between(lower, upper, true, true)
    .primaryKeys();
  await tables.contents.bulkDelete(
    stored.filter(([, , , digest]) => !used.has(digest)),
  );
}

/** Removes one note with its document. */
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
  await forgetFileRows(ctx, key.accountId, key.workspaceId, key.fileId);
  await tables.documents.delete([...place]);
  await tables.documentUpdates
    .where(inNote)
    .equals([...place])
    .delete();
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
  const choice = choiceKey(key, fileId);
  if ((await tables.preferences.get(choice)) !== undefined) {
    await tables.preferences.delete(choice);
    await removeFile(ctx, key);
    return false;
  }
  const { texts, path } = await unsentWords(ctx, key);
  if (texts.length === 0) {
    await removeFile(ctx, key);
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

/** Whether each version of the note on this device holds only `text`. */
const eachVersionHolds = async (
  ctx: LocalStoreContext,
  key: DocumentKey,
  text: string,
): Promise<boolean> =>
  [...(await versionTexts(ctx, key))].every((held) => held === text);

/** Removes one note that the server never held and in which no person wrote. */
export async function dropUnsentNote(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  { fileId, path, madeText }: Parameters<LocalStore['dropUnsentNote']>[2],
): Promise<boolean> {
  const { serverOrigin, db, tables, publish } = ctx;
  const key = { serverOrigin, accountId, workspaceId, fileId };
  const isDropped = await guard('removing an empty note', () =>
    db.transaction(
      'rw',
      [...deletedFileTables(tables), tables.taskQueue],
      async () => {
        const file = await fileOf(tables, key);
        if (file?.path !== path || file.acceptedHeadRevisionId !== null)
          return false;
        const saves = await queueRowsOf(ctx, accountId, workspaceId);
        const isShared = saves.some(
          ({ input: { revisions } }) =>
            revisions.some((revision) => revision.fileId === fileId) &&
            revisions.some((revision) => revision.fileId !== fileId),
        );
        if (isShared) return false;
        const tasks = await tables.taskQueue
          .where('[serverOrigin+accountId+workspaceId]')
          .equals([serverOrigin, accountId, workspaceId])
          .toArray();
        if (
          tasks.some(({ command }) => JSON.stringify(command).includes(fileId))
        )
          return false;
        const { texts } = await unsentWords(ctx, key);
        if (
          texts.some((text) => text !== madeText) ||
          !(await eachVersionHolds(ctx, key, madeText ?? ''))
        )
          return false;
        await removeFile(ctx, key);
        await removeUnusedTexts(tables, key);
        return true;
      },
    ),
  );
  if (isDropped)
    for (const kind of ['purge', 'queue'] as const)
      publish({ accountId, workspaceId, fileId, kind });
  return isDropped;
}

/** The notes of one workspace that one read or answer names as deleted. */
export function createDeletedFiles(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
) {
  const deleted = new Map<string, boolean>();
  return {
    /** The tables that a transaction needs for the files of `changes`. */
    tablesFor: (changes: readonly RemoteChange[]) => {
      if (changes.some((change) => change.purgedFileId !== null))
        return deletedFileTables(ctx.tables);
      return changes.some((change) => change.file !== null)
        ? changedFileTables(ctx.tables)
        : [];
    },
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
    /** Removes the texts that no note uses, after the last forgotten note. */
    finish: (): Promise<void> => {
      const { serverOrigin, tables } = ctx;
      const key = { serverOrigin, accountId, workspaceId };
      return deleted.size === 0
        ? Promise.resolve()
        : removeUnusedTexts(tables, key);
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

/** Forgets the files that the server deleted for good. */
export async function forgetPurgedFiles(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileIds: readonly string[],
): Promise<void> {
  if (fileIds.length === 0) return;
  const deleted = createDeletedFiles(ctx, accountId, workspaceId);
  await guard('forgetting purged files', () =>
    ctx.db.transaction('rw', deletedFileTables(ctx.tables), async () => {
      for (const fileId of fileIds) await deleted.forget(fileId);
      await deleted.finish();
    }),
  );
  deleted.announce();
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
  const { draftTexts, areDraftsInDocument, digest, path } = await unsentWords(
    ctx,
    key,
  );
  const copies = await keptCopies(tables, key);
  await forgetFileRows(ctx, accountId, workspaceId, fileId);
  await tables.recovery.bulkPut(copies);
  if (draftTexts.length > 0)
    await writeRecovery(ctx, accountId, workspaceId, {
      fileId,
      path,
      text: draftTexts.join(textBreak),
      reason: 'save_refused',
      code: 'not_found',
    });
  // The accepted head goes, and without it nothing tells later that the marked
  // work of this device changes nothing. Work that only removes text stays
  // marked, so that it goes to the server after a restore. The drafts go too,
  // so a document with their words then says that it can hold such work.
  const row = await readDocumentRow(tables, key);
  if (row === null) return;
  const updates = await pendingDocumentUpdates(tables, key);
  const canHoldWork = canHoldUnversionedWork(row, updates);
  if (!canHoldWork && !areDraftsInDocument) return;
  if (await isAcceptedText(readDocumentText(row.bytes), digest))
    await writeDocumentRow(tables, row, true);
  else if (!canHoldWork)
    await writeDocumentRow(tables, { ...row, unversioned: undefined });
}

/** The notes that are live on this device, or that have a save that waits. */
async function notesInUse(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileIds: readonly string[],
): Promise<ReadonlySet<string>> {
  const inUse = new Set<string>();
  const files: unknown[] = await ctx.tables.acceptedFiles.bulkGet(
    fileIds.map((fileId) => [ctx.serverOrigin, accountId, workspaceId, fileId]),
  );
  for (const stored of files) {
    if (stored === undefined) continue;
    const file = validateAcceptedFile(stored);
    if (!file.deleted) inUse.add(file.fileId);
  }
  for (const { state, input } of await queueRowsOf(ctx, accountId, workspaceId))
    if (state !== 'conflict')
      for (const { fileId } of input.revisions) inUse.add(fileId);
  return inUse;
}

export type DeletedWords = Pick<LocalStore, 'setDeletedHere' | 'unlistedNotes'>;

export function createDeletedWords(ctx: LocalStoreContext): DeletedWords {
  const { serverOrigin, db, tables } = ctx;
  return {
    unlistedNotes: (accountId, workspaceId) =>
      guard('finding the notes that are not listed', () =>
        db.transaction(
          'r',
          [tables.documents, tables.drafts, tables.acceptedFiles],
          async () => {
            const { lower, upper } = partitionRange(
              serverOrigin,
              accountId,
              workspaceId,
            );
            // The keys alone, because the documents hold all text of the
            // workspace.
            const fileIds = async (
              table: Tables['documents' | 'drafts' | 'acceptedFiles'],
            ): Promise<string[]> => {
              const keys: unknown[] = await table
                .where(inNote)
                .between(lower, upper, true, true)
                .uniqueKeys();
              return keys.map((key) => String(Array.isArray(key) && key[3]));
            };
            const listed = new Set(await fileIds(tables.acceptedFiles));
            const held = new Set([
              ...(await fileIds(tables.documents)),
              ...(await fileIds(tables.drafts)),
            ]);
            return [...held].filter((fileId) => !listed.has(fileId));
          },
        ),
      ),

    setDeletedHere: async (accountId, workspaceId, fileIds, isDeleted) => {
      const place = { serverOrigin, accountId, workspaceId };
      const keysOf = (ids: readonly string[]) =>
        ids.map((fileId) => choiceKey(place, fileId));
      const notInUse = async (): Promise<readonly string[]> => {
        const inUse = await notesInUse(ctx, accountId, workspaceId, fileIds);
        return fileIds.filter((fileId) => !inUse.has(fileId));
      };
      const label = 'noting a permanent deletion of this device';
      try {
        return await guard(label, () =>
          db.transaction(
            'rw',
            [tables.preferences, tables.acceptedFiles, tables.queue],
            async (): Promise<readonly string[]> => {
              if (!isDeleted) {
                await tables.preferences.bulkDelete(keysOf(fileIds));
                return fileIds;
              }
              const taken = await notInUse();
              await tables.preferences.bulkPut(
                keysOf(taken).map(([, , , name]) => ({
                  ...place,
                  name,
                  value: '',
                })),
              );
              return taken;
            },
          ),
        );
      } catch (failure: unknown) {
        if (!isDeleted) throw failure;
        // A full device cannot note the choice. At worst, unsent words of the
        // note stay in Needs attention.
        return guard(label, () =>
          db.transaction('r', [tables.acceptedFiles, tables.queue], async () =>
            notInUse(),
          ),
        );
      }
    },
  };
}
