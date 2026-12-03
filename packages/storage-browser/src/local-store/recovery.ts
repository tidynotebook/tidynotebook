import { Dexie } from 'dexie';
import { contentDigest } from '@notesapp/core';
import { readDocumentText } from '@notesapp/note-document';
import { readDocumentRow } from './documents.ts';
/**
 * The recovery area of the local store, and the private-data reset.
 *
 * The recovery table backs the Needs attention list: a kept copy is durable
 * change data that other views must learn about. `clearPrivateData` erases
 * one workspace partition or a whole account on sign-out, but keeps the
 * account-wide sign-out marker so reconnect sees it first.
 * `clearIdleAccounts` erases the partitions of absent accounts that hold no
 * work when another account signs in (record 0113).
 */
import {
  LocalStorageError,
  accountWide,
  type LocalStore,
  type AccessRecoveryCopy,
  type RecoveryInput,
  type RecoveryRecord,
} from '@notesapp/sync';
import {
  guard,
  partitionRange,
  type FileRow,
  type Tables,
} from '../database.ts';
import {
  validateAcceptedFile,
  validateCheckpoint,
  validateContent,
  validateCursor,
  validateDocument,
  validateDocumentUpdate,
  validateDraft,
  validatePreference,
  validateQueueRow,
  validateReceipt,
  validateRecovery,
  validateReview,
  validateSnapshot,
  validateSnapshotItem,
} from '../migrations.ts';
import {
  validateLegacyBase,
  validateLegacyDraft,
  validateLegacySave,
} from '../legacy-records.ts';
import {
  draftHoldsWork,
  matchesAccount,
  matchesPartition,
  signOutMarkerName,
  type AccountRow,
  type LocalStoreContext,
} from './shared.ts';
import { forgetReviews } from './reviews.ts';

type RecoverySlice = Pick<
  LocalStore,
  | 'recover'
  | 'addRecovery'
  | 'removeRecovery'
  | 'clearPrivateData'
  | 'clearIdleAccounts'
  | 'workspaceAccessCopies'
  | 'clearWorkspaceAccess'
>;

/** Every table that holds private rows, which a reset writes in one go. */
const privateTables = (tables: Tables) => [
  tables.taskQueue,
  tables.taskReceipts,
  tables.taskLists,
  tables.taskMembers,
  tables.tasks,
  tables.completions,
  tables.stagedTasks,
  tables.drafts,
  tables.checkpoints,
  tables.contents,
  tables.acceptedFiles,
  tables.queue,
  tables.receipts,
  tables.stagedSnapshots,
  tables.snapshotItems,
  tables.cursors,
  tables.preferences,
  tables.recovery,
  tables.documents,
  tables.documentUpdates,
  tables.legacySaves,
  tables.legacyBases,
  tables.legacyDrafts,
  tables.reviews,
];

function matchesAcceptedText(
  file: FileRow | null,
  path: string,
  text: string,
): Promise<boolean> {
  if (file?.acceptedPath !== path || file.acceptedHeadDigest === null)
    return Promise.resolve(false);
  // The cached document can include live text or other work beyond this head.
  return Dexie.waitFor(contentDigest(text)).then(
    (digest) => digest === file.acceptedHeadDigest,
  );
}

export function createRecoverySlice(ctx: LocalStoreContext): RecoverySlice {
  const { serverOrigin, db, tables, nowIso, newId, publish } = ctx;

  /** Deletes every private row of one workspace partition. */
  const clearWorkspacePartition = async (
    accountId: string,
    workspaceId: string,
  ): Promise<void> => {
    for (const table of [
      tables.tasks,
      tables.completions,
      tables.stagedTasks,
      tables.taskQueue,
      tables.taskReceipts,
      tables.taskLists,
      tables.taskMembers,
    ])
      await table
        .where('[serverOrigin+accountId+workspaceId]')
        .equals([serverOrigin, accountId, workspaceId])
        .delete();
    for (const row of await tables.drafts.toArray()) {
      const parsed = validateDraft(row);
      if (matchesPartition(ctx, parsed, accountId, workspaceId))
        await tables.drafts.delete([
          parsed.serverOrigin,
          parsed.accountId,
          parsed.workspaceId,
          parsed.workingCopyId,
        ]);
    }
    for (const row of await tables.checkpoints.toArray()) {
      const parsed = validateCheckpoint(row);
      if (matchesPartition(ctx, parsed, accountId, workspaceId))
        await tables.checkpoints.delete([
          parsed.serverOrigin,
          parsed.accountId,
          parsed.workspaceId,
          parsed.revisionId,
        ]);
    }
    for (const row of await tables.contents.toArray()) {
      const parsed = validateContent(row);
      if (matchesPartition(ctx, parsed, accountId, workspaceId))
        await tables.contents.delete([
          parsed.serverOrigin,
          parsed.accountId,
          parsed.workspaceId,
          parsed.digest,
        ]);
    }
    for (const row of await tables.acceptedFiles.toArray()) {
      const parsed = validateAcceptedFile(row);
      if (matchesPartition(ctx, parsed, accountId, workspaceId))
        await tables.acceptedFiles.delete([
          parsed.serverOrigin,
          parsed.accountId,
          parsed.workspaceId,
          parsed.fileId,
        ]);
    }
    for (const row of await tables.queue.toArray()) {
      const parsed = validateQueueRow(row);
      if (matchesPartition(ctx, parsed, accountId, workspaceId))
        await tables.queue.delete([
          parsed.serverOrigin,
          parsed.accountId,
          parsed.workspaceId,
          parsed.mutationId,
        ]);
    }
    for (const row of await tables.receipts.toArray()) {
      const parsed = validateReceipt(row);
      if (matchesPartition(ctx, parsed, accountId, workspaceId))
        await tables.receipts.delete([
          parsed.serverOrigin,
          parsed.accountId,
          parsed.workspaceId,
          parsed.mutationId,
        ]);
    }
    for (const row of await tables.stagedSnapshots.toArray()) {
      const parsed = validateSnapshot(row);
      if (matchesPartition(ctx, parsed, accountId, workspaceId))
        await tables.stagedSnapshots.delete([
          parsed.serverOrigin,
          parsed.accountId,
          parsed.workspaceId,
          parsed.token,
        ]);
    }
    for (const row of await tables.snapshotItems.toArray()) {
      const parsed = validateSnapshotItem(row);
      if (matchesPartition(ctx, parsed, accountId, workspaceId))
        await tables.snapshotItems.delete([
          parsed.serverOrigin,
          parsed.accountId,
          parsed.workspaceId,
          parsed.token,
          parsed.revisionId,
        ]);
    }
    await tables.cursors.delete([serverOrigin, accountId, workspaceId]);
    // The document of a note holds its text, and the work of release 0.4
    // holds text as well, so both leave with the partition.
    const range = partitionRange(serverOrigin, accountId, workspaceId);
    await tables.documents
      .where('[serverOrigin+accountId+workspaceId+fileId]')
      .between(range.lower, range.upper, true, true)
      .delete();
    await tables.documentUpdates
      .where('[serverOrigin+accountId+workspaceId+fileId+updateId]')
      .between(range.lower, range.upper, true, true)
      .delete();
    await tables.legacySaves
      .where('[serverOrigin+accountId+workspaceId+mutationId]')
      .between(range.lower, range.upper, true, true)
      .delete();
    await tables.legacyBases
      .where('[serverOrigin+accountId+workspaceId+revisionId]')
      .between(range.lower, range.upper, true, true)
      .delete();
    await tables.legacyDrafts
      .where('[serverOrigin+accountId+workspaceId+workingCopyId]')
      .between(range.lower, range.upper, true, true)
      .delete();
    // A Review names a checkpoint or kept text of the partition, which go
    // with it, so the event goes too.
    await tables.reviews
      .where('[serverOrigin+accountId+workspaceId+reviewId]')
      .between(range.lower, range.upper, true, true)
      .delete();
    for (const row of await tables.recovery.toArray()) {
      const parsed = validateRecovery(row);
      if (matchesPartition(ctx, parsed, accountId, workspaceId))
        await tables.recovery.delete([
          parsed.serverOrigin,
          parsed.accountId,
          parsed.workspaceId,
          parsed.recoveryId,
        ]);
    }
    // Workspace preferences go, but the account-wide sign-out marker stays:
    // reconnect must see it before any private content is restored.
    for (const row of await tables.preferences.toArray()) {
      const parsed = validatePreference(row);
      if (!matchesPartition(ctx, parsed, accountId, workspaceId)) continue;
      if (
        parsed.workspaceId === accountWide &&
        parsed.name === signOutMarkerName
      )
        continue;
      await tables.preferences.delete([
        parsed.serverOrigin,
        parsed.accountId,
        parsed.workspaceId,
        parsed.name,
      ]);
    }
  };

  /** Deletes every workspace partition of one account, keeping the marker. */
  const clearAccountPartition = async (
    accountId: string,
  ): Promise<readonly string[]> => {
    const workspaces = new Set<string>();
    const collect = (row: AccountRow): void => {
      if (matchesAccount(ctx, row, accountId)) workspaces.add(row.workspaceId);
    };
    for (const table of [
      tables.tasks,
      tables.completions,
      tables.stagedTasks,
      tables.taskQueue,
      tables.taskReceipts,
      tables.taskLists,
      tables.taskMembers,
    ])
      for (const row of await table.toArray()) collect(row);
    for (const row of await tables.drafts.toArray())
      collect(validateDraft(row));
    for (const row of await tables.checkpoints.toArray())
      collect(validateCheckpoint(row));
    for (const row of await tables.contents.toArray())
      collect(validateContent(row));
    for (const row of await tables.acceptedFiles.toArray())
      collect(validateAcceptedFile(row));
    for (const row of await tables.queue.toArray())
      collect(validateQueueRow(row));
    for (const row of await tables.receipts.toArray())
      collect(validateReceipt(row));
    for (const row of await tables.stagedSnapshots.toArray())
      collect(validateSnapshot(row));
    for (const row of await tables.snapshotItems.toArray())
      collect(validateSnapshotItem(row));
    for (const row of await tables.cursors.toArray())
      collect(validateCursor(row));
    for (const row of await tables.recovery.toArray())
      collect(validateRecovery(row));
    for (const row of await tables.preferences.toArray())
      collect(validatePreference(row));
    for (const row of await tables.documents.toArray())
      collect(validateDocument(row));
    for (const row of await tables.documentUpdates.toArray())
      collect(validateDocumentUpdate(row));
    for (const row of await tables.legacySaves.toArray())
      collect(validateLegacySave(row));
    for (const row of await tables.legacyBases.toArray())
      collect(validateLegacyBase(row));
    for (const row of await tables.legacyDrafts.toArray())
      collect(validateLegacyDraft(row));
    for (const row of await tables.reviews.toArray())
      collect(validateReview(row));
    workspaces.delete(accountWide);
    for (const workspaceId of workspaces)
      await clearWorkspacePartition(accountId, workspaceId);
    await clearAccountWideSettings(accountId);
    return [...workspaces];
  };

  /** Deletes the account-wide settings of one account, keeping the marker. */
  const clearAccountWideSettings = async (accountId: string): Promise<void> => {
    for (const row of await tables.preferences.toArray()) {
      const parsed = validatePreference(row);
      if (!matchesAccount(ctx, parsed, accountId)) continue;
      if (parsed.workspaceId !== accountWide) continue;
      if (parsed.name === signOutMarkerName) continue;
      await tables.preferences.delete([
        parsed.serverOrigin,
        parsed.accountId,
        parsed.workspaceId,
        parsed.name,
      ]);
    }
  };

  /**
   * The partitions of this origin that other accounts hold, by account.
   * With no signed-in account, every account of the origin is another one.
   *
   * Only the keys are read, so the text of a note does not leave the disk
   * for a partition that is only counted. The account-wide part of an
   * account is in the answer as `accountWide`.
   */
  const partitionsOfOthers = async (
    signedInAccountId: string | null,
  ): Promise<Map<string, Set<string>>> => {
    const keyLists: readonly (readonly (readonly string[])[])[] =
      await Promise.all(
        privateTables(tables).map((table) =>
          table.toCollection().primaryKeys(),
        ),
      );
    const partitions = new Map<string, Set<string>>();
    for (const keys of keyLists)
      for (const [keyOrigin, accountId, workspaceId] of keys) {
        if (keyOrigin !== serverOrigin) continue;
        if (accountId === undefined || workspaceId === undefined) continue;
        if (accountId === signedInAccountId) continue;
        const workspaces = partitions.get(accountId) ?? new Set<string>();
        workspaces.add(workspaceId);
        partitions.set(accountId, workspaces);
      }
    return partitions;
  };

  /**
   * Whether one partition holds work that has not reached the server.
   *
   * A queued save in any state, kept text of the recovery area, and work of
   * release 0.4 that waits for placement each count, and so does a draft whose
   * text no version holds (`draftHoldsWork`).
   */
  const partitionHoldsWork = async (
    accountId: string,
    workspaceId: string,
  ): Promise<boolean> => {
    const range = partitionRange(serverOrigin, accountId, workspaceId);
    const counted = [
      tables.queue.where('[serverOrigin+accountId+workspaceId+mutationId]'),
      tables.taskQueue.where('[serverOrigin+accountId+workspaceId+mutationId]'),
      tables.recovery.where('[serverOrigin+accountId+workspaceId+recoveryId]'),
      tables.legacySaves.where(
        '[serverOrigin+accountId+workspaceId+mutationId]',
      ),
      tables.legacyDrafts.where(
        '[serverOrigin+accountId+workspaceId+workingCopyId]',
      ),
    ];
    for (const clause of counted)
      if (
        (await clause.between(range.lower, range.upper, true, true).count()) > 0
      )
        return true;
    const drafts: unknown[] = await tables.drafts
      .where('[serverOrigin+accountId+workspaceId+workingCopyId]')
      .between(range.lower, range.upper, true, true)
      .toArray();
    for (const row of drafts) {
      const draft = validateDraft(row);
      const storedFile: unknown = await tables.acceptedFiles.get([
        serverOrigin,
        accountId,
        workspaceId,
        draft.fileId,
      ]);
      const file =
        storedFile === undefined ? null : validateAcceptedFile(storedFile);
      if (await draftHoldsWork(ctx, draft, file)) return true;
    }
    return false;
  };

  async function accessCopies(
    accountId: string,
    workspaceId: string,
  ): Promise<AccessRecoveryCopy[]> {
    const copies: AccessRecoveryCopy[] = [];
    const noted = new Set<string>();
    const add = (copy: AccessRecoveryCopy): void => {
      const key = JSON.stringify([copy.path, copy.text]);
      if (noted.has(key)) return;
      noted.add(key);
      copies.push(copy);
    };
    for (const raw of await tables.drafts.toArray()) {
      const draft = validateDraft(raw);
      if (!matchesPartition(ctx, draft, accountId, workspaceId)) continue;
      const stored = await tables.acceptedFiles.get([
        serverOrigin,
        accountId,
        workspaceId,
        draft.fileId,
      ]);
      const file = stored === undefined ? null : validateAcceptedFile(stored);
      if (!(await draftHoldsWork(ctx, draft, file))) continue;
      if (
        !draft.deleted &&
        (await matchesAcceptedText(file, draft.path, draft.text))
      )
        continue;
      const document = await readDocumentRow(tables, {
        serverOrigin,
        accountId,
        workspaceId,
        fileId: draft.fileId,
      });
      const text =
        document === null ? draft.text : readDocumentText(document.bytes);
      add({ identity: draft.workingCopyId, path: draft.path, text });
      if (text !== draft.text)
        add({
          identity: draft.workingCopyId,
          path: draft.path,
          text: draft.text,
        });
    }
    for (const raw of await tables.checkpoints.toArray()) {
      const checkpoint = validateCheckpoint(raw);
      if (
        !matchesPartition(ctx, checkpoint, accountId, workspaceId) ||
        checkpoint.accepted ||
        checkpoint.deleted
      )
        continue;
      const stored = await tables.contents.get([
        serverOrigin,
        accountId,
        workspaceId,
        checkpoint.digest,
      ]);
      if (stored === undefined)
        throw new LocalStorageError('corrupt', 'a pending copy has no content');
      const content = validateContent(stored);
      if (content.text !== null)
        add({
          identity: checkpoint.revisionId,
          path: checkpoint.path,
          text: content.text,
        });
    }
    for (const raw of await tables.recovery.toArray()) {
      const copy = validateRecovery(raw);
      if (matchesPartition(ctx, copy, accountId, workspaceId))
        add({ identity: copy.recoveryId, path: copy.path, text: copy.text });
    }
    for (const raw of await tables.documentUpdates.toArray()) {
      const work = validateDocumentUpdate(raw);
      if (!matchesPartition(ctx, work, accountId, workspaceId)) continue;
      const row = await readDocumentRow(tables, {
        serverOrigin,
        accountId,
        workspaceId,
        fileId: work.fileId,
      });
      const file = await tables.acceptedFiles.get([
        serverOrigin,
        accountId,
        workspaceId,
        work.fileId,
      ]);
      if (row === null || file === undefined) continue;
      const accepted = validateAcceptedFile(file);
      const text = readDocumentText(row.bytes);
      if (!(await matchesAcceptedText(accepted, accepted.path, text)))
        add({ identity: work.fileId, path: accepted.path, text });
    }
    for (const row of await tables.taskQueue
      .where('[serverOrigin+accountId+workspaceId]')
      .equals([serverOrigin, accountId, workspaceId])
      .toArray()) {
      if (row.accepted) continue;
      const title =
        row.command.operation === 'createTask'
          ? row.command.body.title
          : 'Task change';
      add({
        identity: row.mutationId,
        path: title,
        text: JSON.stringify(row.command, null, 2),
      });
    }
    return copies;
  }

  async function clearWorkspaceWrites(
    accountId: string,
    workspaceId: string,
  ): Promise<void> {
    for (const row of await tables.acceptedFiles.toArray()) {
      const file = validateAcceptedFile(row);
      if (!matchesPartition(ctx, file, accountId, workspaceId)) continue;
      if (file.acceptedHeadRevisionId === null)
        await tables.acceptedFiles.delete([
          serverOrigin,
          accountId,
          workspaceId,
          file.fileId,
        ]);
      else
        await tables.acceptedFiles.put({
          ...file,
          localHeadRevisionId: null,
          path: file.acceptedPath ?? file.path,
          deleted: file.acceptedPath === null,
        });
    }
    const range = partitionRange(serverOrigin, accountId, workspaceId);
    const partitions = [
      tables.drafts.where('[serverOrigin+accountId+workspaceId+workingCopyId]'),
      tables.queue.where('[serverOrigin+accountId+workspaceId+mutationId]'),
      tables.taskQueue.where('[serverOrigin+accountId+workspaceId+mutationId]'),
      tables.documents.where('[serverOrigin+accountId+workspaceId+fileId]'),
      tables.documentUpdates.where(
        '[serverOrigin+accountId+workspaceId+fileId+updateId]',
      ),
      tables.recovery.where('[serverOrigin+accountId+workspaceId+recoveryId]'),
      tables.legacySaves.where(
        '[serverOrigin+accountId+workspaceId+mutationId]',
      ),
      tables.legacyDrafts.where(
        '[serverOrigin+accountId+workspaceId+workingCopyId]',
      ),
    ];
    for (const partition of partitions)
      await partition.between(range.lower, range.upper, true, true).delete();
    for (const row of await tables.checkpoints.toArray()) {
      const checkpoint = validateCheckpoint(row);
      if (
        matchesPartition(ctx, checkpoint, accountId, workspaceId) &&
        !checkpoint.accepted
      )
        await tables.checkpoints.delete([
          serverOrigin,
          accountId,
          workspaceId,
          checkpoint.revisionId,
        ]);
    }
    await tables.cursors.delete([serverOrigin, accountId, workspaceId]);
  }

  return {
    workspaceAccessCopies(accountId, workspaceId) {
      return guard('reading work after workspace access changed', () =>
        db.transaction('r', privateTables(tables), async () =>
          accessCopies(accountId, workspaceId),
        ),
      );
    },

    async clearWorkspaceAccess(accountId, workspaceId, expected, removed) {
      const cleared = await guard(
        'clearing work after workspace access changed',
        () =>
          db.transaction('rw', privateTables(tables), async () => {
            const current = await accessCopies(accountId, workspaceId);
            if (JSON.stringify(current) !== JSON.stringify(expected))
              return false;
            if (removed) await clearWorkspacePartition(accountId, workspaceId);
            else await clearWorkspaceWrites(accountId, workspaceId);
            return true;
          }),
      );
      if (cleared)
        publish({
          accountId,
          workspaceId,
          fileId: null,
          kind: 'reset',
          accessReset: removed ? 'removed' : 'viewer',
        });
      return cleared;
    },
    recover(
      accountId: string,
      workspaceId: string,
    ): Promise<readonly RecoveryRecord[]> {
      return guard('reading the recovery area', () =>
        db.transaction('r', tables.recovery, async () => {
          const range = partitionRange(serverOrigin, accountId, workspaceId);
          const rows: unknown[] = await tables.recovery
            .where('[serverOrigin+accountId+workspaceId+createdAt]')
            .between(range.lower, range.upper, true, true)
            .toArray();
          return rows.map((row: unknown) => validateRecovery(row));
        }),
      );
    },

    async addRecovery(
      accountId: string,
      workspaceId: string,
      entry: RecoveryInput,
    ): Promise<RecoveryRecord> {
      const record = await guard('keeping a recovery copy', () =>
        db.transaction('rw', tables.recovery, async () => {
          if (entry.fileId === '' || entry.path === '')
            throw new LocalStorageError(
              'corrupt',
              'the recovery copy names no file',
            );
          const record: RecoveryRecord = {
            serverOrigin,
            accountId,
            workspaceId,
            recoveryId: entry.recoveryId ?? newId(),
            fileId: entry.fileId,
            path: entry.path,
            text: entry.text,
            reason: entry.reason,
            code: entry.code ?? null,
            noteRefusal: entry.noteRefusal ?? null,
            mutationId: entry.mutationId ?? null,
            createdAt: entry.createdAt ?? nowIso(),
          };
          await tables.recovery.put(validateRecovery(record));
          return record;
        }),
      );
      // The Needs attention list reads this table, so a kept copy is a
      // durable change that other views must learn about.
      publish({
        accountId,
        workspaceId,
        fileId: record.fileId,
        kind: 'conflict',
      });
      return record;
    },

    async removeRecovery(
      accountId: string,
      workspaceId: string,
      recoveryId: string,
    ): Promise<void> {
      const removed = await guard('removing a recovery copy', () =>
        db.transaction(
          'rw',
          [tables.recovery, tables.reviews],
          async (): Promise<string | null> => {
            const stored: unknown = await tables.recovery.get([
              serverOrigin,
              accountId,
              workspaceId,
              recoveryId,
            ]);
            if (stored === undefined) return null;
            const record = validateRecovery(stored);
            await tables.recovery.delete([
              serverOrigin,
              accountId,
              workspaceId,
              recoveryId,
            ]);
            // No note may offer a comparison with text that is gone.
            await forgetReviews(
              ctx,
              accountId,
              workspaceId,
              record.fileId,
              recoveryId,
            );
            return record.fileId;
          },
        ),
      );
      if (removed === null) return;
      publish({ accountId, workspaceId, fileId: removed, kind: 'conflict' });
      publish({ accountId, workspaceId, fileId: removed, kind: 'review' });
    },

    async clearPrivateData(
      accountId: string,
      workspaceId?: string,
    ): Promise<void> {
      const clearedWorkspaces = await guard('clearing private local data', () =>
        db.transaction('rw', privateTables(tables), async () => {
          if (workspaceId === undefined) {
            return clearAccountPartition(accountId);
          } else {
            await clearWorkspacePartition(accountId, workspaceId);
            return [workspaceId];
          }
        }),
      );
      for (const clearedWorkspaceId of clearedWorkspaces)
        publish({
          accountId,
          workspaceId: clearedWorkspaceId,
          fileId: null,
          kind: 'reset',
        });
    },

    async clearIdleAccounts(
      signedInAccountId: string | null,
    ): Promise<readonly string[]> {
      const outcome = await guard('clearing the data of absent accounts', () =>
        db.transaction('rw', privateTables(tables), async () => {
          const kept: string[] = [];
          const cleared: { accountId: string; workspaceId: string }[] = [];
          const partitions = await partitionsOfOthers(signedInAccountId);
          for (const [accountId, workspaces] of partitions) {
            let keeps = false;
            for (const workspaceId of workspaces) {
              if (workspaceId === accountWide) continue;
              if (await partitionHoldsWork(accountId, workspaceId)) {
                keeps = true;
                continue;
              }
              await clearWorkspacePartition(accountId, workspaceId);
              cleared.push({ accountId, workspaceId });
            }
            // The settings of an account follow its last partition, so an
            // account whose work waits here opens with its own settings.
            if (keeps) kept.push(accountId);
            else await clearAccountWideSettings(accountId);
          }
          return { kept, cleared };
        }),
      );
      for (const { accountId, workspaceId } of outcome.cleared)
        publish({ accountId, workspaceId, fileId: null, kind: 'reset' });
      return outcome.kept;
    },
  };
}
