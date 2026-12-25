import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  applyTaskCommand,
  authorize,
  completeTask,
  completionAdvancedDeadline,
  completionFields,
  createTask,
  fail,
  floatingTimeAt,
  ok,
  reopenTask,
  replayedOutcome,
  type Role,
  type Task,
  type TaskCompletion,
  type TaskEditField,
  type TaskFeedRecord,
  type TaskWriteRequest,
  type TaskWriteResult,
  type Result,
} from '@tidynotebook/core';
import {
  mutationReceipts,
  taskEvents,
  taskReminders,
  tasks,
} from '../schema.ts';
import { taskCompletions } from '../task-completions-schema.ts';
import { emitSyncRows } from '../snapshots.ts';
import type { RepositoryContext } from './context.ts';
import { membershipRepository } from './membership-repository.ts';
import { taskProjection, completionProjection } from './task-projections.ts';

export interface TaskRow {
  task: Task;
  field_revisions: Partial<Record<TaskEditField, number>>;
}
type Change = { result: TaskWriteResult; changed: readonly string[] };

function taskReceipt(result: TaskWriteResult) {
  // Older servers validate taskResult before answering a retry. Keep the
  // new reason or conflict names in a separate part of the receipt.
  if (
    result.kind === 'refused' &&
    !['invalid', 'trashed', 'not_in_trash', 'later_completion'].includes(
      result.reason,
    )
  )
    return {
      taskResult: { ...result, reason: 'invalid' },
      taskResultDetails: { reason: result.reason },
    };
  if (result.kind === 'applied' || result.kind === 'unchanged') {
    const conflicts = result.conflicts.filter(
      (field) => field !== 'source' && field !== 'reminders',
    );
    if (conflicts.length < result.conflicts.length)
      return {
        taskResult: { ...result, conflicts },
        taskResultDetails: { conflicts: result.conflicts },
      };
  }
  return { taskResult: result };
}

export async function taskWithSourceKey(
  ctx: RepositoryContext,
  clientId: string,
  key: string,
) {
  const result = await ctx.client.query<{ task: Task }>(
    `select ${taskProjection} as task from tasks t where t.workspace_id=$1 and t.source_client_id=$2 and t.source_key=$3`,
    [ctx.workspaceId, clientId, key],
  );
  return result.rows[0]?.task;
}

async function editedAfterCompletion(ctx: RepositoryContext, taskId: string) {
  // A reopen removes the latest completion. In reverse revision order, each
  // reopen cancels a complete before the query reaches the remaining ones. A
  // return with completions counts as their completes, and any other return as
  // an edit.
  const result = await ctx.client.query(
    `with history as (
       select revision, command, changed_fields,
         sum(case command when 'complete' then 1 when 'reopen' then -1 when 'return'
             then jsonb_array_length(jsonb_path_query_first(changed_fields, '$[*].completionIds'))
                - jsonb_array_length(jsonb_path_query_first(changed_fields, '$[*].removedIds')) else 0 end)
           over (order by revision desc) as remaining
       from task_events where workspace_id=$1 and task_id=$2
         and (command in ('complete','reopen','return') or (command='edit' and changed_fields ?| array['due','description']))
     ), latest as (
       select coalesce(max(revision) filter (where command in ('complete','return') and remaining>0),0) as completed from history
     ) select coalesce(bool_or(changed_fields ? 'due'),false) as due,
              coalesce(bool_or(changed_fields ? 'description'),false) as description
       from history, latest where command in ('edit','return') and revision > completed`,
    [ctx.workspaceId, taskId],
  );
  const edited = result.rows[0];
  return {
    due: edited?.due === true,
    description: edited?.description === true,
  };
}

async function nextChange(
  ctx: RepositoryContext,
  request: TaskWriteRequest,
  role: Role,
  row: TaskRow | undefined,
  sourceClientId: string | null,
): Promise<Result<Change>> {
  const { command, taskId } = request,
    { actor, workspaceId, client } = ctx;
  if (!row && command.kind !== 'create') return fail('not_found');
  if (row && command.kind === 'create') {
    return ok({ result: { kind: 'refused', reason: 'invalid' }, changed: [] });
  }
  const task = row?.task;
  if (command.kind === 'legacyReorder') {
    if (!task) return fail('not_found');
    // v0.29.0 counts this write in later queued edits. Advance only the revision
    // so those edits still detect fields another device changed in the meantime.
    return ok({
      result: {
        kind: 'applied',
        task: { ...task, revision: task.revision + 1 },
        conflicts: [],
      },
      changed: [],
    });
  }
  const candidate =
    command.kind === 'create'
      ? command.task
      : command.kind === 'edit'
        ? command.fields
        : undefined;
  const assignee =
    candidate?.assigneeId === undefined
      ? task
        ? task.assigneeId
        : actor.accountId
      : candidate.assigneeId;
  const members = await client.query(
    'select account_id from memberships where workspace_id=$1',
    [workspaceId],
  );
  const memberIds = new Set(members.rows.map((r) => r.account_id));
  const member = (id: string) => memberIds.has(id);
  const clock = await client.query(
    'select * from notesapp_task_clock($1,$2,$3)',
    [workspaceId, assignee, task?.createdBy ?? actor.accountId],
  );
  const preferences = clock.rows[0];
  const automaticId =
    preferences && preferences.automatic_minutes !== null ? randomUUID() : null;
  const now = new Date();
  const at = now.toISOString();
  if (command.kind === 'create') {
    const result = createTask(command.task, {
      role,
      member,
      automaticId,
      automaticMinutes: preferences?.automatic_minutes ?? null,
      accountId: actor.accountId,
      workspaceId,
      grantId: request.grantId,
      clientId: sourceClientId,
    });
    if (result.kind === 'created')
      return ok({
        result: {
          kind: 'applied',
          task: { ...result.task, createdAt: at },
          conflicts: [],
        },
        changed: [
          'title',
          'description',
          'due',
          'priority',
          'assigneeId',
          'repeat',
          'reminders',
          'source',
        ],
      });
    return result.reason === 'permission'
      ? fail('forbidden')
      : ok({ result: { kind: 'refused', reason: 'invalid' }, changed: [] });
  }
  if (!task || !row) return fail('not_found');
  let conflicts: readonly TaskEditField[] = [];
  let outcome;
  if (command.kind === 'complete') {
    outcome = completeTask(task, {
      ...command,
      role,
      accountId: actor.accountId,
      at,
      today: floatingTimeAt(now.getTime(), preferences?.zone ?? 'UTC').date,
    });
  } else if (command.kind === 'reopen') {
    const latest = await client.query<{ completion: TaskCompletion }>(
      `select ${completionProjection} as completion from task_completions c
      where c.workspace_id=$1 and c.task_id=$2 order by completed_at desc,id desc limit 1`,
      [workspaceId, taskId],
    );
    const completion = latest.rows[0]?.completion ?? null;
    const edited =
      completion?.id === command.completionId &&
      (completion.checkedSteps || completionAdvancedDeadline(task, completion))
        ? await editedAfterCompletion(ctx, taskId)
        : {};
    outcome = reopenTask(task, completion, command.completionId, role, edited);
  } else {
    const edit = applyTaskCommand(task, command, {
      role,
      member,
      automaticId,
      at,
      fieldRevisions: row.field_revisions,
      mutationId: request.mutationId,
      sourceClientId: sourceClientId ?? undefined,
    });
    if (edit.kind === 'unchanged') conflicts = edit.conflicts;
    outcome = edit;
  }
  switch (outcome.kind) {
    case 'refused':
      return outcome.reason === 'permission'
        ? fail('forbidden')
        : ok({
            result: { kind: 'refused', reason: outcome.reason },
            changed: [],
          });
    case 'unchanged':
      return ok({
        result: {
          kind: 'unchanged',
          task,
          conflicts,
        },
        changed: [],
      });
    case 'purged':
      return ok({ result: outcome, changed: [] });
    case 'applied':
      if (outcome.changed.includes('source')) {
        const { clientId, key } = outcome.task.source ?? {};
        if (clientId && key) {
          const existing = await taskWithSourceKey(ctx, clientId, key);
          if (existing && existing.id !== taskId)
            return ok({
              result: { kind: 'refused', reason: 'source_key_conflict' },
              changed: [],
            });
        }
      }
      return ok({
        result: {
          kind: 'applied',
          task: outcome.task,
          conflicts: outcome.conflicts,
        },
        changed: outcome.changed,
      });
    default:
      return ok({
        result: outcome,
        changed: completionFields(task, outcome.task),
      });
  }
}

/** A return can mute a reminder, and only for the time that it had then. */
async function planAgain(
  { client, workspaceId }: RepositoryContext,
  task: Task,
  previous: Task,
) {
  if (
    task.reminders.every(({ kind }) => kind === 'absolute') ||
    (previous.occurrenceId === task.occurrenceId &&
      previous.assigneeId === task.assigneeId &&
      JSON.stringify(previous.due) === JSON.stringify(task.due))
  )
    return;
  await client.query(
    `update task_reminders set spent = false
      where workspace_id = $1 and task_id = $2 and kind <> 'absolute' and spent`,
    [workspaceId, task.id],
  );
}

export async function persistTask(
  ctx: RepositoryContext,
  task: Task,
  changed: readonly string[],
  previous: TaskRow | undefined,
) {
  const { db, workspaceId, client } = ctx;
  const fieldRevisions = {
    ...previous?.field_revisions,
    ...Object.fromEntries(changed.map((key) => [key, task.revision])),
  };
  const values = {
    title: task.title,
    description: task.description,
    priority: task.priority,
    revision: task.revision,
    dueDate: task.due?.date ?? null,
    dueTime: task.due?.time ?? null,
    repeat: task.repeat,
    position: task.position,
    trashedAt: task.trashedAt ? new Date(task.trashedAt) : null,
    trashToken: task.trashToken,
    occurrenceId: task.occurrenceId,
    assigneeId: task.assigneeId,
    state: task.state,
    fieldRevisions,
  };
  const source = {
    sourceKey: task.source?.key ?? null,
    sourceClientId: task.source?.clientId ?? null,
    sourceUrl: task.source?.url ?? null,
  };
  if (previous) {
    await db
      .update(tasks)
      .set(changed.includes('source') ? { ...values, ...source } : values)
      .where(and(eq(tasks.workspaceId, workspaceId), eq(tasks.id, task.id)));
  } else {
    await db.insert(tasks).values({
      ...values,
      ...source,
      workspaceId,
      id: task.id,
      createdBy: task.createdBy,
      createdByGrant: task.createdByGrant,
    });
  }
  if (previous) await planAgain(ctx, task, previous.task);
  if (!changed.includes('reminders')) return;
  const kept = new Set(task.reminders.map((r) => r.id));
  const removed =
    previous?.task.reminders.filter((r) => !kept.has(r.id)).map((r) => r.id) ??
    [];
  if (removed.length)
    await client.query(
      'delete from task_reminders where workspace_id=$1 and task_id=$2 and id=any($3::uuid[])',
      [workspaceId, task.id, removed],
    );
  const existing = new Set(previous?.task.reminders.map((r) => r.id));
  const added = task.reminders.filter((r) => !existing.has(r.id));
  if (added.length)
    await db
      .insert(taskReminders)
      .values(added.map((r) => ({ workspaceId, taskId: task.id, ...r })));
  if (previous && previous.task.occurrenceId !== task.occurrenceId) {
    const moved = task.reminders.filter(
      (reminder) =>
        reminder.kind === 'absolute' &&
        reminder.occurrenceId === task.occurrenceId &&
        previous.task.reminders.some(
          (before) =>
            before.id === reminder.id &&
            before.kind === 'absolute' &&
            before.occurrenceId !== reminder.occurrenceId,
        ),
    );
    if (moved.length)
      await client.query(
        `update task_reminders set occurrence_id=$3
         where workspace_id=$1 and task_id=$2 and id=any($4::uuid[])`,
        [
          workspaceId,
          task.id,
          task.occurrenceId,
          moved.map((reminder) => reminder.id),
        ],
      );
  }
}

async function persistChange(
  ctx: RepositoryContext,
  request: TaskWriteRequest,
  change: Change,
  previous: TaskRow | undefined,
) {
  const { client, db, actor, workspaceId } = ctx,
    { result, changed } = change;
  if (result.kind === 'refused' || result.kind === 'unchanged') return;
  const records: TaskFeedRecord[] = [];
  if (result.kind === 'purged') {
    await db
      .delete(tasks)
      .where(
        and(eq(tasks.workspaceId, workspaceId), eq(tasks.id, request.taskId)),
      );
    records.push({ kind: 'task_purge', taskId: request.taskId });
  } else {
    const task = result.task;
    await persistTask(ctx, task, changed, previous);
    records.push({ kind: 'task', task });
    if (result.kind === 'completed') {
      const c = result.completion;
      await db.insert(taskCompletions).values({
        workspaceId,
        taskId: task.id,
        id: c.id,
        occurrenceId: c.occurrenceId,
        dueDate: c.due?.date,
        dueTime: c.due?.time,
        completedBy: c.completedBy,
        completedAt: new Date(c.completedAt),
        checkedSteps: c.checkedSteps ? [...c.checkedSteps] : null,
      });
      records.push({ kind: 'task_completion', completion: c });
    }
    if (result.kind === 'reopened') {
      await db
        .delete(taskCompletions)
        .where(
          and(
            eq(taskCompletions.workspaceId, workspaceId),
            eq(taskCompletions.id, result.completionId),
          ),
        );
      records.push({
        kind: 'task_reopen',
        taskId: task.id,
        occurrenceId: task.occurrenceId,
        completionId: result.completionId,
      });
    }
    await db.insert(taskEvents).values({
      workspaceId,
      taskId: task.id,
      revision: task.revision,
      accountId: actor.accountId,
      grantId: request.grantId,
      deviceId: request.deviceId,
      command: request.command.kind,
      changedFields: changed,
      at:
        request.command.kind === 'create' && task.createdAt
          ? new Date(task.createdAt)
          : undefined,
    });
  }
  await emitSyncRows(client, {
    workspaceId,
    entries: records.map((payload) => ({
      entityKind: payload.kind,
      entityId:
        payload.kind === 'task_completion'
          ? payload.completion.id
          : request.taskId,
      revisionId: null,
      deleted: payload.kind === 'task_purge',
      payload,
    })),
  });
}

export async function writeTask(
  ctx: RepositoryContext,
  request: TaskWriteRequest,
): Promise<Result<TaskWriteResult>> {
  const { actor, workspaceId, client, db } = ctx;
  const role = await membershipRepository(ctx).role();
  if (
    !role ||
    !authorize(
      actor,
      workspaceId,
      role,
      request.command.kind === 'purge' ? 'purge' : 'write',
    ).ok
  )
    return fail('forbidden');
  const receipts = await client.query<{
    request_digest: string;
    value: TaskWriteResult | null;
  }>(
    `select request_digest,(outcome->'taskResult') || coalesce(outcome->'taskResultDetails','{}'::jsonb) as value
     from mutation_receipts where workspace_id=$1 and actor_account_id=$2 and mutation_id=$3`,
    [workspaceId, actor.accountId, request.mutationId],
  );
  const receipt = receipts.rows[0];
  if (receipt)
    return receipt.request_digest === request.digest && receipt.value
      ? ok(replayedOutcome(receipt.value))
      : fail('mutation_reused');
  const remember = async (value: TaskWriteResult) => {
    await db.insert(mutationReceipts).values({
      workspaceId,
      actorAccountId: actor.accountId,
      mutationId: request.mutationId,
      requestDigest: request.digest,
      outcome: taskReceipt(value),
    });
    return ok(value);
  };
  const { command } = request;
  let sourceClientId: string | null = null;
  if (
    request.grantId &&
    (command.kind === 'create' ||
      (command.kind === 'edit' && command.fields.source !== undefined))
  ) {
    const source = await client.query(
      'select notesapp_task_source_client($1) as id',
      [request.grantId],
    );
    sourceClientId = source.rows[0]?.id ?? null;
    if (!sourceClientId) return fail('forbidden');
  }
  if (command.kind === 'create' && sourceClientId && command.task.source?.key) {
    const existing = await taskWithSourceKey(
      ctx,
      sourceClientId,
      command.task.source.key,
    );
    if (existing)
      return remember({
        kind: 'unchanged',
        task: existing,
        conflicts: [],
      });
  }
  const rows = await client.query<TaskRow>(
    `select ${taskProjection} as task,t.field_revisions from tasks t where workspace_id=$1 and id=$2 for update of t`,
    [workspaceId, request.taskId],
  );
  const previous = rows.rows[0];
  if (!previous && command.kind === 'legacyReorder')
    return remember({ kind: 'purged', taskId: request.taskId });
  if (
    previous &&
    request.expectedRevision !== undefined &&
    previous.task.revision !== request.expectedRevision
  )
    return remember({ kind: 'refused', reason: 'stale_revision' });
  const change = await nextChange(ctx, request, role, previous, sourceClientId);
  if (!change.ok) return change;
  await persistChange(ctx, request, change.value, previous);
  return remember(change.value.result);
}
