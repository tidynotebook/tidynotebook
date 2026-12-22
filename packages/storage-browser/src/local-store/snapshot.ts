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
import { confirmTaskAnswers, confirmTaskFeed } from './tasks.ts';
import { applyServerWork, writeDocumentRow } from './documents.ts';
import type { LocalStore, RemoteChange, ServerNote } from '@tidynotebook/sync';
import { guard } from '../database.ts';
import { validateAcceptedFile } from '../migrations.ts';
import { createRemoteHeads, workspaceChangeFile } from './remote-heads.ts';
import {
  bodyOfDigest,
  byteLength,
  forgetFileRows,
  storedCursor,
  type HeadState,
  type LocalStoreContext,
} from './shared.ts';

export type SnapshotSlice = Pick<
  LocalStore,
  | 'stageSnapshot'
  | 'storeSnapshotRevision'
  | 'storeSnapshotRevisions'
  | 'activateSnapshot'
  | 'readCursor'
  | 'applyRemoteChanges'
  | 'readCurrentAt'
  | 'forgetPurgedFiles'
  | 'cacheServerNote'
>;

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

  /**
   * Forgets every local trace of one permanently deleted file.
   *
   * The listing of the server can only say which files exist, so a cache entry
   * that the server dropped stays until something removes it. A purge marker in
   * the ordered change feed, and a full snapshot that leaves the file out, are
   * the two signals. The forget covers the accepted row, the drafts, the
   * checkpoints, the queued mutations, and the recovery copies, so no read,
   * re-send, or later snapshot can revive the note.
   *
   * The call runs inside the transaction of its caller, which must cover the
   * accepted files, the drafts, the checkpoints, the queue, and the recovery
   * tables.
   */
  const forgetFile = (
    accountId: string,
    workspaceId: string,
    fileId: string,
  ): Promise<void> => forgetFileRows(ctx, accountId, workspaceId, fileId);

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
          ],
          async (): Promise<boolean> => {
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
            // only the server can give (records 0084, 0088).
            if (known !== undefined) {
              const held: unknown = await tables.documents.get([
                serverOrigin,
                accountId,
                workspaceId,
                note.fileId,
              ]);
              const served = note.document ?? null;
              if (held !== undefined || served === null) return false;
              const applied = await applyServerWork(
                tables,
                { serverOrigin, accountId, workspaceId, fileId: note.fileId },
                note.epoch ?? 1,
                { kind: 'document', document: served },
              );
              await writeDocumentRow(tables, applied.row);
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
            const document = note.document ?? null;
            if (document !== null) {
              const applied = await applyServerWork(
                tables,
                {
                  serverOrigin,
                  accountId,
                  workspaceId,
                  fileId: note.fileId,
                },
                note.epoch ?? 1,
                { kind: 'document', document },
              );
              await writeDocumentRow(tables, applied.row);
            }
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
        db.transaction('r', tables.cursors, () =>
          storedCursor(ctx, accountId, workspaceId, syncVersion),
        ),
      );
    },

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
    ): Promise<boolean> {
      const partition = { serverOrigin, accountId, workspaceId };
      const taskRecords: TaskFeedRecord[] = [];
      const hasTasks = changes.some((change) => change.taskRecord);
      const hasFiles = changes.some(
        (change) => change.file !== null || change.purgedFileId !== null,
      );
      const taskAnswersRemoved = await guard('applying remote changes', () =>
        db.transaction(
          'rw',
          // A write locks its stores for every reader, and most reads of the
          // feed are empty, so each read locks only what it writes.
          [
            tables.cursors,
            ...(hasTasks ? [tables.tasks, tables.completions] : []),
            ...(hasTasks || taskAnswers.length > 0 ? [tables.taskQueue] : []),
            ...(hasFiles
              ? [
                  tables.contents,
                  tables.acceptedFiles,
                  tables.drafts,
                  tables.queue,
                  tables.checkpoints,
                  tables.recovery,
                  tables.documents,
                  tables.documentUpdates,
                  tables.reviews,
                ]
              : []),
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
            for (const change of changes) {
              if (change.taskRecord) {
                await applyTaskRecord(tables, partition, change.taskRecord);
                taskRecords.push(change.taskRecord);
                continue;
              }
              const file = change.file;
              if (file === null) {
                // A permanent deletion leaves nothing to restore, so the
                // cached metadata and the cached working copy of that file go
                // with it. Without this the note would stay in the file tree
                // for as long as the cache lives, because the listing of the
                // server can only say which files exist, not which vanished.
                if (change.purgedFileId !== null)
                  await forgetFile(accountId, workspaceId, change.purgedFileId);
                continue;
              }
              // The accepted work of a note applies to the document that this
              // device holds, and the text that a reader sees comes from the
              // result (record 0085). A device that cannot apply the work
              // keeps what it has; the next snapshot repairs it.
              let acceptedText = file.text;
              if (file.document !== null) {
                const applied = await applyServerWork(
                  tables,
                  { serverOrigin, accountId, workspaceId, fileId: file.fileId },
                  file.document.epoch,
                  file.document.kind === 'document'
                    ? { kind: 'document', document: file.document.bytes }
                    : { kind: 'update', update: file.document.bytes },
                );
                await writeDocumentRow(tables, applied.row);
                acceptedText = applied.text;
              }
              if (acceptedText !== null) {
                await tables.contents.put({
                  serverOrigin,
                  accountId,
                  workspaceId,
                  digest: file.digest,
                  text: acceptedText,
                  bytes: null,
                  size: byteLength(acceptedText),
                });
              }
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
                  acceptedText ??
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
              if (current === null || !dirty) {
                await tables.acceptedFiles.put({
                  serverOrigin,
                  accountId,
                  workspaceId,
                  fileId: file.fileId,
                  kind: file.fileKind,
                  path: file.path,
                  deleted: file.deleted,
                  acceptedHeadRevisionId: file.revisionId,
                  acceptedHeadDigest: file.digest,
                  acceptedPath: file.deleted ? null : file.path,
                  localHeadRevisionId: file.revisionId,
                  updatedAt: nowIso(),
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
              } else {
                await tables.acceptedFiles.put({
                  ...current,
                  acceptedHeadRevisionId: file.revisionId,
                  acceptedHeadDigest: file.digest,
                  // The server holds this path while the local work waits,
                  // so a free name avoids it (record 0184).
                  acceptedPath: file.deleted ? null : file.path,
                  updatedAt: nowIso(),
                });
              }
            }
            const matched = await confirmTaskFeed(
              tables,
              partition,
              taskRecords,
            );
            const confirmed = await confirmTaskAnswers(
              tables,
              partition,
              taskAnswers,
            );
            // Only an empty read proves that nothing waits after the cursor.
            await tables.cursors.put({
              syncVersion,
              serverOrigin,
              accountId,
              workspaceId,
              cursor: nextCursor,
              updatedAt: nowIso(),
              ...(changes.length === 0
                ? { currentAt: readStartedAt ?? nowIso() }
                : await keptCurrentAt(accountId, workspaceId)),
            });
            return matched + confirmed;
          },
        ),
      );
      if (taskAnswersRemoved === null) return false;
      // A purge is announced for its file, because a screen of that file
      // closes on it. The files that took work are one change, of the file
      // when the page names one and of the workspace when it names more
      // (record 0176). A record of neither kind only moved the cursor.
      for (const change of changes)
        if (change.purgedFileId !== null)
          publish({
            accountId,
            workspaceId,
            fileId: change.purgedFileId,
            kind: 'purge',
          });
      if (taskRecords.length > 0)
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
      if (
        changes.some(
          (change) => change.file === null && change.purgedFileId === null,
        )
      )
        publish({ accountId, workspaceId, fileId: null, kind: 'cursor' });
      return true;
    },

    async forgetPurgedFiles(
      accountId: string,
      workspaceId: string,
      fileIds: readonly string[],
    ): Promise<void> {
      if (fileIds.length === 0) return;
      await guard('forgetting purged files', () =>
        db.transaction(
          'rw',
          [
            tables.acceptedFiles,
            tables.drafts,
            tables.checkpoints,
            tables.queue,
            tables.recovery,
            tables.reviews,
          ],
          async () => {
            for (const fileId of fileIds)
              await forgetFile(accountId, workspaceId, fileId);
          },
        ),
      );
      for (const fileId of fileIds)
        publish({ accountId, workspaceId, fileId, kind: 'purge' });
    },
  };
}
