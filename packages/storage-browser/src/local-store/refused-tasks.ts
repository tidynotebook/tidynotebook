/**
 * What the person does with a task command in Needs attention. The code loads
 * with that action, because the first screen does not need it.
 */
import type { Task } from '@tidynotebook/core';
import {
  LocalStorageError,
  taskCommandDigest,
  type QueuedTaskCommand,
  type TaskQueueStore,
} from '@tidynotebook/sync';
import { guard, type Tables } from '../database.ts';
import type { LocalStoreContext } from './shared.ts';
import {
  eachField,
  followAnswer,
  knownFields,
  removeUnsent,
  waitingBehind,
  type TaskKey,
  type TaskQueueRow,
} from './task-seen.ts';
import { insertCommand } from './tasks.ts';

/** Puts the undo of a command behind the new request of that command. */
async function moveUndo(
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
async function dropUndo(tables: Tables, row: TaskQueueRow): Promise<void> {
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
async function taskWithChange(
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

/** Repeats a refused command, replaces it, or drops it. */
async function resolveRefused(
  ctx: LocalStoreContext,
  key: TaskKey,
  replacement: QueuedTaskCommand | null,
  digest: string | null,
  counted: readonly string[] | undefined,
): Promise<void> {
  const { tables } = ctx;
  const [serverOrigin, accountId, workspaceId, mutationId] = key;
  const row = await tables.taskQueue.get(key);
  if (!row || row.refusal === null) return;
  // A command that got a new request keeps its row and its first ID.
  if (replacement?.body.mutationId === row.command.body.mutationId) {
    if (row.failed === undefined || row.digest !== digest)
      throw new LocalStorageError(
        'aborted',
        'Use a new mutation ID to apply the command again.',
      );
    // The later changes of an earlier version do not count this one.
    await waitingBehind(tables, row);
    const { failed: _tries, ...fresh } =
      (await tables.taskQueue.get(key)) ?? row;
    await tables.taskReceipts.delete(key);
    await tables.taskQueue.put({ ...fresh, refusal: null });
    return;
  }
  await tables.taskQueue.delete(key);
  if (replacement && digest) {
    const added = await insertCommand(
      ctx,
      accountId,
      workspaceId,
      replacement,
      digest,
      {
        counted,
        // The later commands of a task wait for its creation.
        ...(row.command.operation === 'createTask' && { place: row.sequence }),
      },
    );
    if (added) await moveUndo(tables, row, added);
    return;
  }
  if (row.command.operation === 'createTask' && !row.failed) {
    // The server never had this task. Its entry in Needs attention shows the
    // words of the waiting changes too, so they go with it.
    for (const later of await waitingBehind(tables, row))
      await removeUnsent(tables, later);
    return;
  }
  const task = row.failed ? await taskWithChange(tables, row) : null;
  if (task === null) {
    await dropUndo(tables, row);
    return;
  }
  const { revision } = task;
  await tables.taskReceipts.put({
    serverOrigin,
    accountId,
    workspaceId,
    mutationId,
    digest: row.digest,
    result: row.command.operation === 'completeTask' ? 'completed' : 'applied',
    revision,
    isAssumed: true,
    known: knownFields(row, { revision, isChanged: false }),
  });
  await followAnswer(tables, await waitingBehind(tables, row), row, {
    revision,
    isChanged: false,
  });
}

export async function resolveTask(
  ctx: LocalStoreContext,
  ...[accountId, workspaceId, mutationId, input, counted]: Parameters<
    TaskQueueStore['resolve']
  >
): Promise<void> {
  const replacement = input && structuredClone(input);
  const digest =
    replacement && (await taskCommandDigest(workspaceId, replacement));
  const key: TaskKey = [ctx.serverOrigin, accountId, workspaceId, mutationId];
  const { taskQueue, taskReceipts, tasks, completions } = ctx.tables;
  await guard('resolving a refused task command', () =>
    ctx.db.transaction(
      'rw',
      [taskQueue, taskReceipts, tasks, completions],
      async () => resolveRefused(ctx, key, replacement, digest, counted),
    ),
  );
}
