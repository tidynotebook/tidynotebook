import type { Tool } from '@modelcontextprotocol/server';
import { randomUUID } from 'node:crypto';
import {
  findOperation,
  standaloneContractSchema,
  type OperationId,
} from '@notesapp/api-contract';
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

type ToolProperties = NonNullable<Tool['inputSchema']['properties']>;
function isToolProperties(value: unknown): value is ToolProperties {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (field) => field && typeof field === 'object' && !Array.isArray(field),
    )
  );
}
function bodyProperties(operation: OperationId) {
  const body = record(
    standaloneContractSchema(findOperation(operation)?.request.body),
  );
  if (!isToolProperties(body.properties))
    throw new Error('The operation needs an object schema for its body.');
  return body.properties;
}
function field(properties: ToolProperties, key: string) {
  const schema = properties[key];
  if (!schema) throw new Error('The contract field is missing.');
  return schema;
}
function responseShape(operation: OperationId) {
  return record(
    standaloneContractSchema(
      findOperation(operation)?.responses.find((r) => r.status === 200)?.schema,
    ),
  );
}
async function taskCall(
  call: ContractCall,
  id: OperationId,
  input: ContractInput,
) {
  const reply = await call(id, input);
  if (
    id === 'listTasks' &&
    input.query?.cursor &&
    (reply.status === 400 || reply.status === 422)
  )
    throw new ToolFailure(
      'The task list cursor is invalid. Start the list again without a cursor. Use nextCursor with the same workspace, list and scope.',
    );
  if (reply.status !== 200)
    throw new ToolFailure(
      reply.status === 401 || reply.status === 403 || reply.status === 404
        ? 'The task or workspace is unavailable. Check your access.'
        : reply.status === 423
          ? 'This account is locked. Open the application to unlock it.'
          : reply.status === 429 || reply.status >= 500
            ? 'The server cannot finish the task request. Try again later.'
            : 'The request did not finish. Check the task fields and the current revision.',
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

const listShape = responseShape('listTasks'),
  singleShape = responseShape('getTask'),
  countShape = responseShape('countTasks');
const listTasks = readTool(
  {
    name: 'list_tasks',
    description:
      'Use mode get with taskId to read one task and its revision. Use mode count for open tasks assigned to you that are due today or earlier. Without mode or list, read Inbox. Use list upcoming for future deadlines. An omitted workspaceId selects Personal. Set scope to all for counts, Today, Upcoming, and assigned lists across workspaces. Inbox and Trash use one workspace. Pass nextCursor as cursor with the same workspace, list and scope.',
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
        objectSchema({
          workspaceId: idSchema,
          mode: { const: 'list' },
          list: {
            enum: [
              'inbox',
              'today',
              'upcoming',
              'assignedToMe',
              'assignedToOthers',
              'trash',
            ],
          },
          scope: { enum: ['workspace', 'all'] },
          cursor: cursorSchema,
          limit: limitSchema,
        }),
      ],
    },
    outputSchema: {
      type: 'object',
      oneOf: [listShape, singleShape, countShape],
    },
  },
  ['listWorkspaces', 'listTasks', 'getTask', 'countTasks'],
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
    let limit = number(input, 'limit', defaultToolPageSize);
    for (;;) {
      const page = await taskCall(call, 'listTasks', {
        params: { workspaceId },
        query: {
          scope,
          limit,
          list: typeof input.list === 'string' ? input.list : 'inbox',
          ...(typeof input.cursor === 'string' ? { cursor: input.cursor } : {}),
        },
      });
      if (fits(page)) return page;
      if (limit === 1) tooLarge();
      limit = Math.max(1, Math.floor(limit / 2));
    }
  },
  undefined,
  'tasks:read',
);

const createFields = bodyProperties('createTask'),
  updateFields = bodyProperties('updateTask');
const revision = field(updateFields, 'seenRevision');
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
  },
  ['taskId', 'workspaceId', 'occurrenceId', 'revision', 'state', 'outcome'],
);
function writeResult(answer: Record<string, unknown>) {
  if (answer.kind === 'refused')
    throw new ToolFailure(
      'The task changed or this command is unavailable. Read the task again.',
    );
  const task = record(answer.task);
  return {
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
}
const reminderProperties = {
  minutes: { type: 'integer', minimum: 0, maximum: 40320 },
  date: { type: 'string', format: 'date' },
  time: { type: 'string', pattern: '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' },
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
      'Create a task in Personal unless you give workspaceId. Omit due for Inbox. Give due.date as YYYY-MM-DD and optional due.time as HH:mm in the assignee account time zone. For an unassigned task, use your account time zone. If no zone is saved, use UTC. Convert times from other zones before you send them. The account can add an automatic reminder for a timed deadline. Find reminders by kind or ID. Use a stable source.key to get the same task on subsequent calls.',
    inputSchema: objectSchema(
      {
        workspaceId: idSchema,
        title: field(createFields, 'title'),
        description: field(createFields, 'description'),
        due: field(createFields, 'due'),
        priority: field(createFields, 'priority'),
        assigneeId: field(createFields, 'assigneeId'),
        repeat: field(createFields, 'repeat'),
        source: field(createFields, 'source'),
        reminders: { type: 'array', maxItems: 10, items: reminderInput },
      },
      ['title'],
    ),
    outputSchema: writeShape,
    annotations: { idempotentHint: false },
  },
  ['listWorkspaces', 'createTask'],
  async (input, call) => {
    const workspaceId = await workspace(input, call);
    const { workspaceId: _workspaceId, reminders, ...fields } = input;
    const occurrenceId = randomUUID();
    const mapped = Array.isArray(reminders)
      ? reminders.map((value) => {
          const r = record(value);
          return {
            ...r,
            id: randomUUID(),
            ...(r.kind === 'absolute' ? { occurrenceId, spent: false } : {}),
          };
        })
      : [];
    const answer = await taskCall(call, 'createTask', {
      params: { workspaceId },
      body: {
        ...fields,
        id: randomUUID(),
        occurrenceId,
        mutationId: randomUUID(),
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
      'Change fields with command.kind set to edit and the changes in command.fields. Change one reminder with a reminder command. Get seenRevision from list_tasks in get mode. Read the task again if the result names conflicting fields.',
    inputSchema: objectSchema(
      { ...target, command: field(updateFields, 'command') },
      [...targetKeys, 'command'],
    ),
    outputSchema: writeShape,
    annotations: { destructiveHint: true },
  },
  ['updateTask'],
  async (input, call, grantId) => {
    const command = record(input.command);
    const mutationId = toolMutationId(grantId, 'update_task', input);
    const answer = await taskCall(call, 'updateTask', {
      params: {
        workspaceId: text(input, 'workspaceId'),
        taskId: text(input, 'taskId'),
      },
      body: {
        mutationId,
        deviceId: 'mcp',
        seenRevision: input.seenRevision,
        command:
          command.kind === 'edit' && !command.nextOccurrenceId
            ? { ...command, nextOccurrenceId: mutationId }
            : command,
      },
    });
    return writeResult(answer);
  },
  'tasks:write',
  'Give workspaceId, taskId, seenRevision and command. To edit fields, use command: {kind: "edit", fields: {...}}.',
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
