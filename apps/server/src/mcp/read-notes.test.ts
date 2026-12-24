import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createMcpTools, runTool, type ContractCall } from './registry.ts';
import { maxToolResultBytes, record, rows, text } from './read-support.ts';

const tool = createMcpTools().find(
  ({ definition }) => definition.name === 'read_notes',
);
assert.ok(tool);
const readNotes = tool;
const workspaceId = randomUUID();

/** A workspace with these notes, which counts the reads of each note. */
function workspace(notes: Readonly<Record<string, string>>) {
  const files = Object.entries(notes).map(([path, source]) => ({
    path,
    source,
    fileId: randomUUID(),
    version: randomUUID(),
  }));
  const reads: string[] = [];
  const call: ContractCall = (id, input) => {
    if (input?.params?.workspaceId !== workspaceId)
      return Promise.resolve({ status: 404, body: undefined });
    if (id === 'listFiles')
      return Promise.resolve({
        status: 200,
        body: {
          files: files
            .filter(({ path }) => path === input.query?.path)
            .map(({ path, fileId }) => ({ path, fileId, kind: 'note' })),
        },
      });
    const file = files.find(({ fileId }) => fileId === input.params?.fileId);
    if (file === undefined)
      return Promise.resolve({ status: 404, body: undefined });
    reads.push(file.path);
    const { fileId, path, source, version } = file;
    return Promise.resolve({
      status: 200,
      body: {
        fileId,
        path,
        head: {
          fileId,
          path,
          revisionId: version,
          kind: 'note',
          deleted: false,
          text: source,
        },
      },
    });
  };
  const file = (path: string) => {
    const found = files.find((entry) => entry.path === path);
    assert.ok(found);
    return found;
  };
  return { call, file, reads };
}

async function read(input: unknown, call: ContractCall) {
  const answer = await runTool(readNotes, input, call);
  assert.equal(answer.isError, undefined, JSON.stringify(answer));
  assert.ok(Buffer.byteLength(JSON.stringify(answer)) <= maxToolResultBytes);
  return rows(record(answer.structuredContent), 'results');
}

const plan =
  '# Plan\n\nStart\n\n## Costs\n\nTen\n\n### Paint\n\nTwo\n\n## Notes\n\nA\n\n## Notes\n\nB\n';

await test('one call reads notes by ID, path and address, and one failure leaves the others', async () => {
  const { call, file, reads } = workspace({
    'A/One.md': 'One',
    'Two.md': plan,
  });
  const two = file('Two.md');
  const address = `https://notes.example/w/${workspaceId}/notes/${two.fileId}`;
  const results = await read(
    {
      workspaceId,
      items: [
        { fileId: file('A/One.md').fileId },
        { path: 'Two', heading: '## Costs' },
        { link: `${address}#costs` },
        { link: `${address}/history?x=1#gone` },
        { path: 'Missing.md' },
        { fileId: two.fileId, heading: 'Nothing' },
        { link: 'https://notes.example/tasks' },
        { fileId: two.fileId, path: 'Two.md' },
      ],
    },
    call,
  );
  assert.deepEqual(results[0], {
    index: 0,
    note: {
      workspaceId,
      fileId: file('A/One.md').fileId,
      path: 'A/One.md',
      version: file('A/One.md').version,
      text: 'One',
    },
  });
  const costs = '## Costs\n\nTen\n\n### Paint\n\nTwo\n\n';
  assert.equal(record(results[1]?.note).text, costs);
  assert.equal(record(results[2]?.note).text, costs);
  assert.equal(record(results[3]?.note).text, plan, 'An unknown fragment');
  assert.match(String(results[4]?.error), /No live note uses this path/);
  assert.match(String(results[5]?.error), /headings: "# Plan"/);
  assert.match(String(results[6]?.error), /not the address of a note/);
  assert.match(String(results[7]?.error), /one of fileId, path or link/);
  assert.equal(reads.filter((path) => path === 'A/One.md').length, 1);
});

await test('sections of one note come from one read', async () => {
  const { call, file, reads } = workspace({ 'Two.md': plan });
  const { fileId } = file('Two.md');
  const results = await read(
    {
      items: [
        { workspaceId, fileId, heading: '### Paint' },
        { workspaceId, fileId, heading: '## Notes', headingOccurrence: 2 },
        { fileId },
      ],
    },
    call,
  );
  assert.equal(record(results[0]?.note).text, '### Paint\n\nTwo\n\n');
  assert.equal(record(results[1]?.note).text, '## Notes\n\nB\n');
  assert.match(String(results[2]?.error), /Give workspaceId/);
  assert.deepEqual(reads, ['Two.md']);
});

await test('an outline has each heading and the length of its section, without the text', async () => {
  const { call } = workspace({ 'Two.md': plan, 'Flat.md': 'No heading' });
  const results = await read(
    {
      workspaceId,
      items: [
        { path: 'Two.md', outline: true },
        { path: 'Two.md', outline: true, heading: '## Costs' },
        { path: 'Flat.md', outline: true },
      ],
    },
    call,
  );
  const whole = record(results[0]?.note);
  assert.equal(whole.text, undefined);
  assert.equal(whole.characters, plan.length);
  assert.deepEqual(whole.headings, [
    { heading: '# Plan', characters: plan.length },
    { heading: '## Costs', characters: 31 },
    { heading: '### Paint', characters: 16 },
    { heading: '## Notes', headingOccurrence: 1, characters: 13 },
    { heading: '## Notes', headingOccurrence: 2, characters: 12 },
  ]);
  for (const { heading, headingOccurrence, characters } of rows(
    whole,
    'headings',
  )) {
    const [section] = await read(
      {
        workspaceId,
        items: [
          {
            path: 'Two.md',
            heading,
            ...(headingOccurrence === undefined ? {} : { headingOccurrence }),
          },
        ],
      },
      call,
    );
    assert.equal(text(record(section?.note), 'text').length, characters);
  }
  assert.deepEqual(
    rows(record(results[1]?.note), 'headings').map(({ heading }) => heading),
    ['## Costs', '### Paint'],
  );
  assert.deepEqual(record(results[2]?.note).headings, []);
});

await test('many long notes share the answer, and each one can be continued', async () => {
  const names = Array.from(
    { length: 20 },
    (_, index) => `N${String(index)}.md`,
  );
  const long = '\u0001😀"'.repeat(20_000);
  const { call } = workspace(
    Object.fromEntries(names.map((name) => [name, long])),
  );
  const results = await read(
    { workspaceId, items: names.map((path) => ({ path })) },
    call,
  );
  assert.equal(results.length, 20);
  for (const { note, error } of results) {
    assert.equal(error, undefined);
    const page = record(note);
    const start = text(page, 'text');
    assert.ok(
      start.length > 0 && long.startsWith(start) && start.isWellFormed(),
    );
    assert.equal(typeof page.nextCursor, 'string');
  }
});

await test('an outline that does not fit says how many headings it leaves out', async () => {
  const source = Array.from(
    { length: 3000 },
    (_, index) => `## Heading ${String(index)}`,
  ).join('\n\n');
  const { call } = workspace({ 'Many.md': source });
  const [first] = await read(
    { workspaceId, items: [{ path: 'Many.md', outline: true }] },
    call,
  );
  const note = record(first?.note);
  const shown = rows(note, 'headings').length;
  assert.ok(shown > 100);
  assert.equal(note.headingsOmitted, 3000 - shown);
});
