/**
 * The to-dos that the server did not take back.
 *
 * Such a to-do is only on this device. Its words become a refused creation, so
 * Needs attention shows them, and the person can make the to-do again or
 * discard it. The list then shows what the server has.
 */
import {
  lostTaskRefusal,
  taskCommandDigest,
  writableRepeat,
  type QueuedTaskCommand,
  type TaskQueueEntry,
} from '@tidynotebook/sync';
import {
  generateUUID,
  type Task,
  type TaskReminder,
  type TaskReturnResult,
} from '@tidynotebook/core';
import { Dexie } from 'dexie';
import type { LostTaskState, Tables } from '../database.ts';
import { followReturn, waitingOf } from './follow-return.ts';
import { keyInPartition, type TaskPartition } from './task-mirror.ts';

/** The command that makes the to-do again. A sent reminder does not go again. */
export function creationOf(
  task: Task,
  deviceId: string,
  isMember: (accountId: string) => boolean,
  ids: Readonly<Record<'mutationId' | 'id' | 'occurrenceId', string>>,
): QueuedTaskCommand {
  const url = task.source?.url;
  return {
    operation: 'createTask',
    body: {
      deviceId,
      ...ids,
      position: task.position,
      title: task.title,
      description: task.description,
      due: task.due,
      priority: task.priority,
      assigneeId:
        task.assigneeId !== null && isMember(task.assigneeId)
          ? task.assigneeId
          : null,
      repeat: task.repeat && writableRepeat(task.repeat),
      reminders: task.reminders.flatMap<TaskReminder>((reminder) =>
        reminder.kind !== 'absolute'
          ? [{ ...reminder }]
          : reminder.spent
            ? []
            : [{ ...reminder, occurrenceId: ids.occurrenceId }],
      ),
      ...(url && { source: { url } }),
    },
  };
}

/** Puts a command that the person must decide on in the queue. */
async function addRefused(
  tables: Tables,
  partition: TaskPartition,
  command: QueuedTaskCommand,
  row: Pick<TaskQueueEntry, 'refusal' | 'conflicts' | 'createdAt'>,
  /** The first waiting command that must stay behind this one. */
  behind?: TaskQueueEntry,
): Promise<void> {
  const place = [
    partition.serverOrigin,
    partition.accountId,
    partition.workspaceId,
  ];
  const last = await tables.taskQueue
    .where('[serverOrigin+accountId+workspaceId+sequence]')
    .between([...place, 0], [...place, Number.MAX_SAFE_INTEGER], true, true)
    .last();
  await tables.taskQueue.add({
    ...partition,
    ...row,
    sequence: behind ? behind.sequence - 0.5 : (last?.sequence ?? 0) + 1,
    mutationId: command.body.mutationId,
    command,
    digest: await Dexie.waitFor(
      taskCommandDigest(partition.workspaceId, command),
    ),
  });
}

/**
 * Keeps the texts of a to-do that a later text on the server replaced, as an
 * edit that is in conflict with the change of another device.
 */
export async function keepReplacedTexts(
  tables: Tables,
  partition: TaskPartition,
  { id, title, description }: Task,
  { revision }: Task,
  {
    conflicts,
    deviceId,
  }: {
    readonly conflicts: NonNullable<TaskReturnResult['conflicts']>;
    readonly deviceId: string;
  },
): Promise<void> {
  await addRefused(
    tables,
    partition,
    {
      operation: 'updateTask',
      taskId: id,
      body: {
        mutationId: generateUUID(),
        deviceId,
        seenRevision: revision,
        command: {
          kind: 'edit',
          fields: {
            ...(conflicts.includes('title') && { title }),
            ...(conflicts.includes('description') && { description }),
          },
        },
      },
    },
    { refusal: 'field_conflict', conflicts },
  );
}

/** Moves a to-do that the server did not take to Needs attention. */
export async function keepForPerson(
  tables: Tables,
  partition: TaskPartition,
  lost: LostTaskState,
  { now, deviceId }: { readonly now: string; readonly deviceId: string },
): Promise<void> {
  const { task, served, completionIds } = lost;
  const place = [
    partition.serverOrigin,
    partition.accountId,
    partition.workspaceId,
  ] as const;
  const members = (await tables.taskMembers.get([...place]))?.members;
  // The waiting changes stay with a to-do that the server does not have.
  const command = creationOf(
    task,
    deviceId,
    (id) => members?.some(({ accountId }) => accountId === id) ?? true,
    {
      mutationId: generateUUID(),
      ...(served
        ? { id: generateUUID(), occurrenceId: generateUUID() }
        : { id: task.id, occurrenceId: task.occurrenceId }),
    },
  );
  const [behind] = served ? [] : await waitingOf(tables, partition, task.id);
  await addRefused(
    tables,
    partition,
    command,
    {
      refusal: lostTaskRefusal,
      conflicts: [],
      createdAt: task.createdAt ?? now,
    },
    behind,
  );
  const key = keyInPartition(partition, task.id);
  if (served) {
    await tables.tasks.put({ ...partition, task: served });
    await tables.completions.bulkDelete(
      completionIds.map((id) => keyInPartition(partition, id)),
    );
  } else {
    await tables.tasks.delete(key);
    await tables.completions
      .where('[serverOrigin+accountId+workspaceId+completion.taskId]')
      .equals(key)
      .delete();
  }
  await followReturn(
    tables,
    partition,
    lost,
    served ?? { ...task, revision: 1 },
  );
}
