import assert from 'node:assert/strict';
import test from 'node:test';
import { checkToolContract } from './check-mcp-contract.mjs';

const inputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: { offset: { type: 'integer' } },
  required: [],
};
const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: { nextOffset: { type: ['integer', 'null'] } },
  required: ['nextOffset'],
};
const tool = { scope: 'notes:read', inputSchema, outputSchema };
const released = { list_workspaces: tool };

await test('new tools and optional inputs preserve an existing MCP contract', () => {
  const current = {
    list_workspaces: {
      ...tool,
      inputSchema: {
        ...inputSchema,
        properties: { ...inputSchema.properties, cursor: { type: 'string' } },
      },
    },
    search_notes: tool,
  };
  assert.deepEqual(checkToolContract(released, current), []);
});

await test('published fields, tools, types, and scopes remain available', () => {
  assert.deepEqual(checkToolContract(released, {}), [
    'list_workspaces was removed.',
  ]);
  const changed = {
    list_workspaces: {
      ...tool,
      scope: 'notes:write',
      inputSchema: {
        ...inputSchema,
        properties: { offset: { type: 'string' } },
      },
      outputSchema: { ...outputSchema, properties: {} },
    },
  };
  assert.deepEqual(checkToolContract(released, changed), [
    'list_workspaces changed its access scopes.',
    'list_workspaces.inputSchema.offset changed its schema rules.',
    'list_workspaces.outputSchema.nextOffset was removed.',
  ]);
});

await test('only the released optional publish password can be removed', () => {
  const password = { type: 'string', minLength: 15, maxLength: 512 };
  const withPassword = {
    ...tool,
    inputSchema: {
      ...inputSchema,
      properties: { ...inputSchema.properties, password },
    },
  };
  assert.deepEqual(
    checkToolContract({ publish_note: withPassword }, { publish_note: tool }),
    [],
  );
  assert.deepEqual(
    checkToolContract({ other_tool: withPassword }, { other_tool: tool }),
    ['other_tool.inputSchema.password was removed.'],
  );
  assert.deepEqual(
    checkToolContract(
      { publish_note: withPassword },
      {
        publish_note: {
          ...tool,
          inputSchema: { ...inputSchema, properties: {} },
        },
      },
    ),
    ['publish_note.inputSchema.offset was removed.'],
  );
});

await test('an optional output field is compatible only when the cached output allows it', () => {
  const added = { ...outputSchema.properties, nextCursor: { type: 'string' } };
  const closed = {
    list_workspaces: {
      ...tool,
      outputSchema: { ...outputSchema, properties: added },
    },
  };
  assert.deepEqual(checkToolContract(released, closed), [
    'list_workspaces.outputSchema.nextCursor is new and the released output rejects it.',
  ]);
  const open = { ...outputSchema, additionalProperties: true };
  assert.deepEqual(
    checkToolContract(
      { list_workspaces: { ...tool, outputSchema: open } },
      {
        list_workspaces: {
          ...tool,
          outputSchema: { ...open, properties: added },
        },
      },
    ),
    [],
  );
});

await test('output schemas can open before the server sends new fields', () => {
  const { additionalProperties: _closed, ...open } = outputSchema;
  const openTool = { ...tool, outputSchema: open };
  assert.deepEqual(
    checkToolContract(released, { list_workspaces: openTool }),
    [],
  );

  const added = {
    ...open,
    properties: { ...open.properties, nextCursor: { type: 'string' } },
  };
  assert.deepEqual(
    checkToolContract(released, {
      list_workspaces: { ...tool, outputSchema: added },
    }),
    [
      'list_workspaces.outputSchema.nextCursor is new and the released output rejects it.',
    ],
  );
  assert.deepEqual(
    checkToolContract({ list_workspaces: openTool }, { list_workspaces: tool }),
    ['list_workspaces.outputSchema changed its schema rules.'],
  );
});

await test('opening result variants preserves their fields and strict input rules', () => {
  const variant = {
    ...outputSchema,
    properties: { end: { const: true } },
    required: ['end'],
  };
  const closed = { type: 'object', oneOf: [outputSchema, variant] };
  const open = {
    type: 'object',
    anyOf: [
      { ...outputSchema, additionalProperties: true },
      { ...variant, additionalProperties: true },
    ],
  };
  const before = { list_workspaces: { ...tool, outputSchema: closed } };
  const after = { ...tool, outputSchema: open };
  assert.deepEqual(checkToolContract(before, { list_workspaces: after }), []);
  assert.deepEqual(
    checkToolContract(before, {
      list_workspaces: {
        ...after,
        inputSchema: { ...inputSchema, additionalProperties: true },
      },
    }),
    ['list_workspaces.inputSchema changed its schema rules.'],
  );
  assert.deepEqual(
    checkToolContract(before, {
      list_workspaces: {
        ...after,
        outputSchema: {
          ...open,
          anyOf: [
            { ...outputSchema, additionalProperties: true },
            { ...variant, properties: {} },
          ],
        },
      },
    }),
    ['list_workspaces.outputSchema.anyOf[1].end was removed.'],
  );
});

await test('a group of input alternatives can move to the level above', () => {
  const [first, second, third] = ['a', 'b', 'c'].map((name) => ({
    ...inputSchema,
    properties: { [name]: { type: 'integer' } },
    required: [name],
  }));
  /** @param {unknown[]} oneOf */
  const withInputs = (oneOf) => ({
    list_workspaces: { ...tool, inputSchema: { type: 'object', oneOf } },
  });
  const grouped = withInputs([
    { type: 'object', oneOf: [first, second] },
    third,
  ]);
  assert.deepEqual(
    checkToolContract(grouped, withInputs([first, second, third])),
    [],
  );
  assert.deepEqual(checkToolContract(grouped, withInputs([first, third])), [
    'list_workspaces.inputSchema changed its schema rules.',
  ]);
});
