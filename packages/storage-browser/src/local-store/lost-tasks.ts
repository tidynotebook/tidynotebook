/**
 * The to-dos of this device whose newer state the server lost.
 *
 * A server that comes back from a backup has an older state of some to-dos, or
 * does not know them. The row of such a to-do keeps the state that the server
 * gave to this device, until the server answers its return. The list shows the
 * state with the higher revision.
 */
import type {
  FrozenTaskItem,
  Task,
  TaskCompletion,
  TaskReturnResult,
} from '@tidynotebook/core';
import type {
  LostTask,
  SnapshotFacts,
  TaskQueueEntry,
} from '@tidynotebook/sync';
import {
  guard,
  type LostTaskState,
  type TaskRow,
  type Tables,
} from '../database.ts';
import { markLostTasks } from './lost-task-marks.ts';
import { lostTaskRows } from './lost-task-rows.ts';
import type { LocalStoreContext } from './shared.ts';
import { keepForPerson, keepReplacedTexts } from './refused-returns.ts';
import { followReturn } from './follow-return.ts';
import {
  keyInPartition as keyOf,
  type LostTaskKeeper,
  type TaskPartition,
} from './task-mirror.ts';

export { askTaskAgain } from './ask-again.ts';

const partitionIndex = '[serverOrigin+accountId+workspaceId]';

const later = (a: string | null, b: string | null): string | null =>
  a === null || (b !== null && b > a) ? b : a;

async function currentAt(
  tables: Tables,
  { serverOrigin, accountId, workspaceId }: TaskPartition,
): Promise<string | null> {
  const cursor = await tables.cursors.get([
    serverOrigin,
    accountId,
    workspaceId,
  ]);
  return cursor?.currentAt ?? null;
}

const without = (
  rows: readonly TaskCompletion[] = [],
  others: readonly TaskCompletion[] = [],
): readonly TaskCompletion[] => {
  const ids = new Set(others.map(({ id }) => id));
  return rows.filter(({ id }) => !ids.has(id));
};

const newestFirst = (rows: readonly TaskCompletion[]) =>
  rows.toSorted(
    (a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt),
  );

const sharedOf = (rows: readonly TaskCompletion[]) => ({
  sharedIds: rows.map(({ id }) => id),
});

const newest = (task: Task, served: Task | undefined): Task =>
  served !== undefined && served.revision > task.revision ? served : task;

type HeldTask = LostTaskState & { readonly waits: boolean };

/** What this device holds, with the answers that the feed did not bring. */
class DeviceTasks {
  readonly tasks = new Map<string, HeldTask>();
  readonly completions = new Map<string, TaskCompletion>();

  addAnswer({ accepted, acceptedAt }: TaskQueueEntry, knownAt: string | null) {
    if (accepted === undefined) return;
    if (!('task' in accepted)) {
      const ids = 'taskIds' in accepted ? accepted.taskIds : [accepted.taskId];
      for (const id of ids) this.tasks.delete(id);
      return;
    }
    const { task } = accepted;
    if ((this.tasks.get(task.id)?.task.revision ?? 0) >= task.revision) return;
    this.tasks.set(task.id, {
      task,
      completionIds: [],
      knownAt: later(knownAt, acceptedAt ?? null),
      waits: false,
    });
    if (accepted.kind === 'completed')
      this.completions.set(accepted.completion.id, accepted.completion);
    if (accepted.kind === 'reopened')
      this.completions.delete(accepted.completionId);
  }

  completionsOf(): ReadonlyMap<string, readonly TaskCompletion[]> {
    return Map.groupBy(this.completions.values(), ({ taskId }) => taskId);
  }
}

/**
 * Keeps the state that the server lost when a snapshot replaces the rows.
 * `answers` holds the accepted commands that the feed did not bring. When the
 * server lost nothing now, only the to-dos that already wait stay.
 */
export const lostTaskKeeper =
  (
    tables: Tables,
    partition: TaskPartition,
    { isRestored }: SnapshotFacts,
    answers: readonly TaskQueueEntry[],
  ): LostTaskKeeper =>
  (served) =>
    keepLostTasks(tables, partition, served, isRestored ? answers : null);

/** What this device holds now, with the accepted `answers`. */
async function readDevice(
  tables: Tables,
  partition: TaskPartition,
  answers: readonly TaskQueueEntry[],
): Promise<DeviceTasks> {
  const key = [
    partition.serverOrigin,
    partition.accountId,
    partition.workspaceId,
  ];
  const at = await currentAt(tables, partition);
  const device = new DeviceTasks();
  for (const { task, lost } of await tables.tasks
    .where(partitionIndex)
    .equals(key)
    .toArray())
    device.tasks.set(task.id, {
      ...(lost ?? { task, completionIds: [], knownAt: at }),
      waits: lost !== undefined,
    });
  for (const { completion } of await tables.completions
    .where(partitionIndex)
    .equals(key)
    .toArray())
    device.completions.set(completion.id, completion);
  for (const entry of answers) device.addAnswer(entry, at);
  return device;
}

async function keepLostTasks(
  tables: Tables,
  partition: TaskPartition,
  served: readonly FrozenTaskItem[],
  answers: readonly TaskQueueEntry[] | null,
): Promise<() => Promise<void>> {
  const device = await readDevice(tables, partition, answers ?? []);
  const servedTasks = new Map(served.map(({ task }) => [task.id, task]));
  const servedCompletions = Map.groupBy(
    served.flatMap((item) => item.completions),
    ({ taskId }) => taskId,
  );
  const completionsOf = device.completionsOf();
  const rows: TaskRow[] = [];
  const kept: TaskCompletion[] = [];
  for (const {
    waits,
    served: _older,
    sentIds: _sent,
    ...lost
  } of device.tasks.values()) {
    const { task } = lost;
    // A to-do in Trash is not sent again.
    if ((answers === null && !waits) || task.trashedAt !== null) continue;
    const now = servedTasks.get(task.id);
    const ours = [
      ...(completionsOf.get(task.id) ?? []),
      ...(lost.hidden ?? []),
    ];
    const theirs = servedCompletions.get(task.id) ?? [];
    const completions = without(ours, theirs);
    // Later snapshots can hold completions that this device did not see.
    const had = new Set(
      waits
        ? [...lost.completionIds, ...(lost.sharedIds ?? [])]
        : ours.map(({ id }) => id),
    );
    const reopenedIds = new Set([
      ...(lost.reopenedIds ?? []),
      ...(answers === null ? [] : without(theirs, ours).map(({ id }) => id)),
    ]);
    if (
      now !== undefined &&
      completions.length === 0 &&
      JSON.stringify(now) === JSON.stringify(task)
    )
      continue;
    if (!lost.hidden) kept.push(...completions);
    rows.push({
      ...partition,
      task: lost.hidden ? (now ?? task) : newest(task, now),
      lost: {
        ...lost,
        completionIds: completions.map(({ id }) => id),
        ...sharedOf(theirs.filter(({ id }) => had.has(id))),
        ...(reopenedIds.size > 0 && { reopenedIds: [...reopenedIds] }),
        ...(lost.hidden && { hidden: completions }),
        ...(now && { served: now }),
      },
    });
  }
  return async () => {
    await tables.tasks.bulkPut(rows);
    if (rows.length > 0) await markLostTasks(tables, partition);
    await tables.completions.bulkPut(
      kept.map((completion) => ({ ...partition, completion })),
    );
  };
}

const taskCompletions = (
  tables: Tables,
  partition: TaskPartition,
  taskId: string,
) =>
  tables.completions
    .where('[serverOrigin+accountId+workspaceId+completion.taskId]')
    .equals(keyOf(partition, taskId));

/** The completions of a to-do after a command whose answer the server lost. */
async function completionsAfter(
  tables: Tables,
  partition: TaskPartition,
  accepted: Extract<
    NonNullable<TaskQueueEntry['accepted']>,
    { readonly task: Task }
  >,
  lost: LostTaskState | undefined,
): Promise<Pick<LostTaskState, 'completionIds' | 'sharedIds' | 'reopenedIds'>> {
  const { sharedIds = [] } =
    lost ??
    sharedOf(
      (
        await taskCompletions(tables, partition, accepted.task.id).toArray()
      ).map(({ completion }) => completion),
    );
  const { completionIds = [], reopenedIds = [] } = lost ?? {};
  const others = (ids: readonly string[], one: string) =>
    ids.filter((id) => id !== one);
  if (accepted.kind === 'completed') {
    const { completion } = accepted;
    await tables.completions.put({ ...partition, completion });
    return {
      completionIds: [...others(completionIds, completion.id), completion.id],
      sharedIds,
      reopenedIds: others(reopenedIds, completion.id),
    };
  }
  if (accepted.kind === 'reopened') {
    const { completionId } = accepted;
    await tables.completions.delete(keyOf(partition, completionId));
    return {
      completionIds: others(completionIds, completionId),
      sharedIds: others(sharedIds, completionId),
      reopenedIds: [...others(reopenedIds, completionId), completionId],
    };
  }
  return { completionIds, sharedIds, reopenedIds };
}

/**
 * Keeps the state of accepted commands that an empty page of the feed did not
 * bring. The server accepted them before the read, so it lost them since.
 */
export async function keepLostAnswers(
  tables: Tables,
  partition: TaskPartition,
  answers: readonly TaskQueueEntry[],
): Promise<void> {
  const at = await currentAt(tables, partition);
  for (const { mutationId, accepted, acceptedAt } of answers) {
    if (accepted === undefined || !('task' in accepted)) continue;
    if (!(await tables.taskQueue.get(keyOf(partition, mutationId)))) continue;
    const { task } = accepted;
    const row = await tables.tasks.get(keyOf(partition, task.id));
    const served = row?.lost ? row.lost.served : row?.task;
    const known = row?.lost?.task ?? row?.task;
    if ((known?.revision ?? 0) >= task.revision) continue;
    const completions = await completionsAfter(
      tables,
      partition,
      accepted,
      row?.lost,
    );
    if (task.trashedAt !== null) continue;
    const hidden = row?.lost?.hidden;
    await tables.tasks.put({
      ...partition,
      task: hidden ? (served ?? task) : newest(task, row?.task),
      lost: {
        task,
        ...completions,
        ...(hidden && { hidden }),
        knownAt: later(at, acceptedAt ?? null),
        ...(served && { served }),
      },
    });
    await markLostTasks(tables, partition);
  }
}

/** The completions with these IDs that this device still has. */
const completionsOfIds = async (
  tables: Tables,
  partition: TaskPartition,
  ids: readonly string[],
  { hidden = [] }: LostTaskState,
): Promise<readonly TaskCompletion[]> => {
  const rows = await tables.completions.bulkGet(
    ids.map((id) => keyOf(partition, id)),
  );
  return rows.flatMap(
    (row, index) =>
      row?.completion ?? hidden.find(({ id }) => id === ids[index]) ?? [],
  );
};

/** Shows what the server has in place of each to-do that it lost. */
export async function showServedTasks(
  { serverOrigin, db, tables, publish }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<void> {
  const partition = { serverOrigin, accountId, workspaceId };
  const isChanged = await guard('showing the tasks of the server', () =>
    db.transaction('rw', tables.tasks, tables.completions, async () => {
      const rows = (
        await lostTaskRows(tables, serverOrigin, accountId, workspaceId)
      ).filter(({ lost }) => lost.hidden === undefined);
      for (const { lost, ...row } of rows) {
        const ids = lost.completionIds;
        const hidden = await completionsOfIds(tables, partition, ids, lost);
        await tables.completions.bulkDelete(
          ids.map((id) => keyOf(partition, id)),
        );
        await tables.tasks.put({
          ...row,
          task: lost.served ?? row.task,
          lost: { ...lost, hidden },
        });
      }
      return rows.length > 0;
    }),
  );
  if (!isChanged) return;
  for (const kind of ['task', 'queue'] as const)
    publish({ accountId, workspaceId, fileId: null, kind });
}

export function readLostTasks(
  { serverOrigin, db, tables }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
): Promise<readonly LostTask[]> {
  return guard('reading the tasks that the server lost', () =>
    db.transaction('r', tables.tasks, tables.completions, async () => {
      const partition = { serverOrigin, accountId, workspaceId };
      const found: LostTask[] = [];
      for (const { lost } of await lostTaskRows(
        tables,
        serverOrigin,
        accountId,
        workspaceId,
      )) {
        const read = async (ids: readonly string[]) =>
          newestFirst(await completionsOfIds(tables, partition, ids, lost));
        const { sharedIds = [], sentIds = [] } = lost;
        const sent = new Set(sentIds);
        found.push({
          task: lost.task,
          knownAt: lost.knownAt,
          reopened: lost.reopenedIds ?? [],
          completions: [
            ...(await read(lost.completionIds)),
            ...(await read(sharedIds.filter((id) => !sent.has(id)))),
            ...(await read(sentIds)),
          ],
        });
      }
      return found;
    }),
  );
}

/** Stores the answer to one to-do. The caller opens the transaction. */
async function settleOne(
  tables: Tables,
  partition: TaskPartition,
  sent: LostTask,
  { result, task, conflicts, completionIds: taken = [] }: TaskReturnResult,
  by: { readonly now: string; readonly deviceId: string },
): Promise<void> {
  const { id } = sent.task;
  const row = await tables.tasks.get(keyOf(partition, id));
  // A new snapshot replaced the state since the request.
  if (row?.lost?.task.revision !== sent.task.revision) return;
  const { lost, ...rest } = row;
  if (result === 'purged') {
    await tables.tasks.delete(keyOf(partition, id));
    await taskCompletions(tables, partition, id).delete();
    return;
  }
  if (task === undefined) {
    await keepForPerson(tables, partition, lost, by);
    return;
  }
  const answered = new Set(sent.completions.map((completion) => completion.id));
  const gone = [...answered].filter((each) => !taken.includes(each));
  await tables.completions.bulkDelete(
    gone.map((each) => keyOf(partition, each)),
  );
  // The feed can have removed a completion that was reopened since.
  const unsent = await completionsOfIds(
    tables,
    partition,
    [...lost.completionIds, ...(lost.sharedIds ?? [])].filter(
      (each) => !answered.has(each) && !lost.sentIds?.includes(each),
    ),
    lost,
  );
  const sentIds = [...new Set([...(lost.sentIds ?? []), ...taken])];
  const unsentIn = (ids: readonly string[] = []) =>
    unsent.flatMap(({ id: each }) => (ids.includes(each) ? [each] : []));
  const isNewer =
    row.task.revision > lost.task.revision && row.task.revision > task.revision;
  await tables.tasks.put({
    ...rest,
    task: isNewer ? row.task : task,
    // The next request names the same revision, or its completions look old.
    ...(unsent.length > 0 && {
      lost: {
        ...lost,
        completionIds: unsentIn(lost.completionIds),
        sharedIds: [...unsentIn(lost.sharedIds), ...sentIds],
        sentIds,
        stored: task,
      },
    }),
  });
  await followReturn(tables, partition, lost, task);
  // Each later request for the same to-do gets the same answer.
  if (conflicts && lost.stored === undefined)
    await keepReplacedTexts(tables, partition, lost.task, task, {
      conflicts,
      deviceId: by.deviceId,
    });
}

export async function settleLostTasks(
  { serverOrigin, deviceId, db, tables, publish, nowIso }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  sent: readonly LostTask[],
  results: readonly TaskReturnResult[],
): Promise<void> {
  const answers = new Map(results.map((result) => [result.taskId, result]));
  await guard('storing the tasks that the server took back', () =>
    db.transaction(
      'rw',
      [
        tables.tasks,
        tables.completions,
        tables.taskQueue,
        tables.taskReceipts,
        tables.taskMembers,
      ],
      async () => {
        const partition = { serverOrigin, accountId, workspaceId };
        for (const each of sent) {
          const answer = answers.get(each.task.id);
          if (answer)
            await settleOne(tables, partition, each, answer, {
              now: nowIso(),
              deviceId,
            });
        }
      },
    ),
  );
  for (const kind of ['task', 'queue'] as const)
    publish({ accountId, workspaceId, fileId: null, kind });
}
