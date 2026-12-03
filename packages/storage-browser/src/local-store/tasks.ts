import {
  LocalStorageError,
  taskCommandDigest,
  type QueuedTaskCommand,
  type TaskQueueStore,
} from '@notesapp/sync';
import { guard } from '../database.ts';
import type { LocalStoreContext } from './shared.ts';

const partitionIndex = '[serverOrigin+accountId+workspaceId]';
export function createTaskQueue(ctx: LocalStoreContext): TaskQueueStore {
  const { serverOrigin, db, tables } = ctx;
  const changed = (accountId: string, workspaceId: string) =>
    ctx.publish({ accountId, workspaceId, fileId: null, kind: 'queue' });
  async function insert(
    accountId: string,
    workspaceId: string,
    command: QueuedTaskCommand,
    digest: string,
  ) {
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
      sequence: (previous?.sequence ?? 0) + 1,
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
  async function enqueueBatch(
    accountId: string,
    workspaceId: string,
    inputs: readonly QueuedTaskCommand[],
  ) {
    if (inputs.length === 0) return;
    const commands = await Promise.all(
      structuredClone(inputs).map(async (command) => ({
        command,
        digest: await taskCommandDigest(workspaceId, command),
      })),
    );
    await guard('storing task commands', () =>
      db.transaction('rw', tables.taskQueue, tables.taskReceipts, async () => {
        for (const { command, digest } of commands)
          await insert(accountId, workspaceId, command, digest);
      }),
    );
    changed(accountId, workspaceId);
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
        db.transaction('r', tables.tasks, tables.taskLists, async () => {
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
        }),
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
    list(accountId, workspaceId) {
      return guard('reading queued task commands', () =>
        tables.taskQueue
          .where(partitionIndex)
          .equals([serverOrigin, accountId, workspaceId])
          .sortBy('sequence'),
      );
    },
    read(accountId, workspaceId) {
      const key = [serverOrigin, accountId, workspaceId];
      return guard('reading local tasks', () =>
        db.transaction('r', tables.tasks, tables.completions, async () => ({
          tasks: (
            await tables.tasks.where(partitionIndex).equals(key).toArray()
          ).map((row) => row.task),
          completions: (
            await tables.completions.where(partitionIndex).equals(key).toArray()
          ).map((row) => row.completion),
        })),
      );
    },
    enqueue(accountId, workspaceId, input) {
      return enqueueBatch(accountId, workspaceId, [input]);
    },
    enqueueBatch,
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
            if (!row || row.digest !== entry.digest || row.refusal !== null)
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
            else await tables.taskQueue.delete(key);
          },
        ),
      );
      changed(accountId, workspaceId);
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
            if (replacement && digest)
              await insert(accountId, workspaceId, replacement, digest);
            await tables.taskQueue.delete(key);
          },
        ),
      );
      changed(accountId, workspaceId);
    },
  };
}
