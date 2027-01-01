/** The accepted commands that the feed, or a wait, makes unnecessary. */
import type { TaskFeedRecord } from '@tidynotebook/core';
import type { TaskQueueEntry } from '@tidynotebook/sync';
import type { Tables } from '../database.ts';
import type { keepLostAnswers } from './lost-tasks.ts';
import type { TaskPartition } from './task-mirror.ts';
import { queuedTasks } from './tasks.ts';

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
