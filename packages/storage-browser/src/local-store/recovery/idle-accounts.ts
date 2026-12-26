import { Dexie } from 'dexie';
import { accountWide } from '@tidynotebook/sync';
import { partitionRange } from '../../database.ts';
import { validateAcceptedFile, validateDraft } from '../../migrations.ts';
import { notesWithUnversionedWork } from '../documents.ts';
import type { CopyWaits } from '../exit-copies.ts';
import { lostTaskRows } from '../lost-task-rows.ts';
import { draftHoldsWork, type LocalStoreContext } from '../shared.ts';
import {
  clearAccountWideSettings,
  clearWorkspacePartition,
} from './clear-partition.ts';
import { privateTables } from './private-tables.ts';

/**
 * The partitions of this origin that other accounts hold, by account.
 * With no signed-in account, every account of the origin is another one.
 *
 * Only the keys are read, so the text of a note does not leave the disk
 * for a partition that is only counted. The read also skips the keys of the
 * signed-in account: this runs at each start in a transaction that every other
 * read of the device waits for. The account-wide part of an account is in the
 * answer as `accountWide`.
 */
async function partitionsOfOthers(
  ctx: LocalStoreContext,
  signedInAccountId: string | null,
): Promise<Map<string, Set<string>>> {
  const { serverOrigin, tables } = ctx;
  const first = [serverOrigin];
  const last = [serverOrigin, Dexie.maxKey];
  // Each primary key starts with the origin and the account.
  const ranges =
    signedInAccountId === null
      ? [[first, last]]
      : [
          [first, [serverOrigin, signedInAccountId]],
          [[serverOrigin, signedInAccountId, Dexie.maxKey], last],
        ];
  const keyLists: readonly (readonly (readonly string[])[])[] =
    await Promise.all(
      privateTables(tables).flatMap((table) =>
        ranges.map(([lower, upper]) =>
          table.where(':id').between(lower, upper).primaryKeys(),
        ),
      ),
    );
  const partitions = new Map<string, Set<string>>();
  for (const keys of keyLists)
    for (const [, accountId, workspaceId] of keys) {
      if (accountId === undefined || workspaceId === undefined) continue;
      const workspaces = partitions.get(accountId) ?? new Set<string>();
      workspaces.add(workspaceId);
      partitions.set(accountId, workspaces);
    }
  return partitions;
}

/**
 * Whether one partition holds work that has not reached the server.
 *
 * A queued save in any state, kept text of the recovery area, and work of
 * release 0.4 that waits for placement each count, and so does a draft whose
 * text no version holds (`draftHoldsWork`), a document with such work, and a
 * to-do that the server lost.
 */
async function partitionHoldsWork(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<boolean> {
  const { serverOrigin, tables } = ctx;
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const counted = [
    tables.queue.where('[serverOrigin+accountId+workspaceId+mutationId]'),
    tables.taskQueue.where('[serverOrigin+accountId+workspaceId+mutationId]'),
    tables.recovery.where('[serverOrigin+accountId+workspaceId+recoveryId]'),
    tables.legacySaves.where('[serverOrigin+accountId+workspaceId+mutationId]'),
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
  const notes = await notesWithUnversionedWork(
    tables,
    serverOrigin,
    accountId,
    workspaceId,
  );
  if (notes.length > 0) return true;
  const lost = await lostTaskRows(tables, serverOrigin, accountId, workspaceId);
  return lost.length > 0;
}

/** The accounts that keep work here, and the partitions that were erased. */
export type IdleAccountsCleared = {
  readonly kept: readonly string[];
  readonly cleared: readonly {
    readonly accountId: string;
    readonly workspaceId: string;
  }[];
};

/**
 * Erases each partition of an absent account that holds no work. The caller
 * opens the transaction. `copyWaits` names the partitions whose last words the
 * database does not hold yet.
 */
export async function clearIdlePartitions(
  ctx: LocalStoreContext,
  signedInAccountId: string | null,
  stillSignedIn: () => boolean = () => true,
  copyWaits: CopyWaits = () => false,
): Promise<IdleAccountsCleared> {
  const kept: string[] = [];
  const cleared: { accountId: string; workspaceId: string }[] = [];
  const partitions = await partitionsOfOthers(ctx, signedInAccountId);
  // The read above ends when this transaction holds the tables. So an account
  // that another tab opens after this answer writes its data after the removal.
  if (!stillSignedIn()) return { kept, cleared };
  for (const [accountId, workspaces] of partitions) {
    let keeps = false;
    for (const workspaceId of workspaces) {
      if (workspaceId === accountWide) continue;
      if (
        copyWaits(accountId, workspaceId) ||
        (await partitionHoldsWork(ctx, accountId, workspaceId))
      ) {
        keeps = true;
        continue;
      }
      await clearWorkspacePartition(ctx, accountId, workspaceId);
      cleared.push({ accountId, workspaceId });
    }
    // The settings of an account follow its last partition, so an
    // account whose work waits here opens with its own settings.
    if (keeps) kept.push(accountId);
    else await clearAccountWideSettings(ctx, accountId);
  }
  return { kept, cleared };
}
