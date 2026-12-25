/**
 * What the person saw of the task fields that a queued command edits.
 *
 * The server refuses an edit of a field that changed after the revision that
 * the command names. So a command must name no revision that holds a value of
 * another device that the person did not see. Each waiting edit keeps, for
 * each of its fields, the last revision whose value the person saw. It names
 * the lowest of them.
 *
 * A waiting change hides the newer values of its fields on the screen. An edit
 * on top of it saw only what that change saw. The number of a field goes up in
 * two cases only:
 *
 * - The server took an earlier change of the field that the screen of this edit
 *   showed, and the person had seen every value that this change replaced.
 * - The number is the revision directly before an earlier change of other
 *   fields, so no other device wrote between. A completion also changes the
 *   deadline and the checks of the steps, so the screen must have shown it.
 *
 * When this device cannot tell what the person saw, the number is low. The
 * change then goes to Needs attention, and no value is replaced.
 *
 * A command waits for the ones before it, so a command that gets another
 * revision here was never sent.
 */
import {
  lowestSeen,
  taskCommandDigest,
  type QueuedTaskCommand,
  type TaskQueueEntry,
} from '@tidynotebook/sync';
import type { Task } from '@tidynotebook/core';
import { Dexie } from 'dexie';
import type { Tables } from '../database.ts';
import type { TaskPartition } from './task-mirror.ts';

export type TaskQueueRow = TaskQueueEntry &
  TaskPartition & {
    /**
     * Only in a row of an earlier version of the app. The later commands up to
     * this place in the queue do not count this one.
     */
    readonly uncountedTo?: number;
  };
type Seen = Pick<TaskQueueRow, 'command' | 'seen'>;

export type TaskKey = [string, string, string, string];

/** The last revision whose value the person saw, for each field. */
export type SeenFields = Readonly<Partial<Record<string, number>>>;

const keyOf = (row: TaskQueueRow, mutationId = row.mutationId): TaskKey => [
  row.serverOrigin,
  row.accountId,
  row.workspaceId,
  mutationId,
];

/** Where the note of a return of one to-do stands between the receipts. */
const returnKey = (partition: TaskPartition, taskId: string): TaskKey => [
  partition.serverOrigin,
  partition.accountId,
  partition.workspaceId,
  `return:${taskId}`,
];

/** What a server that came back from a backup did with one to-do. */
export type TaskReturn = {
  /** The revision that the device knew, and the one that the server gave. */
  readonly from: number;
  readonly to: number;
  /**
   * The fields that keep the value that the server had, each with the last
   * revision that did not show that value to the person.
   */
  readonly kept: ReadonlyMap<string, number>;
};

/**
 * What a number from before a return is worth after it. A number below the
 * known revision never saw the state that came back, and a higher one is of
 * the server.
 */
export function sinceReturn(
  { from, to, kept }: TaskReturn,
  revision: number,
  field?: string,
): number {
  if (field !== undefined && revision <= (kept.get(field) ?? 0)) return 1;
  if (revision > from) return revision;
  return revision === from ? to : Math.max(Math.min(revision, to - 1), 1);
}

/**
 * Notes a return for the screens that were open before it. The numbers of a
 * server that gave a lower revision tell nothing, so no note is made then.
 */
export async function noteReturn(
  tables: Tables,
  partition: TaskPartition,
  taskId: string,
  { from, to, kept }: TaskReturn,
): Promise<void> {
  const key = returnKey(partition, taskId);
  const last = await tables.taskReceipts.get(key);
  if (to < from) {
    await tables.taskReceipts.delete(key);
    return;
  }
  const [serverOrigin, accountId, workspaceId, mutationId] = key;
  await tables.taskReceipts.put({
    serverOrigin,
    accountId,
    workspaceId,
    mutationId,
    digest: '',
    result: 'returned',
    revision: to,
    returnedFrom: from,
    known: { ...last?.known, ...Object.fromEntries(kept) },
  });
}

/** How to read a number that a screen or a receipt has for a task. */
export async function readerOf(
  tables: Tables,
  row: TaskPartition & Pick<TaskQueueRow, 'command'>,
): Promise<(revision: number, field?: string) => number> {
  const task = taskOf(row.command);
  const note = task && (await tables.taskReceipts.get(returnKey(row, task)));
  if (!note || note.returnedFrom === undefined || note.revision === undefined)
    return (revision) => revision;
  const back: TaskReturn = {
    from: note.returnedFrom,
    to: note.revision,
    kept: new Map(
      Object.entries(note.known ?? {}).map(([field, last = 0]) => [
        field,
        last,
      ]),
    ),
  };
  return (revision, field) => sinceReturn(back, revision, field);
}

function taskOf(command: QueuedTaskCommand): string | null {
  if (command.operation === 'createTask') return command.body.id;
  return 'taskId' in command ? command.taskId : null;
}

/** The fields of an edit, which the server compares with the named revision. */
function comparedFields({
  operation,
  body,
}: QueuedTaskCommand): readonly string[] {
  if (operation !== 'updateTask') return [];
  const { command } = body;
  return command.kind === 'edit' ? Object.keys(command.fields) : ['reminders'];
}

export const eachField = (
  { command }: Pick<TaskQueueRow, 'command'>,
  seen: (field: string) => number,
): SeenFields =>
  Object.fromEntries(
    comparedFields(command).map((field) => [field, seen(field)]),
  );

/** A command with no waiting one before it names what the person saw. */
const seenBy = ({ command: { body }, seen }: Seen, field: string): number =>
  seen?.[field] ?? ('seenRevision' in body ? body.seenRevision : 1) ?? 1;

/** What the server did with one command of a task. */
export type TaskResult = {
  readonly revision: number;
  /** Whether the server answered that the command raised the revision. */
  readonly isChanged: boolean;
  /** The fields that keep the change of another device. */
  readonly conflicts?: readonly string[];
};

/** Names a revision in a command that was never sent. */
export async function named(
  row: TaskQueueRow,
  seenRevision: number,
): Promise<TaskQueueRow> {
  const command = structuredClone(row.command);
  if (
    !('seenRevision' in command.body) ||
    command.body.seenRevision === seenRevision
  )
    return row;
  command.body.seenRevision = seenRevision;
  const digest = await Dexie.waitFor(
    taskCommandDigest(row.workspaceId, command),
  );
  return { ...row, command, digest };
}

/** The command with what the person saw, and the lowest of it as its name. */
export function withSeen(
  row: TaskQueueRow,
  seen: SeenFields,
): Promise<TaskQueueRow> {
  const next = { ...row, seen };
  const lowest = lowestSeen(next);
  return lowest === undefined ? Promise.resolve(next) : named(next, lowest);
}

/**
 * The commands of one task that the server did not take, in order.
 *
 * An earlier version of the app keeps no `seen`, and a tab with it can still be
 * open. It counted the waiting commands before one in the revision that it
 * named. Without them, that revision is one that this device had read.
 */
export async function commandsOf(
  tables: Tables,
  { serverOrigin, accountId, workspaceId }: TaskPartition,
  task: string,
): Promise<readonly TaskQueueRow[]> {
  const rows = await tables.taskQueue
    .where('[serverOrigin+accountId+workspaceId]')
    .equals([serverOrigin, accountId, workspaceId])
    .filter(({ accepted, command }) => !accepted && taskOf(command) === task)
    .sortBy('sequence');
  const waiting: TaskQueueRow[] = [];
  const hiding: Record<string, number> = {};
  const current: TaskQueueRow[] = [];
  for (const one of rows) {
    const { body } = one.command;
    const isWaiting = one.refusal === null;
    let next = one;
    if (!one.seen && 'seenRevision' in body) {
      const counted = waiting.filter(
        ({ mutationId, uncountedTo = 0 }) =>
          uncountedTo < one.sequence && !one.unseen?.includes(mutationId),
      );
      const read = Math.max((body.seenRevision ?? 1) - counted.length, 1);
      const change = current.find(
        ({ mutationId }) => mutationId === one.follows,
      );
      const seen = eachField(
        one,
        (field) =>
          change?.seen?.[field] ?? Math.min(read, hiding[field] ?? read),
      );
      // It also names a change that was in Needs attention, which is known.
      const unseen = one.unseen?.filter((id) => {
        const hidden = current.find(({ mutationId }) => mutationId === id);
        return (
          hidden?.refusal === null && (hidden.uncountedTo ?? 0) < one.sequence
        );
      });
      const known = { ...one, ...(unseen && { unseen }) };
      next = isWaiting ? await withSeen(known, seen) : { ...known, seen };
      await tables.taskQueue.put(next);
    }
    current.push(next);
    if (!isWaiting) continue;
    waiting.push(next);
    for (const [field, seen = 1] of Object.entries(next.seen ?? {}))
      // A waiting reminder hides no other one.
      if (field !== 'reminders') hiding[field] = seen;
  }
  return current;
}

/** The commands of the same task as this one that the server did not take. */
async function queuedOn(
  tables: Tables,
  row: TaskQueueRow,
): Promise<readonly TaskQueueRow[]> {
  const task = taskOf(row.command);
  return task === null ? [] : commandsOf(tables, row, task);
}

/** The commands of the same task that wait behind one, in order. */
export const waitingBehind = async (tables: Tables, row: TaskQueueRow) =>
  (await queuedOn(tables, row)).filter(
    ({ refusal, sequence }) => refusal === null && sequence > row.sequence,
  );

/**
 * A new command with what the person saw. `counted` names the changes of this
 * device that its screen showed, in order. The revision that the command names
 * is the one that the screen had read, plus one for each of them.
 */
export async function asSeen(
  tables: Tables,
  row: TaskQueueRow,
  counted: readonly string[] | undefined,
): Promise<TaskQueueRow> {
  const { body } = row.command;
  if (!('seenRevision' in body)) return row;
  if (comparedFields(row.command).length === 0) return { ...row, seen: {} };
  const queued = await queuedOn(tables, row);
  const now = await readerOf(tables, row);
  if (row.follows !== undefined) {
    // An undo is on top of its change, and gets the revision of that change.
    const first = queued.find(({ mutationId }) => mutationId === row.follows);
    const known =
      first?.seen ??
      (await tables.taskReceipts.get(keyOf(row, row.follows)))?.known;
    return {
      ...row,
      seen: eachField(row, (field) => now(known?.[field] ?? 1, field)),
    };
  }
  const shown =
    counted ??
    queued
      .filter(({ refusal }) => refusal === null)
      .map(({ mutationId }) => mutationId);
  const read = Math.max((body.seenRevision ?? 1) - shown.length, 1);
  let seen = eachField(row, () => read);
  for (const mutationId of shown) {
    const waiting = queued.find((one) => one.mutationId === mutationId);
    const receipt = await tables.taskReceipts.get(keyOf(row, mutationId));
    const known = waiting ? waiting.seen : receipt?.known;
    const revision = receipt?.isAssumed ? undefined : receipt?.revision;
    const before = seen;
    seen = eachField(row, (field) => {
      // Without a record of the change, it can have hidden any value.
      if (!waiting && !receipt) return 1;
      const last = before[field] ?? 1;
      const own = known?.[field];
      // A waiting reminder hides no other one.
      if (own !== undefined)
        return field === 'reminders' ? Math.max(last, own) : own;
      return revision === last + 1 ? revision : last;
    });
  }
  const back = seen;
  seen = eachField(row, (field) => now(back[field] ?? 1, field));
  // A change in Needs attention and the undo of it are not on the screen, but
  // the person knows them.
  const parked = new Set(
    queued.flatMap(({ mutationId, refusal }) =>
      refusal === null ? [] : [mutationId],
    ),
  );
  const unseen = queued.flatMap(({ mutationId, follows = '' }) =>
    [mutationId, follows].some((id) => parked.has(id)) ||
    shown.includes(mutationId)
      ? []
      : [mutationId],
  );
  return withSeen(
    {
      ...(await named(row, read)),
      ...(unseen.length > 0 && { unseen }),
    },
    seen,
  );
}

/** What the person can know of the fields of an answered or removed command. */
export function knownFields(row: Seen, result: TaskResult | null): SeenFields {
  return eachField(row, (field) =>
    result && !result.conflicts?.includes(field)
      ? result.revision
      : seenBy(row, field),
  );
}

/**
 * Gives the commands behind one of the same task what follows from its answer.
 * They were never sent, so each of them names again what the person saw. An
 * open tab with an earlier version of the app can have changed that.
 */
export async function followAnswer(
  tables: Tables,
  waiting: readonly TaskQueueRow[],
  row: TaskQueueRow,
  result: TaskResult | null,
): Promise<void> {
  if (row.command.operation === 'createTask') return;
  const taken = result
    ? comparedFields(row.command).filter(
        (field) => !result.conflicts?.includes(field),
      )
    : [];
  for (const later of waiting) {
    const isShown = !later.unseen?.includes(row.mutationId);
    const isOfOtherFields = isShown || row.command.operation === 'updateTask';
    const seen = eachField(later, (field) => {
      const last = later.seen?.[field] ?? 1;
      if (!result) return last;
      const isSeen = taken.includes(field)
        ? isShown && last >= seenBy(row, field)
        : isOfOtherFields && result.isChanged && last === result.revision - 1;
      return isSeen ? Math.max(last, result.revision) : last;
    });
    await tables.taskQueue.put(await withSeen(later, seen));
  }
}

/**
 * The command as the server must get it. An open tab with an earlier version
 * of the app can have raised its revision after an answer.
 */
export async function namedAgain(
  tables: Tables,
  key: TaskKey,
): Promise<TaskQueueRow | null> {
  const row = await tables.taskQueue.get(key);
  if (!row || row.refusal !== null || row.accepted) return null;
  const next = await withSeen(row, row.seen ?? {});
  await tables.taskQueue.put(next);
  return next;
}

/** Takes away a command that was never sent, and keeps what it hid. */
export async function removeUnsent(
  tables: Tables,
  row: TaskQueueRow,
): Promise<void> {
  // The later changes of an earlier version count this one until it goes.
  await queuedOn(tables, row);
  const { serverOrigin, accountId, workspaceId, mutationId, digest } = row;
  await tables.taskQueue.delete(keyOf(row));
  await tables.taskReceipts.put({
    serverOrigin,
    accountId,
    workspaceId,
    mutationId,
    digest,
    result: 'removed',
    known: knownFields(row, null),
  });
}

/** Puts the undo of a command behind the new request of that command. */
export async function moveUndo(
  tables: Tables,
  row: TaskQueueRow,
  { mutationId, sequence, seen }: TaskQueueRow,
): Promise<void> {
  const undos = (await waitingBehind(tables, row)).filter(
    ({ follows }) => follows === row.mutationId,
  );
  for (const [index, undo] of undos.entries())
    await tables.taskQueue.put({
      ...undo,
      seen: eachField(undo, (field) => seen?.[field] ?? 1),
      follows: mutationId,
      sequence: sequence + index + 1,
    });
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
    )
      await removeUnsent(tables, later);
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
