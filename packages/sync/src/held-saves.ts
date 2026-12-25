/**
 * How the queue finds the saves that the server holds without an answer.
 *
 * The server can store a request after its answer failed, also in a later pass
 * and after a restart. A save with the identity of that request, or with a
 * revision of it, is then refused, and nothing in it is wrong.
 */
import type {
  AcceptedChangeset,
  AppAccessChange,
  ChangesetInput,
} from '@tidynotebook/core';
import { isServerFailure, type PassFailures } from './failed-tries.ts';
import type { LocalStore, QueueEntry } from './local-port.ts';
import type { Problem, QueueNetwork, SyncContext } from './queue.ts';
import { batchBody } from './queue-order.ts';
import { sendUntilAnswer } from './send.ts';

/**
 * Announces every head that the server rebased for one submission.
 *
 * The answer of an accepted changeset names the heads that it passed. Each
 * one means that text saved elsewhere is now only in the history of that
 * file, so the person gets one notice per file rather than a silent replace.
 */
export function announceSuperseded(
  ctx: SyncContext,
  input: ChangesetInput,
  accepted: AcceptedChangeset,
): void {
  for (const entry of accepted.superseded) {
    const revision =
      accepted.revisions.find(
        (candidate) => candidate.revisionId === entry.acceptedRevisionId,
      ) ??
      input.revisions.find((candidate) => candidate.fileId === entry.fileId);
    ctx.announce({
      kind: 'superseded',
      fileId: entry.fileId,
      path: revision?.path ?? '',
    });
  }
}

export type OpenedFile = { readonly fileId: string; readonly path: string };

/** What an accepted change means for the apps that the person connected. */
export type AppAccessNews = {
  /** The files that apps can change now, with their new paths. */
  readonly opened: readonly OpenedFile[];
  /** The new folders that apps can only read. */
  readonly markedFolders: readonly string[];
};

/** The news in one answer of the server, or `null` when it has none. */
export function appAccessNews({
  revisions,
  appAccess,
}: {
  readonly revisions: readonly OpenedFile[];
  readonly appAccess?: AppAccessChange;
}): AppAccessNews | null {
  if (appAccess === undefined) return null;
  const paths = new Map(revisions.map(({ fileId, path }) => [fileId, path]));
  return {
    opened: appAccess.openedFileIds.map((fileId) => ({
      fileId,
      path: paths.get(fileId) ?? '',
    })),
    markedFolders: appAccess.markedFolders,
  };
}

/**
 * Announces the news before the queue drops the saves. If the page closes in
 * between, the saves go again and the repeated answer has the same news.
 */
export function announceAppAccess(
  ctx: SyncContext,
  accepted: AcceptedChangeset,
): void {
  const news = appAccessNews(accepted);
  if (news !== null) ctx.announce({ kind: 'app-access', news });
}

/** Applies the one answer of a batch to each of its entries. */
export async function acknowledgeBatch(
  local: LocalStore,
  accountId: string,
  ctx: SyncContext,
  body: ChangesetInput,
  batch: readonly QueueEntry[],
  accepted: AcceptedChangeset,
): Promise<void> {
  const results = batch.map((entry): AcceptedChangeset => {
    const ids = new Set(entry.input.revisions.map((revision) => revision.id));
    return {
      mutationId: entry.input.mutationId,
      revisionIds: accepted.revisionIds.filter((id) => ids.has(id)),
      revisions: accepted.revisions.filter(({ revisionId }) =>
        ids.has(revisionId),
      ),
      cursor: accepted.cursor,
      superseded: accepted.superseded.filter((moved) =>
        entry.input.revisions.some(
          (revision) => revision.fileId === moved.fileId,
        ),
      ),
    };
  });
  announceAppAccess(ctx, accepted);
  await local.acknowledge(accountId, results);
  announceSuperseded(ctx, body, accepted);
  ctx.announce({
    kind: 'pushed',
    mutationIds: batch.map((entry) => entry.input.mutationId),
    fileIds: [
      ...new Set(
        batch.flatMap((entry) =>
          entry.input.revisions.map((revision) => revision.fileId),
        ),
      ),
    ],
  });
}

/** One queue of one account, with what a read of a receipt needs. */
export type SentQueue = {
  readonly local: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly net: QueueNetwork;
  readonly ctx: SyncContext;
  readonly failures: PassFailures;
};

/** What the server knows about one request, or why it did not say it. */
export type ReceiptRead =
  | { readonly accepted: AcceptedChangeset | null }
  | { readonly problem: Problem | null };

export async function readReceipt(
  { net, ctx }: Pick<SentQueue, 'net' | 'ctx'>,
  mutationId: string,
  digest: string,
): Promise<ReceiptRead> {
  const read = await sendUntilAnswer(ctx, (signal) =>
    net.mutationReceipt(mutationId, digest, signal),
  );
  if (read.answer === null) return { problem: read.problem };
  return read.answer.ok
    ? { accepted: read.answer.value.accepted }
    : { problem: read.answer.problem };
}

/**
 * Settles each save that the server holds from the first request of one
 * identity. The frozen digest names that request, which can be a batch.
 */
export async function settleByReceipt(
  queue: SentQueue,
  mutationId: string,
  digest: string,
): Promise<'settled' | 'absent' | { readonly problem: Problem | null }> {
  const { local, accountId, workspaceId, ctx, failures } = queue;
  const receipt = await readReceipt(queue, mutationId, digest);
  if ('problem' in receipt) return receipt;
  const { accepted } = receipt;
  if (accepted === null) return 'absent';
  const held = new Set(accepted.revisionIds);
  const stored = (await local.pending(accountId, workspaceId)).filter(
    ({ state, input }) =>
      state !== 'conflict' && input.revisions.every(({ id }) => held.has(id)),
  );
  const [first] = stored;
  if (first === undefined) return 'absent';
  await failures.accepted();
  await acknowledgeBatch(
    local,
    accountId,
    ctx,
    batchBody(workspaceId, first, stored),
    stored,
    accepted,
  );
  return 'settled';
}

/**
 * Settles the batches that failed before `entry` goes alone, because the
 * server can store such a batch late, with this save in it.
 *
 * `gone` means that the server holds the save. A problem means that a receipt
 * failed, so nobody knows whether the server holds it.
 */
export async function settleSentBatches(
  queue: SentQueue,
  entry: QueueEntry,
): Promise<'gone' | 'waits' | { readonly problem: Problem | null }> {
  const { local, accountId, workspaceId, net } = queue;
  let unread: { readonly problem: Problem | null } | null = null;
  for (const sent of await local.pending(accountId, workspaceId)) {
    const { mutationId } = sent.input;
    if (sent.state !== 'sending' || sent.digest === null) continue;
    if (sent.failed === undefined || mutationId === entry.input.mutationId)
      continue;
    if (sent.digest === (await net.prepareCommit(sent.input))) continue;
    const settled = await settleByReceipt(queue, mutationId, sent.digest);
    if (typeof settled === 'string') continue;
    if (!isServerFailure(settled.problem)) return settled;
    unread = settled;
  }
  const waits = (await local.pending(accountId, workspaceId)).some(
    ({ state, input }) =>
      state !== 'conflict' && input.mutationId === entry.input.mutationId,
  );
  return waits ? (unread ?? 'waits') : 'gone';
}

/**
 * Settles a save whose last revision of each note is the head that the feed
 * brought. Answers whether the server holds the save.
 */
export async function settleByFeed(
  { local, accountId, workspaceId, ctx }: SentQueue,
  { input }: QueueEntry,
): Promise<boolean> {
  const tips = new Map(input.revisions.map(({ fileId, id }) => [fileId, id]));
  for (const [fileId, id] of tips) {
    const { acceptedHeadRevisionId } = await local.readFileSaveSnapshot(
      accountId,
      workspaceId,
      fileId,
    );
    if (acceptedHeadRevisionId !== id) return false;
  }
  const cursor = await local.readCursor(accountId, workspaceId);
  if (cursor === null) return false;
  await local.acknowledge(accountId, [
    {
      mutationId: input.mutationId,
      revisionIds: input.revisions.map(({ id }) => id),
      revisions: [],
      cursor,
      superseded: [],
    },
  ]);
  ctx.announce({
    kind: 'pushed',
    mutationIds: [input.mutationId],
    fileIds: [...tips.keys()],
  });
  return true;
}
