/**
 * A task command that takes back an earlier one of this device.
 *
 * Only the answer of the server tells the revision that the earlier command
 * gave the task. With a guess, the later command could write over a change of
 * another person that this device did not see yet.
 */
import {
  lowestSeen,
  taskCommandDigest,
  type QueuedTaskCommand,
  type TaskQueueEntry,
} from '@tidynotebook/sync';
import { guard } from '../database.ts';
import type { LocalStoreContext } from './shared.ts';
import { namedAgain, readerOf, removeUnsent } from './task-seen.ts';

function atRevision(
  command: QueuedTaskCommand,
  seenRevision: number,
): QueuedTaskCommand {
  switch (command.operation) {
    case 'updateTask':
      return { ...command, body: { ...command.body, seenRevision } };
    case 'restoreTask':
      return { ...command, body: { ...command.body, seenRevision } };
    default:
      return command;
  }
}

/** The revision that an answer gave the task, when the command changed it. */
export function appliedRevision(
  answer: TaskQueueEntry['accepted'],
): number | undefined {
  return answer && 'kind' in answer && answer.kind === 'applied'
    ? answer.task.revision
    : undefined;
}

export async function releaseFollowing(
  { serverOrigin, db, tables }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  entry: TaskQueueEntry,
): Promise<{ entry: TaskQueueEntry | null; removed: boolean }> {
  const { follows } = entry;
  const keyOf = (mutationId: string): [string, string, string, string] => [
    serverOrigin,
    accountId,
    workspaceId,
    mutationId,
  ];
  if (follows === undefined)
    return guard('naming the revision of a task command', () =>
      db.transaction('rw', tables.taskQueue, async () => ({
        entry: await namedAgain(tables, keyOf(entry.mutationId)),
        removed: false,
      })),
    );
  const { waits, applied, revision, seen } = await guard(
    'reading an earlier command',
    () =>
      db.transaction('r', tables.taskQueue, tables.taskReceipts, async () => {
        const first = await tables.taskQueue.get(keyOf(follows));
        const receipt = await tables.taskReceipts.get(keyOf(follows));
        const given = receipt?.revision ?? appliedRevision(first?.accepted);
        const { command } = entry;
        const partition = { serverOrigin, accountId, workspaceId };
        const now = await readerOf(tables, { ...partition, command });
        return {
          waits: !!first && first.refusal === null && !first.accepted,
          applied: !first?.refusal && receipt?.result === 'applied',
          revision: given && now(given),
          // The number is lower where a restored server kept another value.
          seen:
            given &&
            Object.fromEntries(
              Object.keys(entry.seen ?? {}).map((field) => [
                field,
                now(Math.min(receipt?.known?.[field] ?? given, given), field),
              ]),
            ),
        };
      }),
  );
  if (waits) return { entry: null, removed: false };
  // An earlier version of the app writes no revision to the receipt. The server
  // then refuses the command, and the person sees it in Needs attention.
  const sent =
    revision === undefined
      ? entry.command
      : atRevision(
          entry.command,
          lowestSeen({ ...(seen && { seen }) }) ?? revision,
        );
  const command = applied ? sent : null;
  const digest = command && (await taskCommandDigest(workspaceId, command));
  return guard('releasing a task command', () =>
    db.transaction('rw', tables.taskQueue, tables.taskReceipts, async () => {
      const key = keyOf(entry.mutationId);
      const row = await tables.taskQueue.get(key);
      // Another tab released it since this tab read the queue.
      if (row?.follows === undefined) return { entry: null, removed: false };
      if (!command || !digest) {
        await removeUnsent(tables, row);
        return { entry: null, removed: true };
      }
      const { follows: _answered, ...rest } = row;
      const released = {
        ...rest,
        command,
        digest,
        ...(row.seen && seen && { seen }),
      };
      await tables.taskQueue.put(released);
      return { entry: released, removed: false };
    }),
  );
}
