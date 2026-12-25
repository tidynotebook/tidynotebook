import {
  LocalStorageError,
  taskCommandDigest,
  type QueuedTaskCommand,
  type SettledAnswer,
  type TaskQueueEntry,
  type TaskQueueStore,
} from '@tidynotebook/sync';
import { Dexie } from 'dexie';
import { guard, type TaskRow, type Tables } from '../database.ts';
import { lostTaskRows } from './lost-task-rows.ts';
import type { LocalStoreContext } from './shared.ts';
import { createTaskEnqueue } from './task-enqueue.ts';
import { releaseFollowing } from './task-follow.ts';
import {
  asSeen,
  dropUndo,
  followAnswer,
  knownFields,
  moveUndo,
  taskWithChange,
  waitingBehind,
  type TaskKey,
} from './task-seen.ts';
import type { TaskPartition } from './task-mirror.ts';

const partitionIndex = '[serverOrigin+accountId+workspaceId]';
const openList = 'open';

export function queuedTasks(tables: Tables, partition: TaskPartition) {
  const { serverOrigin, accountId, workspaceId } = partition;
  return tables.taskQueue
    .where(partitionIndex)
    .equals([serverOrigin, accountId, workspaceId]);
}

/** Whether the list shows a to-do. The server can have lost a hidden one. */
const isShown = ({ lost }: TaskRow): boolean =>
  lost?.hidden === undefined || lost.served !== undefined;

/** The command at the end of the queue of one partition. */
const lastCommand = (tables: Tables, key: readonly string[]) =>
  tables.taskQueue
    .where('[serverOrigin+accountId+workspaceId+sequence]')
    .between([...key, 0], [...key, Number.MAX_SAFE_INTEGER], true, true)
    .last();

/**
 * Adds one command to the queue, at the end or at a free `place`. The caller
 * opens the transaction.
 */
async function insertCommand(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  command: QueuedTaskCommand,
  digest: string,
  {
    place,
    follows,
    counted,
  }: {
    place?: number;
    follows?: string | undefined;
    counted?: readonly string[] | undefined;
  } = {},
) {
  const { serverOrigin, tables } = ctx;
  const key = [serverOrigin, accountId, workspaceId];
  const mutationId = command.body.mutationId;
  const existing =
    (await tables.taskQueue.get([
      serverOrigin,
      accountId,
      workspaceId,
      mutationId,
    ])) ??
    (await tables.taskReceipts.get([
      serverOrigin,
      accountId,
      workspaceId,
      mutationId,
    ]));
  if (existing) {
    if (existing.digest !== digest)
      throw new LocalStorageError(
        'aborted',
        'The mutation ID belongs to another command.',
      );
    return null;
  }
  const previous = await lastCommand(tables, key);
  const row = {
    serverOrigin,
    accountId,
    workspaceId,
    sequence: place ?? (previous?.sequence ?? 0) + 1,
    mutationId,
    command,
    ...(command.operation === 'createTask' && {
      createdAt: new Date(ctx.clock()).toISOString(),
    }),
    digest,
    refusal: null,
    conflicts: [],
    ...(follows !== undefined && { follows }),
  };
  const added = await asSeen(tables, row, counted);
  await tables.taskQueue.add(added);
  return added;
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

const resolveInTurn = (
  ctx: LocalStoreContext,
  key: TaskKey,
  replacement: QueuedTaskCommand | null,
  digest: string | null,
  counted: readonly string[] | undefined,
) => {
  const { taskQueue, taskReceipts, tasks, completions } = ctx.tables;
  return ctx.db.transaction(
    'rw',
    [taskQueue, taskReceipts, tasks, completions],
    async () => resolveRefused(ctx, key, replacement, digest, counted),
  );
};

/** Stores the answer to one command, and corrects the ones behind it. */
async function storeAnswer(
  { tables, nowIso }: Pick<LocalStoreContext, 'tables' | 'nowIso'>,
  row: TaskQueueEntry & TaskPartition,
  answer: SettledAnswer,
): Promise<void> {
  const refusal =
    'kind' in answer && answer.kind === 'refused'
      ? answer.reason
      : 'conflicts' in answer && answer.conflicts.length > 0
        ? 'field_conflict'
        : null;
  const accepted =
    refusal !== null || ('kind' in answer && answer.kind === 'refused')
      ? undefined
      : answer;
  const isChanged = 'task' in answer && answer.kind !== 'unchanged';
  const revision = accepted && isChanged ? answer.task.revision : undefined;
  const result =
    'task' in answer
      ? {
          revision: answer.task.revision,
          isChanged,
          conflicts: 'conflicts' in answer ? answer.conflicts : [],
        }
      : null;
  // The later changes of an earlier version count this one until its answer.
  const waiting = await waitingBehind(tables, row);
  const known = knownFields(row, result);
  await tables.taskReceipts.put({
    serverOrigin: row.serverOrigin,
    accountId: row.accountId,
    workspaceId: row.workspaceId,
    mutationId: row.mutationId,
    digest: row.digest,
    result: 'kind' in answer ? answer.kind : 'emptied',
    ...(revision !== undefined && { revision }),
    known,
  });
  const { failed: _tries, ...answered } = row;
  if (refusal !== null) {
    await tables.taskQueue.put({
      ...answered,
      refusal,
      conflicts: 'conflicts' in answer ? answer.conflicts : [],
      ...('failed' in answer && answer.failed && { failed: answer.failed }),
    });
  } else if (accepted)
    await tables.taskQueue.put({ ...answered, accepted, acceptedAt: nowIso() });
  await followAnswer(tables, waiting, row, result);
}

/**
 * What the queue does for a server that lost to-dos. The code loads on demand,
 * so a device that knows of no loss goes on when it does not load.
 */
function lossesOnDemand(
  ctx: LocalStoreContext,
): Pick<TaskQueueStore, 'lost' | 'settleLost' | 'showServed' | 'askAgain'> {
  const load = () =>
    guard('loading the code for lost tasks', () => import('./lost-tasks.ts'));
  const knowsLoss = (accountId: string, workspaceId: string) =>
    guard(
      'looking for lost tasks',
      async () =>
        (
          await lostTaskRows(
            ctx.tables,
            ctx.serverOrigin,
            accountId,
            workspaceId,
          )
        ).length > 0,
    );
  return {
    async askAgain(accountId, workspaceId, ...args) {
      const code = await load().catch(async (error: unknown) => {
        if (await knowsLoss(accountId, workspaceId)) throw error;
        return null;
      });
      return code === null
        ? false
        : code.askTaskAgain(ctx, accountId, workspaceId, ...args);
    },
    async lost(accountId, workspaceId) {
      return (await knowsLoss(accountId, workspaceId))
        ? (await load()).readLostTasks(ctx, accountId, workspaceId)
        : [];
    },
    async settleLost(...args) {
      await (await load()).settleLostTasks(ctx, ...args);
    },
    async showServed(...args) {
      await (await load()).showServedTasks(ctx, ...args);
    },
  };
}

export function createTaskQueue(ctx: LocalStoreContext): TaskQueueStore {
  const { serverOrigin, db, tables } = ctx;
  const viewsInTurn = new Map<string, ReturnType<TaskQueueStore['readView']>>();
  const changed = (accountId: string, workspaceId: string) =>
    ctx.publish({ accountId, workspaceId, fileId: null, kind: 'queue' });
  async function readList(
    accountId: string,
    workspaceId: string,
    list: string,
  ) {
    const row = await tables.taskLists.get([
      serverOrigin,
      accountId,
      workspaceId,
      list,
    ]);
    if (!row) return [];
    const tasks = await tables.tasks.bulkGet(
      row.ids.map((id) => [serverOrigin, accountId, workspaceId, id]),
    );
    return tasks.flatMap((row) => (row && isShown(row) ? [row.task] : []));
  }
  async function readTasks(key: [string, string, string]) {
    const [tasks, completions] = await Promise.all([
      tables.tasks.where(partitionIndex).equals(key).toArray(),
      tables.completions.where(partitionIndex).equals(key).toArray(),
    ]);
    return {
      tasks: tasks.filter(isShown).map((row) => row.task),
      completions: completions.map((row) => row.completion),
    };
  }
  return {
    ...lossesOnDemand(ctx),
    readMembers(accountId, workspaceId) {
      return guard(
        'reading task members',
        async () =>
          (await tables.taskMembers.get([serverOrigin, accountId, workspaceId]))
            ?.members ?? [],
      );
    },
    cacheMembers(accountId, workspaceId, members) {
      return guard('caching task members', async () => {
        await tables.taskMembers.put({
          serverOrigin,
          accountId,
          workspaceId,
          members,
        });
      });
    },
    readList(accountId, workspaceId, list) {
      return guard('reading a cached task list', () =>
        db.transaction('r', tables.tasks, tables.taskLists, async () =>
          readList(accountId, workspaceId, list),
        ),
      );
    },
    cacheList(accountId, workspaceId, list, tasks, startCursor) {
      const place = { serverOrigin, accountId, workspaceId };
      return guard('caching a task list', () =>
        db.transaction(
          'rw',
          tables.tasks,
          tables.taskLists,
          tables.cursors,
          async () => {
            const cursor = await tables.cursors.get([
              serverOrigin,
              accountId,
              workspaceId,
            ]);
            if (
              (cursor?.syncVersion === 2 ? cursor.cursor : null) !== startCursor
            )
              return;
            for (const task of tasks) {
              if (task.workspaceId !== workspaceId)
                throw new LocalStorageError(
                  'corrupt',
                  'A task belongs to another workspace.',
                );
              const row = await tables.tasks.get([
                serverOrigin,
                accountId,
                workspaceId,
                task.id,
              ]);
              if (!row || task.revision > row.task.revision)
                await tables.tasks.put({ ...row, ...place, task });
            }
            await tables.taskLists.put({
              ...place,
              list,
              ids: tasks.map((task) => task.id),
            });
          },
        ),
      );
    },
    async cacheOpenTasks(accountId, workspaceId, tasks) {
      const key: [string, string, string] = [
        serverOrigin,
        accountId,
        workspaceId,
      ];
      const written = await guard('caching the open tasks', () =>
        db.transaction(
          'rw',
          tables.tasks,
          tables.taskLists,
          tables.cursors,
          async () => {
            if ((await tables.cursors.get(key))?.syncVersion === 2)
              return false;
            if (tasks.some((task) => task.workspaceId !== workspaceId))
              throw new LocalStorageError(
                'corrupt',
                'A task belongs to another workspace.',
              );
            await tables.tasks.where(partitionIndex).equals(key).delete();
            await tables.tasks.bulkPut(
              tasks.map((task) => ({
                serverOrigin,
                accountId,
                workspaceId,
                task,
              })),
            );
            await tables.taskLists.put({
              serverOrigin,
              accountId,
              workspaceId,
              list: openList,
              ids: tasks.map((task) => task.id),
            });
            return true;
          },
        ),
      );
      if (written)
        ctx.publish({ accountId, workspaceId, fileId: null, kind: 'task' });
    },
    list(accountId, workspaceId) {
      return guard('reading queued task commands', () =>
        queuedTasks(tables, { serverOrigin, accountId, workspaceId }).sortBy(
          'sequence',
        ),
      );
    },
    read(accountId, workspaceId) {
      return guard('reading local tasks', () =>
        db.transaction('r', tables.tasks, tables.completions, async () =>
          readTasks([serverOrigin, accountId, workspaceId]),
        ),
      );
    },
    readView(accountId, workspaceId, list) {
      const key = JSON.stringify([accountId, workspaceId, list]);
      const share = Dexie.currentTransaction === null;
      const pending = share ? viewsInTurn.get(key) : undefined;
      if (pending !== undefined) return pending;
      const view = guard('reading tasks and queued changes', () =>
        db.transaction(
          'r',
          [
            tables.tasks,
            tables.completions,
            tables.taskLists,
            tables.taskQueue,
            tables.cursors,
          ],
          async () => {
            const partition = [serverOrigin, accountId, workspaceId] as const;
            const synced =
              (await tables.cursors.get([...partition]))?.syncVersion === 2;
            const opened =
              synced ||
              (await tables.taskLists.get([...partition, openList])) !==
                undefined;
            const source: 'none' | 'open' | 'synced' = synced
              ? 'synced'
              : opened
                ? 'open'
                : 'none';
            const mirror = list
              ? {
                  tasks: await readList(accountId, workspaceId, list),
                  completions: [],
                }
              : await readTasks([serverOrigin, accountId, workspaceId]);
            const queue = await queuedTasks(tables, {
              serverOrigin,
              accountId,
              workspaceId,
            }).sortBy('sequence');
            return { ...mirror, queue, source };
          },
        ),
      );
      // The list and navigation react to the same store notification.
      // A later turn can observe another write, so it starts its own read.
      if (share) {
        viewsInTurn.set(key, view);
        queueMicrotask(() => viewsInTurn.delete(key));
      }
      return view;
    },
    enqueue: createTaskEnqueue(ctx, insertCommand.bind(null, ctx), changed),
    async release(accountId, workspaceId, entry) {
      const released = await releaseFollowing(
        ctx,
        accountId,
        workspaceId,
        entry,
      );
      if (released.removed) changed(accountId, workspaceId);
      return released.entry;
    },
    async settle(accountId, workspaceId, entry, answer) {
      const key: [string, string, string, string] = [
        serverOrigin,
        accountId,
        workspaceId,
        entry.mutationId,
      ];
      await guard('saving a task command result', () =>
        db.transaction(
          'rw',
          tables.taskQueue,
          tables.taskReceipts,
          async () => {
            const row = await tables.taskQueue.get(key);
            if (
              !row ||
              row.digest !== entry.digest ||
              row.refusal !== null ||
              row.accepted
            )
              return;
            await storeAnswer(ctx, row, answer);
          },
        ),
      );
      changed(accountId, workspaceId);
    },
    noteFailedTry(accountId, workspaceId, { mutationId, digest }, failed) {
      return guard('recording a failed task command', () =>
        db.transaction('rw', tables.taskQueue, async () => {
          const row = await tables.taskQueue.get([
            serverOrigin,
            accountId,
            workspaceId,
            mutationId,
          ]);
          if (row?.digest === digest)
            await tables.taskQueue.put({ ...row, failed });
        }),
      );
    },
    async resolve(accountId, workspaceId, mutationId, input, counted) {
      const replacement = input && structuredClone(input);
      const digest =
        replacement && (await taskCommandDigest(workspaceId, replacement));
      const key: TaskKey = [serverOrigin, accountId, workspaceId, mutationId];
      await guard('resolving a refused task command', () =>
        resolveInTurn(ctx, key, replacement, digest, counted),
      );
      changed(accountId, workspaceId);
    },
  };
}
