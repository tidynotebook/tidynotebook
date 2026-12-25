/** The waiting commands of a to-do that the server took back. */
import { generateUUID, type Task } from '@tidynotebook/core';
import { taskCommandDigest } from '@tidynotebook/sync';
import { Dexie } from 'dexie';
import type { Tables } from '../database.ts';
import type { TaskPartition } from './task-mirror.ts';
import {
  commandsOf,
  eachField,
  named,
  noteReturn,
  sinceReturn,
  withSeen,
  type TaskKey,
  type TaskQueueRow,
  type TaskReturn,
} from './task-seen.ts';

/** The commands of one task that have no answer, in order. */
export const waitingOf = async (
  tables: Tables,
  partition: TaskPartition,
  taskId: string,
): Promise<readonly TaskQueueRow[]> =>
  (await commandsOf(tables, partition, taskId)).filter(
    ({ refusal }) => refusal === null,
  );

/** Whether a waiting edit of this device wrote the value. */
function wroteValue(
  { command: { operation, body }, refusal, failed }: TaskQueueRow,
  field: string,
  value: unknown,
): boolean {
  if (operation !== 'updateTask' || body.command.kind !== 'edit') return false;
  if (refusal !== null && !failed) return false;
  const own = new Map<string, unknown>(Object.entries(body.command.fields));
  return (
    own.has(field) && JSON.stringify(own.get(field)) === JSON.stringify(value)
  );
}

/**
 * True when the person knew the value of the server with this command. The
 * server stored a waiting edit before its backup and the answer did not arrive.
 * A command of an editor that did not show that edit does not know its value.
 */
const isOwnValue = (
  rows: readonly TaskQueueRow[],
  row: TaskQueueRow,
  field: string,
  value: unknown,
): boolean =>
  rows.some(
    (one) =>
      wroteValue(one, field, value) &&
      (one.sequence >= row.sequence || !row.unseen?.includes(one.mutationId)),
  );

function returnOf(device: Task, stored: Task): TaskReturn {
  const after = new Map<string, unknown>(Object.entries(stored));
  return {
    from: device.revision,
    to: stored.revision,
    kept: new Map(
      Object.entries(device).flatMap(([field, value]) =>
        field !== 'revision' &&
        JSON.stringify(value) !== JSON.stringify(after.get(field))
          ? [[field, device.revision] as const]
          : [],
      ),
    ),
  };
}

/**
 * A command that names another revision is another request. The server can
 * have the first one from before its loss, and refuses its ID with a new body.
 */
async function asNewRequest(
  row: TaskQueueRow,
  next: TaskQueueRow,
): Promise<TaskQueueRow> {
  if (next.command === row.command) return next;
  const command = structuredClone(next.command);
  command.body.mutationId = generateUUID();
  const digest = await Dexie.waitFor(
    taskCommandDigest(row.workspaceId, command),
  );
  return { ...next, command, digest };
}

/**
 * Moves what the person saw in the commands of a to-do, after the server took
 * back the state `device` as `stored`.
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
  // This gives a change of an earlier version of the app its `seen` first.
  const rows = await commandsOf(tables, partition, device.id);
  const back = returnOf(device, stored);
  const values = new Map<string, unknown>(Object.entries(stored));
  const moved = (row: TaskQueueRow, revision: number, field?: string) => {
    const isOwn =
      field !== undefined && isOwnValue(rows, row, field, values.get(field));
    return Math.min(
      sinceReturn(back, revision, isOwn ? undefined : field),
      back.to,
    );
  };
  const undone = new Map<string, TaskQueueRow>();
  for (const row of rows) {
    if (row.follows !== undefined) undone.set(row.follows, row);
    const { body } = row.command;
    const seen = eachField(row, (field) =>
      moved(row, row.seen?.[field] ?? 1, field),
    );
    // Such a command goes again as a new one, which names what is on the screen.
    if (row.refusal !== null && !row.failed)
      await tables.taskQueue.put({ ...row, seen });
    else if (Object.keys(seen).length > 0)
      await tables.taskQueue.put(
        await asNewRequest(row, await withSeen(row, seen)),
      );
    else if ('seenRevision' in body && body.seenRevision !== undefined)
      await tables.taskQueue.put(
        await asNewRequest(
          row,
          await named(row, moved(row, body.seenRevision)),
        ),
      );
  }
  // An undo that goes later reads the revision of its change here.
  for (const [mutationId, undo] of undone) {
    const key: TaskKey = [
      partition.serverOrigin,
      partition.accountId,
      partition.workspaceId,
      mutationId,
    ];
    const receipt = await tables.taskReceipts.get(key);
    if (receipt)
      await tables.taskReceipts.put({
        ...receipt,
        ...(receipt.revision !== undefined && {
          revision: moved(undo, receipt.revision),
        }),
        ...(receipt.known && {
          known: Object.fromEntries(
            Object.entries(receipt.known).map(([field, revision = 1]) => [
              field,
              moved(undo, revision, field),
            ]),
          ),
        }),
      });
  }
  await noteReturn(tables, partition, device.id, back);
}
