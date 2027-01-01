import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import {
  acceptDocumentWork,
  fail,
  type RevisionInput,
  type StoredDocument,
  type StoredRevisionInput,
} from '@tidynotebook/core';
import { createDocumentService } from '../document-service.ts';
import { portableLinkSources } from '../key-lookup-queries.ts';
import {
  expandMovedReferences,
  updateAcceptedIndexes,
  type LinkWork,
} from './portable-links.ts';

const workspaceId = '5d2f7a34-8f0e-4a52-8c39-6f3d1a1f9e02';

const revisions = Array.from(
  { length: 300 },
  (_, index): StoredRevisionInput => {
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    return {
      id,
      fileId: id,
      parents: [],
      path: `new/Note ${String(index)}.md`,
      deleted: false,
      content: {
        kind: 'markdown',
        digest: '',
        text: '- Read **the** [plan](https://example.com) and `code`\n'.repeat(
          20,
        ),
      },
      clientTime: '2026-12-23T00:00:00.000Z',
      message: null,
      restoredFrom: null,
    };
  },
);

/** A connection that answers at once, so only the code gives a turn away. */
function connection(): pg.PoolClient {
  const query = (input: string | { readonly text: string }) =>
    Promise.resolve({
      rows: textOf(input).includes('from "files"')
        ? revisions.map(({ id, path }) => [
            id,
            path.replace('new/', 'old/'),
            id,
            'markdown',
            false,
          ])
        : [],
    });
  return Object.assign(new pg.Client(), { query, release: () => {} });
}

async function turnsDuring(work: () => Promise<unknown>): Promise<number> {
  let turns = 0;
  const timer = setInterval(() => (turns += 1), 1);
  try {
    await work();
  } finally {
    clearInterval(timer);
  }
  return turns;
}

/** The text of a statement in both forms that the driver takes. */
function textOf(input: string | { readonly text: string }): string {
  return typeof input === 'string' ? input : input.text;
}

const terms = { length: 0, holds: [], terms: '' };

await test('the links after a move of many small notes let other work run', async () => {
  const client = connection();
  const turns = await turnsDuring(async () => {
    const moved = await expandMovedReferences(
      {
        db: drizzle({ client }),
        client,
        workspaceId,
        documents: createDocumentService(),
      },
      {
        workspaceId,
        mutationId: 'move',
        deviceId: 'test',
        revisions,
        documents: [],
        expectedHeads: {},
      },
    );
    assert.ok(moved.ok);
  });
  assert.ok(turns > 1);
});

await test('the index of many small notes lets other work run', async () => {
  const client = connection();
  const turns = await turnsDuring(() =>
    updateAcceptedIndexes(
      drizzle({ client }),
      client,
      workspaceId,
      new Map(revisions.map((revision) => [revision.fileId, revision])),
    ),
  );
  assert.ok(turns > 1);
});

await test('the search rows of long notes go in several inserts', async () => {
  const client = connection();
  const inserts: string[][] = [];
  Object.assign(client, {
    query: (
      input: string | { readonly text: string },
      values: unknown[] = [],
    ) => {
      if (textOf(input).startsWith('insert into "search_index"'))
        inserts.push(
          values.flatMap((value) =>
            typeof value === 'string' && /^\d+ long/.test(value) ? [value] : [],
          ),
        );
      return Promise.resolve({ rows: [] });
    },
  });
  const lengths = [1, 2, 1, 5, 1, 1].map((size) => size * 128 * 1024);
  const bodies = lengths.map((length, index) =>
    `${String(index)} long `.padEnd(length, 'x'),
  );
  const notes = revisions.slice(0, bodies.length);
  await updateAcceptedIndexes(
    drizzle({ client }),
    client,
    workspaceId,
    new Map(notes.map((revision) => [revision.fileId, revision])),
    {
      rewrite: () => null,
      indexed: (_digest, path) => ({
        body: bodies[notes.findIndex((note) => note.path === path)] ?? '',
        targets: new Set(),
        tags: [],
        terms,
      }),
    },
  );
  assert.deepEqual(
    inserts.map((part) => part.map((body) => body.length)),
    [lengths.slice(0, 3), [lengths[3]], lengths.slice(4)],
  );
  assert.ok(inserts.flat().every((body, index) => body === bodies[index]));
});

await test('a move writes one row of tags for each note, in bounded parts', async () => {
  const client = connection();
  const writes: { file_id: string; keys: string[] }[][] = [];
  const deletes: string[] = [];
  Object.assign(client, {
    query: (
      input: string | { readonly text: string },
      values: unknown[] = [],
    ) => {
      const text = textOf(input);
      if (text.startsWith('insert into note_tags'))
        writes.push(JSON.parse(String(values[1])));
      if (text.startsWith('delete from "note_tags"')) deletes.push(text);
      return Promise.resolve({ rows: [] });
    },
  });
  const tags = Array.from({ length: 200 }, (_, index) => {
    const name = `tag${String(index)}`;
    return { name, key: name };
  });
  await updateAcceptedIndexes(
    drizzle({ client }),
    client,
    workspaceId,
    new Map(revisions.map((revision) => [revision.fileId, revision])),
    {
      rewrite: () => null,
      indexed: () => ({ body: '', targets: new Set(), tags, terms }),
    },
  );
  const rows = writes.flat();
  assert.deepEqual(
    rows.map((row) => [row.file_id, row.keys.length]),
    revisions.map(({ fileId }) => [fileId, 200]),
  );
  assert.ok(writes.length > 1);
  assert.deepEqual(deletes, []);
});

const service = createDocumentService();
const plan = '00000000-0000-4000-8000-00000000000a';
const other = '00000000-0000-4000-8000-00000000000b';

type StoredNote = {
  readonly id: string;
  readonly path: string;
  readonly text: string;
};

/** One save of a device that holds `document`. Without a text it only moves. */
function save(
  fileId: string,
  path: string,
  document: Uint8Array,
  text?: string,
): { readonly revision: RevisionInput; readonly document: Uint8Array } {
  let after = document;
  if (text !== undefined) {
    const written = service.replaceText(document, text);
    assert.ok(written.ok);
    after = written.value.bytes;
  }
  return {
    document: after,
    revision: {
      id: randomUUID(),
      fileId,
      parents: [],
      path,
      deleted: false,
      content: {
        kind: 'markdown',
        document: {
          work:
            text === undefined
              ? { kind: 'none' }
              : {
                  kind: 'update',
                  update: service.delta(after, service.stateVector(document)),
                },
          epoch: 1,
          observed: service.observe(after),
        },
      },
      clientTime: '2026-12-24T00:00:00.000Z',
      message: null,
      restoredFrom: null,
    },
  };
}

/** A connection to a workspace that holds `notes`, all linked to each other. */
function workspaceOf(
  notes: readonly StoredNote[],
  stored: ReadonlyMap<string, StoredDocument>,
): pg.PoolClient {
  const query = (
    input: string | { readonly text: string },
    given?: readonly unknown[],
  ) => {
    const text = textOf(input);
    if (text === portableLinkSources)
      return Promise.resolve({
        rows: notes.map(({ id, path, text: body }) => ({
          fileId: id,
          path,
          headRevisionId: id,
          text: body,
        })),
      });
    if (text.includes('from "note_documents"'))
      return Promise.resolve({
        rows: [...stored]
          .filter(([id]) => given?.includes(id))
          .map(([, { bytes, epoch }]) => [bytes, epoch]),
      });
    if (text.includes('from "note_links"'))
      return Promise.resolve({ rows: notes.map(({ id }) => [id]) });
    return Promise.resolve({
      rows: notes.map(({ id, path }) => [id, path, id, 'markdown', false]),
    });
  };
  return Object.assign(new pg.Client(), { query, release: () => {} });
}

/** The work of a request that takes no more saves. */
const noWorkLeft: LinkWork = {
  spent: 0,
  fileId: '',
  start: () => Promise.resolve(),
  open: (fileId) => Promise.resolve(fail('document_too_complex', [fileId])),
};

/**
 * The text of each note after `saves`, on the server and on a device that held
 * the stored notes and applies only what the feed sends.
 */
async function textsAfter(
  notes: readonly StoredNote[],
  savesOf: (
    documentOf: (fileId: string) => Uint8Array,
  ) => readonly RevisionInput[],
  documents = service,
): Promise<Record<'server' | 'device', Record<string, string>>> {
  const stored = new Map(
    notes.map(({ id, text }) => [id, { bytes: service.start(text), epoch: 1 }]),
  );
  const heldBytes = (fileId: string): Uint8Array => {
    const held = stored.get(fileId);
    assert.ok(held);
    return held.bytes;
  };
  const accepted = await acceptDocumentWork(
    service,
    stored,
    new Map(),
    savesOf(heldBytes),
  );
  assert.ok(accepted.ok);
  const client = workspaceOf(notes, stored);
  const moved = await expandMovedReferences(
    { db: drizzle({ client }), client, workspaceId, documents },
    {
      workspaceId,
      mutationId: 'move',
      deviceId: 'test',
      expectedHeads: {},
      ...accepted.value,
    },
    noWorkLeft,
  );
  assert.ok(moved.ok);
  const server: Record<string, string> = {};
  const device: Record<string, string> = {};
  for (const { fileId, bytes, update, state } of moved.value.documents) {
    const applied = service.apply(heldBytes(fileId), update);
    assert.ok(applied.ok);
    assert.deepEqual(applied.value.state, state);
    const read = service.readText(bytes);
    assert.ok(read.ok);
    server[fileId] = read.value;
    device[fileId] = applied.value.text;
  }
  return { server, device };
}

await test('a device gets the new words of a note that also moves', async () => {
  const texts = await textsAfter(
    [{ id: plan, path: 'Plan.md', text: 'Start. [x](Stay.md)' }],
    (documentOf) => [
      save(plan, 'Deep/Plan.md', documentOf(plan), 'Start. NEW [x](Stay.md)')
        .revision,
    ],
  );
  assert.deepEqual(texts.server, { [plan]: 'Start. NEW [x](../Stay.md)' });
  assert.deepEqual(texts.device, texts.server);
});

await test('a device gets the words of the save before the move', async () => {
  const texts = await textsAfter(
    [{ id: plan, path: 'Plan.md', text: 'Start. [x](Stay.md)' }],
    (documentOf) => {
      const words = save(
        plan,
        'Plan.md',
        documentOf(plan),
        'Start. NEW [x](Stay.md)',
      );
      return [
        words.revision,
        save(plan, 'Deep/Plan.md', words.document).revision,
      ];
    },
  );
  assert.deepEqual(texts.server, { [plan]: 'Start. NEW [x](../Stay.md)' });
  assert.deepEqual(texts.device, texts.server);
});

await test('a device gets the new words of two moved notes that link to each other', async () => {
  const texts = await textsAfter(
    [
      { id: plan, path: 'Plan.md', text: 'Plan. [x](Other.md)' },
      { id: other, path: 'Other.md', text: 'Other. [x](Plan.md)' },
    ],
    (documentOf) => [
      save(plan, 'Deep/Plan.md', documentOf(plan), 'Plan. NEW [x](Other.md)')
        .revision,
      save(other, 'Far/Other.md', documentOf(other), 'Other. OWN [x](Plan.md)')
        .revision,
    ],
  );
  assert.deepEqual(texts.server, {
    [plan]: 'Plan. NEW [x](../Far/Other.md)',
    [other]: 'Other. OWN [x](../Deep/Plan.md)',
  });
  assert.deepEqual(texts.device, texts.server);
});

await test('a note that takes no more work keeps its text and never stops a move', async () => {
  const texts = await textsAfter(
    [
      { id: plan, path: 'Plan.md', text: 'Plan. [x](Other.md)' },
      { id: other, path: 'Other.md', text: 'Other. [x](Plan.md)' },
    ],
    (documentOf) => [save(plan, 'Deep/Plan.md', documentOf(plan)).revision],
    {
      ...service,
      replaceText: (document, text) =>
        text.startsWith('Other')
          ? fail('document_too_complex')
          : service.replaceText(document, text),
    },
  );
  assert.deepEqual(texts.server, { [plan]: 'Plan. [x](../Other.md)' });
});

await test('a device gets the new link of a note that links to a moved note', async () => {
  const texts = await textsAfter(
    [
      { id: plan, path: 'Plan.md', text: 'Plan.' },
      { id: other, path: 'Other.md', text: 'Other. [x](Plan.md)' },
    ],
    (documentOf) => [
      save(plan, 'Deep/Plan.md', documentOf(plan), 'Plan. NEW').revision,
    ],
  );
  assert.deepEqual(texts.server, {
    [plan]: 'Plan. NEW',
    [other]: 'Other. [x](Deep/Plan.md)',
  });
  assert.deepEqual(texts.device, texts.server);
});
