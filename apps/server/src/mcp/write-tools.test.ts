import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createDocumentService } from '@tidynotebook/storage-server';
import { insertLines } from '@tidynotebook/core';
import { sectionEnd } from '../routes/append.ts';
import {
  createMcpTools,
  type ContractAnswer,
  type ContractCall,
} from './registry.ts';
import { record, maxToolResultBytes } from './read-support.ts';
import { toolMutationId } from './mutation-id.ts';

const mcpTools = createMcpTools();
const documents = createDocumentService();
const workspaceId = randomUUID();
const fileId = randomUUID();
const version = randomUUID();
const source = documents.start('Keep old text.');
const head = {
  fileId,
  path: 'Note.md',
  kind: 'note',
  head: {
    revisionId: version,
    kind: 'note',
    deleted: false,
    epoch: 1,
    text: 'Keep old text.',
    document: Buffer.from(source).toString('base64'),
  },
};
function tool(name: string) {
  const found = mcpTools.find((entry) => entry.definition.name === name);
  assert.ok(found, `The ${name} tool must exist.`);
  return found;
}
const existing = { workspaceId, fileId, version };

await test('note writes declare their contract operations and annotations', () => {
  for (const [name, operations] of [
    [
      'create_note',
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
      [
        'getFile',
        'updateFile',
        'getMutationReceipt',
        'getRevision',
        'commitChangeset',
      ],
    ],
    ['move_note_to_trash', ['getFile', 'deleteFile']],
  ] as const) {
    const entry = tool(name);
    assert.equal(entry.scope, 'notes:write');
    assert.deepEqual(entry.operations, operations);
    assert.equal(entry.definition.annotations?.readOnlyHint, false);
    assert.equal(entry.definition.annotations?.destructiveHint, true);
    assert.equal(entry.definition.annotations?.openWorldHint, true);
    assert.equal(entry.definition.outputSchema?.type, 'object');
  }
});

await test('edit validates its mode and version before contract work', async () => {
  for (const input of [
    { workspaceId, fileId, text: 'New' },
    { ...existing },
    { ...existing, oldText: '', newText: 'New' },
    { ...existing, text: 'New', oldText: 'old', newText: 'New' },
    { ...existing, oldText: 'old' },
    { ...existing, text: 1 },
    { ...existing, text: 'New', extra: true },
  ]) {
    let calls = 0;
    const result = await tool('edit_note').run(input, {
      call: async () => {
        calls += 1;
        return { status: 200, body: head };
      },
    });
    assert.equal(result.isError, true);
    assert.equal(calls, 0);
  }
});

await test('exact edit refuses zero and several matches without a write', async () => {
  for (const [oldText, advice] of [
    ['missing', /copy the text exactly/],
    ['keep  old text', /closest lines are .+Keep old text\./],
    ['e', /more than once.+Keep old text\./],
  ] as const) {
    const calls: string[] = [];
    const result = await tool('edit_note').run(
      { ...existing, oldText, newText: 'new' },
      {
        call: async (id) => {
          calls.push(id);
          return { status: 200, body: head };
        },
      },
    );
    assert.equal(result.isError, true);
    assert.deepEqual(calls, ['getFile']);
    assert.match(JSON.stringify(result.content), advice);
  }
});

await test('exact and whole edits send a delta that yields only the expected text', async () => {
  for (const [input, expected] of [
    [{ ...existing, oldText: 'old', newText: 'new old' }, 'Keep new old text.'],
    [{ ...existing, text: 'Whole text 😀' }, 'Whole text 😀'],
    [{ ...existing, text: '' }, ''],
  ] as const) {
    let writes = 0;
    const call: ContractCall = async (id, request) => {
      if (id === 'getFile') return { status: 200, body: head };
      assert.equal(id, 'updateFile');
      assert.equal(request?.expectedVersion, version);
      const body = request?.body;
      assert.ok(body && typeof body === 'object' && 'document' in body);
      const save = body.document;
      assert.ok(
        save &&
          typeof save === 'object' &&
          'update' in save &&
          'observed' in save &&
          'epoch' in save,
      );
      assert.equal(save.epoch, 1);
      assert.ok(
        typeof save.update === 'string' && typeof save.observed === 'string',
      );
      assert.deepEqual(
        Buffer.from(save.observed, 'base64'),
        Buffer.from(documents.observe(source)),
      );
      const applied = documents.apply(
        source,
        Buffer.from(save.update, 'base64'),
      );
      assert.ok(applied.ok);
      assert.equal(applied.value.text, expected);
      writes += 1;
      return {
        status: 200,
        body: {
          revision: {
            fileId,
            path: 'Note.md',
            revisionId: randomUUID(),
            deleted: false,
          },
        },
      };
    };
    const result = await tool('edit_note').run(input, { call });
    assert.equal(result.isError, undefined, JSON.stringify(result));
    assert.equal(writes, 1);
  }
});

await test('each existing-note write refuses another head before a write', async () => {
  for (const [name, input] of [
    ['edit_note', { ...existing, text: 'New' }],
    ['move_note', { ...existing, path: 'Moved.md' }],
    ['move_note_to_trash', existing],
  ] as const) {
    let calls = 0;
    const result = await tool(name).run(input, {
      call: async (id) => {
        calls += 1;
        assert.equal(id, 'getFile');
        return {
          status: 200,
          body: { ...head, head: { ...head.head, revisionId: randomUUID() } },
        };
      },
    });
    assert.equal(result.isError, true);
    assert.match(JSON.stringify(result.content), /Read the note again/);
    assert.equal(calls, 1);
  }
});

await test('a write to a note that is not available says where the notes in Trash are', async () => {
  const changes = [{ operation: 'insert_at_end', text: 'new' }];
  for (const [name, input] of [
    ['edit_note', { ...existing, text: 'New' }],
    ['move_note', { ...existing, path: 'Moved.md' }],
    ['patch_note', { ...existing, changes }],
    ['append_to_note', { ...existing, text: 'new' }],
  ] as const) {
    const refused = await tool(name).run(input, {
      grantId: 'unit-grant',
      call: async (id) =>
        id === 'getMutationReceipt'
          ? { status: 200, body: { status: 'absent' } }
          : { status: 404, body: { code: 'not_found' } },
    });
    assert.equal(refused.isError, true);
    assert.match(
      JSON.stringify(refused.content),
      /not available.*list_notes with trash set to true/,
    );
  }
});

await test('an unchanged edit or move returns its version without a write', async () => {
  for (const [name, input] of [
    ['edit_note', { ...existing, text: head.head.text }],
    ['edit_note', { ...existing, oldText: 'old', newText: 'old' }],
    ['move_note', { ...existing, path: head.path }],
  ] as const) {
    const calls: string[] = [];
    const result = await tool(name).run(input, {
      call: async (id) => {
        calls.push(id);
        return { status: 200, body: head };
      },
    });
    assert.equal(result.isError, undefined, JSON.stringify(result));
    assert.equal(record(result.structuredContent).version, version);
    assert.equal(record(result.structuredContent).changed, false);
    assert.deepEqual(calls, ['getFile']);
  }
});

await test('Trash sends only the observed state of the head and no text update', async () => {
  const result = await tool('move_note_to_trash').run(existing, {
    call: async (id, request) => {
      if (id === 'getFile') return { status: 200, body: head };
      assert.equal(id, 'deleteFile');
      assert.equal(request?.expectedVersion, version);
      const body = request?.body;
      assert.ok(body && typeof body === 'object' && 'document' in body);
      assert.deepEqual(body.document, {
        update: null,
        epoch: 1,
        observed: Buffer.from(documents.observe(source)).toString('base64'),
      });
      return {
        status: 200,
        body: {
          revision: {
            fileId,
            path: 'Note.md',
            revisionId: randomUUID(),
            deleted: true,
          },
        },
      };
    },
  });
  assert.equal(result.isError, undefined, JSON.stringify(result));
  assert.equal(record(result.structuredContent).deleted, true);
});

await test('a path that cannot be used names its input and the reason', async () => {
  const run = async (name: string, input: Record<string, unknown>) => {
    const refused = await tool(name).run(input, {
      grantId: randomUUID(),
      call: (id) => {
        assert.ok(id === 'getFile' || id === 'getMutationReceipt', id);
        return Promise.resolve({
          status: 200,
          body: id === 'getFile' ? head : { status: 'absent' },
        });
      },
    });
    assert.equal(refused.isError, true);
    const [content] = refused.content;
    assert.ok(content?.type === 'text');
    return content.text;
  };
  for (const [path, reason] of [
    [`${'n'.repeat(253)}.md`, 'name is too long. Use at most 255 bytes'],
    [`${'é'.repeat(127)}.md`, 'name is too long. Use at most 255 bytes'],
    [`${'folder/'.repeat(145)}${'é'.repeat(6)}.md`, 'at most 1024 bytes'],
    ['One\\Two.md', 'Use / and not \\'],
    ['One//Two.md', 'two slashes together'],
    ['../Two.md', 'without . or ..'],
    ['One /Two.md', 'Remove the spaces'],
    ['One/.md', 'Give a name before .md'],
    ['One\u200bTwo.md', 'characters that do not show'],
  ] as const) {
    for (const [name, input] of [
      ['create_note', { workspaceId, path, text: 'x' }],
      ['move_note', { ...existing, path }],
    ] as const) {
      const text = await run(name, input);
      assert.ok(text.startsWith('The value of path is not a valid'), text);
      assert.ok(text.includes(reason), text);
    }
  }
  const bad = `${'n'.repeat(253)}.md`;
  assert.match(
    await run('create_note', {
      workspaceId,
      requestId: randomUUID(),
      items: [
        { path: 'Good.md', text: 'x' },
        { path: bad, text: 'x' },
      ],
    }),
    /^The value of items\[1\]\.path is not .+ too long/,
  );
  assert.match(
    await run('move_note', {
      workspaceId,
      items: [{ fileId, version, path: bad }],
    }),
    /^The value of items\[0\]\.path is not .+ too long/,
  );
});

await test('write errors keep safe words and no contract detail', async () => {
  for (const status of [400, 401, 403, 404, 409, 412, 413, 422, 423, 500]) {
    const result = await tool('create_note').run(
      { workspaceId, path: 'New.md', text: 'Text' },
      {
        call: () =>
          Promise.resolve({
            status,
            body: { detail: 'private-engine-notice' },
          }),
      },
    );
    assert.equal(result.isError, true);
    assert.doesNotMatch(JSON.stringify(result), /private-engine-notice/);
  }
});

await test('a refused text names its cause and the next step', async () => {
  const refuse = async (body: object) => {
    const { content } = await tool('create_note').run(
      { workspaceId, path: 'New.md', text: 'Text' },
      { call: () => Promise.resolve({ status: 422, body }) },
    );
    return JSON.stringify(content);
  };
  const code = 'unrenderable_note';
  assert.match(
    await refuse({ code, noteRefusal: 'note_too_many_marks' }),
    /too many formatting marks\. Divide the paragraph\. Nothing was changed\./,
  );
  assert.match(
    await refuse({ code, noteRefusal: 'note_too_many_cells' }),
    /Move some rows to another note\. Nothing was changed\./,
  );
  assert.match(await refuse({ code, noteRefusal: 'later' }), /is not valid/);
});

await test('write input bounds refuse work before a contract call and safe answers stay bounded', async () => {
  const { maxWriteTextUnits } = await import('./write-tools.ts');
  for (const [name, input] of [
    ['create_note', { workspaceId, path: 'Not a note', text: 'Text' }],
    [
      'create_note',
      { workspaceId, path: 'New.md', text: 'x'.repeat(maxWriteTextUnits + 1) },
    ],
    ['create_note', { workspaceId: 'not-an-id', path: 'New.md', text: 'Text' }],
    ['move_note', { ...existing, path: 'x'.repeat(1024) + '.md' }],
    ['move_note_to_trash', { ...existing, text: 'extra' }],
  ] as const) {
    let calls = 0;
    const answer = await tool(name).run(input, {
      call: () => {
        calls += 1;
        return Promise.resolve({ status: 200, body: head });
      },
    });
    assert.equal(answer.isError, true);
    assert.equal(calls, 0);
    assert.ok(Buffer.byteLength(JSON.stringify(answer)) <= maxToolResultBytes);
  }
  const result = await tool('create_note').run(
    { workspaceId, path: 'New.md', text: 'New' },
    {
      call: async (id, input) => {
        assert.equal(id, 'createFile');
        const body = record(input?.body);
        const save = record(body.document);
        assert.equal(save.epoch, 1);
        assert.ok(typeof save.update === 'string');
        const applied = documents.apply(
          documents.start(''),
          Buffer.from(save.update, 'base64'),
        );
        assert.ok(applied.ok);
        assert.equal(applied.value.text, 'New');
        return {
          status: 201,
          body: {
            revision: {
              fileId,
              path: 'New.md',
              revisionId: version,
              deleted: false,
            },
          },
        };
      },
    },
  );
  assert.equal(result.isError, undefined, JSON.stringify(result));
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= maxToolResultBytes);
});

await test('an attachment or a malformed contract result never starts a note write', async () => {
  for (const value of [
    { ...head, kind: 'attachment' },
    { ...head, head: null },
    { ...head, head: { ...head.head, epoch: null } },
    { ...head, head: { ...head.head, document: null } },
    { ...head, head: { ...head.head, text: 'A different text' } },
  ]) {
    const calls: string[] = [];
    const result = await tool('edit_note').run(
      { ...existing, text: 'New' },
      {
        call: async (id) => {
          calls.push(id);
          return { status: 200, body: value };
        },
      },
    );
    assert.equal(result.isError, true);
    assert.deepEqual(calls, ['getFile']);
    assert.doesNotMatch(
      JSON.stringify(result),
      /epoch|document|different text/,
    );
  }
});

const grantId = 'unit-grant';
function noteHead(sourceText: string, revisionId: string = version) {
  const bytes = documents.start(sourceText);
  return {
    ...head,
    head: {
      ...head.head,
      revisionId,
      text: sourceText,
      document: Buffer.from(bytes).toString('base64'),
    },
  };
}
/** What the append operation answers for a note, and the text that it saves. */
function appended(
  body: unknown,
  sourceText: string,
  parent: string,
): { readonly answer: ContractAnswer; readonly text: string } {
  const lines = record(body);
  const find = sectionEnd(body).sectionEnd;
  const offset = find === undefined ? sourceText.length : find(sourceText);
  if (offset === null)
    return {
      answer: { status: 422, body: { code: 'heading_not_found' } },
      text: sourceText,
    };
  const revision = {
    fileId,
    path: 'Note.md',
    deleted: false,
    revisionId: lines.revisionId,
    parents: [parent],
  };
  return {
    answer: { status: 200, body: { revision } },
    text: insertLines(sourceText, textField(lines, 'text'), offset),
  };
}
async function incremental(
  name: string,
  input: Record<string, unknown>,
  sourceText: string,
) {
  const current = noteHead(sourceText);
  let saved = sourceText;
  const calls: string[] = [];
  const answer = await tool(name).run(
    { ...existing, ...input },
    {
      grantId,
      call: async (id, request) => {
        calls.push(id);
        if (id === 'getMutationReceipt')
          return { status: 200, body: { status: 'absent' } };
        if (id === 'getRevision') return { status: 404, body: {} };
        if (id === 'getFile') return { status: 200, body: current };
        if (id === 'appendToNote') {
          assert.deepEqual(request?.params, { workspaceId, fileId });
          assert.equal(record(request?.body).deviceId, 'mcp');
          const done = appended(request?.body, sourceText, version);
          saved = done.text;
          return done.answer;
        }
        assert.equal(id, 'commitChangeset');
        assert.deepEqual(request?.params, { workspaceId });
        assert.equal(request?.expectedVersion, undefined);
        const { strictHeads, ...body } = record(request?.body);
        assert.equal(
          strictHeads,
          JSON.stringify(input.changes).includes('"replace') ? true : undefined,
        );
        assert.deepEqual(Object.keys(body).sort(), [
          'deviceId',
          'expectedHeads',
          'mutationId',
          'revisions',
        ]);
        assert.deepEqual(body.expectedHeads, { [fileId]: version });
        assert.equal(body.deviceId, 'mcp');
        assert.ok(Array.isArray(body.revisions));
        assert.equal(body.revisions.length, 1);
        const revision = record(body.revisions[0]);
        assert.deepEqual(Object.keys(revision).sort(), [
          'clientTime',
          'content',
          'deleted',
          'fileId',
          'parents',
          'path',
          'revisionId',
        ]);
        assert.deepEqual(revision.parents, [version]);
        assert.equal(revision.fileId, fileId);
        assert.equal(revision.path, 'Note.md');
        assert.equal(revision.deleted, false);
        const content = record(revision.content);
        assert.equal(content.kind, 'markdown');
        const save = record(content.document);
        assert.equal(save.epoch, 1);
        const original = Buffer.from(current.head.document, 'base64');
        assert.deepEqual(
          Buffer.from(textField(save, 'observed'), 'base64'),
          Buffer.from(documents.observe(original)),
        );
        const applied = documents.apply(
          original,
          Buffer.from(textField(save, 'update'), 'base64'),
        );
        assert.ok(applied.ok);
        saved = applied.value.text;
        return {
          status: 200,
          body: { revisions: [{ ...revision, merged: false }], superseded: [] },
        };
      },
    },
  );
  return { answer, saved, calls };
}
function textField(value: Record<string, unknown>, key: string): string {
  const member = value[key];
  assert.ok(typeof member === 'string');
  return member;
}
await test('incremental schemas refuse invalid modes, anchors and bounds before calls', async () => {
  const { maxPatchChanges } = await import('./incremental-tools.ts');
  const { maxWriteTextUnits } = await import('./write-tools.ts');
  for (const [name, input] of [
    ['append_to_note', { text: 'x', version: undefined }],
    ['append_to_note', { text: 'x', heading: '' }],
    ['append_to_note', { text: 'x', extra: true }],
    ['append_to_note', { text: 'x'.repeat(maxWriteTextUnits + 1) }],
    ['patch_note', { changes: [] }],
    [
      'patch_note',
      {
        changes: Array.from({ length: maxPatchChanges + 1 }, () => ({
          operation: 'insert_at_end',
          text: 'x',
        })),
      },
    ],
    [
      'patch_note',
      { changes: [{ operation: 'replace', text: 'x', anchor: '' }] },
    ],
    ['patch_note', { changes: [{ operation: 'replace', text: 'x' }] }],
    [
      'patch_note',
      { changes: [{ operation: 'insert_at_end', text: 'x', anchor: 'old' }] },
    ],
    [
      'patch_note',
      { changes: [{ operation: 'delete', text: 'x', anchor: 'old' }] },
    ],
  ] as const) {
    let calls = 0;
    const answer = await tool(name).run(
      { ...existing, ...input },
      {
        grantId,
        call: async () => {
          calls += 1;
          throw new Error('No call expected.');
        },
      },
    );
    assert.equal(answer.isError, true);
    assert.equal(calls, 0);
  }
});
await test('append uses both line break rules, empty notes and parser-resolved sections', async () => {
  for (const [sourceText, input, expected] of [
    ['', { text: 'new' }, 'new'],
    ['old', { text: 'new' }, 'old\nnew'],
    ['old\n', { text: 'new\n' }, 'old\nnew\n'],
    [
      '# A\nbody\n# B',
      { heading: '# A', text: 'new item' },
      '# A\nbody\nnew item\n# B',
    ],
    [
      '# A\nbody\n## Child\nchild\n# B\n',
      { heading: '# A', text: 'new\n' },
      '# A\nbody\n## Child\nchild\nnew\n# B\n',
    ],
    [
      '```md\n# A\n```\n# A\nbody',
      { heading: '# A', text: 'new' },
      '```md\n# A\n```\n# A\nbody\nnew',
    ],
    [
      'A\n===\nbody\n\nB\n===\n',
      { heading: 'A\n===', text: 'new' },
      'A\n===\nbody\n\nnew\n\nB\n===\n',
    ],
    [
      '# A\r\nbody\r\n# B',
      { heading: '# A', text: 'new' },
      '# A\r\nbody\r\nnew\n# B',
    ],
  ] as const) {
    const { answer, saved, calls } = await incremental(
      'append_to_note',
      input,
      sourceText,
    );
    assert.equal(answer.isError, undefined, JSON.stringify(answer));
    assert.equal(saved, expected);
    assert.deepEqual(calls, ['getMutationReceipt', 'appendToNote']);
    assert.equal(record(answer.structuredContent).headMoved, false);
  }
});
await test('missing or repeated parser headings refuse after a second receipt check', async () => {
  for (const sourceText of [
    '```\n# A\n```',
    '# A\none\n# A\ntwo',
    '<div>\n# A\n</div>',
  ]) {
    const { answer, calls } = await incremental(
      'append_to_note',
      { heading: '# A', text: 'new' },
      sourceText,
    );
    assert.equal(answer.isError, true);
    assert.match(JSON.stringify(answer.content), /heading/);
    assert.deepEqual(calls, [
      'getMutationReceipt',
      'appendToNote',
      'getFile',
      'getMutationReceipt',
    ]);
  }
});
await test('patch selects a section body and an escaped table key in its original scope', async () => {
  const heading = '## Second';
  const key = String.raw`A\|B`;
  const table = `| Key | State |\n| --- | --- |\n| ${key} | Open |\n`;
  const source = `# First\r\nOld text\r\n# Tables\n\n## First\n\n${table}\n${heading}\n\n${table}`;
  const replacement = `| ${key} | Done |`;
  const change = {
    operation: 'replace_table_row',
    firstCell: key,
    text: replacement,
  };
  const ambiguous = await incremental(
    'patch_note',
    { changes: [change] },
    source,
  );
  assert.equal(ambiguous.answer.isError, true);
  assert.match(JSON.stringify(ambiguous.answer.content), /is in 2 rows/);
  assert.ok(!ambiguous.calls.includes('commitChangeset'));
  const missing = await incremental(
    'patch_note',
    { changes: [{ ...change, firstCell: 'A' }] },
    source,
  );
  assert.ok(
    JSON.stringify(record(missing.answer.content[0]).text).includes(
      'first cells are',
    ),
  );
  const result = await incremental(
    'patch_note',
    {
      changes: [
        { ...change, heading },
        { operation: 'replace_section', heading: '# First', text: 'New text' },
      ],
    },
    source,
  );
  assert.equal(result.answer.isError, undefined, JSON.stringify(result.answer));
  assert.equal(
    result.saved,
    `# First\r\nNew text\r\n\r\n# Tables\n\n## First\n\n${table}\n${heading}\n\n${table.replace('| Open |', '| Done |')}`,
  );
});

await test('patch resolves original anchors once, preserves exact text and accepts disjoint ranges in input order', async () => {
  const { answer, saved } = await incremental(
    'patch_note',
    {
      changes: [
        { operation: 'insert_after', anchor: 'last', text: '!' },
        { operation: 'replace', anchor: 'middle', text: 'new' },
        { operation: 'insert_before', anchor: 'first', text: '>' },
      ],
    },
    'first middle last',
  );
  assert.equal(answer.isError, undefined, JSON.stringify(answer));
  assert.equal(saved, '>first new last!');
  const line = await incremental(
    'patch_note',
    {
      changes: [
        { operation: 'replace', anchor: 'to the south', text: 'to the east' },
        { operation: 'replace', anchor: 'area is north', text: 'area is far' },
        { operation: 'replace', anchor: 'of the lake', text: 'of the lake' },
      ],
    },
    'The area is north of the lake and to the south.',
  );
  assert.equal(line.saved, 'The area is far of the lake and to the east.');
  const ends = await incremental(
    'patch_note',
    {
      changes: [
        { operation: 'insert_at_end', text: 'END' },
        { operation: 'insert_at_start', text: 'START' },
      ],
    },
    'body',
  );
  assert.equal(ends.saved, 'STARTbodyEND');
  const noOp = await incremental(
    'patch_note',
    { changes: [{ operation: 'replace', anchor: 'body', text: 'body' }] },
    'body',
  );
  assert.equal(noOp.answer.isError, undefined);
  assert.ok(
    noOp.calls.includes('commitChangeset'),
    'Each accepted call makes a History version.',
  );
});
await test('an insert at the start stays below the properties of the note', async () => {
  const start = (text: string) => ({
    changes: [{ operation: 'insert_at_start', text }],
  });
  const properties = '---\ntags: [garden]\n---';
  for (const [sourceText, text, expected] of [
    [`${properties}\n\n# Plan\n`, 'Now\n', `${properties}\nNow\n\n# Plan\n`],
    [
      `\uFEFF${properties.replaceAll('\n', '\r\n')}\r\nPlan`,
      'Now ',
      `\uFEFF${properties.replaceAll('\n', '\r\n')}\r\nNow Plan`,
    ],
    [properties, 'Now', `${properties}\nNow`],
    ['---\n\nPlan', 'Now', 'Now---\n\nPlan'],
    ['Plan', `${properties}\n\n`, `${properties}\n\nPlan`],
  ] as const) {
    const { answer, saved } = await incremental(
      'patch_note',
      start(text),
      sourceText,
    );
    assert.equal(answer.isError, undefined, JSON.stringify(answer));
    assert.equal(saved, expected);
  }
  const twice = await incremental(
    'patch_note',
    start(`${properties}\n\nNow`),
    `${properties}\n\nPlan`,
  );
  assert.equal(twice.answer.isError, true);
  assert.match(JSON.stringify(twice.answer.content), /has properties already/);
  assert.ok(!twice.calls.includes('commitChangeset'));
});

await test('a section text that starts with its own heading gives the heading one time', async () => {
  for (const [heading, text, expected] of [
    ['## One', '## One\n\nnew', '# A\n\n## One\n\nnew\n\n## Two\n\nb'],
    ['## One', '\n## One  \r\nnew', '# A\n\n## One\nnew\n\n## Two\n\nb'],
    ['## One', '## One', '# A\n\n## One\n## Two\n\nb'],
    ['## One', '## Onelook\n', '# A\n\n## One\n## Onelook\n\n## Two\n\nb'],
    ['## One', '# One\nnew', '# A\n\n## One\n# One\nnew\n\n## Two\n\nb'],
    ['## Two', 'x\n## Two', '# A\n\n## One\n\na\n\n## Two\nx\n## Two'],
  ] as const) {
    const { answer, saved } = await incremental(
      'patch_note',
      { changes: [{ operation: 'replace_section', heading, text }] },
      '# A\n\n## One\n\na\n\n## Two\n\nb',
    );
    assert.equal(answer.isError, undefined, JSON.stringify(answer));
    assert.equal(saved, expected);
  }
});

await test('a new table row must be a row of the table, with no cell that nobody sees', async () => {
  const table = '| A | B |\n| - | - |\n| 1 | x |\n| 2 | y | z |';
  const replace = (firstCell: string, text: string, sourceText = table) =>
    incremental(
      'patch_note',
      { changes: [{ operation: 'replace_table_row', firstCell, text }] },
      sourceText,
    );
  for (const [firstCell, text] of [
    ['1', '| 1 | done |'],
    ['1', '1 | done'],
    ['1', '| 1 |'],
    ['1', '| a\\|b | `c` |'],
    ['2', '| 2 | y | done |'],
  ] as const) {
    const { answer, saved } = await replace(firstCell, text);
    assert.equal(answer.isError, undefined, JSON.stringify(answer));
    assert.ok(saved?.split('\n').includes(text));
  }
  const quoted = await replace(
    '1',
    '| 1 | done |',
    table.replace(/^/gm, '> - ').replace(/\n> - /g, '\n>   '),
  );
  assert.equal(quoted.answer.isError, undefined);
  for (const [text, reason] of [
    ['# Done', /not a table row/],
    ['- done', /not a table row/],
    ['```', /not a table row/],
    ['| 1 | a|b |', /has 3 cells and the table has 2 columns/],
  ] as const) {
    const { answer, calls } = await replace('1', text);
    assert.equal(answer.isError, true, text);
    assert.match(JSON.stringify(answer.content), reason);
    assert.ok(!calls.includes('commitChangeset'));
  }
});

await test('patch refuses missing, overlapping matches, intersecting ranges, pair splits and new anchors', async () => {
  for (const [sourceText, changes] of [
    ['aaa', [{ operation: 'replace', anchor: 'aa', text: 'x' }]],
    ['body', [{ operation: 'replace', anchor: 'missing', text: 'x' }]],
    [
      'body',
      [
        { operation: 'replace', anchor: 'body', text: 'x' },
        { operation: 'replace', anchor: 'od', text: 'y' },
      ],
    ],
    [
      'body',
      [
        { operation: 'insert_at_start', text: 'x' },
        { operation: 'insert_before', anchor: 'body', text: 'y' },
      ],
    ],
    [
      'body',
      [
        { operation: 'replace', anchor: 'body', text: 'new' },
        { operation: 'replace', anchor: 'new', text: 'y' },
      ],
    ],
    ['😀', [{ operation: 'replace', anchor: '\ud83d', text: 'x' }]],
  ] as const) {
    const { answer, calls } = await incremental(
      'patch_note',
      { changes },
      sourceText,
    );
    assert.equal(answer.isError, true);
    assert.deepEqual(calls, [
      'getMutationReceipt',
      'getFile',
      'getMutationReceipt',
    ]);
  }
});
await test('used receipt returns only earlier-attempt fields without reading any note', async () => {
  const input = {
    ...existing,
    changes: [{ operation: 'replace', anchor: 'gone', text: 'new' }],
  };
  for (const status of ['other_request', 'accepted']) {
    const calls: string[] = [];
    const answer = await tool('patch_note').run(input, {
      grantId,
      call: async (id) => {
        calls.push(id);
        return { status: 200, body: { status } };
      },
    });
    assert.equal(answer.isError, undefined, JSON.stringify(answer));
    const body = record(answer.structuredContent);
    assert.deepEqual(Object.keys(body).sort(), [
      'changed',
      'earlierAttempt',
      'fileId',
      'message',
      'workspaceId',
    ]);
    assert.equal(body.earlierAttempt, true);
    assert.equal(body.changed, false);
    assert.deepEqual(calls, ['getMutationReceipt']);
  }
});
await test('identity and probe depend only on canonical input and grant, never on note state', async () => {
  const { incrementalProbe } = await import('./incremental-tools.ts');
  const { requestDigest } = await import('@tidynotebook/core');
  const input = { ...existing, text: 'new' };
  assert.equal(
    toolMutationId(grantId, 'append_to_note', input),
    toolMutationId(grantId, 'append_to_note', {
      text: 'new',
      version,
      fileId,
      workspaceId,
    }),
  );
  assert.notEqual(
    toolMutationId(grantId, 'append_to_note', input),
    toolMutationId('new-grant', 'append_to_note', input),
  );
  assert.notEqual(
    toolMutationId(grantId, 'append_to_note', input),
    toolMutationId(grantId, 'append_to_note', {
      ...input,
      version: randomUUID(),
    }),
  );
  const probe = await incrementalProbe('append_to_note', input);
  assert.equal(
    probe,
    await requestDigest('mcp:append_to_note:receipt-probe', {}, input),
  );
  assert.notEqual(probe, await requestDigest('commitChangeset', {}, input));
  let query: unknown;
  await tool('append_to_note').run(input, {
    grantId,
    call: async (id, request) => {
      assert.equal(id, 'getMutationReceipt');
      query = request?.query;
      assert.deepEqual(request?.params, {
        workspaceId,
        mutationId: toolMutationId(grantId, 'append_to_note', input),
      });
      return { status: 200, body: { status: 'other_request' } };
    },
  });
  assert.deepEqual(query, { digest: probe });
});
/** One note that keeps its receipts and versions, as the server does. */
function savingNote(
  sourceText: string,
  receipts: Set<unknown> = new Set<unknown>(),
) {
  const versions = new Map<unknown, string>();
  let clock = 0;
  let current = noteHead(sourceText);
  const save = (sourceTextNow: string, revisionId: string) => {
    clock += 1;
    versions.set(revisionId, new Date(clock * 1000).toISOString());
    current = noteHead(sourceTextNow, revisionId);
  };
  save(sourceText, version);
  const call: ContractCall = async (id, request) => {
    const params = request?.params ?? {};
    if (id === 'getMutationReceipt') {
      const known = receipts.has(params.mutationId);
      return {
        status: 200,
        body: { status: known ? 'other_request' : 'absent' },
      };
    }
    if (id === 'getRevision') {
      const serverTime = versions.get(params.revisionId);
      return serverTime === undefined
        ? { status: 404, body: {} }
        : { status: 200, body: { serverTime } };
    }
    if (id === 'getFile') return { status: 200, body: current };
    if (id === 'appendToNote' || id === 'appendToDailyNote') {
      const { mutationId, revisionId } = record(request?.body);
      assert.ok(typeof revisionId === 'string');
      assert.ok(!versions.has(revisionId), 'a revision ID is used only once');
      const { answer, text } = appended(
        request?.body,
        current.head.text,
        current.head.revisionId,
      );
      receipts.add(mutationId);
      save(text, revisionId);
      return answer;
    }
    assert.equal(id, 'commitChangeset');
    const { mutationId, revisions } = record(request?.body);
    assert.ok(Array.isArray(revisions));
    const revision = record(revisions[0]);
    const revisionId = textField(revision, 'revisionId');
    assert.ok(!versions.has(revisionId), 'a revision ID is used only once');
    const applied = documents.apply(
      Buffer.from(current.head.document, 'base64'),
      Buffer.from(
        textField(record(record(revision.content).document), 'update'),
        'base64',
      ),
    );
    assert.ok(applied.ok);
    receipts.add(mutationId);
    save(applied.value.text, revisionId);
    return {
      status: 200,
      body: { revisions: [{ ...revision, merged: false }], superseded: [] },
    };
  };
  return {
    text: () => current.head.text,
    head: () => current.head.revisionId,
    /** A person changes the note between two calls. */
    write: (sourceTextNow: string) => {
      save(sourceTextNow, randomUUID());
    },
    async send(name: string, input: Record<string, unknown>) {
      const answer = await tool(name).run(
        {
          workspaceId,
          ...(input.daily === undefined ? { fileId } : {}),
          ...input,
        },
        { grantId, call },
      );
      if (answer.isError === true) return JSON.stringify(answer.content);
      return record(answer.structuredContent).changed;
    },
  };
}
const sameChange = [
  ['append_to_note', { text: '- milk' }],
  [
    'patch_note',
    { changes: [{ operation: 'insert_at_end', text: '\n- milk' }] },
  ],
] as const;
await test('a retry saves once when only one of the two calls has a version', async () => {
  for (const [name, change] of sameChange)
    for (const [first, second] of [
      [{ version }, {}],
      [{}, { version }],
      [{ version }, { version }],
    ]) {
      const requestId = randomUUID();
      const note = savingNote('List');
      assert.equal(
        await note.send(name, { ...change, requestId, ...first }),
        true,
      );
      assert.equal(
        await note.send(name, { ...change, requestId, ...second }),
        false,
      );
      assert.equal(note.text(), 'List\n- milk');
    }
});
await test('the same change with a newer version and the same request ID is saved again', async () => {
  for (const [name, change] of sameChange)
    for (const first of [{ version }, {}]) {
      const requestId = randomUUID();
      const note = savingNote('List');
      assert.equal(
        await note.send(name, { ...change, requestId, ...first }),
        true,
      );
      note.write('List without it');
      const again = { ...change, requestId, version: note.head() };
      assert.equal(await note.send(name, again), true);
      assert.equal(note.text(), 'List without it\n- milk');
      assert.equal(await note.send(name, again), false);
      assert.equal(await note.send(name, { ...change, requestId }), false);
      const last = { ...again, version: note.head() };
      assert.equal(await note.send(name, last), true);
      assert.equal(note.text(), 'List without it\n- milk\n- milk');
    }
});
await test('a used request ID refuses another input and saves nothing', async () => {
  const patch = (text: string) => ({
    changes: [{ operation: 'insert_at_end', text }],
  });
  for (const [name, first, second] of [
    ['append_to_note', { text: 'one' }, { text: 'two' }],
    ['append_to_note', { text: 'one' }, { text: 'one', heading: '# List' }],
    ['patch_note', patch('one'), patch('two')],
    ['append_to_note', { daily: {}, text: 'one' }, { daily: {}, text: 'two' }],
    [
      'append_to_note',
      { daily: { date: '2030-01-01' }, text: 'one' },
      { daily: { date: '2030-01-02' }, text: 'one' },
    ],
  ] as const) {
    const requestId = randomUUID();
    const note = savingNote('# List\n');
    assert.equal(await note.send(name, { ...first, requestId }), true);
    const saved = note.text();
    assert.match(
      String(await note.send(name, { ...second, requestId })),
      /already used for different input.*nothing was saved.*new request ID/,
    );
    assert.equal(note.text(), saved);
    assert.equal(
      await note.send(name, { ...second, requestId: randomUUID() }),
      true,
    );
  }
});
await test('a retry is known after the note changed and lost the added text', async () => {
  for (const [name, change] of [
    ...sameChange,
    ['append_to_note', { daily: {}, text: '- milk' }],
  ] as const) {
    const requestId = randomUUID();
    const note = savingNote('List');
    assert.equal(await note.send(name, { ...change, requestId }), true);
    note.write('Another text');
    assert.equal(await note.send(name, { ...change, requestId }), false);
    assert.equal(note.text(), 'Another text');
  }
});
await test('a receipt of an earlier server still counts as a retry', async () => {
  const requestId = randomUUID();
  const receipts = new Set<unknown>([
    toolMutationId(grantId, 'append_to_note', {
      workspaceId,
      daily: true,
      requestId,
    }),
  ]);
  const note = savingNote('List', receipts);
  const change = { daily: {}, requestId, text: '- milk' };
  assert.equal(await note.send('append_to_note', change), false);
  assert.equal(note.text(), 'List');
});
await test('another change with the same request ID and a version is saved', async () => {
  const requestId = randomUUID();
  const note = savingNote('List');
  await note.send('append_to_note', { version, requestId, text: 'one' });
  const next = { version: note.head(), requestId, text: 'two' };
  assert.equal(await note.send('append_to_note', next), true);
  assert.equal(note.text(), 'List\none\ntwo');
});
await test('patch and append save when the model gives a version and a request ID', async () => {
  const requestId = randomUUID();
  const patched = await incremental(
    'patch_note',
    {
      requestId,
      changes: [{ operation: 'replace', anchor: 'old', text: 'new' }],
    },
    'old text',
  );
  assert.equal(patched.saved, 'new text', JSON.stringify(patched.answer));
  const appended = await incremental(
    'append_to_note',
    { requestId, text: 'more' },
    'old text',
  );
  assert.equal(appended.saved, 'old text\nmore');
});
await test('one note moves to a folder and keeps its name', async () => {
  const current = noteHead('Text');
  const moves: unknown[] = [];
  const run = (input: Record<string, unknown>) =>
    tool('move_note').run(
      { ...existing, ...input },
      {
        grantId,
        call: async (id, request) => {
          if (id === 'getMutationReceipt')
            return { status: 200, body: { status: 'absent' } };
          if (id === 'getFile') return { status: 200, body: current };
          assert.equal(id, 'commitChangeset');
          const { revisions } = record(request?.body);
          assert.ok(Array.isArray(revisions));
          moves.push(...revisions.map((one) => record(one).path));
          return { status: 200, body: { revisions } };
        },
      },
    );
  const answer = await run({ folder: 'Archive' });
  assert.equal(answer.isError, undefined, JSON.stringify(answer));
  assert.deepEqual(moves, ['Archive/Note.md']);
  for (const [input, problem] of [
    [{ folder: 'Archive', path: 'Other.md' }, /folder/],
    [{ folder: 'Archive/Note.md' }, /complete new path of the note as path/],
    [
      { folder: 'Archive/' },
      /value of folder is not a valid path\. Do not start or end it with a slash/,
    ],
    [
      { folder: '/Archive' },
      /value of folder is not a valid path\. Do not start or end it with a slash/,
    ],
    [{ folder: '' }, /Give path in place of folder/],
    [{ folder: 'Archive', version: undefined }, /^Give version\./],
  ] as const) {
    const refused = await run(input);
    assert.equal(refused.isError, true);
    const [content] = refused.content;
    assert.ok(content?.type === 'text');
    assert.match(content.text, problem);
    assert.doesNotMatch(content.text, /items/);
  }
  assert.equal(moves.length, 1);
});
await test('concurrent receipt wins over note-state refusal but never authorization or lock refusal', async () => {
  for (const status of [404, 410, 401, 403, 423]) {
    const calls: string[] = [];
    let probes = 0;
    const answer = await tool('append_to_note').run(
      { ...existing, text: 'new' },
      {
        grantId,
        call: async (id) => {
          calls.push(id);
          if (id === 'getMutationReceipt') {
            probes += 1;
            return {
              status: 200,
              body: { status: probes === 1 ? 'absent' : 'other_request' },
            };
          }
          assert.equal(id, 'appendToNote');
          return { status, body: {} };
        },
      },
    );
    if ([404, 410].includes(status)) {
      assert.equal(answer.isError, undefined);
      assert.equal(record(answer.structuredContent).earlierAttempt, true);
      assert.equal(probes, 2);
    } else {
      assert.equal(answer.isError, true);
      assert.equal(probes, 1);
    }
  }
  for (const at of [1, 2]) {
    let probes = 0;
    const answer = await tool('append_to_note').run(
      { ...existing, text: 'new' },
      {
        grantId,
        call: async (id) => {
          if (id === 'getMutationReceipt') {
            probes += 1;
            return probes === at
              ? { status: 423, body: {} }
              : { status: 200, body: { status: 'absent' } };
          }
          return { status: 404, body: {} };
        },
      },
    );
    assert.equal(answer.isError, true);
    assert.match(JSON.stringify(answer), /account is locked/);
    assert.equal(probes, at);
  }
});
await test('a replacement is saved on the version that it read, and a merge ends the tries', async () => {
  const table = '| A | B |\n| - | - |\n| 1 | x |\n| 2 | y |\n\n## One\n\na\n';
  const patch = async (
    change: object,
    sources: readonly string[],
    { busyReads = false, status = 412, code = 'stale_head' } = {},
  ) => {
    const strict: unknown[] = [];
    let source = sources[0] ?? '';
    let bytes = Buffer.alloc(0);
    let saved: string | null = null;
    const answer = await tool('patch_note').run(
      { ...existing, changes: [change] },
      {
        grantId,
        call: async (id, request) => {
          if (id === 'getMutationReceipt')
            return { status: 200, body: { status: 'absent' } };
          if (id === 'getFile') {
            if (busyReads && strict.length > 0)
              return { status: 503, body: { code: 'storage_unavailable' } };
            source = sources[strict.length] ?? source;
            const body = noteHead(source);
            bytes = Buffer.from(body.head.document, 'base64');
            return { status: 200, body };
          }
          const body = record(request?.body);
          strict.push(body.strictHeads);
          if (strict.length < sources.length) return { status, body: { code } };
          assert.ok(Array.isArray(body.revisions));
          const revision = record(body.revisions[0]);
          const update = record(record(revision.content).document);
          const applied = documents.apply(
            bytes,
            Buffer.from(textField(update, 'update'), 'base64'),
          );
          assert.ok(applied.ok);
          saved = applied.value.text;
          return {
            status: 200,
            body: {
              revisions: [{ ...revision, merged: false }],
              superseded: [],
            },
          };
        },
      },
    );
    return { answer, strict, saved };
  };
  const row = {
    operation: 'replace_table_row',
    firstCell: '1',
    text: '| 1 | done |',
  };
  const section = {
    operation: 'replace_section',
    heading: '## One',
    text: 'b\n',
  };
  const others = [1, 2, 3].map((at) => table.replace('y', `y${String(at)}`));

  const retried = await patch(row, [table, ...others.slice(0, 1)]);
  assert.deepEqual(retried.strict, [true, true]);
  assert.equal(
    retried.saved,
    table.replace('| 1 | x |', row.text).replace('y', 'y1'),
  );
  assert.equal(record(retried.answer.structuredContent).headMoved, true);

  const busy = await patch(row, [table, ...others]);
  assert.deepEqual(busy.strict, [true, true, true, undefined]);
  assert.equal(
    busy.saved,
    table.replace('| 1 | x |', row.text).replace('y', 'y3'),
  );

  const unread = await patch(row, [table, ...others.slice(0, 1)], {
    busyReads: true,
  });
  assert.deepEqual(unread.strict, [true, undefined]);
  assert.equal(unread.saved, table.replace('| 1 | x |', row.text));

  const same = await patch(row, [table, table.replace('| 1 | x |', row.text)]);
  assert.equal(same.answer.isError, undefined);

  for (const [change, source, reason] of [
    [row, table.replace('x', 'x2'), /changed the table row 1 at the same time/],
    [section, `${table}c\n`, /changed the section ## One at the same time/],
    [row, table.replace('| 1 |', '| 3 |'), /No row has this first cell/],
  ] as const) {
    const refused = await patch(change, [table, source]);
    assert.equal(refused.answer.isError, true);
    assert.match(JSON.stringify(refused.answer.content), reason);
    assert.deepEqual(refused.strict, [true]);
    assert.equal(refused.saved, null);
  }

  const replaced = { status: 409, code: 'epoch_mismatch' };
  const kept = await patch(row, [table, ...others.slice(0, 1)], replaced);
  assert.equal(
    kept.saved,
    table.replace('| 1 | x |', row.text).replace('y', 'y1'),
  );
  const lost = await patch(row, [table, table.replace('x', 'x2')], replaced);
  assert.match(JSON.stringify(lost.answer.content), /changed the table row 1/);
  assert.equal(lost.saved, null);

  const inserted = await patch(
    { operation: 'insert_after', anchor: '## One', text: '\nnew' },
    [table],
  );
  assert.deepEqual(inserted.strict, [undefined]);
});

await test('commit conflicts use their code, retry one epoch, and report stale input or merged work', async () => {
  for (const code of [
    'mutation_reused',
    'epoch_mismatch',
    'path_conflict',
    'in_trash',
    'success',
  ]) {
    let commits = 0;
    let reads = 0;
    const answer = await tool('patch_note').run(
      {
        ...existing,
        version: randomUUID(),
        changes: [{ operation: 'insert_at_end', text: 'new' }],
      },
      {
        grantId,
        call: async (id) => {
          if (id === 'getMutationReceipt')
            return { status: 200, body: { status: 'absent' } };
          if (id === 'getFile') {
            reads += 1;
            return { status: 200, body: head };
          }
          commits += 1;
          if (code !== 'success') return { status: 409, body: { code } };
          return {
            status: 200,
            body: {
              revisions: [
                {
                  fileId,
                  path: 'Note.md',
                  deleted: false,
                  revisionId: randomUUID(),
                  merged: true,
                },
              ],
              superseded: [{ fileId }],
            },
          };
        },
      },
    );
    assert.equal(commits, code === 'epoch_mismatch' ? 2 : 1);
    assert.equal(reads, commits);
    if (code === 'mutation_reused') {
      assert.equal(answer.isError, undefined);
      assert.equal(record(answer.structuredContent).earlierAttempt, true);
    } else if (code === 'success') {
      assert.equal(answer.isError, undefined);
      assert.equal(record(answer.structuredContent).headMoved, true);
    } else assert.equal(answer.isError, true);
  }
});

await test('an append reports a used request, a refusal, and a note that moved on', async () => {
  for (const [result, wanted] of [
    [{ status: 409, body: { code: 'mutation_reused' } }, /earlier attempt/],
    [{ status: 403, body: { code: 'read_only_folder' } }, /only read this/],
    [{ status: 409, body: { code: 'path_conflict' } }, /already uses/],
    [
      { status: 409, body: { code: 'in_trash' } },
      /in Trash.*delete_note and action restore/,
    ],
    [{ status: 413, body: {} }, /too large/],
    [{ status: 422, body: {} }, /not valid/],
    [appended({ text: 'new' }, 'old', randomUUID()).answer, /"headMoved":true/],
    [appended({ text: 'new' }, 'old', version).answer, /"headMoved":false/],
  ] as const) {
    const answer = await tool('append_to_note').run(
      { ...existing, text: 'new' },
      {
        grantId,
        call: async (id, request) => {
          if (id === 'getMutationReceipt')
            return { status: 200, body: { status: 'absent' } };
          assert.equal(id, 'appendToNote');
          if (result.status !== 200) return result;
          const { revision } = record(result.body);
          const { revisionId } = record(request?.body);
          return {
            status: 200,
            body: { revision: { ...record(revision), revisionId } },
          };
        },
      },
    );
    assert.match(
      JSON.stringify(answer.structuredContent ?? answer.content),
      wanted,
    );
  }
});
await test('an append to a daily note sends its date and explains a refused one', async () => {
  const settings = {
    folder: 'Daily notes',
    format: 'YYYY-MM-DD',
    templateFileId: null,
  };
  const run = async (
    daily: Record<string, unknown>,
    more: Record<string, unknown>,
    result: ContractAnswer,
  ) => {
    const sent: unknown[] = [];
    const answer = await tool('append_to_note').run(
      { workspaceId, daily, requestId: randomUUID(), text: 'x', ...more },
      {
        grantId,
        call: async (id, request) => {
          if (id === 'getMutationReceipt')
            return { status: 200, body: { status: 'absent' } };
          if (id === 'getRevision') return { status: 404, body: {} };
          if (id === 'getDailyNoteSettings')
            return { status: 200, body: settings };
          if (id === 'listFiles') return { status: 200, body: { files: [] } };
          assert.equal(id, 'appendToDailyNote');
          assert.deepEqual(request?.params, { workspaceId });
          const { date, timeZone, text } = record(request?.body);
          sent.push({ date, timeZone, text });
          return result;
        },
      },
    );
    return { sent, words: JSON.stringify(answer) };
  };
  const zoned = { date: '2030-01-31', timeZone: 'Asia/Kolkata' };
  const { answer } = appended(
    { text: 'x', revisionId: randomUUID() },
    '',
    version,
  );
  const saved = await run(zoned, {}, answer);
  assert.deepEqual(saved.sent, [{ ...zoned, text: 'x' }]);
  assert.match(saved.words, /"changed":true/);
  const zone = await run(
    { timeZone: 'Mars/One' },
    {},
    { status: 400, body: {} },
  );
  assert.match(zone.words, /IANA time zone/);
  const heading = await run(
    { timeZone: 'UTC' },
    { heading: '## Log' },
    { status: 422, body: { code: 'heading_not_found' } },
  );
  assert.match(heading.words, /The note has no headings/);
});

await test('a section append recognizes CR-only heading boundaries', async () => {
  const { answer, saved } = await incremental(
    'append_to_note',
    { heading: '# A', text: 'new' },
    '# A\rbody\r# B',
  );
  assert.equal(answer.isError, undefined, JSON.stringify(answer));
  assert.equal(saved, '# A\rbody\rnew\n# B');
});

await test('a section append maps parser offsets past a leading BOM', async () => {
  const { answer, saved } = await incremental(
    'append_to_note',
    { heading: '# A', text: 'new' },
    '\uFEFF# A\nbody\n# B',
  );
  assert.equal(answer.isError, undefined, JSON.stringify(answer));
  assert.equal(saved, '\uFEFF# A\nbody\nnew\n# B');
});

await test('section boundaries preserve BOM, original line endings and heading levels', async (t) => {
  for (const [style, ending] of [
    ['LF', '\n'],
    ['CRLF', '\r\n'],
    ['CR', '\r'],
  ] as const) {
    for (const bom of ['', '\uFEFF']) {
      await t.test(
        `${style} ${bom === '' ? 'without BOM' : 'with BOM'}`,
        async () => {
          const source = `${bom}# A${ending}body${ending}## Child${ending}child${ending}# B${ending}last${ending}# C`;
          for (const [heading, expected] of [
            [
              '# A',
              `${bom}# A${ending}body${ending}## Child${ending}child${ending}new\n# B${ending}last${ending}# C`,
            ],
            [
              '## Child',
              `${bom}# A${ending}body${ending}## Child${ending}child${ending}new\n# B${ending}last${ending}# C`,
            ],
            [
              '# B',
              `${bom}# A${ending}body${ending}## Child${ending}child${ending}# B${ending}last${ending}new\n# C`,
            ],
            ['# C', `${source}\nnew`],
          ]) {
            const { answer, saved, calls } = await incremental(
              'append_to_note',
              { heading, text: 'new' },
              source,
            );
            assert.equal(answer.isError, undefined, JSON.stringify(answer));
            assert.equal(saved, expected);
            assert.deepEqual(calls, ['getMutationReceipt', 'appendToNote']);
          }
          const adjacent = `${bom}# A${ending}# B`;
          const { answer, saved } = await incremental(
            'append_to_note',
            { heading: '# A', text: 'new\r\n' },
            adjacent,
          );
          assert.equal(answer.isError, undefined, JSON.stringify(answer));
          assert.equal(saved, `${bom}# A${ending}new\r\n# B`);
        },
      );
    }
  }
});
