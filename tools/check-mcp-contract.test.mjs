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
