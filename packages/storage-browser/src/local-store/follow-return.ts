/** The waiting commands of a to-do that the server took back. */
import { generateUUID, type Task } from '@tidynotebook/core';
import { taskCommandDigest } from '@tidynotebook/sync';
import { Dexie } from 'dexie';
import type { LostTaskState, Tables } from '../database.ts';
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

/** Whether an edit of this device wrote the value, or can have written it. */
function wroteValue(
  { command: { operation, body }, refusal, failed, conflicts }: TaskQueueRow,
  field: string,
  value: unknown,
): boolean {
  if (operation !== 'updateTask' || body.command.kind !== 'edit') return false;
  const isTaken = refusal === 'field_conflict' && !conflicts.includes(field);
  if (refusal !== null && !failed && !isTaken) return false;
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
 * back its lost state as `now`.
 *
 * The server can keep a field that somebody changed after its restore. The
 * person did not see that change, so an edit of such a field names an early
 * revision and the server reports a conflict.
 *
 * Until the first answer, this is so for each number, also for one above the
 * state of the device. The server gives such a number when it takes a part of a
 * change, and the restored server can give the same number to other words.
 */
export async function followReturn(
  tables: Tables,
  partition: TaskPartition,
  { task, stored }: LostTaskState,
  now: Task,
): Promise<void> {
  // This gives a change of an earlier version of the app its `seen` first.
  const rows = await commandsOf(tables, partition, task.id);
  const back = returnOf(stored ?? task, now);
  const values = new Map<string, unknown>(Object.entries(now));
  const moved = (row: TaskQueueRow, revision: number, field?: string) => {
    const isOwn =
      field !== undefined && isOwnValue(rows, row, field, values.get(field));
    const isKept = field !== undefined && !isOwn && back.kept.has(field);
    if (isKept && stored === undefined) return 1;
    return Math.min(
      sinceReturn(back, revision, isOwn ? undefined : field),
      back.to,
    );
  };
  const answered = new Map<string, TaskQueueRow>();
  for (const row of rows) {
    if (row.refusal !== null) answered.set(row.mutationId, row);
    if (row.follows !== undefined) answered.set(row.follows, row);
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
  // An undo that goes later reads the revision of its change here. An editor
  // that was open before reads the one of a change in Needs attention.
  for (const [mutationId, reader] of answered) {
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
          revision: moved(reader, receipt.revision),
        }),
        ...(receipt.known && {
          known: Object.fromEntries(
            Object.entries(receipt.known).map(([field, revision = 1]) => [
              field,
              moved(reader, revision, field),
            ]),
          ),
        }),
      });
  }
  await noteReturn(tables, partition, task.id, back);
}
