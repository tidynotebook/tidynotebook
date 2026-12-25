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

/** The fields of an edit, which the server compares with the named revision. */
function comparedFields({
  operation,
  body,
}: QueuedTaskCommand): readonly string[] {
  if (operation !== 'updateTask') return [];
  const { command } = body;
  return command.kind === 'edit' ? Object.keys(command.fields) : ['reminders'];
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
 * The last revision whose value of a field the person can know, for each field
 * of an answered edit.
 */
export type KnownFields = Readonly<Partial<Record<string, number>>>;

/**
 * What the person can know of the fields of an answered edit.
 *
 * While an edit waits, the screen shows its value and hides a newer one of
 * another device. The feed can bring that newer value at any time, and the
 * revision of the task then includes it. So a later edit of the same field can
 * state at most the revision that the answered one gave the field. When the
 * server did not take it, the limit is the revision that the answered one named,
 * or the one that an earlier change of the same screen gave the field.
 *
 * A waiting reminder hides no other one, so it sets no limit.
 */
export function knownFields(
  { command, confirmed = {} }: Pick<TaskQueueRow, 'command' | 'confirmed'>,
  result: TaskResult | null,
): KnownFields {
  const seen = seenOf(command);
  return Object.fromEntries(
    comparedFields(command).flatMap((field) => {
      if (field === 'reminders') return [];
      if (result && !result.conflicts?.includes(field))
        return [[field, result.revision]];
      if (seen === undefined) return [];
      const known = Math.max(seen, confirmed[field] ?? 0);
      // The answered edit itself made the next revision with its other fields.
      const isNext = result?.isChanged && result.revision === known + 1;
      return [[field, isNext ? result.revision : known]];
    }),
  );
}

/** The last revision that a later edit of the known fields can name. */
const lastKnown = (command: QueuedTaskCommand, known: KnownFields) =>
  Math.min(...comparedFields(command).map((field) => known[field] ?? Infinity));

/** The commands of one task that the server did not take, in order. */
const commandsOf = (
  tables: Tables,
  { serverOrigin, accountId, workspaceId }: TaskPartition,
  taskId: string,
): Promise<readonly TaskQueueRow[]> =>
  tables.taskQueue
    .where('[serverOrigin+accountId+workspaceId]')
    .equals([serverOrigin, accountId, workspaceId])
    .filter(({ accepted, command }) => !accepted && taskOf(command) === taskId)
    .sortBy('sequence');

/** The commands of one task that have no answer, in order. */
export const waitingOf = async (
  tables: Tables,
  partition: TaskPartition,
  taskId: string,
): Promise<readonly TaskQueueRow[]> =>
  (await commandsOf(tables, partition, taskId)).filter(
    ({ refusal }) => refusal === null,
  );

/** The commands of the same task as this one that the server did not take. */
async function queuedOn(
  tables: Tables,
  row: TaskQueueRow,
): Promise<readonly TaskQueueRow[]> {
  const task = taskOf(row.command);
  return task === null ? [] : commandsOf(tables, row, task);
}

/** The commands of the same task that wait behind one, in order. */
const waitingBehind = async (tables: Tables, row: TaskQueueRow) =>
  (await queuedOn(tables, row)).filter(
    ({ refusal, sequence }) => refusal === null && sequence > row.sequence,
  );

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

/** Whether the revision that a later command names includes this one. */
const isCountedBy = (
  { sequence, mutationId, uncountedTo = 0 }: TaskQueueRow,
  later: TaskQueueRow,
) =>
  sequence < later.sequence &&
  uncountedTo < later.sequence &&
  !later.unseen?.includes(mutationId);

/**
 * Takes one command out of the count of the later ones, because the server
 * did not apply it. The undo of the command never counted it.
 */
export async function closeGap(
  tables: Tables,
  row: TaskQueueRow,
  known: KnownFields = {},
): Promise<void> {
  if (seenOf(row.command) === undefined) return;
  const waiting = await waitingBehind(tables, row);
  for (const later of waiting) {
    const seen = seenOf(later.command);
    if (
      seen === undefined ||
      later.follows === row.mutationId ||
      !isCountedBy(row, later)
    )
      continue;
    const between = waiting.filter((one) => isCountedBy(one, later)).length;
    const read = Math.min(seen - between - 1, lastKnown(later.command, known));
    const next = Math.max(read, 1) + between;
    if (next !== seen) await nameRevision(tables, later, next);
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
  const limits = new Map<string, number>();
  for (const mutationId of counted) {
    const key = keyOf({ ...row, mutationId });
    const change = await tables.taskQueue.get(key);
    if (change && change.refusal === null && !change.accepted) {
      if ((change.uncountedTo ?? 0) < row.sequence) waiting += 1;
      continue;
    }
    const {
      revision,
      isAssumed,
      known = {},
    } = (await tables.taskReceipts.get(key)) ?? {};
    // Without these limits, the command would state that the person saw a
    // change of another device that came before the counted one, or in its place.
    if (revision !== undefined && !isAssumed) {
      if (revision <= read + 1) read = Math.max(read, revision);
      for (const [field, limit] of limits)
        if (revision === limit + 1) limits.set(field, revision);
    }
    for (const field of comparedFields(row.command)) {
      const limit = known[field];
      if (limit !== undefined) limits.set(field, limit);
    }
  }
  const next = Math.max(Math.min(read, ...limits.values()) + waiting, 1);
  if (next !== seen) await nameRevision(tables, row, next);
}

/**
 * The changes of the same task that a new command does not count. A change in
 * Needs attention is one of them, because it can go again before the command.
 */
export async function unseenBy(
  tables: Tables,
  row: TaskQueueRow,
  counted: readonly string[],
): Promise<readonly string[]> {
  return (await queuedOn(tables, row))
    .filter(({ mutationId }) => !counted.includes(mutationId))
    .map(({ mutationId }) => mutationId);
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

/**
 * Keeps in a waiting command which revision an answer gave to its fields. The
 * fields of the answers directly before it have that revision too, because no
 * other device made a revision between them.
 */
function withConfirmed(
  later: TaskQueueRow,
  fields: readonly string[],
  { revision, isChanged }: TaskResult,
): TaskQueueRow {
  const confirmed: Record<string, number> = {};
  for (const [field, known = 0] of Object.entries(later.confirmed ?? {}))
    confirmed[field] = isChanged && known === revision - 1 ? revision : known;
  for (const field of fields) confirmed[field] = revision;
  return Object.keys(confirmed).length > 0 ? { ...later, confirmed } : later;
}

/**
 * Gives the later commands of a task the revisions that follow the answer to
 * one command.
 *
 * A command that names a revision states that the person saw every change up to
 * it. The count of the commands before it gives the last revision that this
 * device had read then. When the server had a newer change before the answered
 * command, the person did not see that change. The later command then names the
 * new revision only for fields that the answered command edited too, because
 * the server compared these, or that the answers directly before it edited. Any
 * other command names what the person saw, so the server reports a conflict and
 * does not replace unseen words. That is also so for a change from a screen that
 * is older than what the answered command read.
 */
export async function followAnswer(
  tables: Tables,
  row: TaskQueueRow,
  result: TaskResult,
): Promise<void> {
  const { revision, isChanged, conflicts = [] } = result;
  // Every later command names a revision that includes the creation.
  if (row.command.operation === 'createTask') return;
  const edited = comparedFields(row.command).filter(
    (field) => !conflicts.includes(field),
  );
  const known = knownFields(row, result);
  const waiting = await waitingBehind(tables, row);
  for (const later of waiting) {
    const laterSeen = seenOf(later.command);
    if (laterSeen === undefined || later.follows === row.mutationId) continue;
    const between = waiting.filter((one) => isCountedBy(one, later)).length;
    const isCounted = isCountedBy(row, later);
    const read = laterSeen - between - (isCounted ? 1 : 0);
    const told = isCounted ? withConfirmed(later, edited, result) : later;
    const fields = comparedFields(later.command);
    const isOlder =
      !!later.unseen?.includes(row.mutationId) &&
      read < (seenOf(row.command) ?? 0);
    const isSeen =
      read >= revision - (isChanged ? 1 : 0) ||
      (!isOlder &&
        fields.length > 0 &&
        fields.every(
          (field) =>
            edited.includes(field) || told.confirmed?.[field] === revision,
        ));
    const next = Math.min(
      isSeen ? Math.max(read, revision) : read,
      isCounted ? lastKnown(later.command, known) : Infinity,
    );
    const seen = Math.max(next, 1) + between;
    if (seen !== laterSeen) await nameRevision(tables, told, seen);
    else if (told !== later) await tables.taskQueue.put(told);
  }
}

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
