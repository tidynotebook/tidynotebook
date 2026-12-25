/**
 * Takes to-dos back from a device, after the server lost their newer state.
 *
 * `mergeReturnedTask` decides what each to-do becomes. The event of a return
 * has the time at which the device last knew the to-do. So the device that knew
 * more wins over another one, whichever comes first.
 */
import {
  authorize,
  fail,
  mergeReturnedTask,
  ok,
  reminderInstant,
  type HeldTask,
  type Result,
  type ReturnedTask,
  type Task,
  type TaskCompletion,
  type TaskFeedRecord,
  type TaskReturnResult,
} from '@tidynotebook/core';
import { taskCompletions, taskEvents } from '../schema.ts';
import { emitSyncRows } from '../snapshots.ts';
import type { RepositoryContext } from './context.ts';
import { membershipRepository } from './membership-repository.ts';
import { completionProjection, taskProjection } from './task-projections.ts';
import { persistTask, taskWithSourceKey, type TaskRow } from './task-writes.ts';

type HeldRow = TaskRow & {
  /** When each field changed. A field of an old import has no time. */
  readonly changed_at: Readonly<Record<string, string>> | null;
};

async function heldTask(
  { client, workspaceId }: RepositoryContext,
  returned: ReturnedTask,
  knownAt: Date,
): Promise<{ readonly row: HeldRow; readonly held: HeldTask } | null> {
  const rows = await client.query<HeldRow>(
    `select ${taskProjection} as task, t.field_revisions,
            (select jsonb_object_agg(f.key, e.at)
               from jsonb_each_text(t.field_revisions) f
               join task_events e on e.workspace_id = t.workspace_id
                and e.task_id = t.id and e.revision = f.value::integer) as changed_at
       from tasks t where t.workspace_id = $1 and t.id = $2 for update of t`,
    [workspaceId, returned.id],
  );
  const row = rows.rows[0];
  if (row === undefined) return null;
  const completions = await client.query<{ completion: TaskCompletion }>(
    `select ${completionProjection} as completion from task_completions c
      where c.workspace_id = $1 and c.task_id = $2
        and c.occurrence_id = any($3::uuid[])`,
    [
      workspaceId,
      returned.id,
      [
        row.task.occurrenceId,
        returned.occurrenceId,
        ...returned.completions.map(({ occurrenceId }) => occurrenceId),
      ],
    ],
  );
  const times = row.changed_at ?? {};
  return {
    row,
    held: {
      task: row.task,
      completions: completions.rows.map(({ completion }) => completion),
      changedSince: (fields) =>
        fields.some((field) => {
          const at = times[field];
          return at !== undefined && Date.parse(at) > knownAt.getTime();
        }),
    },
  };
}

/** Writes the reminders that the to-do has on both sides, and that differ. */
async function updateReminders(
  { client, workspaceId }: RepositoryContext,
  task: Task,
  previous: Task,
): Promise<void> {
  const before = new Map(previous.reminders.map((old) => [old.id, old]));
  for (const reminder of task.reminders) {
    const old = before.get(reminder.id);
    if (old === undefined || JSON.stringify(old) === JSON.stringify(reminder))
      continue;
    const absolute = reminder.kind === 'absolute' ? reminder : null;
    await client.query(
      `update task_reminders set kind = $4, minutes = $5, local_date = $6,
              local_time = $7, occurrence_id = $8, spent = $9
        where workspace_id = $1 and task_id = $2 and id = $3`,
      [
        workspaceId,
        task.id,
        reminder.id,
        reminder.kind,
        reminder.kind === 'relative' ? reminder.minutes : null,
        absolute?.date ?? null,
        absolute?.time ?? null,
        absolute?.occurrenceId ?? null,
        absolute?.spent ?? false,
      ],
    );
  }
}

/** The reminders of an open to-do whose time is not in the future. */
async function pastReminders(
  { client, workspaceId }: RepositoryContext,
  task: Task,
  now: Date,
): Promise<readonly string[]> {
  const clock = await client.query(
    'select * from notesapp_task_clock($1,$2,$3)',
    [workspaceId, task.assigneeId, task.createdBy],
  );
  const preferences = clock.rows[0];
  return task.reminders.flatMap((reminder) => {
    const instant = reminderInstant(
      task,
      reminder,
      preferences?.zone ?? null,
      preferences?.automatic_minutes ?? null,
    );
    return instant !== null && instant <= now.getTime() ? [reminder.id] : [];
  });
}

/**
 * Writes the events of a return. The first one of a new to-do holds the time at
 * which the to-do was made.
 *
 * An event plans the reminders of its to-do, also one that is some minutes
 * late. The server can have sent it before the loss, so a reminder of the past
 * counts as sent while the events are written.
 */
async function writeEvents(
  ctx: RepositoryContext,
  task: Task,
  event: {
    readonly deviceId: string;
    readonly changed: readonly string[];
    readonly createdAt: Date | null;
    readonly knownAt: Date;
  },
  now: Date,
): Promise<void> {
  const { client, db, actor, workspaceId } = ctx;
  const setSpent = (ids: readonly string[], spent: boolean) =>
    client.query(
      `update task_reminders set spent = $4 where workspace_id = $1
          and task_id = $2 and id = any($3::uuid[]) and spent <> $4
        returning id /* not null: id */`,
      [workspaceId, task.id, ids, spent],
    );
  const past = await pastReminders(ctx, task, now);
  const muted = past.length === 0 ? null : await setSpent(past, true);
  const shared = {
    workspaceId,
    taskId: task.id,
    accountId: actor.accountId,
    deviceId: event.deviceId,
    changedFields: event.changed,
  };
  if (event.createdAt !== null)
    await db.insert(taskEvents).values({
      ...shared,
      revision: 1,
      command: 'create',
      at: event.createdAt,
    });
  if (event.createdAt === null || task.revision > 1)
    await db.insert(taskEvents).values({
      ...shared,
      revision: task.revision,
      command: 'return',
      at: event.knownAt,
    });
  if (muted !== null)
    await setSpent(
      muted.rows.map((row) => row.id),
      false,
    );
}

/** Adds the completions, and answers the ones that the server has now. */
async function writeCompletions(
  { db, workspaceId }: RepositoryContext,
  taskId: string,
  completions: readonly TaskCompletion[],
): Promise<readonly TaskCompletion[]> {
  if (completions.length === 0) return [];
  const added = await db
    .insert(taskCompletions)
    .values(
      completions.map((row) => ({
        workspaceId,
        taskId,
        id: row.id,
        occurrenceId: row.occurrenceId,
        dueDate: row.due?.date,
        dueTime: row.due?.time,
        completedBy: row.completedBy,
        completedAt: new Date(row.completedAt),
      })),
    )
    // The ID can belong to a completion of another to-do.
    .onConflictDoNothing()
    .returning({ id: taskCompletions.id });
  const written = new Set(added.map(({ id }) => id));
  return completions.filter(({ id }) => written.has(id));
}

async function removeCompletion(
  { client, workspaceId }: RepositoryContext,
  { id, taskId, occurrenceId }: TaskCompletion,
): Promise<TaskFeedRecord> {
  await client.query(
    'delete from task_completions where workspace_id = $1 and id = $2',
    [workspaceId, id],
  );
  return { kind: 'task_reopen', taskId, occurrenceId, completionId: id };
}

async function keyIsFree(
  ctx: RepositoryContext,
  { id, source }: ReturnedTask,
): Promise<boolean> {
  if (!source?.clientId || !source.key) return true;
  const holder = await taskWithSourceKey(ctx, source.clientId, source.key);
  return holder === undefined || holder.id === id;
}

type ServerFacts = {
  readonly members: ReadonlySet<string>;
  /** The sent to-dos that somebody deleted for good. */
  readonly purged: ReadonlySet<string>;
};

async function takeBack(
  ctx: RepositoryContext,
  deviceId: string,
  returned: ReturnedTask,
  { members, purged }: ServerFacts,
  records: TaskFeedRecord[],
): Promise<TaskReturnResult> {
  const taskId = returned.id;
  const now = new Date();
  const knownAt = new Date(now.getTime() - returned.knownFor);
  const current = await heldTask(ctx, returned, knownAt);
  if (current === null && purged.has(taskId))
    return { taskId, result: 'purged' };
  const merge = mergeReturnedTask(returned, current?.held ?? null, {
    workspaceId: ctx.workspaceId,
    accountId: ctx.actor.accountId,
    member: (accountId) => members.has(accountId),
    keyIsFree: await keyIsFree(ctx, returned),
    now,
  });
  if (merge.kind === 'refused') return { taskId, result: 'refused' };
  const { task, changed, removed } = merge;
  if (changed.length > 0) {
    await persistTask(ctx, task, changed, current?.row);
    if (current !== null) await updateReminders(ctx, task, current.row.task);
  }
  if (removed !== null) records.push(await removeCompletion(ctx, removed));
  const added = await writeCompletions(ctx, taskId, merge.added);
  for (const completion of added)
    records.push({ kind: 'task_completion', completion });
  if (changed.length > 0) {
    const createdAt = current === null ? madeAt(returned, knownAt) : null;
    await writeEvents(
      ctx,
      task,
      { deviceId, changed, knownAt, createdAt },
      now,
    );
  }
  const stored = await storedTask(ctx, taskId, task);
  if (changed.length > 0) records.push({ kind: 'task', task: stored });
  const kept = new Set(
    [...added, ...(current?.held.completions ?? [])]
      .filter(({ id }) => id !== removed?.id)
      .map(({ id }) => id),
  );
  const isChanged = changed.length > 0 || added.length > 0 || removed !== null;
  return {
    taskId,
    result: isChanged ? 'returned' : 'unchanged',
    task: stored,
    completionIds: returned.completions.flatMap(({ id }) =>
      kept.has(id) ? [id] : [],
    ),
  };
}

/** The to-do as each reader gets it, also with the time at which it was made. */
async function storedTask(
  { client, workspaceId }: RepositoryContext,
  taskId: string,
  written: Task,
): Promise<Task> {
  const { rows } = await client.query<{ task: Task }>(
    `select ${taskProjection} as task from tasks t
      where t.workspace_id = $1 and t.id = $2`,
    [workspaceId, taskId],
  );
  return rows[0]?.task ?? written;
}

const madeAt = ({ createdAt }: ReturnedTask, knownAt: Date): Date =>
  new Date(
    Math.min(
      createdAt === undefined ? Infinity : Date.parse(createdAt),
      knownAt.getTime(),
    ),
  );

export async function takeBackTasks(
  ctx: RepositoryContext,
  deviceId: string,
  returned: readonly ReturnedTask[],
): Promise<Result<readonly TaskReturnResult[]>> {
  const { actor, client, workspaceId } = ctx;
  const role = await membershipRepository(ctx).role();
  if (!role || !authorize(actor, workspaceId, role, 'write').ok)
    return fail('forbidden');
  const members = await client.query(
    'select account_id from memberships where workspace_id=$1',
    [workspaceId],
  );
  const purges = await client.query(
    `select entity_id from sync_changes where workspace_id = $1
        and entity_kind = 'task_purge' and entity_id = any($2::uuid[])`,
    [workspaceId, returned.map(({ id }) => id)],
  );
  const server: ServerFacts = {
    members: new Set(members.rows.map((row) => row.account_id)),
    purged: new Set(purges.rows.map((row) => row.entity_id)),
  };
  const records: TaskFeedRecord[] = [];
  const results: TaskReturnResult[] = [];
  for (const item of returned.toSorted((a, b) => (a.id < b.id ? -1 : 1)))
    results.push(await takeBack(ctx, deviceId, item, server, records));
  if (records.length > 0)
    await emitSyncRows(client, {
      workspaceId,
      entries: records.map((payload) => ({
        entityKind: payload.kind,
        entityId:
          payload.kind === 'task'
            ? payload.task.id
            : payload.kind === 'task_completion'
              ? payload.completion.id
              : payload.taskId,
        revisionId: null,
        deleted: false,
        payload,
      })),
    });
  return ok(results);
}
