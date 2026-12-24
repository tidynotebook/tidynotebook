/** Which queued saves one pass sends, and in which requests. */
import type { ChangesetInput } from '@tidynotebook/core';
import { isDue } from './failed-tries.ts';
import type { QueueEntry } from './local-port.ts';
import type { QueueNetwork } from './queue.ts';

/** The queue of one workspace, by what this pass can do with each save. */
export type DividedQueue = {
  /** The saves that no failure holds back, in order. */
  readonly clear: readonly QueueEntry[];
  /** The saves that failed before and that can go again, each one alone. */
  readonly again: readonly QueueEntry[];
};

/**
 * Divides the queue at the saves that the server failed to process.
 *
 * Such a save holds back the later saves of its notes, because they build on
 * it. The other saves go first and never share a request with it: a lost
 * answer to a batch is repeated with the same saves (`sentRun`), so a batch
 * must not change when the wait of a failed save ends.
 */
export function divideQueue(
  entries: readonly QueueEntry[],
  tried: ReadonlySet<string>,
  now: number,
): DividedQueue {
  const clear: QueueEntry[] = [];
  const again: QueueEntry[] = [];
  const held = new Set<string>();
  const earlier = new Set<string>();
  for (const entry of entries) {
    if (entry.state === 'conflict') continue;
    const { mutationId, revisions } = entry.input;
    const files = revisions.map((revision) => revision.fileId);
    const isTried = tried.has(mutationId);
    if (
      isTried ||
      entry.failed !== undefined ||
      files.some((fileId) => held.has(fileId))
    ) {
      if (
        !isTried &&
        entry.failed !== undefined &&
        isDue(entry.failed, now) &&
        !files.some((fileId) => earlier.has(fileId))
      )
        again.push(entry);
      for (const fileId of files) held.add(fileId);
    } else clear.push(entry);
    for (const fileId of files) earlier.add(fileId);
  }
  return { clear, again };
}

/** Whether a save waits that the next push would send. */
export function hasSaveToSend(
  entries: readonly QueueEntry[],
  now: number,
): boolean {
  const { clear, again } = divideQueue(entries, new Set(), now);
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
