import type { Tool } from '@modelcontextprotocol/server';
import { randomUUID } from 'node:crypto';
import {
  findOperation,
  standaloneContractSchema,
  type OperationId,
} from '@notesapp/api-contract';
import { incrementalMutationId } from './incremental-tools.ts';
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
  if (reply.status !== 200)
    throw new ToolFailure(
      reply.status === 403 || reply.status === 404
        ? 'The task or workspace is unavailable. Check your access.'
        : reply.status === 423
          ? 'This account is locked. Open the application to unlock it.'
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
      'Read a task by taskId, count tasks due today or earlier, or read a page of a list. An omitted workspace selects your Personal workspace. Use scope all for lists across workspaces.',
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
      'Create a task with structured fields. Without a workspaceId the task goes to your Personal workspace. Use a stable source.key to get the same task on subsequent calls.',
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
);

function mutation(
  grantId: string | undefined,
  name: string,
  input: Record<string, unknown>,
) {
  if (!grantId) throw new ToolFailure('This tool needs an active grant.');
  return incrementalMutationId(grantId, name, input);
}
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
      'Change specific task fields or one reminder at the revision you read. Read the task again if the result names conflicting fields.',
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
    const mutationId = mutation(grantId, 'update_task', input);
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
);
const completeTask = writeTool(
  {
    name: 'complete_task',
    description:
      'Complete the occurrence you read. To reopen the last completion, give its completionId and set action to reopen.',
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
    const mutationId = mutation(grantId, 'complete_task', input),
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
);
export const taskTools = [listTasks, createTask, updateTask, completeTask];
