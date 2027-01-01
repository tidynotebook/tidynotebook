/**
 * Takes to-dos back from a device, after the server lost their newer state.
 *
 * `mergeReturnedTask` decides what each to-do becomes. The event of a return
 * has the time of the server. After the names of the changed fields it keeps an
 * object with the revision that the device knew, the completions that it added
 * and removed, and the fields that got another value. Other readers look for
 * names only, and pass over the object. So the device that knew more wins over
 * another one, whichever comes first.
 */
import {
  authorize,
  fail,
  mergeReturnedTask,
  ok,
  reminderInstant,
  type FieldChange,
  type HeldTask,
  type Result,
  type ReturnedTask,
  type Task,
  type TaskCompletion,
  type TaskFeedRecord,
  type TaskReturnResult,
} from '@tidynotebook/core';
import { taskEvents } from '../schema.ts';
import { emitSyncRows } from '../snapshots.ts';
import { taskCompletions } from '../task-completions-schema.ts';
import type { RepositoryContext } from './context.ts';
import { writeRefusalCode } from './errors.ts';
import { membershipRepository } from './membership-repository.ts';
import { completionProjection, taskProjection } from './task-projections.ts';
import { persistTask, taskWithSourceKey, type TaskRow } from './task-writes.ts';

type HeldRow = TaskRow & {
  /** The last change of each field. A field of an old import has none. */
  readonly changes: Readonly<Record<string, FieldChange>> | null;
  readonly is_forked: boolean;
  readonly known_revision: number;
  readonly returned_completions: readonly (readonly string[])[];
};

async function heldTask(
  { client, workspaceId }: RepositoryContext,
  returned: ReturnedTask,
  knownAt: Date,
): Promise<{ readonly row: HeldRow; readonly held: HeldTask } | null> {
  const rows = await client.query<HeldRow>(
    `select ${taskProjection} as task, t.field_revisions,
            (select jsonb_object_agg(f.key, jsonb_build_object(
                      'isLater', e.at > $3,
                      'knownRevision', jsonb_path_query_first(e.changed_fields, '$[*].knownRevision')))
               from jsonb_each_text(t.field_revisions) f
               join task_events e on e.workspace_id = t.workspace_id
                and e.task_id = t.id and e.revision = f.value::integer) as changes,
            exists (select from task_events e
                     where e.workspace_id = t.workspace_id and e.task_id = t.id
                       and e.revision <= $4 and e.at > $3) as is_forked,
            returns.*
       from tasks t
       cross join lateral (
         select coalesce(max((fact->'knownRevision')::integer), 0) as known_revision,
                coalesce(jsonb_agg(fact->'completionIds') filter (where fact ? 'completionIds'), '[]') as returned_completions
           from task_events e, jsonb_path_query(e.changed_fields, '$[*] ? (@.type() == "object")') fact
          where e.workspace_id = t.workspace_id and e.task_id = t.id and e.command = 'return') returns
       where t.workspace_id = $1 and t.id = $2 for update of t`,
    [workspaceId, returned.id, knownAt, returned.revision],
  );
  const row = rows.rows[0];
  if (row === undefined) return null;
  const { task } = row;
  const completions = await client.query<{ completion: TaskCompletion }>(
    `select ${completionProjection} as completion from task_completions c
      where c.workspace_id = $1 and c.task_id = $2
        and (c.id = any($3::uuid[]) or c.occurrence_id = any($4::uuid[])
          or c.due_date = any($5::date[]))
      order by c.completed_at, c.id`,
    [
      workspaceId,
      returned.id,
      [
        ...returned.completions.map(({ id }) => id),
        ...returned.reopened,
        ...row.returned_completions.flat(),
      ],
      [
        task.occurrenceId,
        returned.occurrenceId,
        ...returned.completions.map(({ occurrenceId }) => occurrenceId),
      ],
      returned.completions.flatMap(({ due }) => (due ? [due.date] : [])),
    ],
  );
  return {
    row,
    held: {
      task,
      completions: completions.rows.map(({ completion }) => completion),
      changes: row.changes ?? {},
      isForked: row.is_forked,
      knownRevision: row.known_revision,
      returnedCompletions: new Set(row.returned_completions.flat()),
    },
  };
}

/** Writes what a return can change in the reminders of the server. */
async function updateReminders(
  { client, workspaceId }: RepositoryContext,
  task: Task,
  previous: Task,
): Promise<void> {
  const before = new Map(previous.reminders.map((old) => [old.id, old]));
  // A date with no time has no such reminders, also when the date alone changed.
  const kept = new Set(task.reminders.map(({ id }) => id));
  const ended = [...before.keys()].filter((id) => !kept.has(id));
  if (ended.length > 0)
    await client.query(
      `delete from task_reminders where workspace_id = $1 and task_id = $2
          and id = any($3::uuid[])`,
      [workspaceId, task.id, ended],
    );
  for (const reminder of task.reminders) {
    const old = before.get(reminder.id);
    if (
      reminder.kind !== 'absolute' ||
      old?.kind !== 'absolute' ||
      (old.spent === reminder.spent &&
        old.occurrenceId === reminder.occurrenceId)
    )
      continue;
    await client.query(
      `update task_reminders set occurrence_id = $4, spent = $5
        where workspace_id = $1 and task_id = $2 and id = $3`,
      [
        workspaceId,
        task.id,
        reminder.id,
        reminder.occurrenceId,
        reminder.spent,
      ],
    );
  }
}

/**
 * The reminders of an open to-do whose time is not in the future, and that this
 * return made. A reminder that the server has at that time already keeps its
 * plan, so a person who waits for it gets it.
 */
async function pastReminders(
  { client, workspaceId }: RepositoryContext,
  task: Task,
  previous: Task | undefined,
  now: Date,
): Promise<readonly string[]> {
  const clock = await client.query(
    'select * from notesapp_task_clock($1,$2,$3)',
    [workspaceId, task.assigneeId, task.createdBy],
  );
  const preferences = clock.rows[0];
  const instantsOf = (of: Task) =>
    new Map(
      of.reminders.map((reminder) => [
        reminder.id,
        reminderInstant(
          of,
          reminder,
          preferences?.zone ?? null,
          preferences?.automatic_minutes ?? null,
        ),
      ]),
    );
  const before =
    previous?.assigneeId === task.assigneeId ? instantsOf(previous) : null;
  return [...instantsOf(task)].flatMap(([id, instant]) =>
    instant !== null && instant <= now.getTime() && before?.get(id) !== instant
      ? [id]
      : [],
  );
}

/**
 * Writes the events of a return. The first one of a new to-do holds the time at
 * which the to-do was made.
 *
 * An event plans the reminders of its to-do, also one that is some minutes
 * late. The server can have sent it before the loss, so a reminder of the past
 * counts as sent.
 */
async function writeEvents(
  ctx: RepositoryContext,
  task: Task,
  event: {
    readonly deviceId: string;
    readonly changed: readonly string[];
    readonly createdAt: Date | null;
    readonly knownRevision: number;
    readonly completionIds: readonly string[];
    readonly removedIds: readonly string[];
    readonly edited: readonly string[];
  },
): Promise<void> {
  const { db, actor, workspaceId } = ctx;
  const { knownRevision, completionIds, removedIds, edited } = event;
  const shared = {
    workspaceId,
    taskId: task.id,
    accountId: actor.accountId,
    deviceId: event.deviceId,
  };
  if (event.createdAt !== null)
    await db.insert(taskEvents).values({
      ...shared,
      changedFields: event.changed,
      revision: 1,
      command: 'create',
      at: event.createdAt,
    });
  if (event.createdAt === null || task.revision > 1)
    await db.insert(taskEvents).values({
      ...shared,
      changedFields: [
        ...event.changed,
        { knownRevision, completionIds, removedIds, edited },
      ],
      revision: task.revision,
      command: 'return',
    });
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
        checkedSteps: row.checkedSteps ? [...row.checkedSteps] : null,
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
  /** The apps that the sender uses. */
  readonly apps: ReadonlySet<string>;
};

type TakenBack = {
  readonly result: TaskReturnResult;
  readonly records: readonly TaskFeedRecord[];
};

async function takeBack(
  ctx: RepositoryContext,
  deviceId: string,
  returned: ReturnedTask,
  { members, purged, apps }: ServerFacts,
): Promise<TakenBack> {
  const { client, workspaceId } = ctx;
  const taskId = returned.id;
  const records: TaskFeedRecord[] = [];
  const now = new Date();
  const knownAt = new Date(now.getTime() - returned.knownFor);
  const current = await heldTask(ctx, returned, knownAt);
  if (current === null && purged.has(taskId))
    return { result: { taskId, result: 'purged' }, records };
  const previous = current?.held.task;
  const merge = mergeReturnedTask(returned, current?.held ?? null, {
    workspaceId,
    accountId: ctx.actor.accountId,
    member: (accountId) => members.has(accountId),
    ownApp: (clientId) => apps.has(clientId),
    keyIsFree: await keyIsFree(ctx, returned),
    now,
  });
  if (merge.kind !== 'merged')
    return { result: { taskId, result: merge.kind }, records };
  const { task, changed, conflicts, isRecorded, removed } = merge;
  if (isRecorded) {
    await persistTask(ctx, task, changed, current?.row);
    if (previous !== undefined) await updateReminders(ctx, task, previous);
    const past = await pastReminders(ctx, task, previous, now);
    if (past.length > 0)
      await client.query(
        `update task_reminders set spent = true where workspace_id = $1
            and task_id = $2 and id = any($3::uuid[])`,
        [workspaceId, taskId, past],
      );
  }
  for (const completion of removed)
    records.push(await removeCompletion(ctx, completion));
  const added = await writeCompletions(ctx, taskId, merge.added);
  const kept = new Set(
    [...(current?.held.completions ?? []), ...added]
      .filter((row) => !removed.includes(row))
      .map(({ id }) => id),
  );
  // The ID of its completion can belong to another to-do. No list shows a
  // completed to-do that has no completion.
  if (
    task.state === 'completed' &&
    merge.added.some(
      ({ id, occurrenceId }) =>
        occurrenceId === task.occurrenceId && !kept.has(id),
    )
  )
    throw new RefusedReturn();
  // The database lets nobody change a completion, so a new row takes its place.
  for (const completion of merge.filled)
    await removeCompletion(ctx, completion);
  const filled = await writeCompletions(ctx, taskId, merge.filled);
  for (const completion of [...added, ...filled])
    records.push({ kind: 'task_completion', completion });
  if (isRecorded)
    await writeEvents(ctx, task, {
      deviceId,
      changed,
      createdAt: previous === undefined ? madeAt(returned, knownAt) : null,
      knownRevision: returned.revision,
      completionIds: added.map(({ id }) => id),
      removedIds: removed.map(({ id }) => id),
      edited: merge.edited,
    });
  const stored = await storedTask(ctx, taskId, task);
  if (isRecorded) records.push({ kind: 'task', task: stored });
  return {
    result: {
      taskId,
      result: isRecorded ? 'returned' : 'unchanged',
      task: stored,
      ...(conflicts.length > 0 && { conflicts }),
      completionIds: returned.completions.flatMap(({ id }) =>
        kept.has(id) ? [id] : [],
      ),
    },
    records,
  };
}

/** Stops the return of one to-do, and undoes what it wrote. */
class RefusedReturn extends Error {}

const refusedAssignment = 'NA010';

/** Whether PostgreSQL refused the values of a to-do, and not the request. */
const isRefusal = (error: unknown): boolean =>
  error instanceof RefusedReturn ||
  /^2[23]/.test(writeRefusalCode(error) ?? '');

/**
 * Takes one to-do back in its own savepoint, so a to-do that the server cannot
 * store does not stop the other ones. A locked account and a fault of the
 * database stop the request.
 */
async function takeBackAlone(
  ctx: RepositoryContext,
  deviceId: string,
  returned: ReturnedTask,
  server: ServerFacts,
): Promise<TakenBack> {
  const { client } = ctx;
  await client.query('savepoint task_return');
  try {
    const taken = await takeBack(ctx, deviceId, returned, server);
    await client.query('release savepoint task_return');
    return taken;
  } catch (error) {
    const isAssignment = writeRefusalCode(error) === refusedAssignment;
    if (!isAssignment && !isRefusal(error)) throw error;
    await client.query('rollback to savepoint task_return');
    await client.query('release savepoint task_return');
    return isAssignment && returned.assigneeId !== null
      ? takeBackAlone(ctx, deviceId, { ...returned, assigneeId: null }, server)
      : { result: { taskId: returned.id, result: 'refused' }, records: [] };
  }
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

/** The apps that the sender uses, if a sent to-do names one. */
async function appsOf(
  { client }: RepositoryContext,
  returned: readonly ReturnedTask[],
): Promise<ReadonlySet<string>> {
  if (returned.every(({ source }) => !source?.clientId)) return new Set();
  const { rows } = await client.query(
    'select client_id from notesapp_account_connected_apps() /* not null: client_id */',
  );
  return new Set(rows.map((row) => row.client_id));
}

type FeedEntry = Parameters<typeof emitSyncRows>[1]['entries'][number];

/**
 * The rows for the feed, in steps. One step has at most one row of a kind for
 * a to-do, and a to-do can lose several completions.
 */
function stepsOf(records: readonly TaskFeedRecord[]): FeedEntry[][] {
  const steps: Map<string, FeedEntry>[] = [];
  for (const payload of records) {
    const entityId =
      payload.kind === 'task'
        ? payload.task.id
        : payload.kind === 'task_completion'
          ? payload.completion.id
          : payload.taskId;
    const key = `${payload.kind} ${entityId}`;
    let step = steps.find((rows) => !rows.has(key));
    if (step === undefined) steps.push((step = new Map()));
    step.set(key, {
      entityKind: payload.kind,
      entityId,
      revisionId: null,
      deleted: false,
      payload,
    });
  }
  return steps.map((step) => [...step.values()]);
}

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
    apps: await appsOf(ctx, returned),
  };
  const records: TaskFeedRecord[] = [];
  const results: TaskReturnResult[] = [];
  for (const item of returned.toSorted((a, b) => (a.id < b.id ? -1 : 1))) {
    const taken = await takeBackAlone(ctx, deviceId, item, server);
    results.push(taken.result);
    records.push(...taken.records);
  }
  for (const step of stepsOf(records))
    await emitSyncRows(client, { workspaceId, entries: step });
  return ok(results);
}
