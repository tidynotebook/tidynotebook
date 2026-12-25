import { LocalStorageError } from '@tidynotebook/sync';
import type { FrozenTaskItem, TaskFeedRecord } from '@tidynotebook/core';
import type { SnapshotRow, Tables } from '../database.ts';

export type TaskPartition = {
  serverOrigin: string;
  accountId: string;
  workspaceId: string;
};
export const keyInPartition = (
  { serverOrigin, accountId, workspaceId }: TaskPartition,
  id: string,
): [string, string, string, string] => [
  serverOrigin,
  accountId,
  workspaceId,
  id,
];

const partitionIndex = '[serverOrigin+accountId+workspaceId]';

/**
 * Finds the to-dos that must stay when the `served` ones replace the rows, and
 * answers the function that writes them after that.
 */
export type LostTaskKeeper = (
  served: readonly FrozenTaskItem[],
) => Promise<() => Promise<void>>;

export async function replaceTaskMirror(
  tables: Tables,
  partition: TaskPartition,
  { token, taskCount = 0 }: Pick<SnapshotRow, 'token' | 'taskCount'>,
  keepLost?: LostTaskKeeper,
) {
  const key = [
    partition.serverOrigin,
    partition.accountId,
    partition.workspaceId,
  ];
  const staged = tables.stagedTasks
    .where('[serverOrigin+accountId+workspaceId+token]')
    .equals([...key, token]);
  const items = await staged.toArray();
  if (items.length !== taskCount)
    throw new LocalStorageError('aborted', 'The task snapshot is incomplete.');
  const writeLost = await keepLost?.(items.map(({ item }) => item));
  await tables.tasks.where(partitionIndex).equals(key).delete();
  await tables.completions.where(partitionIndex).equals(key).delete();
  for (const { item } of items) {
    await applyTaskRecord(tables, partition, item);
    for (const completion of item.completions)
      await applyTaskRecord(tables, partition, {
        kind: 'task_completion',
        completion,
      });
  }
  await writeLost?.();
  await staged.delete();
}

export function stageTaskItems(
  tables: Tables,
  partition: TaskPartition,
  token: string,
  items: readonly FrozenTaskItem[],
) {
  return tables.stagedTasks.bulkPut(
    items.map((item) => ({ ...partition, token, item })),
  );
}

export async function applyTaskRecord(
  tables: Tables,
  partition: TaskPartition,
  record: TaskFeedRecord,
) {
  const key = [
    partition.serverOrigin,
    partition.accountId,
    partition.workspaceId,
  ];
  switch (record.kind) {
    case 'task': {
      if (record.task.workspaceId !== partition.workspaceId)
        throw new LocalStorageError(
          'corrupt',
          'A task belongs to another workspace.',
        );
      const previous = await tables.tasks.get([
        partition.serverOrigin,
        partition.accountId,
        partition.workspaceId,
        record.task.id,
      ]);
      const isNewer =
        !previous || record.task.revision >= previous.task.revision;
      if (isNewer || previous.lost)
        await tables.tasks.put({
          ...previous,
          ...partition,
          task: isNewer || previous.lost?.hidden ? record.task : previous.task,
          ...(previous?.lost && {
            lost: { ...previous.lost, served: record.task },
          }),
        });
      break;
    }
    case 'task_completion':
      if (record.completion.workspaceId !== partition.workspaceId)
        throw new LocalStorageError(
          'corrupt',
          'A completion belongs to another workspace.',
        );
      await tables.completions.put({
        ...partition,
        completion: record.completion,
      });
      break;
    case 'task_reopen':
      await tables.completions.delete([
        partition.serverOrigin,
        partition.accountId,
        partition.workspaceId,
        record.completionId,
      ]);
      break;
    case 'task_purge':
      await tables.tasks.delete([
        partition.serverOrigin,
        partition.accountId,
        partition.workspaceId,
        record.taskId,
      ]);
      await tables.completions
        .where('[serverOrigin+accountId+workspaceId+completion.taskId]')
        .equals([...key, record.taskId])
        .delete();
      break;
  }
}
