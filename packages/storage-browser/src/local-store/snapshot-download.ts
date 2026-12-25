/**
 * The download of a snapshot: stage the plan, store the bodies, activate.
 *
 * Nothing of a download is accepted state before the activation, which is one
 * transaction over the whole workspace.
 */
import type { LocalChange, LocalStore } from '@tidynotebook/sync';
import { LocalStorageError } from '@tidynotebook/sync';
import {
  guard,
  partitionRange,
  type FileRow,
  type SnapshotItemRow,
  type SnapshotRow,
} from '../database.ts';
import { validateLegacySave } from '../legacy-records.ts';
import {
  validateAcceptedFile,
  validateContent,
  validateQueueRow,
  validateSnapshot,
  validateSnapshotItem,
} from '../migrations.ts';
import { endChoicesOfLiveNotes, forgetUnlisted } from './deleted-words.ts';
import { writeSnapshotDocuments } from './documents.ts';
import { createRemoteHeads, workspaceChangeFile } from './remote-heads.ts';
import { movedRow } from './restored-name.ts';
import {
  dropLostReceipts,
  restoredServerChecks,
  keepLostWork,
  lostFilesOf,
  type RestoredServerChecks,
} from './restored-server.ts';
import {
  bodyOfDigest,
  storedCursor,
  type HeadState,
  type LocalStoreContext,
} from './shared.ts';
import { storeSnapshotRevisions } from './snapshot-content.ts';
import { refuseOlderPlan, stillHeldFiles } from './snapshot-held.ts';
import { clearSpentStaging, stageSnapshot } from './snapshot-stage.ts';
import { lostTaskKeeper } from './lost-tasks.ts';
import { replaceTaskMirror } from './task-mirror.ts';
import { confirmTaskAnswers } from './task-answers.ts';
import { followSnapshot } from './trash-words.ts';

/** Content bodies to check in one read during activation. */
const snapshotContentCheckBatchSize = 32;

const hasLocalHead = (file: FileRow): boolean =>
  file.localHeadRevisionId !== null &&
  file.localHeadRevisionId !== file.acceptedHeadRevisionId;

/** The files with a draft, from the index alone. */
async function draftedFiles(
  tables: LocalStoreContext['tables'],
  { lower, upper }: ReturnType<typeof partitionRange>,
): Promise<ReadonlySet<string>> {
  const keys = await tables.drafts
    .where('[serverOrigin+accountId+workspaceId+fileId]')
    .between(lower, upper, true, true)
    .uniqueKeys();
  const fileIds = new Set<string>();
  for (const key of keys)
    if (Array.isArray(key) && typeof key[3] === 'string') fileIds.add(key[3]);
  return fileIds;
}

/** Refuses an activation while the device lacks one of the bodies. */
async function requireBodies(
  { serverOrigin, tables }: LocalStoreContext,
  { accountId, workspaceId }: SnapshotRow,
  digests: readonly string[],
): Promise<void> {
  for (
    let offset = 0;
    offset < digests.length;
    offset += snapshotContentCheckBatchSize
  ) {
    const batch = digests.slice(offset, offset + snapshotContentCheckBatchSize);
    const bodies = await tables.contents.bulkGet(
      batch.map((digest) => [serverOrigin, accountId, workspaceId, digest]),
    );
    if (
      bodies.some(
        (body) => body === undefined || validateContent(body).text === null,
      )
    )
      throw new LocalStorageError(
        'aborted',
        'the staged snapshot is incomplete',
      );
  }
}

/** The files with a save that waits for the server. */
async function queuedFilesOf(
  { serverOrigin, tables }: LocalStoreContext,
  { accountId, workspaceId }: SnapshotRow,
): Promise<ReadonlySet<string>> {
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const queuedFiles = new Set<string>();
  for (const row of await tables.queue
    .where('[serverOrigin+accountId+workspaceId+sequence]')
    .between(range.lower, range.upper, true, true)
    .toArray())
    for (const revision of validateQueueRow(row).input.revisions)
      queuedFiles.add(revision.fileId);
  // A moved save of release 0.4 is queued work too. Placement
  // decides its fate once this snapshot has run.
  for (const row of await tables.legacySaves
    .where('[serverOrigin+accountId+workspaceId+sequence]')
    .between(range.lower, range.upper, true, true)
    .toArray())
    for (const revision of validateLegacySave(row).revisions)
      queuedFiles.add(revision.fileId);
  return queuedFiles;
}

/** The change that opens the notes again, because the server went back. */
function restoredChange({
  accountId,
  workspaceId,
}: Pick<LocalChange, 'accountId' | 'workspaceId'>): LocalChange {
  return {
    accountId,
    workspaceId,
    fileId: null,
    kind: 'reset',
    isRestored: true,
  };
}

export function createSnapshotDownload(
  ctx: LocalStoreContext,
): Pick<
  LocalStore,
  | 'stageSnapshot'
  | 'storeSnapshotRevision'
  | 'storeSnapshotRevisions'
  | 'activateSnapshot'
> &
  RestoredServerChecks {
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

    ...restoredServerChecks(ctx),

    async activateSnapshot(token, taskAnswers = [], facts = {}) {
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
            tables.preferences,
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
            refuseOlderPlan(cursor, plan.baseCursor, plan.cursor);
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
            await requireBodies(ctx, plan, [...requiredDigests]);
            const byFile = new Map<string, SnapshotItemRow>();
            for (const item of byRevision.values())
              byFile.set(item.fileId, item);
            const partition = { serverOrigin, accountId, workspaceId };
            await endChoicesOfLiveNotes(tables, partition, byFile.values());
            const lostFiles = lostFilesOf(knownFiles.values(), facts);
            const back = await keepLostWork(
              ctx,
              knownFiles,
              byFile,
              lostFiles,
              await writeSnapshotDocuments(
                tables,
                partition,
                byFile.values(),
                lostFiles,
              ),
            );
            if (facts.isRestored) await dropLostReceipts(ctx, plan);
            const filesWithDrafts = await draftedFiles(tables, range);
            const acceptedRows: FileRow[] = [];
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
                acceptedRows.push(
                  movedRow(file, {
                    acceptedHeadRevisionId: item.revisionId,
                    acceptedHeadDigest: item.digest,
                    // The server holds this path while the local work waits,
                    // so a free name avoids it.
                    acceptedPath: item.deleted ? null : item.path,
                    updatedAt: nowIso(),
                  }),
                );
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
            const restored = await followSnapshot(
              ctx,
              partition,
              byFile.values(),
              knownFiles,
            );
            // A full snapshot is the whole server state at its cursor. Any
            // file this device still holds that the snapshot leaves out was
            // removed on the server, so it is forgotten. A file with queued
            // local work is kept: it is either an unsent new note that the
            // server has not seen yet, or a change on its way up.
            const queuedFiles = await queuedFilesOf(ctx, plan);
            const keptFiles = new Set([...heldFiles.values(), ...back.kept]);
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
            for (const [fileId, file] of knownFiles) {
              if (byFile.has(fileId) || keptFiles.has(fileId)) continue;
              if (queuedFiles.has(fileId)) {
                await tables.acceptedFiles.put({ ...file, isLeftOut: true });
                continue;
              }
              if (upgrade && retained.has(fileId)) {
                await tables.acceptedFiles.delete([
                  serverOrigin,
                  accountId,
                  workspaceId,
                  fileId,
                ]);
              } else await forgetUnlisted(ctx, accountId, workspaceId, fileId);
              forgotten.push(fileId);
            }
            let taskAnswersRemoved = 0;
            if (plan.syncVersion === 2) {
              await replaceTaskMirror(
                tables,
                partition,
                plan,
                lostTaskKeeper(tables, partition, facts, taskAnswers),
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
              ...(facts.mark !== undefined && { mark: facts.mark }),
              updatedAt: nowIso(),
              ...(await keptCurrentAt(accountId, workspaceId)),
            });
            await tables.stagedSnapshots.put({ ...plan, state: 'active' });
            await clearSpentStaging(tables, plan, plans, Date.parse(nowIso()));
            return {
              accountId,
              workspaceId,
              fileIds: [...byFile.keys(), ...forgotten],
              restored,
              tasks: plan.syncVersion === 2,
              taskAnswersRemoved,
              sentBack: back.count,
            };
          },
        ),
      );
      if (activated === null) return 0;
      const { accountId, workspaceId } = activated;
      if (activated.tasks)
        publish({ accountId, workspaceId, fileId: null, kind: 'task' });
      if (activated.taskAnswersRemoved > 0)
        publish({ accountId, workspaceId, fileId: null, kind: 'queue' });
      // One transaction wrote every file of the workspace, so it announces
      // one change of the workspace and not one for each file. A listener
      // reads again once, where a thousand changes made it read a thousand
      // times.
      publish({
        accountId,
        workspaceId,
        fileId: workspaceChangeFile(activated.fileIds),
        kind: 'file',
      });
      for (const fileId of activated.restored)
        publish({
          accountId,
          workspaceId,
          fileId,
          kind: 'file',
          restored: true,
        });
      publish({ accountId, workspaceId, fileId: null, kind: 'cursor' });
      if (facts.isRestored) publish(restoredChange(activated));
      return activated.sentBack;
    },
  };
}
