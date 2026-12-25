/** Which queued changes one pass sends, and in which requests. */
import type { ChangesetInput } from '@tidynotebook/core';
import { isDue, type FailedTries, type PassFailures } from './failed-tries.ts';
import type { QueueEntry } from './local-port.ts';
import type { QueueNetwork } from './queue.ts';

/** One queued change, with what it changes: its notes or its tasks. */
export type QueuedChange<T> = {
  readonly entry: T;
  readonly mutationId: string;
  readonly targets: readonly string[];
  readonly failed: FailedTries | undefined;
  /** Whether it waits for the person and holds back what follows it. */
  readonly isRefused: boolean;
};

/** A queue, by what this pass can do with each change. */
export type DividedQueue<T> = {
  /** The changes that no failure holds back, in order. */
  readonly clear: readonly T[];
  /**
   * The changes that failed before and that can go again, each one alone. The
   * one with the oldest try is first, so none of them blocks another one.
   */
  readonly again: readonly T[];
};

/**
 * Divides a queue at the changes that the server failed to process.
 *
 * Such a change holds back the later changes of its notes or tasks, because
 * they build on it. The other changes go first.
 */
export function divideChanges<T>(
  changes: readonly QueuedChange<T>[],
  failures: Pick<PassFailures, 'tried' | 'accepts'> | null,
  now: number,
): DividedQueue<T> {
  const clear: T[] = [];
  const again: { readonly entry: T; readonly at: string }[] = [];
  const held = new Set<string>();
  const earlier = new Set<string>();
  for (const { entry, mutationId, targets, failed, isRefused } of changes) {
    const isStopped = isRefused || failures?.tried.has(mutationId) === true;
    if (
      isStopped ||
      failed !== undefined ||
      targets.some((target) => held.has(target))
    ) {
      if (
        !isStopped &&
        failed !== undefined &&
        isDue(failed, now, failures?.accepts()) &&
        !targets.some((target) => earlier.has(target))
      )
        again.push({ entry, at: failed.at });
      for (const target of targets) held.add(target);
    } else clear.push(entry);
    for (const target of targets) earlier.add(target);
  }
  again.sort((left, right) => left.at.localeCompare(right.at));
  return { clear, again: again.map(({ entry }) => entry) };
}

/**
 * Divides the queued saves. A save that failed never shares a request with
 * another one: a lost answer to a batch is repeated with the same saves
 * (`sentRun`), so a batch must not change when the wait of a failed save ends.
 */
export function divideQueue(
  entries: readonly QueueEntry[],
  failures: Pick<PassFailures, 'tried' | 'accepts'> | null,
  now: number,
): DividedQueue<QueueEntry> {
  return divideChanges(
    entries
      .filter((entry) => entry.state !== 'conflict')
      .map((entry) => ({
        entry,
        mutationId: entry.input.mutationId,
        targets: entry.input.revisions.map((revision) => revision.fileId),
        failed: entry.failed,
        isRefused: false,
      })),
    failures,
    now,
  );
}

/** Whether a save waits that the next push would send. */
export function hasSaveToSend(
  entries: readonly QueueEntry[],
  now: number,
): boolean {
  const { clear, again } = divideQueue(entries, null, now);
  return clear.length > 0 || again.length > 0;
}

/** The most entries combined into one atomic changeset submission. */
const maxBatchEntries = 100;

/** The most files one combined changeset submission may change. */
const maxBatchFiles = 1000;

/**
 * The leading run of never-sent entries that one changeset can carry.
 *
 * Only `pending` entries combine: a `sending` entry already froze its
 * identity and must be retried alone. Entries after the first gap stay for
 * the next pass, so one poisoned entry cannot pin the whole queue.
 *
 * The revisions of one file in one changeset must form one chain, each naming
 * the one before it (`packages/core/src/files/graph.ts`). Two open tabs of one
 * note are two working copies with a chain each, so the run ends before an
 * entry that would start a second chain for a file. The server refused such a
 * run as a whole, and each save of it then waited for a retry alone.
 */
export function takeBatchable(entries: readonly QueueEntry[]): QueueEntry[] {
  const batch: QueueEntry[] = [];
  let files = new Set<string>();
  /** The last revision of each file in the run. */
  let tips = new Map<string, string>();
  for (const entry of entries) {
    if (entry.state !== 'pending' || batch.length >= maxBatchEntries) break;
    const next = new Set(files);
    const nextTips = new Map(tips);
    let continues = true;
    for (const revision of entry.input.revisions) {
      next.add(revision.fileId);
      const tip = nextTips.get(revision.fileId);
      if (tip !== undefined && !revision.parents.includes(tip))
        continues = false;
      nextTips.set(revision.fileId, revision.id);
    }
    if (next.size > maxBatchFiles || !continues) break;
    files = next;
    tips = nextTips;
    batch.push(entry);
  }
  return batch;
}

/** The one body that carries a run of entries, under the first identity. */
export function batchBody(
  workspaceId: string,
  first: QueueEntry,
  batch: readonly QueueEntry[],
): ChangesetInput {
  const expectedHeads: Record<string, string | null> = {};
  for (const entry of batch) {
    for (const [fileId, head] of Object.entries(entry.input.expectedHeads)) {
      if (!(fileId in expectedHeads)) expectedHeads[fileId] = head;
    }
  }
  return {
    workspaceId,
    mutationId: first.input.mutationId,
    deviceId: first.input.deviceId,
    expectedHeads,
    revisions: batch.flatMap((entry) => entry.input.revisions),
  };
}

/**
 * The run of entries that the frozen digest of a sent entry covers.
 *
 * Only the first entry of a batch records that it was sent. The server can
 * hold the whole batch after a lost answer, and it refuses another body under
 * the same identity, so the retry must carry the same entries. They are the
 * entries that follow the sent one, and the digest shows how many. A digest
 * that names no such run belongs to the entry alone.
 */
export async function sentRun(
  net: QueueNetwork,
  workspaceId: string,
  work: readonly QueueEntry[],
  head: QueueEntry,
): Promise<readonly QueueEntry[]> {
  if (head.digest === null) return [head];
  const run = takeBatchable([{ ...head, state: 'pending' }, ...work.slice(1)]);
  for (let length = 1; length <= run.length; length += 1) {
    const sent = run.slice(0, length);
    const digest = await net.prepareCommit(batchBody(workspaceId, head, sent));
    if (digest === head.digest) return sent;
  }
  return [head];
}
