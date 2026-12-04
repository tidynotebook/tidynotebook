import type { FastifyRequest } from 'fastify';
import {
  requestValidator,
  validateLegacyTaskReorder,
} from '@notesapp/api-contract';
import {
  requestDigest,
  isTaskListSort,
  type CreateTask,
  type TaskCommand,
  type TaskListKind,
  type TaskListQuery,
  type TaskWrite,
  type WorkspaceStore,
} from '@notesapp/core';
import { requireActor } from '../auth/actor.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import {
  DomainProblemError,
  RequestContractError,
  unwrapDomain,
} from '../plugins/problem.ts';
import { readProperty } from '../values.ts';
import { readOptionalText, readText } from './files.ts';

type TaskWriteOperation =
  | 'createTask'
  | 'updateTask'
  | 'completeTask'
  | 'reopenTask'
  | 'trashTask'
  | 'restoreTask'
  | 'purgeTask';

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
function commandOf(operation: TaskWriteOperation, body: unknown): TaskWrite {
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
            nextOccurrenceId:
              command.nextOccurrenceId ?? readText(body, 'mutationId'),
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
  return { status: 200, mediaType: 'application/json', body };
}

export function createTaskHandlers(store: WorkspaceStore): HandlerMap {
  const write =
    (operation: TaskWriteOperation) => async (request: FastifyRequest) => {
      const sender = taskActor(request, true),
        workspaceId = readText(request.params, 'workspaceId');
      const command = commandOf(operation, request.body);
      const taskId =
        command.kind === 'create'
          ? command.task.id
          : readText(request.params, 'taskId');
      const seenRevision = readProperty(request.body, 'seenRevision');
      const checkRevision =
        (command.kind === 'trash' || command.kind === 'restore') &&
        readProperty(request.body, 'requireCurrentRevision') === true;
      const digest = await requestDigest(
        operation,
        { workspaceId, taskId },
        request.body,
      );
      return json(
        unwrapDomain(
          await store.transact(sender.actor, workspaceId, (tx) =>
            tx.tasks().write({
              command,
              taskId,
              digest,
              mutationId: readText(request.body, 'mutationId'),
              deviceId: readText(request.body, 'deviceId'),
              grantId: sender.delegatedGrantId ?? null,
              ...(checkRevision && typeof seenRevision === 'number'
                ? { expectedRevision: seenRevision }
                : {}),
            }),
          ),
        ),
      );
    };
  return {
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
