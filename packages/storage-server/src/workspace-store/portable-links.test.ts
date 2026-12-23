import assert from 'node:assert/strict';
import test from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { StoredRevisionInput } from '@tidynotebook/core';
import { createDocumentService } from '../document-service.ts';
import {
  expandMovedReferences,
  updateAcceptedIndexes,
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
  const query = (input: { readonly text: string }) =>
    Promise.resolve({
      rows: input.text.includes('from "files"')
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

await test('the links after a move of many small notes let other work run', async () => {
  const client = connection();
  const turns = await turnsDuring(async () => {
    const moved = await expandMovedReferences(
      drizzle({ client }),
      client,
      workspaceId,
      {
        workspaceId,
        mutationId: 'move',
        deviceId: 'test',
        revisions,
        documents: [],
        expectedHeads: {},
      },
      createDocumentService(),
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
