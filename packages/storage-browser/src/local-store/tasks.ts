import {
  LocalStorageError,
  taskCommandDigest,
  type QueuedTaskCommand,
  type SettledAnswer,
  type TaskQueueEntry,
  type TaskQueueStore,
} from '@tidynotebook/sync';
import type { TaskFeedRecord } from '@tidynotebook/core';
import { Dexie } from 'dexie';
import { guard, type TaskRow, type Tables } from '../database.ts';
import type { keepLostAnswers } from './lost-tasks.ts';
import type { LocalStoreContext } from './shared.ts';
import { createTaskEnqueue } from './task-enqueue.ts';
import {
  appliedRevision,
  askTaskAgain,
  releaseFollowing,
} from './task-follow.ts';
import {
  closeGap,
  countSeen,
  dropUndo,
  followAnswer,
  knownFields,
  moveUndo,
  pausedTo,
  pauseUndo,
  resumeUndo,
  taskWithChange,
  unseenBy,
  type TaskKey,
} from './task-gaps.ts';
import type { TaskPartition } from './task-mirror.ts';

const partitionIndex = '[serverOrigin+accountId+workspaceId]';
const openList = 'open';

function queuedTasks(tables: Tables, partition: TaskPartition) {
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

export async function confirmTaskAnswers(
  tables: Tables,
  partition: TaskPartition,
  entries: readonly TaskQueueEntry[],
) {
  if (entries.length === 0) return 0;
  const digests = new Map(entries.map((row) => [row.mutationId, row.digest]));
  return queuedTasks(tables, partition)
    .filter(
      (row) => !!row.accepted && digests.get(row.mutationId) === row.digest,
    )
    .delete();
}

async function confirmTaskFeed(
  tables: Tables,
  partition: TaskPartition,
  records: readonly TaskFeedRecord[],
) {
  const revisions = new Map<string, number>();
  const purged = new Set<string>();
  for (const record of records) {
    if (record.kind === 'task')
      revisions.set(record.task.id, record.task.revision);
    if (record.kind === 'task_purge') purged.add(record.taskId);
  }
  if (revisions.size === 0 && purged.size === 0) return 0;
  return queuedTasks(tables, partition)
    .filter(({ accepted }) => {
      if (!accepted) return false;
      if ('task' in accepted)
        return (
          purged.has(accepted.task.id) ||
          (revisions.get(accepted.task.id) ?? 0) >= accepted.task.revision
        );
      if ('taskIds' in accepted)
        return accepted.taskIds.every((id) => purged.has(id));
      return purged.has(accepted.taskId);
    })
    .delete();
}

/** What one page of the feed says about the accepted commands. */
type PageAnswers = {
  readonly records: readonly TaskFeedRecord[];
  /** The commands that the server accepted before it gave an empty page. */
  readonly answers: readonly TaskQueueEntry[];
  /** Keeps the state of the ones that the feed did not bring. */
  readonly keepLost: typeof keepLostAnswers | undefined;
};

/** Removes the accepted commands that need no wait any more. */
export async function confirmPage(
  tables: Tables,
  partition: TaskPartition,
  { records, answers, keepLost }: PageAnswers,
): Promise<number> {
  const matched = await confirmTaskFeed(tables, partition, records);
  await keepLost?.(tables, partition, answers);
  return matched + (await confirmTaskAnswers(tables, partition, answers));
}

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
    return;
  }
  const previous = await lastCommand(tables, key);
  const taken =
    follows === undefined
      ? undefined
      : await tables.taskQueue.get([
          serverOrigin,
          accountId,
          workspaceId,
          follows,
        ]);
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
    ...(taken?.refusal && { uncountedTo: pausedTo }),
  };
  const unseen = counted ? await unseenBy(tables, row, counted) : [];
  const added = { ...row, ...(unseen.length > 0 && { unseen }) };
  await tables.taskQueue.add(added);
  if (follows === undefined) await countSeen(tables, added, counted ?? []);
}

/** Repeats a refused command, replaces it, or drops it. */
async function resolveRefused(
  ctx: LocalStoreContext,
  key: TaskKey,
  replacement: QueuedTaskCommand | null,
  digest: string | null,
): Promise<void> {
  const { tables } = ctx;
  const [serverOrigin, accountId, workspaceId, mutationId] = key;
  const row = await tables.taskQueue.get(key);
  if (!row || row.refusal === null) return;
  const { sequence: last = row.sequence } =
    (await lastCommand(tables, [serverOrigin, accountId, workspaceId])) ?? {};
  if (replacement?.body.mutationId === mutationId) {
    if (row.failed === undefined || row.digest !== digest)
      throw new LocalStorageError(
        'aborted',
        'Use a new mutation ID to apply the command again.',
      );
    const { failed: _tries, ...fresh } = row;
    await tables.taskReceipts.delete(key);
    await tables.taskQueue.put({ ...fresh, refusal: null, uncountedTo: last });
    await resumeUndo(tables, row, last);
    return;
  }
  await tables.taskQueue.delete(key);
  if (replacement && digest) {
    await insertCommand(ctx, accountId, workspaceId, replacement, digest, {
      // The later commands of a task wait for its creation.
      ...(row.command.operation === 'createTask' && { place: row.sequence }),
    });
    await moveUndo(tables, row, replacement.body.mutationId, last + 1);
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
  });
  // No later command counted this one while it waited in Needs attention.
  const uncounted = { ...row, uncountedTo: pausedTo };
  // The task can also hold a newer change of another device.
  const isChanged =
    'seenRevision' in row.command.body &&
    revision === (row.command.body.seenRevision ?? 0) + 1;
  await followAnswer(tables, uncounted, { revision, isChanged });
  await resumeUndo(tables, row, last);
}

const resolveInTurn = (
  ctx: LocalStoreContext,
  key: TaskKey,
  replacement: QueuedTaskCommand | null,
  digest: string | null,
) => {
  const { taskQueue, taskReceipts, tasks, completions } = ctx.tables;
  return ctx.db.transaction(
    'rw',
    [taskQueue, taskReceipts, tasks, completions],
    async () => resolveRefused(ctx, key, replacement, digest),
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
  const revision = appliedRevision(accepted);
  const isChanged = 'task' in answer && answer.kind !== 'unchanged';
  const result =
    'task' in answer
      ? {
          revision: answer.task.revision,
          isChanged,
          conflicts: 'conflicts' in answer ? answer.conflicts : [],
        }
      : null;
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
    await pauseUndo(tables, row);
  } else if (accepted)
    await tables.taskQueue.put({ ...answered, accepted, acceptedAt: nowIso() });
  if (refusal !== null && !isChanged) await closeGap(tables, row, known);
  else if (result) await followAnswer(tables, row, result);
}

/** What the queue does for a server that lost to-dos. */
function lossesOnDemand(
  ctx: LocalStoreContext,
): Pick<TaskQueueStore, 'lost' | 'settleLost' | 'showServed' | 'askAgain'> {
  const load = () =>
    guard('loading the code for lost tasks', () => import('./lost-tasks.ts'));
  return {
    askAgain: askTaskAgain.bind(null, ctx),
    async lost(...args) {
      return (await load()).readLostTasks(ctx, ...args);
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
    async resolve(accountId, workspaceId, mutationId, input) {
      const replacement = input && structuredClone(input);
      const digest =
        replacement && (await taskCommandDigest(workspaceId, replacement));
      const key: TaskKey = [serverOrigin, accountId, workspaceId, mutationId];
      await guard('resolving a refused task command', () =>
        resolveInTurn(ctx, key, replacement, digest),
      );
      changed(accountId, workspaceId);
    },
  };
}
