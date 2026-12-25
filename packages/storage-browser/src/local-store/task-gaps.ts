/**
 * The revisions that the queued commands of one task name.
 *
 * Each command names the revision that the ones before it lead to, so a later
 * command counts each earlier one. When an earlier command changes nothing on
 * the server, the count of the later ones is too high: the screen and the
 * server refuse such a command, or the server takes it over a change of another
 * device that the person did not see. A command waits for the ones before it,
 * so none of the commands that change here was sent.
 */
import {
  taskCommandDigest,
  type QueuedTaskCommand,
  type TaskQueueEntry,
} from '@tidynotebook/sync';
import type { Task } from '@tidynotebook/core';
import { Dexie } from 'dexie';
import type { Tables } from '../database.ts';
import type { TaskPartition } from './task-mirror.ts';

type TaskQueueRow = TaskQueueEntry & TaskPartition;

export type TaskKey = [string, string, string, string];

const keyOf = (row: TaskQueueRow): TaskKey => [
  row.serverOrigin,
  row.accountId,
  row.workspaceId,
  row.mutationId,
];

function taskOf(command: QueuedTaskCommand): string | null {
  if (command.operation === 'createTask') return command.body.id;
  return 'taskId' in command ? command.taskId : null;
}

const seenOf = ({ body }: QueuedTaskCommand): number | undefined =>
  'seenRevision' in body ? body.seenRevision : undefined;

/** The commands of the same task that wait behind one, in order. */
async function waitingBehind(
  tables: Tables,
  row: TaskQueueRow,
): Promise<readonly TaskQueueRow[]> {
  const task = taskOf(row.command);
  if (task === null) return [];
  return tables.taskQueue
    .where('[serverOrigin+accountId+workspaceId]')
    .equals([row.serverOrigin, row.accountId, row.workspaceId])
    .filter(
      (later) =>
        later.sequence > row.sequence &&
        later.refusal === null &&
        !later.accepted &&
        taskOf(later.command) === task,
    )
    .sortBy('sequence');
}

async function nameRevision(
  tables: Tables,
  row: TaskQueueRow,
  seenRevision: number,
): Promise<void> {
  const command = structuredClone(row.command);
  if (!('seenRevision' in command.body)) return;
  command.body.seenRevision = seenRevision;
  const digest = await Dexie.waitFor(
    taskCommandDigest(row.workspaceId, command),
  );
  await tables.taskQueue.put({ ...row, command, digest });
}

/**
 * Takes one command out of the count of the later ones, because the server
 * did not apply it. The undo of the command never counted it.
 */
export async function closeGap(
  tables: Tables,
  row: TaskQueueRow,
): Promise<void> {
  if (seenOf(row.command) === undefined) return;
  for (const later of await waitingBehind(tables, row)) {
    const seen = seenOf(later.command);
    if (
      seen !== undefined &&
      seen > 1 &&
      later.follows !== row.mutationId &&
      later.sequence > (row.uncountedTo ?? 0)
    )
      await nameRevision(tables, later, seen - 1);
  }
}

/**
 * Corrects the count of a new command, whose task can be on the screen for a
 * long time. In that time the server can refuse a change that the revision
 * counts, and another device can use its revision.
 */
export async function countSeen(
  tables: Tables,
  row: TaskQueueRow,
  counted: readonly string[],
): Promise<void> {
  const seen = seenOf(row.command);
  if (seen === undefined) return;
  let read = seen - counted.length;
  let waiting = 0;
  for (const mutationId of counted) {
    const key = keyOf({ ...row, mutationId });
    const change = await tables.taskQueue.get(key);
    if (change && change.refusal === null && !change.accepted) {
      if ((change.uncountedTo ?? 0) < row.sequence) waiting += 1;
      continue;
    }
    const { revision, isAssumed } = (await tables.taskReceipts.get(key)) ?? {};
    // Without these limits, the command would state that the person saw a
    // change of another device that came before the counted one, or in its place.
    if (revision !== undefined && !isAssumed && revision <= read + 1)
      read = Math.max(read, revision);
  }
  const next = Math.max(read + waiting, 1);
  if (next !== seen) await nameRevision(tables, row, next);
}

const undosOf = async (tables: Tables, row: TaskQueueRow) =>
  (await waitingBehind(tables, row)).filter(
    ({ follows }) => follows === row.mutationId,
  );

/** The `uncountedTo` of a command that no other one counts. */
export const pausedTo = Number.MAX_SAFE_INTEGER;

/** Takes the undo of a refused command out of the count of the later ones. */
export async function pauseUndo(
  tables: Tables,
  row: TaskQueueRow,
): Promise<void> {
  for (const undo of await undosOf(tables, row)) {
    await closeGap(tables, undo);
    await tables.taskQueue.put({ ...undo, uncountedTo: pausedTo });
  }
}

/** Lets the commands after `sequence` count the undo again. */
export async function resumeUndo(
  tables: Tables,
  row: TaskQueueRow,
  sequence: number,
): Promise<void> {
  for (const undo of await undosOf(tables, row))
    await tables.taskQueue.put({ ...undo, uncountedTo: sequence });
}

/** Puts the undo of a command behind the new request of that command. */
export async function moveUndo(
  tables: Tables,
  row: TaskQueueRow,
  follows: string,
  sequence: number,
): Promise<void> {
  for (const [index, undo] of (await undosOf(tables, row)).entries()) {
    const { uncountedTo: _paused, ...rest } = undo;
    await tables.taskQueue.put({
      ...rest,
      follows,
      sequence: sequence + index + 1,
    });
  }
}

/**
 * Removes the undo of a command that the server did not apply. The undo of a
 * completion is a reopen that names it, and it has no `follows`.
 */
export async function dropUndo(
  tables: Tables,
  row: TaskQueueRow,
): Promise<void> {
  const { command } = row;
  const completionId =
    command.operation === 'completeTask' ? command.body.completionId : null;
  for (const later of await waitingBehind(tables, row))
    if (
      later.follows === row.mutationId ||
      (later.command.operation === 'reopenTask' &&
        later.command.body.completionId === completionId)
    ) {
      await tables.taskQueue.delete(keyOf(later));
      await closeGap(tables, later);
    }
}

/** What an edit states about a task, by the fields that the server compares. */
function editedFields(command: QueuedTaskCommand): readonly string[] | null {
  if (command.operation !== 'updateTask') return null;
  const change = command.body.command;
  return change.kind === 'edit' ? Object.keys(change.fields) : ['reminders'];
}

/** What the server did with one command of a task. */
export type TaskResult = {
  readonly revision: number;
  /** Whether the command raised the revision. */
  readonly isChanged: boolean;
  /** The fields that keep the change of another device. */
  readonly conflicts?: readonly string[];
};

/**
 * Gives the later commands of a task the revisions that follow the answer to
 * one command.
 *
 * A command that names a revision states that the person saw every change up to
 * it. The count of the commands before it gives the last revision that this
 * device had read then. When the server had a newer change before the answered
 * command, the person did not see that change. The later command then names the
 * new revision only for fields that the answered command edited too, because
 * the server compared these. Any other command names what the person saw, so
 * the server reports a conflict and does not replace unseen words.
 */
export async function followAnswer(
  tables: Tables,
  row: TaskQueueRow,
  { revision, isChanged, conflicts = [] }: TaskResult,
): Promise<void> {
  // Every later command names a revision that includes the creation.
  if (row.command.operation === 'createTask') return;
  const edited = editedFields(row.command)?.filter(
    (field) => !conflicts.includes(field),
  );
  const waiting = await waitingBehind(tables, row);
  for (const later of waiting) {
    const laterSeen = seenOf(later.command);
    if (laterSeen === undefined || later.follows === row.mutationId) continue;
    const counts = ({ sequence, uncountedTo = 0 }: TaskQueueRow) =>
      sequence < later.sequence && uncountedTo < later.sequence;
    const between = waiting.filter(counts).length;
    const read = laterSeen - between - (counts(row) ? 1 : 0);
    const isSeen =
      read >= revision - (isChanged ? 1 : 0) ||
      editedFields(later.command)?.every((field) => edited?.includes(field));
    const next = Math.max(isSeen ? Math.max(read, revision) : read, 1);
    if (next + between !== laterSeen)
      await nameRevision(tables, later, next + between);
  }
}

/** The later requests of one to-do, in order. */
const waitingOf = (tables: Tables, partition: TaskPartition, taskId: string) =>
  tables.taskQueue
    .where('[serverOrigin+accountId+workspaceId]')
    .equals([
      partition.serverOrigin,
      partition.accountId,
      partition.workspaceId,
    ])
    .filter(
      (row) =>
        row.refusal === null && !row.accepted && taskOf(row.command) === taskId,
    )
    .sortBy('sequence');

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
  for (const [index, row] of (
    await waitingOf(tables, partition, device.id)
  ).entries()) {
    if (row.follows !== undefined) undone.add(row.follows);
    const seen = seenOf(row.command);
    if (seen === undefined) continue;
    const next = editedFields(row.command)?.some(isUnseen)
      ? 1 + index
      : Math.max(seen + moved, 1);
    if (next !== seen) await nameRevision(tables, row, next);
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

/**
 * The task that this device last read, when it holds the change of a command
 * that failed. The server can store a change and still answer that it failed.
 */
export async function taskWithChange(
  tables: Tables,
  { serverOrigin, accountId, workspaceId, command }: TaskQueueRow,
): Promise<Task | null> {
  if (!('taskId' in command)) return null;
  const partition = [serverOrigin, accountId, workspaceId] as const;
  const task = (await tables.tasks.get([...partition, command.taskId]))?.task;
  if (task === undefined) return null;
  if (command.operation === 'completeTask') {
    const { completionId } = command.body;
    return (await tables.completions.get([...partition, completionId]))
      ? task
      : null;
  }
  return holdsChange(task, command) ? task : null;
}

function holdsChange(task: Task, command: QueuedTaskCommand): boolean {
  if (command.operation === 'trashTask')
    return task.trashToken === command.body.trashToken;
  if (
    command.operation !== 'updateTask' ||
    command.body.command.kind !== 'edit' ||
    task.revision <= (command.body.seenRevision ?? 0)
  )
    return false;
  const held = new Map<string, unknown>(Object.entries(task));
  return Object.entries(command.body.command.fields).every(
    ([field, value]) =>
      field !== 'source' &&
      JSON.stringify(held.get(field)) === JSON.stringify(value),
  );
}
