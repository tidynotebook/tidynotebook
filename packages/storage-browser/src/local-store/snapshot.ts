/**
 * The snapshot area of the local store.
 *
 * It owns the offline snapshot lifecycle (stage, store, activate) and the
 * reads over the cached mirror of server state: the accepted files, the local
 * files with the draft overlay, the save state of one file, the search bodies,
 * and content presence. `applyRemoteChanges` folds the change feed into the
 * mirror without overwriting unsubmitted local work.
 */
import { syncProtocolVersion, type TaskFeedRecord } from '@tidynotebook/core';
import { applyTaskRecord } from './task-mirror.ts';
import { confirmPage } from './task-answers.ts';
import {
  createDeletedFiles,
  dropUnsentNote,
  forgetPurgedFiles,
  endChoicesOfLiveNotes,
} from './deleted-words.ts';
import {
  applyServerWork,
  feedWork,
  readDocumentRow,
  writeDocumentRow,
  type DocumentKey,
} from './documents.ts';
import type { LocalStore, RemoteChange, ServerNote } from '@tidynotebook/sync';
import { guard, type DocumentRow } from '../database.ts';
import { validateAcceptedFile, validateCursor } from '../migrations.ts';
import {
  createRemoteHeads,
  storeServedText,
  workspaceChangeFile,
} from './remote-heads.ts';
import { movedRow } from './restored-name.ts';
import type { RestoredServerChecks } from './restored-server.ts';
import { savesToCheck } from './saves-to-check.ts';
import {
  bodyOfDigest,
  byteLength,
  storedCursor,
  type HeadState,
  type LocalStoreContext,
} from './shared.ts';
import { createTrashFeed, loadTrashWords } from './trash-feed.ts';

export type SnapshotSlice = RestoredServerChecks &
  Pick<
    LocalStore,
    | 'savesToCheck'
    | 'stageSnapshot'
    | 'storeSnapshotRevision'
    | 'storeSnapshotRevisions'
    | 'activateSnapshot'
    | 'readCursor'
    | 'readCursorMark'
    | 'applyRemoteChanges'
    | 'readCurrentAt'
    | 'forgetPurgedFiles'
    | 'keepInTrash'
    | 'dropUnsentNote'
    | 'cacheServerNote'
  >;

function readCursorMark(
  { serverOrigin, db, tables }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<string | null> {
  return guard('reading the mark of the sync cursor', () =>
    db.transaction('r', tables.cursors, async () => {
      const stored: unknown = await tables.cursors.get([
        serverOrigin,
        accountId,
        workspaceId,
      ]);
      return stored === undefined
        ? null
        : (validateCursor(stored).mark ?? null);
    }),
  );
}

/**
 * Applies the accepted work of one note, and answers its text when it is known,
 * with the document that this device holds now.
 *
 * The work applies to the document that this device holds, and the text that a
 * reader sees comes from the result. A device that cannot apply the work keeps
 * what it has; the next snapshot repairs it.
 */
async function acceptWork(
  ctx: LocalStoreContext,
  partition: Omit<DocumentKey, 'fileId'>,
  file: NonNullable<RemoteChange['file']>,
): Promise<{
  readonly text: string | null;
  readonly document: DocumentRow | null;
}> {
  let { text } = file;
  let document: DocumentRow | null = null;
  if (file.document !== null) {
    const applied = await applyServerWork(
      ctx.tables,
      { ...partition, fileId: file.fileId },
      file.document.epoch,
      feedWork(file.document, file.deleted),
    );
    document = await writeDocumentRow(ctx.tables, applied.row);
    text = applied.text;
  }
  if (text !== null)
    text = await storeServedText(
      ctx,
      partition.accountId,
      partition.workspaceId,
      file.digest,
      text,
    );
  return { text, document };
}

/**
 * Writes the document of a note that a screen read from the server. This device
 * can keep unsent words of a note that it does not list, because the note was in
 * Trash. The work of the server joins these words and does not replace them.
 */
async function writeServedDocument(
  { tables }: LocalStoreContext,
  key: DocumentKey,
  note: ServerNote,
): Promise<void> {
  const document = note.document ?? null;
  if (document === null) return;
  const epoch = note.epoch ?? 1;
  const held = await readDocumentRow(tables, key);
  const keepsWords = held?.epoch === epoch && held.unversioned !== false;
  const { row } = await applyServerWork(
    tables,
    key,
    epoch,
    keepsWords
      ? { kind: 'update', update: document }
      : { kind: 'document', document },
  );
  await writeDocumentRow(tables, row);
}

/** The tables of the to-dos that a page of the feed writes. */
const taskTables = (
  { tasks, completions, preferences }: LocalStoreContext['tables'],
  hasTasks: boolean,
  looksForLoss: boolean,
) => [
  ...(hasTasks || looksForLoss ? [tasks, completions] : []),
  ...(looksForLoss ? [preferences] : []),
];

/** The code that looks for lost tasks, when it is needed and it loads. */
const answerKeeper = async (isNeeded: boolean) =>
  isNeeded
    ? guard(
        'loading the code for lost tasks',
        async () => (await import('./lost-tasks.ts')).keepLostAnswers,
      ).catch(() => undefined)
    : undefined;

/** The checks of the history. After a restore, their code loads on demand. */
function historyChecks(
  ctx: LocalStoreContext,
  load: () => Promise<RestoredServerChecks>,
): RestoredServerChecks & Pick<LocalStore, 'savesToCheck'> {
  return {
    savesToCheck: (...args) => savesToCheck(ctx, ...args),
    async versionsToCheck(...args) {
      return (await load()).versionsToCheck(...args);
    },
    async followServedHead(...args) {
      return (await load()).followServedHead(...args);
    },
  };
}

export function createSnapshotSlice(ctx: LocalStoreContext): SnapshotSlice {
  const { serverOrigin, db, tables, nowIso, publish } = ctx;
  const {
    acceptedHeadState,
    dropSettledDrafts,
    hasDivergentDraft,
    keptCurrentAt,
  } = createRemoteHeads(ctx);
  // Most passes read the feed alone, so a snapshot loads its code on demand.
  const download = () =>
    guard('loading the snapshot code', async () =>
      (await import('./snapshot-download.ts')).createSnapshotDownload(ctx),
    );

  return {
    async stageSnapshot(...args) {
      return (await download()).stageSnapshot(...args);
    },
    async storeSnapshotRevision(...args) {
      return (await download()).storeSnapshotRevision(...args);
    },
    async storeSnapshotRevisions(...args) {
      return (await download()).storeSnapshotRevisions(...args);
    },
    async activateSnapshot(...args) {
      return (await download()).activateSnapshot(...args);
    },
    ...historyChecks(ctx, download),

    async cacheServerNote(
      accountId: string,
      workspaceId: string,
      note: ServerNote,
    ): Promise<void> {
      const written = await guard('keeping a note of the server', () =>
        db.transaction(
          'rw',
          [
            tables.acceptedFiles,
            tables.contents,
            tables.documents,
            tables.documentUpdates,
            tables.preferences,
          ],
          async (): Promise<boolean> => {
            const place = { serverOrigin, accountId, workspaceId };
            const key = { ...place, fileId: note.fileId };
            const served = [{ fileId: note.fileId, deleted: false }];
            await endChoicesOfLiveNotes(tables, place, served);
            const known: unknown = await tables.acceptedFiles.get([
              serverOrigin,
              accountId,
              workspaceId,
              note.fileId,
            ]);
            // A file this device already holds keeps what it holds. This read
            // of the server is only for a note that reached the screen before
            // the ordered feed reached the store. The one exception is the
            // document of a note that this device holds without one, which
            // only the server can give.
            if (known !== undefined) {
              const held: unknown = await tables.documents.get([
                serverOrigin,
                accountId,
                workspaceId,
                note.fileId,
              ]);
              if (held !== undefined || (note.document ?? null) === null)
                return false;
              await writeServedDocument(ctx, key, note);
              return true;
            }
            await tables.contents.put({
              serverOrigin,
              accountId,
              workspaceId,
              digest: note.digest,
              text: note.text,
              bytes: null,
              size: byteLength(note.text),
            });
            await tables.acceptedFiles.put({
              serverOrigin,
              accountId,
              workspaceId,
              fileId: note.fileId,
              kind: note.kind,
              path: note.path,
              deleted: false,
              acceptedHeadRevisionId: note.revisionId,
              acceptedHeadDigest: note.digest,
              acceptedPath: note.path,
              localHeadRevisionId: note.revisionId,
              updatedAt: nowIso(),
            });
            // The document of the workspace comes with the read, so the
            // editor that opens next merges instead of starting again.
            await writeServedDocument(ctx, key, note);
            return true;
          },
        ),
      );
      if (!written) return;
      publish({ accountId, workspaceId, fileId: note.fileId, kind: 'file' });
    },

    readCursor(
      accountId: string,
      workspaceId: string,
      syncVersion?: number,
    ): Promise<string | null> {
      return guard('reading the sync cursor', () =>
        db.transaction('r', tables.cursors, async () =>
          storedCursor(ctx, accountId, workspaceId, syncVersion),
        ),
      );
    },

    readCursorMark: (...args) => readCursorMark(ctx, ...args),

    readCurrentAt(
      accountId: string,
      workspaceId: string,
    ): Promise<string | null> {
      return guard('reading the sync time', () =>
        db.transaction('r', tables.cursors, async () => {
          const kept = await keptCurrentAt(accountId, workspaceId);
          return kept.currentAt ?? null;
        }),
      );
    },

    async applyRemoteChanges(
      accountId: string,
      workspaceId: string,
      changes: readonly RemoteChange[],
      nextCursor: string,
      fromCursor: string | null,
      syncVersion: number = syncProtocolVersion,
      taskAnswers = [],
      readStartedAt?: string,
      mark?: string,
      keepsLostTasks = false,
    ): Promise<boolean> {
      const partition = { serverOrigin, accountId, workspaceId };
      const deleted = createDeletedFiles(ctx, accountId, workspaceId);
      const taskRecords: TaskFeedRecord[] = [];
      const hasTasks = changes.some((change) => change.taskRecord);
      const trash = await createTrashFeed(ctx, accountId, workspaceId, changes);
      const keepLost = await answerKeeper(keepsLostTasks);
      const taskAnswersRemoved = await guard('applying remote changes', () =>
        db.transaction(
          'rw',
          // A write locks its stores for every reader, and most reads of the
          // feed are empty, so each read locks only what it writes.
          [
            tables.cursors,
            ...taskTables(tables, hasTasks, keepLost !== undefined),
            ...(hasTasks || taskAnswers.length > 0 ? [tables.taskQueue] : []),
            ...deleted.tablesFor(changes),
          ],
          async () => {
            // Without a start cursor, a cursor of any version is a later state.
            const stored = await storedCursor(
              ctx,
              accountId,
              workspaceId,
              fromCursor === null ? undefined : syncVersion,
            );
            if (stored !== fromCursor) return null;
            const served = changes.flatMap((change) => change.file ?? []);
            if (served.length > 0)
              await endChoicesOfLiveNotes(tables, partition, served);
            for (const change of changes) {
              if (change.taskRecord) {
                await applyTaskRecord(tables, partition, change.taskRecord);
                taskRecords.push(change.taskRecord);
                continue;
              }
              const file = change.file;
              if (file === null) {
                // No listing of the server names a file that is gone.
                await deleted.forget(change.purgedFileId);
                continue;
              }
              const accepted = await acceptWork(ctx, partition, file);
              const known: unknown = await tables.acceptedFiles.get([
                serverOrigin,
                accountId,
                workspaceId,
                file.fileId,
              ]);
              const current =
                known === undefined ? null : validateAcceptedFile(known);
              // Unsubmitted work is a local head ahead of the accepted head,
              // and it is also a draft that neither the accepted head nor
              // the arriving one contains. Without the draft half this write
              // moves the local head while the draft keeps shadowing it.
              const heads: HeadState[] = [];
              const knownHead = await acceptedHeadState(
                accountId,
                workspaceId,
                current,
              );
              if (knownHead !== null) heads.push(knownHead);
              heads.push({
                path: file.path,
                deleted: file.deleted,
                text:
                  accepted.text ??
                  (await bodyOfDigest(
                    ctx,
                    accountId,
                    workspaceId,
                    file.digest,
                  )),
              });
              const dirty =
                current !== null &&
                ((current.localHeadRevisionId !== null &&
                  current.localHeadRevisionId !==
                    current.acceptedHeadRevisionId) ||
                  (await hasDivergentDraft(
                    accountId,
                    workspaceId,
                    file.fileId,
                    heads,
                  )));
              const head = {
                acceptedHeadRevisionId: file.revisionId,
                acceptedHeadDigest: file.digest,
                // A free name avoids this path while the local work waits.
                acceptedPath: file.deleted ? null : file.path,
                updatedAt: nowIso(),
              };
              if (current === null || !dirty) {
                await tables.acceptedFiles.put({
                  ...partition,
                  fileId: file.fileId,
                  kind: file.fileKind,
                  path: file.path,
                  deleted: file.deleted,
                  localHeadRevisionId: file.revisionId,
                  ...head,
                });
                // Every working copy of this file that holds no unsent work
                // goes with the head it described. A tombstone draft of a note
                // the server restored, and a draft of the version that another
                // device just replaced, both land here.
                await dropSettledDrafts(
                  accountId,
                  workspaceId,
                  file.fileId,
                  heads,
                );
              } else await tables.acceptedFiles.put(movedRow(current, head));
              await trash.follow(file, current, dirty, accepted.document);
            }
            await deleted.finish();
            const removed = await confirmPage(tables, partition, {
              records: taskRecords,
              // Without the code that looks for a loss, the answers wait.
              answers: keepsLostTasks && !keepLost ? [] : taskAnswers,
              keepLost,
            });
            // Only an empty read proves that nothing waits after the cursor.
            await tables.cursors.put({
              syncVersion,
              serverOrigin,
              accountId,
              workspaceId,
              cursor: nextCursor,
              ...(mark !== undefined && { mark }),
              updatedAt: nowIso(),
              ...(changes.length === 0
                ? { currentAt: readStartedAt ?? nowIso() }
                : await keptCurrentAt(accountId, workspaceId)),
            });
            return removed;
          },
        ),
      );
      if (taskAnswersRemoved === null) return false;
      // A deletion is announced for its file. The files that took work are one
      // change, of the file when the page names one and of the workspace when
      // it names more. A record of neither kind only moved the cursor.
      deleted.announce();
      if (taskRecords.length > 0 || keepsLostTasks)
        publish({ accountId, workspaceId, fileId: null, kind: 'task' });
      if (taskAnswersRemoved > 0)
        publish({ accountId, workspaceId, fileId: null, kind: 'queue' });
      const written = changes.flatMap((change) =>
        change.file === null ? [] : [change.file.fileId],
      );
      if (written.length > 0)
        publish({
          accountId,
          workspaceId,
          fileId: workspaceChangeFile(written),
          kind: 'file',
        });
      await trash.announce();
      if (
        changes.some(
          (change) => change.file === null && change.purgedFileId === null,
        )
      )
        publish({ accountId, workspaceId, fileId: null, kind: 'cursor' });
      return true;
    },

    keepInTrash: async (...args) =>
      (await loadTrashWords()).keepInTrash(ctx, ...args),

    forgetPurgedFiles: (...args) => forgetPurgedFiles(ctx, ...args),
    dropUnsentNote: (...args) => dropUnsentNote(ctx, ...args),
  };
}
