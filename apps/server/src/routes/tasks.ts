import type { FastifyRequest } from 'fastify';
import {
  requestValidator,
  validateLegacyTaskReorder,
} from '@tidynotebook/api-contract';
import {
  requestDigest,
  isTaskListSort,
  type CreateTask,
  type TaskCommand,
  type TaskListKind,
  type TaskListQuery,
  type TaskWrite,
  type WorkspaceStore,
} from '@tidynotebook/core';
import { requireActor } from '../auth/actor.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import {
  DomainProblemError,
  RequestContractError,
  unwrapDomain,
} from '../plugins/problem.ts';
import { readProperty, storableText } from '../values.ts';
import { readOptionalText, readText, replayMark } from './files.ts';

type TaskWriteOperation =
  | 'createTask'
  | 'updateTask'
  | 'completeTask'
  | 'reopenTask'
  | 'trashTask'
  | 'restoreTask'
  | 'purgeTask';
const batchOperations = [
  'createTask',
  'updateTask',
  'completeTask',
  'reopenTask',
  'trashTask',
  'restoreTask',
] as const satisfies readonly TaskWriteOperation[];

type UpdateCommand =
  | Exclude<
      TaskCommand,
      { kind: 'purge' | 'restore' | 'trash' | 'edit' | 'setReminder' }
    >
  | Omit<Extract<TaskCommand, { kind: 'edit' }>, 'seenRevision'>
  | (Pick<
      Extract<TaskCommand, { kind: 'setReminder' }>,
      'kind' | 'reminder'
    > & { id?: string });

function createBody(body: unknown): body is CreateTask {
  return requestValidator('createTask', 'body')?.(body) === true;
}
function editBody(
  body: unknown,
): body is { seenRevision?: number; command: UpdateCommand } {
  return requestValidator('updateTask', 'body')?.(body) === true;
}

/**
 * The command of a task request.
 *
 * A device keeps a write in its queue until the server takes it, and sends no
 * later change before. So a character that the database refuses is replaced
 * here, and the write is not refused for it. The digest of the request stays
 * the digest of the body that the device sent.
 */
export function taskCommandOf(
  operation: TaskWriteOperation,
  request: unknown,
): TaskWrite {
  const body = storableText(request);
  switch (operation) {
    case 'createTask':
      if (createBody(body)) return { kind: 'create', task: body };
      break;
    case 'updateTask':
      if (editBody(body)) {
        const { command, seenRevision } = body;
        if (command.kind === 'edit')
          return {
            ...command,
            seenRevision,
          };
        if (command.kind === 'setReminder')
          return {
            kind: 'setReminder',
            id: readText(body, 'mutationId'),
            replaceId: command.id,
            reminder: command.reminder,
            seenRevision,
          };
        return command;
      }
      if (validateLegacyTaskReorder(body)) return { kind: 'legacyReorder' };
      break;
    case 'completeTask':
      return {
        kind: 'complete',
        completionId: readText(body, 'completionId'),
        occurrenceId: readText(body, 'occurrenceId'),
      };
    case 'reopenTask':
      return { kind: 'reopen', completionId: readText(body, 'completionId') };
    case 'trashTask':
      return { kind: 'trash', trashToken: readText(body, 'trashToken') };
    case 'restoreTask':
      return { kind: 'restore' };
    case 'purgeTask':
      return { kind: 'purge' };
  }
  throw new RequestContractError('body', [
    { path: '/', message: 'The task command is invalid.' },
  ]);
}
function taskActor(request: FastifyRequest, write: boolean) {
  const resolved = requireActor(request);
  if (
    resolved.delegatedScopes &&
    (!resolved.delegatedScopes.includes('tasks:read') ||
      (write && !resolved.delegatedScopes.includes('tasks:write')))
  ) {
    throw new DomainProblemError({ code: 'forbidden', fileIds: [] });
  }
  return resolved;
}
function taskQuery(query: unknown) {
  const list = readProperty(query, 'list'),
    limit = readProperty(query, 'limit'),
    overdue = readProperty(query, 'overdue'),
    sort = readProperty(query, 'sort'),
    priority = readProperty(query, 'priority');
  const filter: NonNullable<TaskListQuery['filter']> = {
    query: readOptionalText(query, 'query')?.trim() || null,
    dueFrom: readOptionalText(query, 'dueFrom'),
    dueThrough: readOptionalText(query, 'dueThrough'),
    overdue: typeof overdue === 'boolean' ? overdue : null,
    priority:
      priority === 1 || priority === 2 || priority === 3 || priority === 4
        ? priority
        : null,
    assigneeId: readOptionalText(query, 'assigneeId'),
    sourceKey: readOptionalText(query, 'sourceKey'),
  };
  if (
    filter.dueFrom !== null &&
    filter.dueThrough !== null &&
    filter.dueFrom > filter.dueThrough
  )
    throw new RequestContractError('query', [
      {
        path: '/dueThrough',
        message: 'Use a dueThrough date on or after dueFrom.',
      },
    ]);
  const hasFilters = Object.values(filter).some((value) => value !== null);
  const selected: TaskListKind =
    list === 'inbox' ||
    list === 'open' ||
    list === 'today' ||
    list === 'upcoming' ||
    list === 'assignedToMe' ||
    list === 'assignedToOthers' ||
    list === 'trash'
      ? list
      : hasFilters
        ? 'open'
        : 'inbox';
  return {
    list: selected,
    all: readProperty(query, 'scope') === 'all',
    limit: typeof limit === 'number' ? limit : 100,
    cursor: readOptionalText(query, 'cursor'),
    ...(hasFilters ? { filter } : {}),
    ...(isTaskListSort(sort) ? { sort } : {}),
  } satisfies TaskListQuery;
}
function json(body: unknown): HandlerResult {
  return {
    status: 200,
    mediaType: 'application/json',
    body,
    ...replayMark(body),
  };
}

export function createTaskHandlers(store: WorkspaceStore): HandlerMap {
  async function runWrite(
    sender: ReturnType<typeof taskActor>,
    workspaceId: string,
    taskId: string | null,
    operation: TaskWriteOperation,
    body: unknown,
  ) {
    const command = taskCommandOf(operation, body);
    const id = command.kind === 'create' ? command.task.id : taskId;
    if (id === null)
      throw new RequestContractError('body', [
        { path: '/taskId', message: 'Give the ID of the task to change.' },
      ]);
    const seenRevision = readProperty(body, 'seenRevision');
    const checkRevision =
      (command.kind === 'trash' || command.kind === 'restore') &&
      readProperty(body, 'requireCurrentRevision') === true;
    const digest = await requestDigest(
      operation,
      { workspaceId, taskId: id },
      body,
    );
    return store.transact(sender.actor, workspaceId, (tx) =>
      tx.tasks().write({
        command,
        taskId: id,
        digest,
        mutationId: readText(body, 'mutationId'),
        deviceId: readText(body, 'deviceId'),
        grantId: sender.delegatedGrantId ?? null,
        ...(checkRevision && typeof seenRevision === 'number'
          ? { expectedRevision: seenRevision }
          : {}),
      }),
    );
  }
  const write =
    (operation: TaskWriteOperation) => async (request: FastifyRequest) => {
      return json(
        unwrapDomain(
          await runWrite(
            taskActor(request, true),
            readText(request.params, 'workspaceId'),
            readOptionalText(request.params, 'taskId'),
            operation,
            request.body,
          ),
        ),
      );
    };
  return {
    mutateTasks: async (request) => {
      const sender = taskActor(request, true);
      const workspaceId = readText(request.params, 'workspaceId');
      const items: unknown = readProperty(request.body, 'items');
      if (!Array.isArray(items))
        throw new RequestContractError('body', [
          { path: '/items', message: 'Give the task writes to run.' },
        ]);
      const results = [];
      for (const item of items) {
        const operation = batchOperations.find(
          (op) => op === readProperty(item, 'operation'),
        );
        const body = readProperty(item, 'body');
        const taskId = readOptionalText(item, 'taskId');
        if (
          !operation ||
          (operation !== 'createTask' && taskId === null) ||
          !requestValidator(operation, 'body')?.(body)
        ) {
          results.push({ error: 'invalid_request' });
          continue;
        }
        const result = await runWrite(
          sender,
          workspaceId,
          taskId,
          operation,
          body,
        );
        results.push(
          result.ok ? { result: result.value } : { error: result.error.code },
        );
      }
      return json({ results });
    },
    emptyTaskTrash: async (request) => {
      const { actor } = taskActor(request, true);
      const workspaceId = readText(request.params, 'workspaceId'),
        mutationId = readText(request.body, 'mutationId');
      const observed = readProperty(request.body, 'entries');
      if (!Array.isArray(observed))
        throw new RequestContractError('body', [
          { path: '/entries', message: 'The Trash entries are required.' },
        ]);
      const entries = observed.map((row: unknown) => ({
        taskId: readText(row, 'taskId'),
        trashToken: readText(row, 'trashToken'),
      }));
      const digest = await requestDigest(
        'emptyTaskTrash',
        { workspaceId },
        request.body,
      );
      return json(
        unwrapDomain(
          await store.transact(actor, workspaceId, (tx) =>
            tx.tasks().emptyTrash(mutationId, digest, entries),
          ),
        ),
      );
    },
    listTasks: async (request) => {
      const { actor } = taskActor(request, false);
      return json(
        unwrapDomain(
          await store.transact(
            actor,
            readText(request.params, 'workspaceId'),
            (tx) => tx.tasks().list(taskQuery(request.query)),
            { readOnly: true },
          ),
        ),
      );
    },
    getTask: async (request) => {
      const { actor } = taskActor(request, false);
      const task = unwrapDomain(
        await store.transact(
          actor,
          readText(request.params, 'workspaceId'),
          (tx) => tx.tasks().get(readText(request.params, 'taskId')),
          { readOnly: true },
        ),
      );
      return json({ task });
    },
    countTasks: async (request) => {
      const { actor } = taskActor(request, false);
      const count = unwrapDomain(
        await store.transact(
          actor,
          readText(request.params, 'workspaceId'),
          (tx) => tx.tasks().count(taskQuery(request.query).all),
          { readOnly: true },
        ),
      );
      return json({ count });
    },
    listCompletions: async (request) => {
      const { actor } = taskActor(request, false);
      return json(
        unwrapDomain(
          await store.transact(
            actor,
            readText(request.params, 'workspaceId'),
            (tx) => tx.tasks().completions(taskQuery(request.query)),
            { readOnly: true },
          ),
        ),
      );
    },
    createTask: write('createTask'),
    updateTask: write('updateTask'),
    completeTask: write('completeTask'),
    reopenTask: write('reopenTask'),
    trashTask: write('trashTask'),
    restoreTask: write('restoreTask'),
    purgeTask: write('purgeTask'),
  };
}
