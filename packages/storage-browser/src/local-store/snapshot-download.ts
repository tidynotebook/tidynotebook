/**
 * The download of a snapshot: stage the plan, store the bodies, activate.
 *
 * Nothing of a download is accepted state before the activation, which is one
 * transaction over the whole workspace.
 */
import type { LocalStore } from '@tidynotebook/sync';
import { LocalStorageError } from '@tidynotebook/sync';
import {
  guard,
  partitionRange,
  type FileRow,
  type SnapshotItemRow,
} from '../database.ts';
import { validateLegacySave } from '../legacy-records.ts';
import {
  validateAcceptedFile,
  validateContent,
  validateQueueRow,
  validateSnapshot,
  validateSnapshotItem,
} from '../migrations.ts';
import { writeSnapshotDocuments } from './documents.ts';
import { createRemoteHeads, workspaceChangeFile } from './remote-heads.ts';
import {
  bodyOfDigest,
  forgetFileRows,
  type HeadState,
  type LocalStoreContext,
} from './shared.ts';
import { storeSnapshotRevisions } from './snapshot-content.ts';
import { stillHeldFiles, storedCursor } from './snapshot-held.ts';
import { clearSpentStaging, stageSnapshot } from './snapshot-stage.ts';
import { replaceTaskMirror } from './task-mirror.ts';
import { confirmTaskAnswers } from './tasks.ts';

/** Content bodies to check in one read during activation. */
const snapshotContentCheckBatchSize = 32;

export function createSnapshotDownload(
  ctx: LocalStoreContext,
): Pick<
  LocalStore,
  | 'stageSnapshot'
  | 'storeSnapshotRevision'
  | 'storeSnapshotRevisions'
  | 'activateSnapshot'
> {
  const { serverOrigin, db, tables, nowIso, publish } = ctx;
  const {
    acceptedHeadState,
    dropSettledDrafts,
    hasDivergentDraft,
    keptCurrentAt,
  } = createRemoteHeads(ctx);

  return {
    stageSnapshot: (...args) => stageSnapshot(ctx, ...args),
    storeSnapshotRevision: (accountId, workspaceId, revision) =>
      storeSnapshotRevisions(ctx, accountId, workspaceId, [revision]),
    storeSnapshotRevisions: (accountId, workspaceId, revisions) =>
      storeSnapshotRevisions(ctx, accountId, workspaceId, revisions),

    async activateSnapshot(token, taskAnswers = []) {
      const activated = await guard('activating a snapshot', () =>
        db.transaction(
          'rw',
          [
            tables.stagedSnapshots,
            tables.stagedTasks,
            tables.tasks,
            tables.completions,
            tables.taskQueue,
            tables.snapshotItems,
            tables.contents,
            tables.acceptedFiles,
            tables.cursors,
            tables.drafts,
            tables.queue,
            tables.checkpoints,
            tables.recovery,
            tables.documents,
            tables.documentUpdates,
            tables.legacySaves,
            tables.reviews,
            tables.receipts,
          ],
          async () => {
            const plans = (await tables.stagedSnapshots.toArray()).map(
              (row: unknown) => validateSnapshot(row),
            );
            const plan = plans.find((row) => row.token === token) ?? null;
            if (plan === null)
              throw new LocalStorageError(
                'corrupt',
                'no staged snapshot carries this token',
              );
            if (plan.state === 'active') return null;
            const { accountId, workspaceId } = plan;
            const cursor = await storedCursor(
              ctx,
              accountId,
              workspaceId,
              plan.syncVersion ?? 1,
            );
            // Another engine brought later work since this plan was staged.
            // An unmoved cursor can be later than the plan when the server
            // came back from a backup, and the device then follows the server.
            if (
              cursor !== null &&
              cursor !== plan.baseCursor &&
              BigInt(cursor) > BigInt(plan.cursor)
            )
              throw new LocalStorageError(
                'aborted',
                'the device holds a later state than this snapshot',
              );
            const stored: unknown[] = await tables.snapshotItems
              .where('[serverOrigin+accountId+workspaceId+token]')
              .equals([serverOrigin, accountId, workspaceId, token])
              .toArray();
            const byRevision = new Map(
              stored.map((row: unknown) => {
                const item = validateSnapshotItem(row);
                return [item.revisionId, item] as const;
              }),
            );
            const range = partitionRange(serverOrigin, accountId, workspaceId);
            // Reuse the pre-snapshot file list when checking for purges. The
            // draft index lets files without drafts skip the head reads.
            const knownFiles = new Map(
              (
                await tables.acceptedFiles
                  .where('[serverOrigin+accountId+workspaceId+fileId]')
                  .between(range.lower, range.upper, true, true)
                  .toArray()
              ).map((row) => {
                const file = validateAcceptedFile(row);
                return [file.fileId, file] as const;
              }),
            );
            const heldFiles = await stillHeldFiles(
              ctx,
              plan,
              cursor,
              knownFiles.values(),
            );
            const requiredDigests = new Set<string>();
            for (const revisionId of plan.revisionIds) {
              const item = byRevision.get(revisionId);
              if (item === undefined && heldFiles.has(revisionId)) continue;
              if (item === undefined)
                throw new LocalStorageError(
                  'aborted',
                  'the staged snapshot is incomplete',
                );
              if (!item.deleted && item.kind === 'note')
                requiredDigests.add(item.digest);
            }
            const digests = [...requiredDigests];
            for (
              let offset = 0;
              offset < digests.length;
              offset += snapshotContentCheckBatchSize
            ) {
              const batch = digests.slice(
                offset,
                offset + snapshotContentCheckBatchSize,
              );
              const bodies = await tables.contents.bulkGet(
                batch.map((digest) => [
                  serverOrigin,
                  accountId,
                  workspaceId,
                  digest,
                ]),
              );
              if (
                bodies.some(
                  (body) =>
                    body === undefined || validateContent(body).text === null,
                )
              )
                throw new LocalStorageError(
                  'aborted',
                  'the staged snapshot is incomplete',
                );
            }
            const byFile = new Map<string, SnapshotItemRow>();
            for (const item of byRevision.values())
              byFile.set(item.fileId, item);
            await writeSnapshotDocuments(
              tables,
              { serverOrigin, accountId, workspaceId },
              byFile.values(),
            );
            const draftKeys = await tables.drafts
              .where('[serverOrigin+accountId+workspaceId+fileId]')
              .between(range.lower, range.upper, true, true)
              .uniqueKeys();
            const filesWithDrafts = new Set<string>();
            for (const key of draftKeys) {
              if (Array.isArray(key) && typeof key[3] === 'string')
                filesWithDrafts.add(key[3]);
            }
            const acceptedRows: FileRow[] = [];
            const hasLocalHead = (file: FileRow): boolean =>
              file.localHeadRevisionId !== null &&
              file.localHeadRevisionId !== file.acceptedHeadRevisionId;
            for (const item of byFile.values()) {
              const file = knownFiles.get(item.fileId) ?? null;
              const hasDrafts = filesWithDrafts.has(item.fileId);
              const heads: HeadState[] = [];
              if (hasDrafts) {
                const knownHead = await acceptedHeadState(
                  accountId,
                  workspaceId,
                  file,
                );
                if (knownHead !== null) heads.push(knownHead);
                heads.push({
                  path: item.path,
                  deleted: item.deleted,
                  text: await bodyOfDigest(
                    ctx,
                    accountId,
                    workspaceId,
                    item.digest,
                  ),
                });
              }
              const dirty =
                file !== null &&
                (hasLocalHead(file) ||
                  (hasDrafts &&
                    (await hasDivergentDraft(
                      accountId,
                      workspaceId,
                      item.fileId,
                      heads,
                    ))));
              if (!dirty) {
                acceptedRows.push({
                  serverOrigin,
                  accountId,
                  workspaceId,
                  fileId: item.fileId,
                  kind: item.kind,
                  path: item.path,
                  deleted: item.deleted,
                  acceptedHeadRevisionId: item.revisionId,
                  acceptedHeadDigest: item.digest,
                  acceptedPath: item.deleted ? null : item.path,
                  localHeadRevisionId: item.revisionId,
                  // The file changed when the server accepted this revision,
                  // not when this device received it.
                  updatedAt: item.serverTime ?? nowIso(),
                  acceptedAt: item.serverTime,
                });
                if (hasDrafts)
                  await dropSettledDrafts(
                    accountId,
                    workspaceId,
                    item.fileId,
                    heads,
                  );
              } else if (file !== null) {
                // The accepted head follows the snapshot, but the path, the
                // deletion state, and the local head keep whatever local
                // work set. A remote head never replaces a dirty copy.
                acceptedRows.push({
                  ...file,
                  acceptedHeadRevisionId: item.revisionId,
                  acceptedHeadDigest: item.digest,
                  // The server holds this path while the local work waits,
                  // so a free name avoids it (record 0184).
                  acceptedPath: item.deleted ? null : item.path,
                  updatedAt: nowIso(),
                });
              }
            }
            // A held file can get work of this device after the staging, and
            // that work settles as it does for a file that was read. A wait
            // without a database request for each file would end a large
            // transaction, so a file without drafts makes no wait.
            for (const fileId of heldFiles.values()) {
              const file = knownFiles.get(fileId);
              if (file === undefined) continue;
              let dirty = hasLocalHead(file);
              if (!dirty && filesWithDrafts.has(fileId)) {
                const head = await acceptedHeadState(
                  accountId,
                  workspaceId,
                  file,
                );
                const heads = head === null ? [] : [head];
                dirty = await hasDivergentDraft(
                  accountId,
                  workspaceId,
                  fileId,
                  heads,
                );
                if (!dirty)
                  await dropSettledDrafts(
                    accountId,
                    workspaceId,
                    fileId,
                    heads,
                  );
              }
              if (dirty) acceptedRows.push({ ...file, updatedAt: nowIso() });
            }
            if (acceptedRows.length > 0)
              await tables.acceptedFiles.bulkPut(acceptedRows);
            // A full snapshot is the whole server state at its cursor. Any
            // file this device still holds that the snapshot leaves out was
            // removed on the server, so it is forgotten. A file with queued
            // local work is kept: it is either an unsent new note that the
            // server has not seen yet, or a change on its way up.
            const queuedFiles = new Set<string>();
            for (const row of await tables.queue
              .where('[serverOrigin+accountId+workspaceId+sequence]')
              .between(range.lower, range.upper, true, true)
              .toArray())
              for (const revision of validateQueueRow(row).input.revisions)
                queuedFiles.add(revision.fileId);
            // A moved save of release 0.4 is queued work too. Placement
            // decides its fate once this snapshot has run (record 0088).
            for (const row of await tables.legacySaves
              .where('[serverOrigin+accountId+workspaceId+sequence]')
              .between(range.lower, range.upper, true, true)
              .toArray())
              for (const revision of validateLegacySave(row).revisions)
                queuedFiles.add(revision.fileId);
            const keptFiles = new Set(heldFiles.values());
            const forgotten: string[] = [];
            const previousCursor = await tables.cursors.get([
              serverOrigin,
              accountId,
              workspaceId,
            ]);
            const upgrade =
              plan.syncVersion === 2 &&
              previousCursor !== undefined &&
              (previousCursor.syncVersion ?? 1) === 1;
            const retained = new Set(filesWithDrafts);
            if (upgrade) {
              for (const copy of await tables.recovery
                .where('[serverOrigin+accountId+workspaceId+createdAt]')
                .between(range.lower, range.upper, true, true)
                .toArray())
                retained.add(copy.fileId);
            }
            for (const file of knownFiles.values()) {
              if (
                byFile.has(file.fileId) ||
                keptFiles.has(file.fileId) ||
                queuedFiles.has(file.fileId)
              )
                continue;
              if (upgrade && retained.has(file.fileId)) {
                await tables.acceptedFiles.delete([
                  serverOrigin,
                  accountId,
                  workspaceId,
                  file.fileId,
                ]);
              } else
                await forgetFileRows(ctx, accountId, workspaceId, file.fileId);
              forgotten.push(file.fileId);
            }
            let taskAnswersRemoved = 0;
            if (plan.syncVersion === 2) {
              const partition = { serverOrigin, accountId, workspaceId };
              await replaceTaskMirror(
                tables,
                partition,
                token,
                plan.taskCount ?? 0,
              );
              taskAnswersRemoved = await confirmTaskAnswers(
                tables,
                partition,
                taskAnswers,
              );
            }
            await tables.cursors.put({
              syncVersion: plan.syncVersion ?? 1,
              serverOrigin,
              accountId,
              workspaceId,
              cursor: plan.cursor,
              updatedAt: nowIso(),
              ...(await keptCurrentAt(accountId, workspaceId)),
            });
            await tables.stagedSnapshots.put({ ...plan, state: 'active' });
            await clearSpentStaging(tables, plan, plans, Date.parse(nowIso()));
            return {
              accountId,
              workspaceId,
              fileIds: [...byFile.keys(), ...forgotten],
              tasks: plan.syncVersion === 2,
              taskAnswersRemoved,
            };
          },
        ),
      );
      if (activated === null) return;
      if (activated.tasks)
        publish({
          accountId: activated.accountId,
          workspaceId: activated.workspaceId,
          fileId: null,
          kind: 'task',
        });
      if (activated.taskAnswersRemoved > 0)
        publish({
          accountId: activated.accountId,
          workspaceId: activated.workspaceId,
          fileId: null,
          kind: 'queue',
        });
      // One transaction wrote every file of the workspace, so it announces
      // one change of the workspace and not one for each file. A listener
      // reads again once, where a thousand changes made it read a thousand
      // times (record 0176).
      publish({
        accountId: activated.accountId,
        workspaceId: activated.workspaceId,
        fileId: workspaceChangeFile(activated.fileIds),
        kind: 'file',
      });
      publish({
        accountId: activated.accountId,
        workspaceId: activated.workspaceId,
        fileId: null,
        kind: 'cursor',
      });
    },
  };
}
