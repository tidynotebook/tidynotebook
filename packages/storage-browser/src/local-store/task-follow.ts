/**
 * A task command that takes back an earlier one of this device.
 *
 * Only the answer of the server tells the revision that the earlier command
 * gave the task. With a guess, the later command could write over a change of
 * another person that this device did not see yet.
 */
import {
  taskCommandDigest,
  type QueuedTaskCommand,
  type SettledAnswer,
  type TaskQueueEntry,
} from '@tidynotebook/sync';
import { generateUUID } from '@tidynotebook/core';
import { guard } from '../database.ts';
import type { LocalStoreContext } from './shared.ts';
import { closeGap } from './task-gaps.ts';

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
  if (follows === undefined) return { entry, removed: false };
  const keyOf = (mutationId: string): [string, string, string, string] => [
    serverOrigin,
    accountId,
    workspaceId,
    mutationId,
  ];
  const { waits, applied, revision } = await guard(
    'reading an earlier command',
    () =>
      db.transaction('r', tables.taskQueue, tables.taskReceipts, async () => {
        const first = await tables.taskQueue.get(keyOf(follows));
        const receipt = await tables.taskReceipts.get(keyOf(follows));
        return {
          waits: !!first && first.refusal === null && !first.accepted,
          applied: !first?.refusal && receipt?.result === 'applied',
          revision: receipt?.revision ?? appliedRevision(first?.accepted),
        };
      }),
  );
  if (waits) return { entry: null, removed: false };
  // An earlier version of the app writes no revision to the receipt. The server
  // then refuses the command, and the person sees it in Needs attention.
  const sent =
    revision === undefined
      ? entry.command
      : atRevision(entry.command, revision);
  const command = applied ? sent : null;
  const digest = command && (await taskCommandDigest(workspaceId, command));
  return guard('releasing a task command', () =>
    db.transaction('rw', tables.taskQueue, async () => {
      const key = keyOf(entry.mutationId);
      const row = await tables.taskQueue.get(key);
      // Another tab released it since this tab read the queue.
      if (row?.follows === undefined) return { entry: null, removed: false };
      if (!command || !digest) {
        await tables.taskQueue.delete(key);
        await closeGap(tables, row);
        return { entry: null, removed: true };
      }
      const { follows: _answered, ...rest } = row;
      const released = { ...rest, command, digest };
      await tables.taskQueue.put(released);
      return { entry: released, removed: false };
    }),
  );
}

/** The commands that need the state of the to-do that the person saw. */
const needsState = ({ operation }: QueuedTaskCommand): boolean =>
  operation === 'updateTask' ||
  operation === 'completeTask' ||
  operation === 'reopenTask';

/**
 * Whether a server that lost the newer state `known` can give this answer to a
 * command that has an effect on that state.
 */
function canComeFromLoss(
  { operation }: QueuedTaskCommand,
  answer: SettledAnswer,
  known: number,
): boolean {
  if (known === 0) return false;
  return (
    !('task' in answer) ||
    operation === 'completeTask' ||
    answer.task.revision < known
  );
}

/**
 * Gives a command a new request when a server that lost the newer state of the
 * to-do can have given the answer. The command keeps its row, because the
 * commands behind it and the screen name it by its first ID.
 */
export async function askTaskAgain(
  { serverOrigin, db, tables }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  { mutationId, command, digest }: TaskQueueEntry,
  answer: SettledAnswer,
): Promise<boolean> {
  if (
    !needsState(command) ||
    !('taskId' in command) ||
    !('kind' in answer) ||
    (answer.kind !== 'refused' && answer.kind !== 'unchanged')
  )
    return false;
  const { taskId } = command;
  const place = [serverOrigin, accountId, workspaceId] as const;
  const renewed = structuredClone(command);
  renewed.body.mutationId = generateUUID();
  const newDigest = await taskCommandDigest(workspaceId, renewed);
  return guard('asking the server again', () =>
    db.transaction('rw', tables.tasks, tables.taskQueue, async () => {
      const row = await tables.taskQueue.get([...place, mutationId]);
      if (row?.digest !== digest || row.refusal !== null || row.accepted)
        return false;
      const answered = await tables.taskQueue
        .where('[serverOrigin+accountId+workspaceId]')
        .equals([...place])
        .toArray();
      const revisions = answered.flatMap(({ accepted }) =>
        accepted && 'task' in accepted && accepted.task.id === taskId
          ? [accepted.task.revision]
          : [],
      );
      const held = await tables.tasks.get([...place, taskId]);
      const known = Math.max(held?.task.revision ?? 0, ...revisions);
      if (!canComeFromLoss(command, answer, known)) return false;
      const { failed: _tries, ...rest } = row;
      await tables.taskQueue.put({
        ...rest,
        command: renewed,
        digest: newDigest,
      });
      return true;
    }),
  );
}
