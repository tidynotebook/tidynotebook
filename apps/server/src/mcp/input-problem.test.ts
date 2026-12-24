import assert from 'node:assert/strict';
import test from 'node:test';
import { compileSchema } from '@tidynotebook/api-contract';
import { inputProblem } from './input-problem.ts';
import { createMcpTools } from './registry.ts';

const id = '4f3f6f0e-3b0a-4f5e-9d0c-1f2e3d4c5b6a';
const tools = new Map(
  createMcpTools().map(({ definition }) => [definition.name, definition]),
);
function problem(name: string, input: unknown): string {
  const definition = tools.get(name);
  assert.ok(definition);
  assert.equal(compileSchema(definition.inputSchema)(input), false, name);
  return inputProblem(definition.inputSchema, input);
}
const note = { workspaceId: id, fileId: id };
const change = { operation: 'insert_at_end', text: 'x' };

await test('a refused call names the wrong field and the value that it takes', () => {
  for (const [name, input, expected] of [
    ['read_note', { fileId: id }, 'Add workspaceId.'],
    ['list_notes', { folder: 'Cities' }, 'Add workspaceId.'],
    ['edit_note', { ...note, oldText: 'a', newText: 'b' }, 'Add version.'],
    [
      'create_note',
      { workspaceId: id, path: 'Name', text: 'x' },
      'The value of path must be a path that ends in .md, such as Folder/Name.md.',
    ],
    [
      'list_changes',
      { workspaceId: id, since: '2026-12-20' },
      'The value of since must be a date and time with a time zone, such as 2026-01-31T09:00:00Z.',
    ],
    [
      'create_task',
      { title: 'x', due: '2026-12-30' },
      'The value of due must be an object with date.',
    ],
    [
      'create_task',
      { title: 'x', priority: 'high' },
      'The value of priority must be 1, 2, 3 or 4.',
    ],
    ['patch_note', { ...note, changes: [change] }, 'Add version or requestId.'],
    [
      'patch_note',
      { ...note, version: id, requestId: id, changes: [change] },
      'Give only one of version or requestId.',
    ],
    [
      'patch_note',
      { ...note, version: id, changes: [{ operation: 'replace', text: 'x' }] },
      'Add changes[0].anchor.',
    ],
  ] as const)
    assert.equal(problem(name, input), expected);
  assert.equal(
    problem('patch_note', {
      ...note,
      version: id,
      changes: Array.from({ length: 100 }, () => ({ operation: 'replace' })),
    }),
    'Add changes[0].anchor, changes[0].text, changes[1].anchor, changes[1].text, changes[2].anchor and 195 more.',
  );
  assert.match(
    problem('patch_note', {
      ...note,
      version: id,
      changes: [{ oldText: 'a', newText: 'b' }],
    }),
    /^Set changes\[0\]\.operation to "insert_before", .+ or "replace_table_row"\.$/,
  );
  assert.match(
    problem('search_notes', { query: 'x', author: 'y' }),
    /^Remove author\. The fields are workspaceId, query/,
  );
  assert.match(
    problem('list_tasks', { list: 'overdue' }),
    /^The value of list must be .*"inbox"/,
  );
});

await test('a call that chose no variant gets each set of fields', () => {
  for (const [name, input, expected] of [
    [
      'read_note',
      {},
      'Add one of these sets of fields: workspaceId and fileId; workspaceId and path; cursor.',
    ],
    ['read_note', { workspaceId: id }, 'Add fileId or path.'],
    [
      'create_note',
      { workspaceId: id },
      'Add one of these sets of fields: path and text; path and templateFileId; path and copyFromFileId; daily; items and requestId.',
    ],
    [
      'edit_note',
      note,
      'Add version. Add one of these sets of fields: restoreVersion; restoreFromTrash; text; oldText and newText.',
    ],
    ['edit_note', { ...note, version: id, oldText: 'a' }, 'Add newText.'],
    [
      'append_to_note',
      { workspaceId: id, text: 'x' },
      'Add one of these sets of fields: fileId and version or requestId; daily and requestId.',
    ],
  ] as const)
    assert.equal(problem(name, input), expected);
});

await test('a refusal repeats no value of the input and stays short', () => {
  const secret = 'words of a person';
  for (const [name] of tools) {
    const text = problem(name, {
      workspaceId: secret,
      [secret.repeat(2000)]: secret,
      changes: Array.from({ length: 100 }, () => ({ operation: secret })),
      items: Array.from({ length: 100 }, () => secret),
    });
    assert.ok(text.length > 0 && text.length < 2000, `${name}: ${text}`);
    assert.ok(!text.includes(`"${secret}"`), text);
  }
});
