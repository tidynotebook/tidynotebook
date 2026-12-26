import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  compileSchema,
  describeIssues,
  findOperation,
  responseValidator,
  type OperationId,
} from '@tidynotebook/api-contract';
import {
  createMcpTools,
  runTool,
  type ContractCall,
  type ContractInput,
} from './registry.ts';
import {
  decodeWorkspaceCursor,
  encodeWorkspaceCursor,
} from '../workspace-cursor.ts';
import {
  maxToolResultBytes,
  notePageUnits,
  record,
  rows,
  text,
} from './read-support.ts';

const mcpTools = createMcpTools();
const workspaceId = randomUUID();
const fileId = randomUUID();
const version = randomUUID();
const identity = { workspaceId, fileId, path: 'folder/Name.md', name: 'Name' };
function tool(name: string) {
  const found = mcpTools.find((entry) => entry.definition.name === name);
  assert.ok(found);
  return found;
}
function revision(source: string, fields: Record<string, unknown> = {}) {
  return {
    fileId,
    revisionId: version,
    path: identity.path,
    kind: 'note',
    deleted: false,
    text: source,
    ...fields,
  };
}
async function invoke(name: string, input: unknown, call: ContractCall) {
  const answer = await runTool(tool(name), input, call);
  assert.ok(Buffer.byteLength(JSON.stringify(answer)) <= maxToolResultBytes);
  assert.equal(answer.isError, undefined, JSON.stringify(answer));
  const body = record(answer.structuredContent);
  assert.deepEqual(answer.content, [
    { type: 'text', text: JSON.stringify(body) },
  ]);
  return body;
}
function accepted(body: unknown) {
  return Promise.resolve({ status: 200, body });
}
function fails(name: string, input: unknown, call: ContractCall) {
  return runTool(tool(name), input, call).then((answer) => {
    assert.equal(answer.isError, true, JSON.stringify(answer));
    assert.equal(answer.structuredContent, undefined);
    const content = answer.content[0];
    assert.ok(content?.type === 'text');
    return content.text;
  });
}

const openapi: unknown = JSON.parse(
  await readFile(
    new URL(
      '../../../../packages/api-contract/src/generated/openapi.json',
      import.meta.url,
    ),
    'utf8',
  ),
);

function resolveReference(reference: string): Record<string, unknown> {
  assert.ok(reference.startsWith('#/'), reference);
  return reference
    .slice(2)
    .split('/')
    .reduce(
      (current, part) =>
        record(current[part.replaceAll('~1', '/').replaceAll('~0', '~')]),
      record(openapi),
    );
}

function inlineSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(inlineSchema);
  if (value === null || typeof value !== 'object') return value;
  const { $ref, ...fields } = record(value);
  const schema = Object.fromEntries(
    Object.entries(fields).map(([name, child]) => [name, inlineSchema(child)]),
  );
  if (typeof $ref !== 'string') return schema;
  const referenced = inlineSchema(resolveReference($ref));
  return Object.keys(schema).length === 0
    ? referenced
    : { allOf: [referenced, schema] };
}

function checkFixtureAlternatives(
  alternatives: unknown[],
  value: unknown,
  path: string,
): void {
  const failures: string[] = [];
  for (const alternative of alternatives) {
    if (!compileSchema(record(inlineSchema(alternative)))(value)) continue;
    try {
      checkFixtureProperties(record(alternative), value, path);
      return;
    } catch (error) {
      if (!(error instanceof assert.AssertionError)) throw error;
      failures.push(error.message);
    }
  }
  assert.fail(
    failures.length === 0
      ? `No schema branch matches ${path}.`
      : failures.join(' '),
  );
}

function checkFixtureProperties(
  schema: Record<string, unknown>,
  value: unknown,
  path: string,
): void {
  if (typeof schema.$ref === 'string')
    checkFixtureProperties(resolveReference(schema.$ref), value, path);
  if (Array.isArray(schema.allOf))
    for (const part of schema.allOf)
      checkFixtureProperties(record(part), value, path);
  for (const alternatives of [schema.oneOf, schema.anyOf])
    if (Array.isArray(alternatives))
      checkFixtureAlternatives(alternatives, value, path);
  if (Array.isArray(value) && schema.items !== undefined) {
    value.forEach((item: unknown, index) =>
      checkFixtureProperties(record(schema.items), item, `${path}[${index}]`),
    );
  }
  if (
    schema.properties !== undefined &&
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  ) {
    const fields = record(value);
    for (const [name, property] of Object.entries(record(schema.properties))) {
      const fieldPath = `${path}.${name}`;
      assert.ok(Object.hasOwn(fields, name), `The fixture needs ${fieldPath}.`);
      checkFixtureProperties(record(property), fields[name], fieldPath);
    }
  }
}

function checkRestFixture(id: OperationId, body: unknown): void {
  const validate = responseValidator(id, 200, 'application/json');
  assert.ok(validate, `${id} needs a JSON response schema.`);
  const valid = validate(body);
  assert.ok(valid, `${id}: ${JSON.stringify(describeIssues(validate.errors))}`);
  const operation = findOperation(id);
  assert.ok(operation);
  const path = record(record(record(openapi).paths)[operation.path]);
  const example = record(
    record(record(path[operation.method]).responses)['200'],
  );
  const response =
    typeof example.$ref === 'string' ? resolveReference(example.$ref) : example;
  const media = record(record(response.content)['application/json']);
  checkFixtureProperties(record(media.schema), body, id);
}

await test('REST fixture completeness checks only matching schema branches', () => {
  const variants = ['first', 'second'].map((kind) => ({
    type: 'object',
    required: ['kind'],
    properties: { kind: { const: kind }, [kind]: { type: 'string' } },
  }));
  for (const key of ['oneOf', 'anyOf']) {
    const schema = { [key]: variants };
    checkFixtureProperties(
      schema,
      { kind: 'second', second: 'Included' },
      'result',
    );
    assert.throws(
      () =>
        checkFixtureProperties(
          schema,
          { kind: 'second', first: 'Wrong branch' },
          'result',
        ),
      /The fixture needs result\.second\./,
    );
    assert.throws(
      () => checkFixtureProperties(schema, { kind: 'unknown' }, 'result'),
      /No schema branch matches result\./,
    );
  }
  checkFixtureProperties(
    {
      anyOf: [
        { type: 'object', properties: { first: { type: 'string' } } },
        { type: 'object', properties: { second: { type: 'string' } } },
      ],
    },
    { second: 'Included' },
    'result',
  );
});

await test('each MCP read tool projects valid REST responses', async () => {
  const workspace = {
    workspaceId,
    name: 'Work',
    role: 'owner',
    personal: false,
  };
  const timestamp = '2026-11-28T00:00:00.000Z';
  const file = {
    fileId,
    path: identity.path,
    kind: 'note',
    headRevisionId: version,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  const historyFields = {
    revisionId: version,
    fileId,
    path: identity.path,
    deleted: false,
    size: 4,
    message: 'Checkpoint',
    merged: false,
    restoredFrom: null,
  };
  const revisionDetails = {
    ...historyFields,
    parents: [],
    digest: '0'.repeat(64),
    clientTime: timestamp,
    serverTime: timestamp,
  };
  const noteHead = {
    ...revisionDetails,
    kind: 'note',
    text: 'Text',
    document: 'AA==',
    epoch: 1,
    attachmentObjectId: null,
  };
  const reference = { fileId, path: file.path, revisionId: version };
  const excerpt = [{ text: 'Text', marked: true }];
  const changes = {
    workspaceId,
    area: 'notes',
    changes: [],
    nextCursor: 'next',
    hasMore: false,
  };
  const data: Partial<Record<OperationId, unknown>> = {
    listWorkspaces: {
      workspaces: [
        {
          ...workspace,
          memberCount: 2,
          ownerAccountId: randomUUID(),
          ownerName: 'Ann',
          icon: { text: 'SH', color: 'violet' },
        },
      ],
      nextCursor: null,
    },
    listFiles: { files: [file], nextCursor: null },
    getFile: { ...file, head: { ...noteHead, document: null } },
    getRevision: noteHead,
    searchFiles: {
      hits: [{ ...reference, excerpt }],
      moreMatches: false,
      searchKind: 'words',
    },
    listBacklinks: { backlinks: [reference], nextCursor: null },
    listTags: {
      tags: [{ name: 'area', notes: 2 }],
      nextCursor: null,
      notesToRead: 0,
    },
    listTaggedNotes: {
      notes: [reference],
      nextCursor: 'next',
      notesToRead: 3,
    },
    listWorkspaceChanges: changes,
    listPublishedLinks: { links: [] },
    listHistory: {
      revisions: [
        {
          ...revisionDetails,
          actorAccountId: randomUUID(),
          isCheckpoint: true,
          checkpointName: 'Checkpoint',
          text: 'Never return history text.',
          objectId: null,
          contributors: [
            {
              accountId: randomUUID(),
              displayName: 'Author',
              formerMember: false,
              colorSlot: 2,
            },
          ],
          app: { name: 'Connected app' },
        },
      ],
      nextCursor: null,
    },
  };
  const note = { workspaceId, fileId };
  const summary = { ...identity, version };
  const read = { ...summary, text: 'Text', offset: 0, nextOffset: null };
  const cases = [
    ['list_changes', { workspaceId }, ['listWorkspaceChanges'], changes],
    [
      'list_published_links',
      { workspaceId },
      ['listPublishedLinks'],
      { links: [], nextOffset: null },
    ],
    ['list_workspaces', {}, ['listWorkspaces'], { workspaces: [workspace] }],
    [
      'list_notes',
      { workspaceId },
      ['listFiles'],
      { notes: [summary], nextCursor: null },
    ],
    [
      'list_notes',
      { workspaceId, tag: 'area' },
      ['listTaggedNotes'],
      { notes: [summary], nextCursor: 'next', notesToRead: 3 },
    ],
    [
      'list_tags',
      { workspaceId },
      ['listTags'],
      {
        tags: [{ name: 'area', notes: 2 }],
        nextCursor: null,
        notesToRead: 0,
      },
    ],
    ['read_note', note, ['getFile'], read],
    ['read_note', { ...note, version }, ['getRevision'], read],
    [
      'read_notes',
      { items: [note] },
      ['getFile'],
      {
        results: [
          {
            index: 0,
            note: {
              workspaceId,
              fileId,
              path: identity.path,
              version,
              text: read.text,
            },
          },
        ],
      },
    ],
    [
      'search_notes',
      { query: 'Text' },
      ['listWorkspaces', 'searchFiles'],
      {
        hits: [{ ...summary, excerpt }],
        nextOffset: null,
        nextCursor: null,
        moreMatches: false,
        searchKind: 'words',
      },
    ],
    [
      'list_backlinks',
      note,
      ['listBacklinks'],
      { backlinks: [summary], nextOffset: null },
    ],
    [
      'list_note_history',
      note,
      ['listHistory'],
      {
        revisions: [
          {
            ...summary,
            deleted: false,
            size: 4,
            message: 'Checkpoint',
            isCheckpoint: true,
            merged: false,
            restoredFrom: null,
          },
        ],
        nextCursor: null,
      },
    ],
  ] as const;
  assert.deepEqual(
    [...new Set(cases.map(([name]) => name))].sort(),
    mcpTools
      .filter((entry) => entry.scope === 'notes:read')
      .map((entry) => entry.definition.name)
      .sort(),
  );
  for (const [name, input, operations, expected] of cases) {
    const declared = tool(name).operations;
    for (const id of operations) {
      assert.ok(declared.includes(id), `${name} did not declare ${id}.`);
      checkRestFixture(id, data[id]);
    }
    const calls: OperationId[] = [];
    const body = await invoke(name, input, (id) => {
      calls.push(id);
      return accepted(data[id]);
    });
    assert.deepEqual(calls, operations, name);
    assert.deepEqual(body, expected, name);
  }
});

await test('workspace lists keep every REST role and omit REST-only fields', async () => {
  const schemas = record(record(record(openapi).components).schemas);
  const roles = record(schemas.Role).enum;
  assert.ok(Array.isArray(roles) && roles.length > 1);
  const workspaces = roles.map((role: unknown) => {
    assert.equal(typeof role, 'string');
    return { workspaceId: randomUUID(), name: 'Shared', role, personal: false };
  });
  const restWorkspaces = workspaces.map((workspace) => ({
    ...workspace,
    memberCount: 2,
    ownerAccountId: randomUUID(),
    ownerName: 'Ann',
    icon: { text: null, color: null },
  }));
  checkRestFixture('listWorkspaces', {
    workspaces: restWorkspaces,
    nextCursor: null,
  });
  const call: ContractCall = (_id, input) =>
    accepted(workspaceFixturePage(restWorkspaces, input));
  const first = await invoke('list_workspaces', { limit: 1 }, call);
  assert.deepEqual(first.workspaces, workspaces.slice(0, 1));
  assert.equal(typeof first.nextCursor, 'string');
  assert.deepEqual(
    await invoke('list_workspaces', { cursor: first.nextCursor }, call),
    {
      workspaces: workspaces.slice(1),
    },
  );
  assert.match(
    await fails('list_workspaces', { offset: 1 }, call),
    /Use cursor from nextCursor/,
  );
  const capped = await invoke(
    'list_workspaces',
    { limit: 100 },
    (id, input) => {
      assert.equal(input?.query?.limit, 50);
      return call(id, input);
    },
  );
  assert.deepEqual(capped.workspaces, workspaces);
});

await test('bad input fails before a contract call and a bad answer has a safe error', async () => {
  let calls = 0;
  const call: ContractCall = () => {
    calls += 1;
    return accepted({});
  };
  for (const [name, input] of [
    ['read_note', { workspaceId, fileId: 'bad' }],
    ['read_note', { workspaceId, fileId, offset: -1 }],
    ['list_workspaces', { limit: 0 }],
    ['list_workspaces', { limit: 1.5 }],
    ['list_workspaces', { unknown: true }],
    ['search_notes', { query: '' }],
    ['list_note_history', { workspaceId, fileId, cursor: 'bad' }],
  ] as const)
    assert.match(await fails(name, input, call), /input is not valid/);
  assert.equal(calls, 0);
  assert.match(await fails('list_workspaces', {}, call), /Try again later/);
  assert.equal(calls, 1);
});
await test('a section page starts at its Markdown heading and includes child sections', async () => {
  const source =
    '\ufeffTracker\r\n=======\r\nBody\r\n## Child\r\nChild text\r\n# Next';
  const call: ContractCall = () =>
    accepted({ fileId, path: identity.path, head: revision(source) });
  const body = await invoke(
    'read_note',
    { workspaceId, fileId, heading: 'Tracker\r\n=======' },
    call,
  );
  assert.equal(body.text, source.slice(1, source.indexOf('# Next')));
  assert.equal(body.offset, 0);
  assert.equal(body.nextOffset, null);
  assert.match(
    await fails(
      'read_note',
      { workspaceId, fileId, heading: '# Missing' },
      call,
    ),
    /headings: "Tracker", "## Child", "# Next"/,
  );
  assert.equal(
    (await invoke('read_note', { workspaceId, fileId, heading: 'child' }, call))
      .text,
    '## Child\r\nChild text\r\n',
  );
  assert.match(
    await fails('read_note', { workspaceId, fileId, heading: '# Child' }, call),
    /No heading of the note matches/,
    'A heading with markers names its level.',
  );
});

await test('both MCP HTTP methods declare their Bearer challenges', () => {
  const endpoint = record(record(record(openapi).paths)['/mcp']);
  for (const method of ['get', 'post']) {
    const responses = record(record(endpoint[method]).responses);
    for (const [status, code] of [
      ['401', 'invalid_token'],
      ['403', 'insufficient_scope'],
    ] as const) {
      const challenge = record(
        record(record(responses[status]).headers)['WWW-Authenticate'],
      );
      assert.match(text(challenge, 'description'), new RegExp(code));
      assert.deepEqual(challenge.schema, { type: 'string' });
    }
  }
});

await test('long text pages keep every unit and the immutable version', async () => {
  for (const source of [
    'a'.repeat(notePageUnits - 1) + '😀' + 'b'.repeat(notePageUnits),
    '\u0001'.repeat(notePageUnits * 2),
    '界'.repeat(notePageUnits * 2),
  ]) {
    let offset = 0;
    let whole = '';
    const operations: string[] = [];
    do {
      const body = await invoke(
        'read_note',
        { workspaceId, fileId, ...(offset === 0 ? {} : { offset, version }) },
        (id, input) => {
          operations.push(id);
          if (id === 'getFile') {
            assert.deepEqual(input, {
              params: { workspaceId, fileId },
              query: { content: 'text' },
            });
            return accepted({
              fileId,
              path: identity.path,
              head: revision(source),
            });
          }
          assert.equal(id, 'getRevision');
          assert.deepEqual(input, {
            params: { workspaceId, revisionId: version },
            query: { content: 'text' },
          });
          return accepted(revision(source));
        },
      );
      assert.equal(body.version, version);
      const part = text(body, 'text');
      assert.ok(part.isWellFormed());
      if (source.includes('😀') && offset === 0)
        assert.equal(part.length, notePageUnits - 1);
      whole += part;
      if (body.nextOffset === null) break;
      assert.equal(body.nextOffset, offset + part.length);
      assert.ok(typeof body.nextOffset === 'number');
      offset = body.nextOffset;
    } while (offset < source.length);
    assert.equal(whole, source);
    assert.equal(operations[0], 'getFile');
    assert.ok(operations.slice(1).every((id) => id === 'getRevision'));
  }
});
await test('read refuses a mismatched file, an attachment and an invalid continuation', async () => {
  for (const fields of [
    { fileId: randomUUID() },
    { kind: 'attachment', text: null },
    { deleted: true },
  ])
    assert.match(
      await fails('read_note', { workspaceId, fileId, version }, () =>
        accepted(revision('Text', fields)),
      ),
      /no text/,
    );
  assert.match(
    await fails('read_note', { workspaceId, fileId, offset: 1 }, () => {
      throw new Error('No call may start.');
    }),
    /needs its version/,
  );
  for (const offset of [1, 4])
    assert.match(
      await fails('read_note', { workspaceId, fileId, version, offset }, () =>
        accepted(revision('😀')),
      ),
      /position is not valid/,
    );
});
await test('non-paged collections return whole items with an offset when the answer fills', async () => {
  const path = `${('f'.repeat(200) + '/').repeat(4)}${'n'.repeat(200)}.md`;
  const backlinks = Array.from({ length: 50 }, () => ({
    fileId: randomUUID(),
    path,
    revisionId: randomUUID(),
  }));
  let offset = 0;
  const found: string[] = [];
  while (offset < backlinks.length) {
    const body = await invoke(
      'list_backlinks',
      { workspaceId, fileId, offset, limit: 50 },
      () => accepted({ backlinks }),
    );
    const page = rows(body, 'backlinks');
    assert.ok(page.length > 0 && page.length < 50);
    found.push(...page.map((item) => text(item, 'fileId')));
    if (body.nextOffset === null) break;
    assert.ok(typeof body.nextOffset === 'number');
    offset = body.nextOffset;
  }
  assert.deepEqual(
    found,
    backlinks.map((item) => item.fileId),
  );
});
await test('a large cursor page halves its contract limit and keeps that answer cursor', async () => {
  const limits: number[] = [];
  const path = `${('f'.repeat(200) + '/').repeat(4)}${'n'.repeat(200)}.md`;
  const body = await invoke(
    'list_notes',
    { workspaceId, limit: 50, cursor: 'path.previous', sort: 'path' },
    (_id, input) => {
      const limit = input?.query?.limit;
      assert.ok(typeof limit === 'number');
      assert.equal(input?.query?.cursor, 'path.previous');
      assert.equal(input?.query?.sort, 'path');
      limits.push(limit);
      return accepted({
        files: Array.from({ length: limit }, () => ({
          fileId,
          path,
          kind: 'note',
          headRevisionId: version,
        })),
        nextCursor: `path.limit-${limit}`,
      });
    },
  );
  assert.deepEqual(limits, [50, 25, 12]);
  assert.equal(body.nextCursor, 'path.limit-12');
  assert.equal(rows(body, 'notes').length, 12);
  const empty = await invoke('list_notes', { workspaceId }, () =>
    accepted({ files: [{ kind: 'attachment' }], nextCursor: 'next' }),
  );
  assert.deepEqual(empty, { notes: [], nextCursor: 'next' });
});
await test('the tag lists pass their options on and refuse filters that the tag list cannot do', async () => {
  const queries: unknown[] = [];
  const call: ContractCall = (_id, input) => {
    queries.push(input?.query);
    return accepted({ tags: [], notes: [], nextCursor: null, notesToRead: 0 });
  };
  await invoke('list_tags', { workspaceId }, call);
  await invoke('list_tags', { workspaceId, limit: 900, cursor: 'next' }, call);
  const tagged = { workspaceId, tag: '#Area/Topic' };
  await invoke('list_notes', { ...tagged, sort: 'path', trash: false }, call);
  await invoke('list_notes', { ...tagged, limit: 90, cursor: 'next' }, call);
  assert.deepEqual(queries, [
    { limit: 200 },
    { limit: 500, cursor: 'next' },
    { tag: '#Area/Topic', limit: 20 },
    { tag: '#Area/Topic', limit: 50, cursor: 'next' },
  ]);
  for (const filter of [
    { folder: 'Work' },
    { trash: true },
    { sort: 'updated' },
    { mode: 'templates' },
  ])
    assert.match(
      await fails('list_notes', { ...tagged, ...filter }, call),
      /Leave out folder, mode, trash and sort/,
    );
  assert.equal(queries.length, 4);
});
await test('a page of long tags that is too large is read again with a smaller limit', async () => {
  const limits: number[] = [];
  const body = await invoke(
    'list_tags',
    { workspaceId, limit: 500 },
    (_id, input) => {
      const limit = Number(input?.query?.limit);
      limits.push(limit);
      return accepted({
        tags: Array.from({ length: limit }, () => ({
          name: 't'.repeat(200),
          notes: 1,
        })),
        nextCursor: `after-${String(limit)}`,
        notesToRead: 0,
      });
    },
  );
  assert.deepEqual(limits, [500, 250, 125]);
  assert.equal(body.nextCursor, 'after-125');
});
await test('search keeps only text and match marks from REST excerpts', async () => {
  const excerpt = [{ text: 'Here is a match.', marked: true }];
  const body = await invoke(
    'search_notes',
    { workspaceId, query: 'match' },
    () =>
      accepted({
        hits: [
          {
            fileId,
            path: identity.path,
            revisionId: version,
            excerpt: excerpt.map((part) => ({
              ...part,
              restOnly: 'Discard this field.',
            })),
          },
        ],
      }),
  );
  assert.deepEqual(body, {
    hits: [{ ...identity, version, excerpt }],
    nextOffset: null,
    nextCursor: null,
    moreMatches: false,
    searchKind: null,
  });
});

await test('search pages never go past the contract best-match bound', async () => {
  const hits = Array.from({ length: 100 }, () => ({
    fileId: randomUUID(),
    path: identity.path,
    revisionId: version,
    excerpt: [],
  }));
  const all: string[] = [];
  for (let offset = 0; offset < 100; offset += 20) {
    const body = await invoke(
      'search_notes',
      { workspaceId, query: 'find', offset },
      (id, input) => {
        assert.equal(id, 'searchFiles');
        assert.equal(input?.query?.limit, 100);
        return accepted({ hits });
      },
    );
    all.push(...rows(body, 'hits').map((hit) => text(hit, 'fileId')));
    assert.equal(body.nextOffset, offset < 80 ? offset + 20 : null);
    assert.equal(body.nextCursor, null);
  }
  assert.deepEqual(
    all,
    hits.map((hit) => hit.fileId),
  );
  const message = await fails(
    'search_notes',
    { workspaceId, query: 'find' },
    () =>
      accepted({
        hits: [
          {
            ...hits[0],
            excerpt: Array.from({ length: 128 }, () => ({
              text: 'x'.repeat(1024),
              marked: false,
            })),
          },
        ],
      }),
  );
  assert.match(message, /One item is too large/);
});
function workspaceFixturePage<
  T extends { workspaceId: string; personal: boolean; name: string },
>(workspaces: readonly T[], input?: ContractInput) {
  const cursor = input?.query?.cursor;
  let start = 0;
  if (typeof cursor === 'string') {
    const after = decodeWorkspaceCursor(cursor);
    assert.ok(after);
    start =
      workspaces.findIndex(
        (workspace) => workspace.workspaceId === after.workspaceId,
      ) + 1;
    assert.ok(start > 0);
  }
  const limit = input?.query?.limit;
  assert.ok(typeof limit === 'number');
  const page = workspaces.slice(start, start + limit);
  const last = page.at(-1);
  return {
    workspaces: page,
    nextCursor:
      last !== undefined && start + page.length < workspaces.length
        ? encodeWorkspaceCursor(last)
        : null,
  };
}

await test('account search stops after ten workspace visits and continues with no missed match', async () => {
  const workspaces = Array.from({ length: 23 }, (_, index) => ({
    workspaceId: randomUUID(),
    name: String(index),
    personal: false,
  }));
  const all: string[] = [];
  let cursor: string | undefined;
  let round = 0;
  do {
    const visits: string[] = [];
    const body = await invoke(
      'search_notes',
      { query: 'find', ...(cursor === undefined ? {} : { cursor }) },
      (id, input) => {
        if (id === 'listWorkspaces')
          return accepted(workspaceFixturePage(workspaces, input));
        assert.equal(id, 'searchFiles');
        const current = input?.params?.workspaceId;
        assert.ok(current);
        visits.push(current);
        return accepted({
          hits: [
            { fileId, path: identity.path, revisionId: version, excerpt: [] },
          ],
        });
      },
    );
    assert.deepEqual(
      visits,
      workspaces
        .slice(round * 10, round * 10 + 10)
        .map((item) => item.workspaceId),
    );
    all.push(...rows(body, 'hits').map((hit) => text(hit, 'workspaceId')));
    cursor = typeof body.nextCursor === 'string' ? body.nextCursor : undefined;
    round += 1;
  } while (cursor !== undefined);
  assert.equal(round, 3);
  assert.deepEqual(
    all,
    workspaces.map((item) => item.workspaceId),
  );
});
await test('account search continues within a workspace when its page fills', async () => {
  const ids = Array.from({ length: 32 }, () => randomUUID());
  const seen: string[] = [];
  let cursor: string | undefined;
  do {
    const body = await invoke(
      'search_notes',
      { query: 'find', limit: 7, ...(cursor === undefined ? {} : { cursor }) },
      (id, input) =>
        id === 'listWorkspaces'
          ? accepted(
              workspaceFixturePage(
                [{ workspaceId, name: 'Shared', personal: false }],
                input,
              ),
            )
          : accepted({
              hits: ids.map((id) => ({
                fileId: id,
                path: identity.path,
                revisionId: version,
                excerpt: [],
              })),
            }),
    );
    seen.push(...rows(body, 'hits').map((hit) => text(hit, 'fileId')));
    cursor = typeof body.nextCursor === 'string' ? body.nextCursor : undefined;
  } while (cursor !== undefined);
  assert.deepEqual(seen, ids);
});
await test('account search accepts its largest cursor on the next call', async () => {
  const workspaces = [{ workspaceId, name: '😀'.repeat(200), personal: false }];
  const query = 'x' + '\u0001'.repeat(255);
  const matches = Array.from({ length: 100 }, () => ({
    fileId: randomUUID(),
    path: identity.path,
    revisionId: version,
    excerpt: [],
  }));
  const call: ContractCall = (id, input) => {
    if (id === 'listWorkspaces')
      return accepted(workspaceFixturePage(workspaces, input));
    assert.equal(input?.query?.query, query);
    return accepted({ hits: matches });
  };
  const first = await invoke('search_notes', { query, limit: 50 }, call);
  assert.equal(typeof first.nextCursor, 'string');
  const second = await invoke(
    'search_notes',
    { query, limit: 49, cursor: first.nextCursor },
    call,
  );
  assert.ok(typeof second.nextCursor === 'string');
  assert.ok(second.nextCursor.length <= 4096, String(second.nextCursor.length));
  const last = await invoke(
    'search_notes',
    { query, cursor: second.nextCursor },
    call,
  );
  assert.deepEqual(
    rows(last, 'hits').map((hit) => hit.fileId),
    [matches.at(-1)?.fileId],
  );
  assert.equal(last.nextCursor, null);
});
await test('account search keeps its result within the byte limit when the cursor grows', async () => {
  const workspaces = Array.from({ length: 11 }, (_, index) => ({
    workspaceId: randomUUID(),
    name: index === 9 ? '😀'.repeat(200) : String(index),
    personal: false,
  }));
  const first = workspaces[0];
  const last = workspaces.at(-1);
  assert.ok(first && last);
  const match = { fileId, path: identity.path, revisionId: version };
  const call: ContractCall = (id, input) => {
    if (id === 'listWorkspaces')
      return accepted(workspaceFixturePage(workspaces, input));
    const current = input?.params?.workspaceId;
    if (current === first.workspaceId)
      return accepted({
        hits: [
          {
            ...match,
            excerpt: Array.from({ length: 30 }, () => ({
              text: 'x'.repeat(1024),
              marked: true,
            })),
          },
        ],
      });
    return accepted({
      hits: current === last.workspaceId ? [{ ...match, excerpt: [] }] : [],
    });
  };
  const page = await invoke('search_notes', { query: 'find' }, call);
  assert.deepEqual(
    rows(page, 'hits').map((hit) => hit.workspaceId),
    [first.workspaceId],
  );
  assert.equal(typeof page.nextCursor, 'string');
  const next = await invoke(
    'search_notes',
    { query: 'find', cursor: page.nextCursor },
    call,
  );
  assert.deepEqual(
    rows(next, 'hits').map((hit) => hit.workspaceId),
    [last.workspaceId],
  );
  assert.equal(next.nextCursor, null);
});
await test('account search continues after a workspace loses access', async () => {
  const workspaces = [
    { workspaceId, name: 'A', personal: false },
    { workspaceId: randomUUID(), name: 'B', personal: false },
  ];
  const match = {
    fileId,
    path: identity.path,
    revisionId: version,
    excerpt: [],
  };
  let removed = false;
  const call: ContractCall = (id, input) => {
    if (id === 'listWorkspaces')
      return accepted(workspaceFixturePage(workspaces, input));
    if (input?.params?.workspaceId !== workspaceId)
      return accepted({ hits: [match] });
    return removed
      ? Promise.resolve({ status: 404, body: null })
      : accepted({ hits: [match, match] });
  };
  const first = await invoke('search_notes', { query: 'find', limit: 1 }, call);
  assert.equal(typeof first.nextCursor, 'string');
  removed = true;
  const second = await invoke(
    'search_notes',
    { query: 'find', cursor: first.nextCursor },
    call,
  );
  assert.deepEqual(
    rows(second, 'hits').map((hit) => hit.workspaceId),
    [workspaces[1]?.workspaceId],
  );
  assert.equal(second.nextCursor, null);
  const oldCursor = Buffer.from(
    JSON.stringify({ query: 'find', workspace: 0, offset: 1 }),
  ).toString('base64url');
  assert.deepEqual(
    await invoke('search_notes', { query: 'find', cursor: oldCursor }, call),
    second,
  );
});

/** An account with one workspace, whose search has another kind each time. */
function changingSearch(kinds: readonly ('words' | 'index')[]) {
  const ids = Array.from({ length: 5 }, () => randomUUID());
  let asked = 0;
  const call: ContractCall = (id, input) => {
    if (id === 'listWorkspaces')
      return accepted(
        workspaceFixturePage(
          [{ workspaceId, name: 'Shared', personal: false }],
          input,
        ),
      );
    const searchKind = kinds[Math.min(asked, kinds.length - 1)];
    asked += 1;
    const order = searchKind === 'words' ? ids : ids.toReversed();
    return accepted({
      hits: order.map((note) => ({
        fileId: note,
        path: identity.path,
        revisionId: version,
        excerpt: [],
      })),
      moreMatches: searchKind === 'index',
      searchKind,
    });
  };
  return { ids, call };
}

await test('search tells its kind and that more notes can match', async () => {
  const { call } = changingSearch(['words', 'index']);
  const input = { workspaceId, query: 'find', limit: 2 };
  const first = await invoke('search_notes', input, call);
  assert.equal(first.searchKind, 'words');
  assert.equal(first.moreMatches, false);
  const second = await invoke('search_notes', { ...input, offset: 2 }, call);
  assert.equal(second.searchKind, 'index');
  assert.equal(second.moreMatches, true);
});

await test('account search gives each match when the kind of search changes', async () => {
  for (const kinds of [
    ['words'],
    ['words', 'index'],
    ['index', 'words'],
  ] as const) {
    const { ids, call } = changingSearch(kinds);
    const seen = new Set<string>();
    let cursor: string | undefined;
    let pages = 0;
    do {
      const body = await invoke(
        'search_notes',
        {
          query: 'find',
          limit: 2,
          ...(cursor === undefined ? {} : { cursor }),
        },
        call,
      );
      for (const hit of rows(body, 'hits')) seen.add(text(hit, 'fileId'));
      cursor =
        typeof body.nextCursor === 'string' ? body.nextCursor : undefined;
      pages += 1;
    } while (cursor !== undefined);
    assert.equal(seen.size, ids.length);
    assert.equal(pages, kinds.length === 1 ? 3 : 4);
  }
});

await test('account search ends when the kind of search changes on each page', async () => {
  const { call } = changingSearch([
    'words',
    'index',
    'words',
    'index',
    'words',
  ]);
  const pages: unknown[] = [];
  let cursor: string | undefined;
  do {
    const body = await invoke(
      'search_notes',
      { query: 'find', limit: 2, ...(cursor === undefined ? {} : { cursor }) },
      call,
    );
    pages.push([body.searchKind, body.moreMatches]);
    cursor = typeof body.nextCursor === 'string' ? body.nextCursor : undefined;
  } while (cursor !== undefined);
  assert.deepEqual(pages, [
    ['words', false],
    ['mixed', true],
    ['mixed', true],
    ['mixed', true],
  ]);
});

await test('contract errors use safe messages with no source detail', async () => {
  for (const status of [400, 401, 403, 404, 410, 423, 429, 500]) {
    const message = await fails('list_workspaces', {}, () =>
      Promise.resolve({ status, body: { detail: 'secret-engine-detail' } }),
    );
    assert.doesNotMatch(message, /secret-engine-detail/);
    assert.match(message, /\./);
  }
});

await test('the list of published links says who can read it', async () => {
  assert.match(
    await fails('list_published_links', { workspaceId: randomUUID() }, () =>
      Promise.resolve({ status: 403, body: { code: 'forbidden' } }),
    ),
    /^Only an owner or an admin of the workspace/,
  );
});

await test('an empty account-search page still continues past the first ten workspaces', async () => {
  const workspaces = Array.from({ length: 11 }, (_, index) => ({
    workspaceId: randomUUID(),
    name: String(index),
    personal: false,
  }));
  const call: ContractCall = (id, input) =>
    id === 'listWorkspaces'
      ? accepted(workspaceFixturePage(workspaces, input))
      : accepted({
          hits:
            input?.params?.workspaceId === workspaces[10]?.workspaceId
              ? [
                  {
                    fileId,
                    path: identity.path,
                    revisionId: version,
                    excerpt: [],
                  },
                ]
              : [],
        });
  const first = await invoke('search_notes', { query: 'find' }, call);
  assert.deepEqual(first.hits, []);
  assert.equal(typeof first.nextCursor, 'string');
  const next = await invoke(
    'search_notes',
    { query: 'find', cursor: first.nextCursor },
    call,
  );
  assert.equal(rows(next, 'hits')[0]?.workspaceId, workspaces[10]?.workspaceId);
  assert.equal(next.nextCursor, null);
});
