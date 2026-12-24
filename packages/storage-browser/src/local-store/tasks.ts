import {
  LocalStorageError,
  taskCommandDigest,
  type QueuedTaskCommand,
  type TaskQueueEntry,
  type TaskQueueStore,
} from '@tidynotebook/sync';
import type { TaskFeedRecord } from '@tidynotebook/core';
import { Dexie } from 'dexie';
import { guard, type Tables } from '../database.ts';
import type { LocalStoreContext } from './shared.ts';
import type { TaskPartition } from './task-mirror.ts';

const partitionIndex = '[serverOrigin+accountId+workspaceId]';
const openList = 'open';

function queuedTasks(tables: Tables, partition: TaskPartition) {
  const { serverOrigin, accountId, workspaceId } = partition;
  return tables.taskQueue
    .where(partitionIndex)
    .equals([serverOrigin, accountId, workspaceId]);
}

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

export async function confirmTaskFeed(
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

/**
 * Adds one command to the queue, at the end or at a free place. The caller
 * opens the transaction.
 */
async function insertCommand(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  command: QueuedTaskCommand,
  digest: string,
  place?: number,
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
  const previous = await tables.taskQueue
    .where('[serverOrigin+accountId+workspaceId+sequence]')
    .between([...key, 0], [...key, Number.MAX_SAFE_INTEGER], true, true)
    .last();
  await tables.taskQueue.add({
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
  });
}

export function createTaskQueue(ctx: LocalStoreContext): TaskQueueStore {
  const { serverOrigin, db, tables } = ctx;
  const viewsInTurn = new Map<string, ReturnType<TaskQueueStore['readView']>>();
  const changed = (accountId: string, workspaceId: string) =>
    ctx.publish({ accountId, workspaceId, fileId: null, kind: 'queue' });
  const insert = insertCommand.bind(null, ctx);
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
    return tasks.flatMap((row) => (row ? [row.task] : []));
  }
  async function readTasks(key: [string, string, string]) {
    const [tasks, completions] = await Promise.all([
      tables.tasks.where(partitionIndex).equals(key).toArray(),
      tables.completions.where(partitionIndex).equals(key).toArray(),
    ]);
    return {
      tasks: tasks.map((row) => row.task),
      completions: completions.map((row) => row.completion),
    };
  }
  return {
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
                await tables.tasks.put({
                  serverOrigin,
                  accountId,
                  workspaceId,
                  task,
                });
            }
            await tables.taskLists.put({
              serverOrigin,
              accountId,
              workspaceId,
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
    async enqueue(accountId, workspaceId, input) {
      const command = structuredClone(input);
      const digest = await taskCommandDigest(workspaceId, command);
      await guard('storing task commands', () =>
        db.transaction('rw', tables.taskQueue, tables.taskReceipts, async () =>
          insert(accountId, workspaceId, command, digest),
        ),
      );
      changed(accountId, workspaceId);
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
            const refusal =
              'kind' in answer && answer.kind === 'refused'
                ? answer.reason
                : 'conflicts' in answer && answer.conflicts.length > 0
                  ? 'field_conflict'
                  : null;
            await tables.taskReceipts.put({
              serverOrigin,
              accountId,
              workspaceId,
              mutationId: entry.mutationId,
              digest: entry.digest,
              result: 'kind' in answer ? answer.kind : 'emptied',
            });
            if (refusal !== null)
              await tables.taskQueue.put({
                ...row,
                refusal,
                conflicts: 'conflicts' in answer ? answer.conflicts : [],
              });
            else if (!('kind' in answer) || answer.kind !== 'refused')
              await tables.taskQueue.put({ ...row, accepted: answer });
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
      if (replacement?.body.mutationId === mutationId)
        throw new LocalStorageError(
          'aborted',
          'Use a new mutation ID to apply the command again.',
        );
      const digest =
        replacement && (await taskCommandDigest(workspaceId, replacement));
      await guard('resolving a refused task command', () =>
        db.transaction(
          'rw',
          tables.taskQueue,
          tables.taskReceipts,
          async () => {
            const key: [string, string, string, string] = [
              serverOrigin,
              accountId,
              workspaceId,
              mutationId,
            ];
            const row = await tables.taskQueue.get(key);
            if (!row || row.refusal === null) return;
            await tables.taskQueue.delete(key);
            // The later commands of the task build on this one.
            if (replacement && digest)
              await insert(
                accountId,
                workspaceId,
                replacement,
                digest,
                row.sequence,
              );
          },
        ),
      );
      changed(accountId, workspaceId);
    },
  };
}
