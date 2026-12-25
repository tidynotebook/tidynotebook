import { randomUUID } from 'node:crypto';
import {
  compileSchema,
  findOperation,
  standaloneContractSchema,
  type OperationId,
} from '@tidynotebook/api-contract';
import type { Tool } from '@modelcontextprotocol/server';
import { taskListSorts, workspaceRoles } from '@tidynotebook/core';
import { inputProblem } from './input-problem.ts';
import { reusedRequestMessage, toolMutationId } from './mutation-id.ts';
import {
  alternativesOf,
  cursorSchema,
  fits,
  idSchema,
  limitSchema,
  objectSchema,
  pageLimit,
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
            : taskError(record(reply.body).code, id, input.body),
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
              description:
                'For weekly, such as [1, 4]. Monday is 1 and Sunday is 7.',
            },
            on: {
              type: 'object',
              description:
                'For monthly: {"day":15}, {"day":"last"}, or {"ordinal":2,"weekday":1} for the second Monday. ordinal is 1 to 4 or "last".',
            },
            month: { type: 'integer', description: 'For yearly, 1 to 12.' },
            day: { type: 'integer', description: 'For yearly, 1 to 31.' },
          },
          ['frequency'],
        ),
        anchor: {
          type: 'string',
          description:
            'The date from which the repeat counts, such as 2026-03-02. Use the date of the deadline.',
        },
        interval: {
          type: 'integer',
          description: 'With weekly, 2 is each second week.',
        },
        until: {
          type: 'string',
          description: 'The last date, such as 2026-12-31.',
        },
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
      'Browse tasks. Without a list or filters, read Inbox. Filters search open tasks by default. Use overdue true for passed deadlines, list upcoming for future dates, or list completed for completion IDs. The completed list takes no filters. Priority 1 is the highest and 4 is the lowest. Use mode get with taskId for one task, mode count for tasks due to you, or mode assignees for member IDs and time zones. Omit workspaceId for Personal. Use scope all for open, assigned, Today or Upcoming tasks across workspaces. Pass nextCursor with the same options. Refuses unsupported list and filter combinations.',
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
    let limit = pageLimit(input);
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
  'Give one mode with its fields. The completed list takes only workspaceId, cursor and limit.',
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
type TaskWrite = {
  operation: Extract<
    OperationId,
    | 'createTask'
    | 'updateTask'
    | 'completeTask'
    | 'reopenTask'
    | 'trashTask'
    | 'restoreTask'
  >;
  params: { workspaceId: string; taskId?: string };
  body: Record<string, unknown>;
};

function taskWriteTool(
  definition: Tool & { outputSchema: NonNullable<Tool['outputSchema']> },
  operations: readonly OperationId[],
  prepare: (
    input: Record<string, unknown>,
    call: ContractCall,
    grantId?: string,
  ) => TaskWrite | Promise<TaskWrite>,
  invalidInput: string,
) {
  const batchRequestId =
    definition.name === 'create_task' || definition.name === 'update_task';
  const validateItem = compileSchema<Record<string, unknown>>(
    definition.inputSchema,
  );
  const batchShape = objectSchema(
    {
      workspaceId: idSchema,
      items: {
        type: 'array',
        minItems: 1,
        maxItems: 20,
        items: { type: 'object' },
      },
      ...(batchRequestId ? { requestId: idSchema } : {}),
    },
    batchRequestId
      ? ['workspaceId', 'items', 'requestId']
      : ['workspaceId', 'items'],
  );
  return writeTool(
    {
      ...definition,
      description: `${definition.description ?? ''} For up to 20 items, give one workspaceId and an items array with the single-call fields.${batchRequestId ? ' Give one requestId for the batch.' : ''}`,
      inputSchema: {
        type: 'object',
        oneOf: [...alternativesOf(definition.inputSchema), batchShape],
      },
      outputSchema: {
        type: 'object',
        oneOf: [
          definition.outputSchema,
          objectSchema(
            {
              results: {
                type: 'array',
                items: objectSchema(
                  {
                    index: { type: 'integer' },
                    result: { type: 'object' },
                    error: string,
                  },
                  ['index'],
                ),
              },
              tasksOmitted: { type: 'boolean' },
            },
            ['results'],
          ),
        ],
      },
    },
    [...operations, 'mutateTasks'],
    async (input, call, grantId) => {
      if (!Array.isArray(input.items)) {
        const { operation, params, body } = await prepare(input, call, grantId);
        return projectWrite(
          operation,
          await taskCall(call, operation, { params, body }),
        );
      }
      const workspaceId = text(input, 'workspaceId');
      const prepared: { index: number; write: TaskWrite }[] = [];
      const results: {
        index: number;
        result?: Record<string, unknown>;
        error?: string;
      }[] = [];
      const items: readonly unknown[] = input.items;
      for (const [index, item] of items.entries()) {
        const fields = record(item);
        const requestId =
          fields.requestId ??
          (batchRequestId
            ? toolMutationId(grantId, `${definition.name}:item`, {
                workspaceId,
                requestId: input.requestId,
                index,
              })
            : undefined);
        const candidate = {
          ...fields,
          workspaceId,
          ...(requestId === undefined ? {} : { requestId }),
        };
        if (
          (fields.workspaceId !== undefined &&
            fields.workspaceId !== workspaceId) ||
          !validateItem(candidate)
        ) {
          results.push({
            index,
            error: `Check this item and its workspace. ${invalidInput}`,
          });
          continue;
        }
        prepared.push({
          index,
          write: await prepare(candidate, call, grantId),
        });
      }
      if (prepared.length) {
        const reply = await taskCall(call, 'mutateTasks', {
          params: { workspaceId },
          body: {
            items: prepared.map(({ write }) => ({
              operation: write.operation,
              ...(write.params.taskId === undefined
                ? {}
                : { taskId: write.params.taskId }),
              body: write.body,
            })),
          },
        });
        const answers = rows(reply, 'results');
        if (answers.length !== prepared.length)
          throw new Error('A task result is missing.');
        for (const [i, { index, write }] of prepared.entries()) {
          const answer = answers[i];
          if (!answer) throw new Error('A task result is missing.');
          try {
            results.push({ index, result: batchedWrite(write, answer) });
          } catch (error) {
            if (!(error instanceof ToolFailure)) throw error;
            results.push({ index, error: error.message });
          }
        }
      }
      results.sort((left, right) => left.index - right.index);
      if (fits({ results })) return { results };
      return {
        results: results.map((row) => {
          if (!row.result) return row;
          const {
            task: _task,
            descriptionOmitted: _omitted,
            ...result
          } = row.result;
          return { ...row, result };
        }),
        tasksOmitted: true,
      };
    },
    'tasks:write',
    invalidInput,
  );
}

function batchedWrite(
  { operation, body }: TaskWrite,
  answer: Record<string, unknown>,
) {
  if (answer.error)
    throw new ToolFailure(taskError(answer.error, operation, body));
  return projectWrite(operation, record(answer.result));
}

/** The correction of a body that the contract refuses, or an empty text. */
function bodyProblem(operation: OperationId, body: unknown): string {
  const schema = findOperation(operation)?.request.body;
  return schema
    ? inputProblem(record(standaloneContractSchema(schema)), body)
    : '';
}

function taskError(
  code: unknown,
  operation: OperationId,
  body: unknown,
): string {
  if (code === 'mutation_reused') return reusedRequestMessage;
  if (code === 'forbidden' || code === 'not_found')
    return 'The task or workspace is unavailable. Check your access.';
  const problem = bodyProblem(operation, body);
  return problem === ''
    ? 'The task request is invalid. Check the field names, values and date formats.'
    : `The task request is invalid. ${problem}`;
}

function projectWrite(
  operation: TaskWrite['operation'],
  answer: Record<string, unknown>,
) {
  if (answer.kind === 'refused' && answer.reason === 'stale_revision')
    throw new ToolFailure(
      'The task changed. Read it with list_tasks in get mode and use its current revision.',
    );
  const saved = writeResult(answer);
  return operation === 'trashTask' || operation === 'restoreTask'
    ? { ...saved, trashedAt: record(answer.task).trashedAt }
    : saved;
}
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
        'The task fields do not form a valid task. A repeat needs a deadline, and its until date is on or after its anchor. An automatic or relative reminder needs a deadline with a time, so remove that reminder before you clear the deadline or its time. A task has at most 10 reminders and one automatic reminder. The assignee is a member of the workspace.',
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
const createTask = taskWriteTool(
  {
    name: 'create_task',
    description:
      'Create a task with a title in Personal unless you give workspaceId. Omit due for Inbox. Use due.date YYYY-MM-DD and due.time HH:mm in the assignee time zone, or your zone if unassigned. Priority 1 is the highest and 4 is the lowest. Use repeat.pattern.frequency with anchor date and interval. For a relative reminder, give the minutes before the deadline as a positive number. source.url is a complete web address. When you know the address of the app, give a task from a note the workspaceId of that note and the source.url https://<app>/w/<workspaceId>/notes/<fileId>. The app then shows the task with the note. Give a requestId UUID and reuse the same input to retry a lost response. A stable source.key finds the same task from this app. Reminders can send task details to configured Slack or Discord channels. Reports invalid task fields or a workspace that you cannot change.',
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
    annotations: {
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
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
    return {
      operation: 'createTask',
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
    };
  },
  'Give a title. For a deadline, give due.date as YYYY-MM-DD and optional due.time as HH:mm. Use the local time for the task and leave out zone names and offsets.',
);

const target = {
  workspaceId: idSchema,
  taskId: idSchema,
  seenRevision: revision,
};
const targetKeys = ['workspaceId', 'taskId', 'seenRevision'];
const updateTask = taskWriteTool(
  {
    name: 'update_task',
    description:
      'Edit a task in workspaceId with taskId and a command. Use command.kind edit and command.fields for field changes. Omit seenRevision to edit the current task, or give it to detect field conflicts. Set source or its url or key to null to clear it. Use setReminder with reminder and optional id to add or replace it, or removeReminder with id. For a relative reminder, give the minutes before the deadline as a positive number. Priority 1 is the highest and 4 is the lowest. Use a requestId UUID to retry a lost response. Reports fields that changed since seenRevision, but removeReminder finds the reminder by id and does not compare seenRevision. Reminders can send changed task details to configured Slack or Discord channels.',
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
    annotations: {
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  ['updateTask'],
  (input, _call, grantId) => {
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
    return {
      operation: 'updateTask',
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
    };
  },
  'Give workspaceId, taskId and command. To change fields, set command.kind to edit and give command.fields.',
);
const completeTask = taskWriteTool(
  {
    name: 'complete_task',
    description:
      'Complete a task occurrence. Give workspaceId, taskId, seenRevision and occurrenceId. To reopen the last completion, give seenRevision and completionId and set action to reopen. The occurrenceId or completionId selects what changes. An older seenRevision is accepted, and later edits of the task stay. The outcome unchanged means that this call completed nothing, because the occurrence is already completed or is not the current one. When a completion moves a repeating task to its next date, each checked step, a line - [x] in the description, becomes - [ ]. To undo this, reopen that completion: the checks come back, unless the description changed after the completion. This can change reminders for configured Slack or Discord channels. Reports a completion that is not the last one.',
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
    annotations: { destructiveHint: true, openWorldHint: true },
  },
  ['completeTask', 'reopenTask'],
  (input, _call, grantId) => {
    const mutationId = toolMutationId(grantId, 'complete_task', input),
      reopen = input.action === 'reopen';
    return {
      operation: reopen ? 'reopenTask' : 'completeTask',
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
    };
  },
  'Give workspaceId, taskId and seenRevision. To complete, give occurrenceId. To reopen, set action to reopen and give completionId.',
);
const deleteTask = taskWriteTool(
  {
    name: 'delete_task',
    title: 'Move a task to or from Trash',
    description:
      'Move a task to Trash, or set action to restore to bring it back. Give workspaceId, taskId and the current revision as seenRevision. Repeat the same input to retry a lost response. This can cancel or restore reminders for configured Slack or Discord channels. Reports a stale revision without changing the task.',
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
    annotations: { destructiveHint: true, openWorldHint: true },
  },
  ['trashTask', 'restoreTask'],
  (input, _call, grantId) => {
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
    return {
      operation: action === 'restore' ? 'restoreTask' : 'trashTask',
      params: { workspaceId, taskId },
      body: {
        mutationId,
        deviceId: 'mcp',
        seenRevision,
        requireCurrentRevision: true,
        ...(action === 'trash' ? { trashToken: mutationId } : {}),
      },
    };
  },
  'Give workspaceId, taskId and seenRevision. Set action to restore to bring the task back from Trash.',
);
export const taskTools = [
  listTasks,
  createTask,
  updateTask,
  completeTask,
  deleteTask,
];
