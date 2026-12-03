import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  applyTaskCommand,
  authorize,
  completeTask,
  createTask,
  fail,
  floatingTimeAt,
  ok,
  reopenTask,
  type Role,
  type Task,
  type TaskCompletion,
  type TaskFields,
  type TaskFeedRecord,
  type TaskWriteRequest,
  type TaskWriteResult,
  type Result,
} from '@notesapp/core';
import {
  mutationReceipts,
  taskEvents,
  taskCompletions,
  taskReminders,
  tasks,
} from '../schema.ts';
import { emitSyncRows } from '../snapshots.ts';
import type { RepositoryContext } from './context.ts';
import { membershipRepository } from './membership-repository.ts';
import { taskProjection, completionProjection } from './task-projections.ts';

interface TaskRow {
  task: Task;
  field_revisions: Partial<Record<keyof TaskFields, number>>;
}
type Change = { result: TaskWriteResult; changed: readonly string[] };
type LegacyTaskRevision = {
  taskId: string;
  deviceId: string;
  nextSeenRevision: number;
  baseRevision: number;
};

async function taskSeenRevision(
  ctx: RepositoryContext,
  request: TaskWriteRequest,
  task: Task,
  seenRevision: number,
) {
  if (seenRevision <= task.revision) return seenRevision;
  // The old client advanced its local revision when it queued a reorder.
  // Use that device's receipt to remove the skipped revisions from later edits.
  const { client, workspaceId, actor } = ctx;
  const { rows } = await client.query<{ revision: LegacyTaskRevision }>(
    `select outcome->'legacyTaskRevision' as revision
       from mutation_receipts
      where workspace_id=$1 and actor_account_id=$2
        and outcome->'legacyTaskRevision'->>'taskId'=$3
        and outcome->'legacyTaskRevision'->>'deviceId'=$4
      order by created_at desc, mutation_id desc limit 1`,
    [workspaceId, actor.accountId, task.id, request.deviceId],
  );
  const previous = rows[0]?.revision;
  return previous && seenRevision >= previous.nextSeenRevision
    ? seenRevision - previous.nextSeenRevision + previous.baseRevision
    : seenRevision;
}

async function nextChange(
  ctx: RepositoryContext,
  request: TaskWriteRequest,
  command: Exclude<TaskWriteRequest['command'], { kind: 'legacyReorder' }>,
  role: Role,
  row: TaskRow | undefined,
  sourceClientId: string | null,
): Promise<Result<Change>> {
  const { taskId } = request,
    { actor, workspaceId, client } = ctx;
  if (!row && command.kind !== 'create') return fail('not_found');
  if (row && command.kind === 'create') {
    return ok({ result: { kind: 'refused', reason: 'invalid' }, changed: [] });
  }
  const task = row?.task;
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
  const members = await client.query<{ account_id: string }>(
    'select account_id from memberships where workspace_id=$1',
    [workspaceId],
  );
  const memberIds = new Set(members.rows.map((r) => r.account_id));
  const member = (id: string) => memberIds.has(id);
  const clock = await client.query<{
    zone: string;
    automatic_minutes: number | null;
  }>('select * from notesapp_task_clock($1,$2,$3)', [
    workspaceId,
    assignee,
    task?.createdBy ?? actor.accountId,
  ]);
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
        ],
      });
    return result.reason === 'permission'
      ? fail('forbidden')
      : ok({ result: { kind: 'refused', reason: 'invalid' }, changed: [] });
  }
  if (!task || !row) return fail('not_found');
  let conflicts: readonly (keyof TaskFields)[] = [];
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
    outcome = reopenTask(
      task,
      latest.rows[0]?.completion ?? null,
      command.completionId,
      role,
    );
  } else {
    const edit = applyTaskCommand(task, command, {
      role,
      member,
      automaticId,
      at,
      fieldRevisions: row.field_revisions,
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
        changed: [
          'state',
          'occurrenceId',
          ...(JSON.stringify(task.due) === JSON.stringify(outcome.task.due)
            ? []
            : ['due']),
        ],
      });
  }
}

async function persistTask(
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
  if (previous) {
    await db
      .update(tasks)
      .set(values)
      .where(and(eq(tasks.workspaceId, workspaceId), eq(tasks.id, task.id)));
  } else {
    await db.insert(tasks).values({
      ...values,
      workspaceId,
      id: task.id,
      sourceKey: task.source?.key,
      sourceClientId: task.source?.clientId,
      sourceUrl: task.source?.url,
      createdBy: task.createdBy,
      createdByGrant: task.createdByGrant,
    });
  }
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
  const role = await membershipRepository(ctx).role(actor.accountId);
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
    "select request_digest,outcome->'taskResult' as value from mutation_receipts where workspace_id=$1 and actor_account_id=$2 and mutation_id=$3",
    [workspaceId, actor.accountId, request.mutationId],
  );
  const receipt = receipts.rows[0];
  if (receipt)
    return receipt.request_digest === request.digest && receipt.value
      ? ok(receipt.value)
      : fail('mutation_reused');
  const remember = async (
    value: TaskWriteResult,
    legacyTaskRevision?: LegacyTaskRevision,
  ) => {
    await db.insert(mutationReceipts).values({
      workspaceId,
      actorAccountId: actor.accountId,
      mutationId: request.mutationId,
      requestDigest: request.digest,
      outcome: { taskResult: value, legacyTaskRevision },
    });
    return ok(value);
  };
  const { command } = request;
  let sourceClientId: string | null = null;
  if (command.kind === 'create' && request.grantId) {
    const source = await client.query<{ id: string | null }>(
      'select notesapp_task_source_client($1) as id',
      [request.grantId],
    );
    sourceClientId = source.rows[0]?.id ?? null;
    if (!sourceClientId) return fail('forbidden');
  }
  if (command.kind === 'create' && sourceClientId && command.task.source?.key) {
    const existing = await client.query<{ task: Task }>(
      `select ${taskProjection} as task from tasks t where t.workspace_id=$1 and t.source_client_id=$2 and t.source_key=$3`,
      [workspaceId, sourceClientId, command.task.source.key],
    );
    if (existing.rows[0])
      return remember({
        kind: 'unchanged',
        task: existing.rows[0].task,
        conflicts: [],
      });
  }
  const rows = await client.query<TaskRow>(
    `select ${taskProjection} as task,t.field_revisions from tasks t where workspace_id=$1 and id=$2 for update of t`,
    [workspaceId, request.taskId],
  );
  const previous = rows.rows[0];
  if (command.kind === 'legacyReorder') {
    if (!previous) return remember({ kind: 'purged', taskId: request.taskId });
    const { task } = previous;
    const baseRevision = await taskSeenRevision(
      ctx,
      request,
      task,
      command.seenRevision,
    );
    return remember(
      { kind: 'unchanged', task, conflicts: [] },
      baseRevision <= task.revision
        ? {
            taskId: task.id,
            deviceId: request.deviceId,
            nextSeenRevision: command.seenRevision + 1,
            baseRevision,
          }
        : undefined,
    );
  }
  const edit =
    command.kind === 'edit' && previous
      ? {
          ...command,
          seenRevision: await taskSeenRevision(
            ctx,
            request,
            previous.task,
            command.seenRevision,
          ),
        }
      : command;
  const change = await nextChange(
    ctx,
    request,
    edit,
    role,
    previous,
    sourceClientId,
  );
  if (!change.ok) return change;
  await persistChange(ctx, request, change.value, previous);
  return remember(change.value.result);
}
