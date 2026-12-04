import { randomUUID } from 'node:crypto';
import type { OperationId } from '@notesapp/api-contract';
import { taskListSorts, workspaceRoles } from '@notesapp/core';
import { toolMutationId } from './mutation-id.ts';
import {
  cursorSchema,
  defaultToolPageSize,
  fits,
  idSchema,
  limitSchema,
  number,
  objectSchema,
  readTool,
  record,
  rows,
  text,
  tooLarge,
  ToolFailure,
} from './read-support.ts';
import type { ContractCall, ContractInput } from './registry.ts';
import { writeTool } from './write-tools.ts';

async function taskCall(
  call: ContractCall,
  id: OperationId,
  input: ContractInput,
) {
  const reply = await call(id, input);
  if (
    (input.query?.cursor || input.query?.afterAccountId) &&
    (reply.status === 400 || reply.status === 422)
  )
    throw new ToolFailure(
      'The task list cursor is invalid. Start the list again without a cursor. Use nextCursor with the same workspace, list, scope, filters and sort.',
    );
  if (reply.status !== 200)
    throw new ToolFailure(
      reply.status === 401 || reply.status === 403 || reply.status === 404
        ? 'The task or workspace is unavailable. Check your access.'
        : reply.status === 423
          ? 'This account is locked. Open the application to unlock it.'
          : reply.status === 429 || reply.status >= 500
            ? 'The server cannot finish the task request. Try again later.'
            : record(reply.body).code === 'mutation_reused'
              ? 'This request ID was already used for different input. Use a new request ID for a different change.'
              : 'The task request is invalid. Check the field names, values and date formats.',
    );
  return record(reply.body);
}
async function workspace(input: Record<string, unknown>, call: ContractCall) {
  if (typeof input.workspaceId === 'string') return input.workspaceId;
  const list = await taskCall(call, 'listWorkspaces', {});
  const personal = rows(list, 'workspaces').find(
    (row) => row.personal === true && row.role === 'owner',
  );
  if (!personal)
    throw new ToolFailure(
      'The Personal workspace is unavailable. Enter a workspace ID.',
    );
  return text(personal, 'workspaceId');
}

const string = { type: 'string' };
const nullableString = { type: ['string', 'null'] };
const revision = { type: 'integer', minimum: 1 };
const taskFields = {
  title: string,
  description: string,
  due: {
    ...objectSchema({ date: string, time: string }, ['date']),
    type: ['object', 'null'],
  },
  priority: { enum: [1, 2, 3, 4] },
  assigneeId: nullableString,
  repeat: {
    ...objectSchema(
      {
        pattern: objectSchema(
          {
            frequency: {
              enum: ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'],
            },
            weekdays: {
              type: 'array',
              items: { type: 'integer' },
              description: 'Monday is 1 and Sunday is 7.',
            },
            on: {
              type: 'object',
              description: 'Monthly day, or ordinal and weekday.',
            },
            month: { type: 'integer' },
            day: { type: 'integer' },
          },
          ['frequency'],
        ),
        anchor: string,
        interval: { type: 'integer' },
        until: string,
      },
      ['pattern', 'anchor', 'interval'],
    ),
    type: ['object', 'null'],
  },
  source: {
    ...objectSchema({ url: nullableString, key: nullableString }),
    type: ['object', 'null'],
  },
};
const taskShape = {
  type: 'object',
  properties: {
    ...taskFields,
    repeat: { type: ['object', 'null'] },
    source: { type: ['object', 'null'] },
    id: string,
    workspaceId: string,
    occurrenceId: string,
    revision,
    state: { enum: ['open', 'completed'] },
    trashedAt: nullableString,
    reminders: { type: 'array', items: { type: 'object' } },
  },
  required: ['id', 'workspaceId', 'revision', 'state'],
};
const pageInput = {
  workspaceId: idSchema,
  cursor: cursorSchema,
  limit: limitSchema,
};
const filterInput = {
  query: string,
  dueFrom: { type: 'string', format: 'date' },
  dueThrough: { type: 'string', format: 'date' },
  overdue: { type: 'boolean' },
  priority: taskFields.priority,
  assigneeId: { oneOf: [idSchema, { const: 'unassigned' }] },
  sourceKey: string,
  sort: { enum: [...taskListSorts] },
};
const listTasks = readTool(
  {
    name: 'list_tasks',
    description:
      'Browse tasks. Without a list or filters, read Inbox. Filters search open tasks by default. Use overdue true for passed deadlines, or list upcoming for future dates. Use list completed for completion IDs, mode get for one task, mode count for the tasks due to you, or mode assignees for member IDs and time zones. Omit workspaceId for Personal. Use scope all to read open, assigned, Today or Upcoming tasks across workspaces. Pass nextCursor with the same options for the next page.',
    inputSchema: {
      type: 'object',
      oneOf: [
        objectSchema(
          { workspaceId: idSchema, mode: { const: 'get' }, taskId: idSchema },
          ['mode', 'taskId'],
        ),
        objectSchema(
          {
            workspaceId: idSchema,
            mode: { const: 'count' },
            scope: { enum: ['workspace', 'all'] },
          },
          ['mode'],
        ),
        objectSchema(
          { ...pageInput, mode: { const: 'assignees' }, cursor: idSchema },
          ['mode'],
        ),
        objectSchema(
          {
            ...pageInput,
            mode: { const: 'list' },
            list: { const: 'completed' },
          },
          ['list'],
        ),
        objectSchema({
          ...pageInput,
          ...filterInput,
          mode: { const: 'list' },
          list: {
            enum: [
              'inbox',
              'open',
              'today',
              'upcoming',
              'assignedToMe',
              'assignedToOthers',
              'trash',
            ],
          },
          scope: { enum: ['workspace', 'all'] },
        }),
      ],
    },
    outputSchema: objectSchema({
      tasks: { type: 'array', items: taskShape },
      nextCursor: nullableString,
      task: taskShape,
      count: { type: 'integer' },
      assignees: {
        type: 'array',
        items: objectSchema(
          {
            accountId: idSchema,
            name: nullableString,
            role: { enum: [...workspaceRoles] },
            timeZone: string,
          },
          ['accountId', 'name', 'role', 'timeZone'],
        ),
      },
      items: {
        type: 'array',
        items: objectSchema(
          { task: taskShape, completion: { type: 'object' } },
          ['task', 'completion'],
        ),
      },
    }),
  },
  [
    'listWorkspaces',
    'listTasks',
    'getTask',
    'countTasks',
    'listCompletions',
    'listTaskAssignees',
  ],
  async (input, call) => {
    const workspaceId = await workspace(input, call);
    if (input.mode === 'get')
      return taskCall(call, 'getTask', {
        params: { workspaceId, taskId: text(input, 'taskId') },
      });
    const scope = input.scope === 'all' ? 'all' : 'workspace';
    if (input.mode === 'count')
      return taskCall(call, 'countTasks', {
        params: { workspaceId },
        query: { scope },
      });
    if (
      typeof input.dueFrom === 'string' &&
      typeof input.dueThrough === 'string' &&
      input.dueFrom > input.dueThrough
    )
      throw new ToolFailure('Use a dueThrough date on or after dueFrom.');
    const filters: Record<string, string | number | boolean> = {};
    for (const name of Object.keys(filterInput)) {
      const value = input[name];
      if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
      )
        filters[name] = value;
    }
    const assignees = input.mode === 'assignees';
    const operation = assignees
      ? 'listTaskAssignees'
      : input.list === 'completed'
        ? 'listCompletions'
        : 'listTasks';
    let limit = number(input, 'limit', defaultToolPageSize);
    for (;;) {
      const result = await taskCall(call, operation, {
        params: { workspaceId },
        query: {
          limit,
          ...(operation === 'listTasks'
            ? {
                ...filters,
                scope,
                ...(typeof input.list === 'string' ? { list: input.list } : {}),
              }
            : {}),
          ...(typeof input.cursor === 'string'
            ? { [assignees ? 'afterAccountId' : 'cursor']: input.cursor }
            : {}),
        },
      });
      const page = assignees
        ? { assignees: result.assignees, nextCursor: result.nextAfterAccountId }
        : result;
      if (fits(page)) return page;
      if (limit === 1) tooLarge();
      limit = Math.max(1, Math.floor(limit / 2));
    }
  },
  undefined,
  'tasks:read',
);

const writeShape = objectSchema(
  {
    taskId: idSchema,
    workspaceId: idSchema,
    occurrenceId: idSchema,
    revision,
    state: { enum: ['open', 'completed'] },
    outcome: { enum: ['applied', 'unchanged', 'completed', 'reopened'] },
    completionId: idSchema,
    conflicts: { type: 'array', items: { type: 'string' } },
    task: taskShape,
    descriptionOmitted: { type: 'boolean' },
  },
  ['taskId', 'workspaceId', 'occurrenceId', 'revision', 'state', 'outcome'],
);
function writeResult(answer: Record<string, unknown>) {
  if (answer.kind === 'refused') {
    const messages: Record<string, string> = {
      source_key_owner:
        'Another app owns this source key. You can edit the source URL. Use the app that set the key to change it.',
      source_key_conflict:
        'A task already uses that source key. Choose a different key.',
      reminder_not_found:
        'This reminder is unavailable. Read the task and use a current reminder ID.',
      trashed:
        'The task is in Trash. Restore it with delete_task before changing it.',
      invalid:
        'The task fields do not form a valid task. Check the deadline, repeat, reminders and assignee.',
    };
    throw new ToolFailure(
      typeof answer.reason === 'string' &&
        Object.hasOwn(messages, answer.reason)
        ? messages[answer.reason]
        : 'The task changed or this command is unavailable. Read the task again.',
    );
  }
  const task = record(answer.task);
  const summary = {
    taskId: task.id,
    workspaceId: task.workspaceId,
    occurrenceId: task.occurrenceId,
    revision: task.revision,
    state: task.state,
    outcome: answer.kind,
    ...(answer.conflicts ? { conflicts: answer.conflicts } : {}),
    ...(answer.completion
      ? { completionId: record(answer.completion).id }
      : {}),
    ...(answer.completionId ? { completionId: answer.completionId } : {}),
  };
  const body = { ...summary, task };
  if (fits(body)) return body;
  const { description: _description, ...shortTask } = task;
  return { ...summary, task: shortTask, descriptionOmitted: true };
}
const reminderProperties = {
  minutes: { type: 'integer' },
  date: string,
  time: string,
};
const reminderInput = {
  oneOf: [
    objectSchema({ kind: { const: 'automatic' } }, ['kind']),
    objectSchema(
      { kind: { const: 'relative' }, minutes: reminderProperties.minutes },
      ['kind', 'minutes'],
    ),
    objectSchema(
      {
        kind: { const: 'absolute' },
        date: reminderProperties.date,
        time: reminderProperties.time,
      },
      ['kind', 'date', 'time'],
    ),
  ],
};
const createTask = writeTool(
  {
    name: 'create_task',
    description:
      'Create a task in Personal unless you give workspaceId. Omit due for Inbox. Use due.date YYYY-MM-DD and due.time HH:mm in the assignee time zone, or your zone if unassigned. Use repeat.pattern.frequency with anchor date and interval. Give a requestId UUID and reuse the same input to retry a lost response. A stable source.key finds the same task from this app.',
    inputSchema: objectSchema(
      {
        workspaceId: idSchema,
        ...taskFields,
        source: objectSchema({ url: string, key: string }),
        reminders: { type: 'array', items: reminderInput },
        requestId: idSchema,
      },
      ['title'],
    ),
    outputSchema: writeShape,
    annotations: { idempotentHint: false },
  },
  ['listWorkspaces', 'createTask'],
  async (input, call, grantId) => {
    const workspaceId = await workspace(input, call);
    const {
      workspaceId: _workspaceId,
      requestId,
      reminders,
      ...fields
    } = input;
    const stableId = (name: string) =>
      requestId === undefined
        ? randomUUID()
        : toolMutationId(grantId, name, { workspaceId, requestId });
    const occurrenceId = stableId('create_task:occurrence');
    const mapped = Array.isArray(reminders)
      ? reminders.map((value, index) => {
          const r = record(value);
          return {
            ...r,
            id: stableId(`create_task:reminder:${index}`),
            ...(r.kind === 'absolute' ? { occurrenceId, spent: false } : {}),
          };
        })
      : [];
    const answer = await taskCall(call, 'createTask', {
      params: { workspaceId },
      body: {
        ...fields,
        id: stableId('create_task:task'),
        occurrenceId,
        mutationId: stableId('create_task'),
        deviceId: 'mcp',
        position: 'z',
        reminders: mapped,
      },
    });
    return writeResult(answer);
  },
  'tasks:write',
  'Give a title. For a deadline, give due.date as YYYY-MM-DD and optional due.time as HH:mm. Use the local time for the task and leave out zone names and offsets.',
);

const target = {
  workspaceId: idSchema,
  taskId: idSchema,
  seenRevision: revision,
};
const targetKeys = ['workspaceId', 'taskId', 'seenRevision'];
const updateTask = writeTool(
  {
    name: 'update_task',
    description:
      'Edit task fields with command.kind edit and command.fields. Omit seenRevision to edit the current task. Give it to detect field conflicts. Set source or its url or key to null to clear it. Use setReminder with reminder and optional id to add or replace it, or removeReminder with id. Use a requestId UUID to retry a lost response.',
    inputSchema: objectSchema(
      {
        ...target,
        requestId: idSchema,
        command: {
          type: 'object',
          oneOf: [
            objectSchema(
              {
                kind: { const: 'edit' },
                fields: { ...objectSchema(taskFields), minProperties: 1 },
                nextOccurrenceId: idSchema,
              },
              ['kind', 'fields'],
            ),
            objectSchema(
              { kind: { const: 'addReminder' }, reminder: { type: 'object' } },
              ['kind', 'reminder'],
            ),
            objectSchema(
              {
                kind: { const: 'setReminder' },
                reminder: reminderInput,
                id: idSchema,
              },
              ['kind', 'reminder'],
            ),
            objectSchema({ kind: { const: 'removeReminder' }, id: idSchema }, [
              'kind',
              'id',
            ]),
          ],
        },
      },
      ['workspaceId', 'taskId', 'command'],
    ),
    outputSchema: writeShape,
    annotations: { destructiveHint: true, idempotentHint: false },
  },
  ['updateTask'],
  async (input, call, grantId) => {
    const { requestId, seenRevision } = input;
    const workspaceId = text(input, 'workspaceId');
    const taskId = text(input, 'taskId');
    const command = record(input.command);
    const reminder =
      command.kind === 'addReminder' ? record(command.reminder) : null;
    const mutationId =
      requestId !== undefined
        ? toolMutationId(grantId, 'update_task', {
            workspaceId,
            taskId,
            requestId,
          })
        : seenRevision === undefined
          ? randomUUID()
          : toolMutationId(grantId, 'update_task', input);
    const answer = await taskCall(call, 'updateTask', {
      params: { workspaceId, taskId },
      body: {
        mutationId,
        deviceId: 'mcp',
        ...(seenRevision === undefined ? {} : { seenRevision }),
        command:
          reminder !== null && reminder.id === undefined
            ? { kind: 'setReminder', reminder }
            : command.kind === 'edit' && !command.nextOccurrenceId
              ? { ...command, nextOccurrenceId: mutationId }
              : command,
      },
    });
    return writeResult(answer);
  },
  'tasks:write',
  'Give workspaceId, taskId and command. To change fields, set command.kind to edit and give command.fields.',
);
const completeTask = writeTool(
  {
    name: 'complete_task',
    description:
      'Complete the occurrence you read with list_tasks in get mode. Pass its revision as seenRevision and give its occurrenceId. To reopen the last completion, pass the resulting revision and completionId and set action to reopen.',
    inputSchema: {
      type: 'object',
      oneOf: [
        objectSchema(
          { ...target, action: { const: 'complete' }, occurrenceId: idSchema },
          [...targetKeys, 'occurrenceId'],
        ),
        objectSchema(
          { ...target, action: { const: 'reopen' }, completionId: idSchema },
          [...targetKeys, 'action', 'completionId'],
        ),
      ],
    },
    outputSchema: writeShape,
    annotations: { destructiveHint: true },
  },
  ['completeTask', 'reopenTask'],
  async (input, call, grantId) => {
    const mutationId = toolMutationId(grantId, 'complete_task', input),
      reopen = input.action === 'reopen';
    const answer = await taskCall(
      call,
      reopen ? 'reopenTask' : 'completeTask',
      {
        params: {
          workspaceId: text(input, 'workspaceId'),
          taskId: text(input, 'taskId'),
        },
        body: {
          mutationId,
          deviceId: 'mcp',
          seenRevision: input.seenRevision,
          ...(reopen
            ? { completionId: input.completionId }
            : { occurrenceId: input.occurrenceId, completionId: mutationId }),
        },
      },
    );
    return writeResult(answer);
  },
  'tasks:write',
  'Give workspaceId, taskId and seenRevision. To complete, give occurrenceId. To reopen, set action to reopen and give completionId.',
);
const deleteTask = writeTool(
  {
    name: 'delete_task',
    description:
      'Move a task to Trash, or set action to restore to bring it back. Use the revision from list_tasks or the last write as seenRevision. Repeat the same input to retry a lost response.',
    inputSchema: objectSchema(
      { ...target, action: { enum: ['trash', 'restore'] } },
      targetKeys,
    ),
    outputSchema: objectSchema(
      {
        ...writeShape.properties,
        trashedAt: { type: ['string', 'null'] },
      },
      [...writeShape.required, 'trashedAt'],
    ),
    annotations: { destructiveHint: true },
  },
  ['trashTask', 'restoreTask'],
  async (input, call, grantId) => {
    const workspaceId = text(input, 'workspaceId');
    const taskId = text(input, 'taskId');
    const action = input.action === 'restore' ? 'restore' : 'trash';
    const seenRevision = input.seenRevision;
    const mutationId = toolMutationId(grantId, 'delete_task', {
      workspaceId,
      taskId,
      action,
      seenRevision,
    });
    const answer = await taskCall(
      call,
      action === 'restore' ? 'restoreTask' : 'trashTask',
      {
        params: { workspaceId, taskId },
        body: {
          mutationId,
          deviceId: 'mcp',
          seenRevision,
          requireCurrentRevision: true,
          ...(action === 'trash' ? { trashToken: mutationId } : {}),
        },
      },
    );
    if (answer.kind === 'refused' && answer.reason === 'stale_revision')
      throw new ToolFailure(
        'The task changed. Read it with list_tasks in get mode and use its current revision.',
      );
    return { ...writeResult(answer), trashedAt: record(answer.task).trashedAt };
  },
  'tasks:write',
  'Give workspaceId, taskId and seenRevision. Set action to restore to bring the task back from Trash.',
);
export const taskTools = [
  listTasks,
  createTask,
  updateTask,
  completeTask,
  deleteTask,
];
