import assert from 'node:assert/strict';
import test from 'node:test';
import { compileSchema } from '@tidynotebook/api-contract';
import {
  checkToolRegistry,
  createMcpTools,
  runTool,
  type McpTool,
} from './registry.ts';

const mcpTools = createMcpTools();

function compileOutput(tool: McpTool) {
  const { outputSchema } = tool.definition;
  assert.ok(outputSchema);
  const { $schema, ...keywords } = outputSchema;
  return compileSchema({
    ...keywords,
    ...($schema === undefined ? {} : { $schema }),
  });
}

await test('the advertised schemas allow extra result fields and keep strict tool inputs', () => {
  for (const { definition } of mcpTools) {
    assert.ok(definition.outputSchema);
    assert.doesNotMatch(
      JSON.stringify(definition.outputSchema),
      /"additionalProperties":false/,
    );
  }
  const workspaceList = mcpTools.find(
    ({ definition }) => definition.name === 'list_workspaces',
  );
  assert.ok(workspaceList);
  const validateOutput = compileOutput(workspaceList);
  assert.equal(
    validateOutput({
      workspaces: [
        {
          workspaceId: 'd9428888-122b-11e1-b85c-61cd3cbb3210',
          name: 'Personal',
          role: 'owner',
          personal: true,
          extra: 'workspace field',
        },
      ],
      extra: 'result field',
    }),
    true,
  );
  assert.equal(validateOutput({ extra: true }), false);
  const validateInput = compileSchema(workspaceList.definition.inputSchema);
  assert.equal(validateInput({ extra: true }), false);

  const create = mcpTools.find(
    ({ definition }) => definition.name === 'create_note',
  );
  assert.ok(create);
  const validateCreate = compileOutput(create);
  assert.equal(
    validateCreate({
      results: [
        { index: 0, error: 'A note already has that name.', extra: true },
      ],
      extra: true,
    }),
    true,
  );
});

await test('the production registry pins the scopes and operations of every note and task tool', () => {
  assert.deepEqual(
    mcpTools.map((tool) => [tool.definition.name, tool.scope, tool.operations]),
    [
      ['list_workspaces', 'notes:read', ['listWorkspaces']],
      [
        'list_notes',
        'notes:read',
        [
          'listFiles',
          'listDeletedFiles',
          'getTemplateSettings',
          'listTaggedNotes',
        ],
      ],
      ['read_note', 'notes:read', ['getFile', 'getRevision', 'listFiles']],
      ['search_notes', 'notes:read', ['listWorkspaces', 'searchFiles']],
      ['list_tags', 'notes:read', ['listTags']],
      ['list_backlinks', 'notes:read', ['listBacklinks']],
      ['list_note_history', 'notes:read', ['listHistory']],
      ['read_notes', 'notes:read', ['getFile', 'listFiles']],
      [
        'create_note',
        'notes:write',
        [
          'getDailyNoteSettings',
          'getAccount',
          'listFiles',
          'getFile',
          'createFile',
          'getTemplateSettings',
          'getMutationReceipt',
          'getRevision',
          'commitChangeset',
        ],
      ],
      [
        'edit_note',
        'notes:write',
        [
          'getFile',
          'updateFile',
          'getRevision',
          'restoreFile',
          'restoreRevision',
        ],
      ],
      [
        'move_note',
        'notes:write',
        [
          'getFile',
          'updateFile',
          'getMutationReceipt',
          'getRevision',
          'commitChangeset',
        ],
      ],
      ['move_note_to_trash', 'notes:write', ['getFile', 'deleteFile']],
      [
        'delete_note',
        'notes:write',
        [
          'getFile',
          'deleteFile',
          'getMutationReceipt',
          'getRevision',
          'restoreFile',
          'commitChangeset',
        ],
      ],
      [
        'append_to_note',
        'notes:write',
        [
          'getMutationReceipt',
          'getRevision',
          'appendToNote',
          'appendToDailyNote',
          'getFile',
          'getDailyNoteSettings',
          'getAccount',
          'listFiles',
        ],
      ],
      [
        'patch_note',
        'notes:write',
        ['getMutationReceipt', 'getFile', 'commitChangeset', 'getRevision'],
      ],
      [
        'list_tasks',
        'tasks:read',
        [
          'listWorkspaces',
          'listTasks',
          'getTask',
          'countTasks',
          'listCompletions',
          'listTaskAssignees',
        ],
      ],
      [
        'create_task',
        'tasks:write',
        ['listWorkspaces', 'createTask', 'mutateTasks'],
      ],
      ['update_task', 'tasks:write', ['updateTask', 'mutateTasks']],
      [
        'complete_task',
        'tasks:write',
        ['completeTask', 'reopenTask', 'mutateTasks'],
      ],
      [
        'delete_task',
        'tasks:write',
        ['trashTask', 'restoreTask', 'mutateTasks'],
      ],
      ['list_changes', 'notes:read', ['listWorkspaceChanges']],
      ['list_published_links', 'notes:read', ['listPublishedLinks']],
      ['revoke_published_link', 'notes:write', ['revokePublishedLink']],
    ],
  );
  for (const tool of mcpTools) {
    assert.match(tool.definition.title ?? '', /^[A-Z][^_]+$/);
    assert.ok(tool.definition.name.length <= 64);
    assert.equal(tool.definition.inputSchema.type, 'object');
    assert.equal(tool.definition.outputSchema?.type, 'object');
    assert.deepEqual(tool.definition.annotations, {
      title: tool.definition.title,
      readOnlyHint: tool.scope.endsWith(':read'),
      destructiveHint: tool.scope.endsWith(':write'),
      idempotentHint: !['create_note', 'create_task', 'update_task'].includes(
        tool.definition.name,
      ),
      openWorldHint: tool.scope.endsWith(':write'),
    });
  }
  checkToolRegistry(mcpTools);
});

function requiredFields(schema: unknown): string[] {
  if (schema === null || typeof schema !== 'object') return [];
  const { required, anyOf, oneOf, allOf } = Object.fromEntries(
    Object.entries(schema),
  );
  return [
    ...(Array.isArray(required)
      ? required.filter((field): field is string => typeof field === 'string')
      : []),
    ...[anyOf, oneOf, allOf].flatMap((variants) =>
      Array.isArray(variants) ? variants.flatMap(requiredFields) : [],
    ),
  ];
}

await test('tool descriptions name their required inputs and cover an error without naming other tools', () => {
  const names = new Set(mcpTools.map(({ definition }) => definition.name));
  const expectedErrors = new Map([
    ['list_workspaces', 'invalid cursor'],
    ['list_notes', 'invalid cursor'],
    ['read_note', 'missing note'],
    ['read_notes', 'missing note'],
    ['search_notes', 'wrong search mode'],
    ['list_tags', 'invalid cursor'],
    ['list_backlinks', 'both cursor and offset'],
    ['list_note_history', 'unavailable note'],
    ['create_note', 'path conflict'],
    ['edit_note', 'stale version'],
    ['move_note', 'occupied path'],
    ['move_note_to_trash', 'stale version'],
    ['delete_note', 'stale version'],
    ['append_to_note', 'ambiguous heading'],
    ['patch_note', 'ambiguous anchors'],
    ['list_tasks', 'unsupported list and filter combinations'],
    ['create_task', 'invalid task fields'],
    ['update_task', 'fields that changed since seenRevision'],
    ['complete_task', 'not the last one'],
    ['delete_task', 'stale revision'],
    ['list_changes', 'expired history'],
    ['list_published_links', 'not a workspace owner or admin'],
    ['revoke_published_link', 'unavailable link'],
  ]);
  for (const { definition } of mcpTools) {
    assert.ok(definition.description, definition.name);
    const identifiers = new Set(
      definition.description.match(/\b[A-Za-z_]+\b/g),
    );
    const otherTools = [...identifiers].filter(
      (name) => name !== definition.name && names.has(name),
    );
    assert.deepEqual(otherTools, [], definition.name);
    for (const field of new Set(requiredFields(definition.inputSchema)))
      assert.ok(identifiers.has(field), `${definition.name}: ${field}`);
    const expectedError = expectedErrors.get(definition.name);
    assert.ok(expectedError, definition.name);
    const errorSentences = definition.description.match(
      /\b(?:Refuses|Reports) [^.]+\./g,
    );
    assert.ok(
      errorSentences?.some((sentence) => sentence.includes(expectedError)),
      definition.name,
    );
  }
});

await test('the full tool list fits within 64 KiB', () => {
  const tools = mcpTools.map(({ definition }) => definition);
  assert.ok(Buffer.byteLength(JSON.stringify({ tools })) < 64 * 1024);
});
const definition = {
  name: 'test_only',
  description: 'Test only.',
  inputSchema: { type: 'object' as const },
};
await test('a tool names account operations and a scope that permits every write', () => {
  const tool: McpTool = {
    definition,
    scope: 'notes:read',
    operations: ['listWorkspaces'],
    run: () => Promise.resolve({ content: [] }),
  };
  checkToolRegistry([tool]);
  assert.throws(
    () => checkToolRegistry([{ ...tool, operations: ['createFile'] }]),
    /write scope/,
  );
  assert.throws(
    () => checkToolRegistry([{ ...tool, operations: ['revokeOtherSessions'] }]),
    /account contract/,
  );
  assert.throws(
    () => checkToolRegistry([{ ...tool, operations: ['listInvitations'] }]),
    /invitation or membership operation/,
  );
  assert.throws(
    () => checkToolRegistry([{ ...tool, operations: [] }]),
    /no operation/,
  );
  assert.throws(() => checkToolRegistry([tool, tool]), /twice/);
});
await test('a registered handler gets no notification, progress or logging context', async () => {
  let ran = false;
  const tool: McpTool = {
    definition,
    scope: 'notes:read',
    operations: ['listWorkspaces'],
    run: async (_input, context) => {
      assert.deepEqual(Object.keys(context), ['call', 'grantId', 'clientLeft']);
      assert.equal(Object.isFrozen(context), true);
      for (const name of [
        'mcpReq',
        'server',
        'send',
        'sendNotification',
        'notify',
        'log',
        'progress',
      ])
        assert.equal(Reflect.get(context, name), undefined);
      const answer = await context.call('listWorkspaces');
      assert.equal(answer.status, 200);
      ran = true;
      return { content: [] };
    },
  };
  await runTool(tool, {}, () => Promise.resolve({ status: 200, body: {} }));
  assert.equal(ran, true);
});

await test('an invalid task cursor tells the caller how to restart the list', async () => {
  const tool = mcpTools.find(
    ({ definition }) => definition.name === 'list_tasks',
  );
  assert.ok(tool);
  const cursor = 'invalid-cursor';
  const reply = await runTool(
    tool,
    {
      workspaceId: '14871a5a-da1a-4e90-94da-45c79ac85341',
      list: 'upcoming',
      cursor,
    },
    (operation, input) => {
      assert.equal(operation, 'listTasks');
      assert.equal(input?.query?.cursor, cursor);
      return Promise.resolve({
        status: 422,
        body: { code: 'invalid_content' },
      });
    },
  );
  assert.equal(reply.isError, true);
  assert.match(
    JSON.stringify(reply.content),
    /Start the list again without a cursor/,
  );
});

await test('a refused task names the wrong field in one call and in a batch', async () => {
  const workspaceId = '14871a5a-da1a-4e90-94da-45c79ac85341';
  const find = (name: string) => {
    const found = mcpTools.find(({ definition }) => definition.name === name);
    assert.ok(found);
    return found;
  };
  const repeat = (pattern: Record<string, unknown>) => ({
    due: { date: '2026-03-02' },
    repeat: { pattern, anchor: '2026-03-02', interval: 1 },
  });
  const cases = [
    [
      { due: { date: '2026-02-30' } },
      'due.date must be a date such as 2026-01-31.',
    ],
    [
      { due: { date: '2/3/2026', time: '9am' } },
      'due.time must be a time such as 09:30.',
    ],
    [{ assigneeId: 'Ann' }, 'assigneeId must be a UUID.'],
    [{ title: 'a\nb' }, 'title must be text on one line that is not empty.'],
    [
      { source: { url: 'example' } },
      'source.url must be a complete web address, such as https://example.com/page.',
    ],
    [repeat({ frequency: 'weekly' }), 'Add repeat.pattern.weekdays.'],
    [
      repeat({ frequency: 'monthly', on: {} }),
      'Add one of these sets of fields: repeat.pattern.on.day; repeat.pattern.on.ordinal and repeat.pattern.on.weekday.',
    ],
    [
      repeat({ frequency: 'monthly', on: { day: 32 } }),
      'repeat.pattern.on.day must be a number of at most 31 or "last".',
    ],
    [repeat({ frequency: 'yearly', day: 2 }), 'Add repeat.pattern.month.'],
  ] as const;
  const refused = { status: 400, body: { code: 'invalid_request' } };
  for (const [fields, expected] of cases) {
    const item = { title: 'x', ...fields };
    const one = await runTool(
      find('create_task'),
      { workspaceId, ...item },
      () => Promise.resolve(refused),
    );
    assert.equal(one.isError, true);
    assert.ok(
      JSON.stringify(one.content).includes(expected.replaceAll('"', '\\"')),
      JSON.stringify(one.content),
    );
    const batch = await runTool(
      find('create_task'),
      { workspaceId, requestId: workspaceId, items: [item] },
      () =>
        Promise.resolve({
          status: 200,
          body: { results: [{ error: 'invalid_request' }] },
        }),
      'grant',
    );
    assert.ok(
      JSON.stringify(batch.structuredContent).includes(
        expected.replaceAll('"', '\\"'),
      ),
      JSON.stringify(batch),
    );
  }
  const edit = await runTool(
    find('update_task'),
    {
      workspaceId,
      taskId: workspaceId,
      command: { kind: 'edit', fields: { due: { date: 'tomorrow' } } },
    },
    () => Promise.resolve(refused),
  );
  assert.match(
    JSON.stringify(edit.content),
    /The value of command\.fields\.due\.date must be a date/,
  );
});

await test('a task with a reminder and no deadline says to remove the reminder', async () => {
  const id = '14871a5a-da1a-4e90-94da-45c79ac85341';
  const tool = mcpTools.find(
    ({ definition }) => definition.name === 'update_task',
  );
  assert.ok(tool);
  const reply = await runTool(
    tool,
    {
      workspaceId: id,
      taskId: id,
      command: { kind: 'edit', fields: { due: null } },
    },
    () =>
      Promise.resolve({
        status: 200,
        body: { kind: 'refused', reason: 'invalid' },
      }),
  );
  assert.match(
    JSON.stringify(reply.content),
    /remove that reminder before you clear the deadline/,
  );
});

await test('complete_task says that an old revision is accepted, and only delete_task requires the current one', async () => {
  const workspaceId = '14871a5a-da1a-4e90-94da-45c79ac85341';
  const taskId = '14871a5b-da1a-4e90-94da-45c79ac85341';
  const occurrenceId = '14871a5c-da1a-4e90-94da-45c79ac85341';
  const target = { workspaceId, taskId, seenRevision: 1 };
  const bodies = new Map<string, unknown>();
  const run = (name: string, input: Record<string, unknown>) => {
    const tool = mcpTools.find(({ definition }) => definition.name === name);
    assert.ok(tool);
    return runTool(
      tool,
      { ...target, ...input },
      (operation, request) => {
        bodies.set(operation, request?.body);
        return Promise.resolve({
          status: 200,
          body: {
            kind: 'unchanged',
            conflicts: [],
            task: {
              id: taskId,
              workspaceId,
              occurrenceId,
              revision: 3,
              state: 'open',
              trashedAt: null,
            },
          },
        });
      },
      'grant',
    );
  };
  const requiresCurrent = (operation: string) =>
    Reflect.get(Object(bodies.get(operation)), 'requireCurrentRevision');

  const answer = await run('complete_task', { occurrenceId });
  assert.notEqual(answer.isError, true);
  assert.partialDeepStrictEqual(answer.structuredContent, {
    outcome: 'unchanged',
    revision: 3,
  });
  await run('complete_task', { action: 'reopen', completionId: occurrenceId });
  await run('delete_task', {});
  assert.equal(requiresCurrent('completeTask'), undefined);
  assert.equal(requiresCurrent('reopenTask'), undefined);
  assert.equal(requiresCurrent('trashTask'), true);

  const description = mcpTools.find(
    ({ definition }) => definition.name === 'complete_task',
  )?.definition.description;
  assert.ok(description);
  assert.doesNotMatch(description, /stale/);
  assert.match(description, /An older seenRevision is accepted/);
  assert.match(description, /outcome unchanged means/);
});
