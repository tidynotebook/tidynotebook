/** The waiting commands of a to-do that the server took back. */
import type { Task } from '@tidynotebook/core';
import type { Tables } from '../database.ts';
import {
  commandsOf,
  comparedFields,
  isCountedBy,
  nameRevision,
  seenOf,
  type TaskQueueRow,
} from './task-gaps.ts';
import type { TaskPartition } from './task-mirror.ts';

/** The commands of one task that have no answer, in order. */
export const waitingOf = async (
  tables: Tables,
  partition: TaskPartition,
  taskId: string,
): Promise<readonly TaskQueueRow[]> =>
  (await commandsOf(tables, partition, taskId)).filter(
    ({ refusal }) => refusal === null,
  );

/**
 * Moves the revisions that the waiting commands of a to-do name, after the
 * server took back the state `device` as `stored`.
 *
 * The server can keep a field that somebody changed after its restore. The
 * person did not see that change, so an edit of such a field names an early
 * revision and the server reports a conflict.
 */
export async function followReturn(
  tables: Tables,
  partition: TaskPartition,
  device: Task,
  stored: Task,
): Promise<void> {
  const moved = stored.revision - device.revision;
  const [before, after] = [device, stored].map(
    (task) => new Map<string, unknown>(Object.entries(task)),
  );
  const isUnseen = (field: string): boolean =>
    JSON.stringify(before?.get(field)) !== JSON.stringify(after?.get(field));
  const undone = new Set<string>();
  const waiting = await waitingOf(tables, partition, device.id);
  for (const row of waiting) {
    if (row.follows !== undefined) undone.add(row.follows);
    const seen = seenOf(row.command);
    if (seen === undefined) continue;
    const confirmed = Object.fromEntries(
      Object.entries(row.confirmed ?? {}).flatMap(([field, known = 0]) =>
        isUnseen(field) ? [] : [[field, Math.max(known + moved, 1)]],
      ),
    );
    const told = row.confirmed === undefined ? row : { ...row, confirmed };
    const between = waiting.filter((one) => isCountedBy(one, row)).length;
    const next = comparedFields(row.command).some(isUnseen)
      ? 1 + between
      : Math.max(seen + moved, 1);
    if (next !== seen) await nameRevision(tables, told, next);
    else if (told !== row) await tables.taskQueue.put(told);
  }
  for (const mutationId of undone) {
    const receipt = await tables.taskReceipts.get([
      partition.serverOrigin,
      partition.accountId,
      partition.workspaceId,
      mutationId,
    ]);
    if (receipt?.revision !== undefined)
      await tables.taskReceipts.put({
        ...receipt,
        revision: receipt.revision + moved,
      });
  }
}
