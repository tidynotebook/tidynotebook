/** Commands that a server answered after it lost the state of their to-do. */
import {
  taskCommandDigest,
  type QueuedTaskCommand,
  type SettledAnswer,
  type TaskQueueEntry,
} from '@tidynotebook/sync';
import { generateUUID } from '@tidynotebook/core';
import { guard } from '../database.ts';
import type { LocalStoreContext } from './shared.ts';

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
  if (!needsState(command) || !('taskId' in command)) return false;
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
