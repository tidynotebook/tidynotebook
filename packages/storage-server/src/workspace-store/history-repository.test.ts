import assert from 'node:assert/strict';
import test from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { verifyActor } from '@tidynotebook/core';
import { createDocumentService } from '../document-service.ts';
import { historyRepository } from './history-repository.ts';

const workspaceId = '5d2f7a34-8f0e-4a52-8c39-6f3d1a1f9e02';
const revisionId = '00000000-0000-4000-8000-000000000001';
const parentId = '00000000-0000-4000-8000-000000000002';

const built = verifyActor('00000000-0000-4000-8000-000000000004', []);
const actor = built.ok ? built.value : assert.fail('The actor is invalid.');

const stored = {
  id: revisionId,
  fileId: '00000000-0000-4000-8000-000000000003',
  path: 'Plan.md',
  deleted: false,
  digest: 'digest',
  message: null,
  restoredFrom: null,
  clientTime: '2026-12-22 03:04:05.678+00',
  serverTime: '2026-12-23 00:00:00+00',
  epoch: 1,
  merged: false,
  kind: 'markdown',
  size: '5',
  markdown: 'Text.',
  objectId: null,
  document: Buffer.from([1, 2, 3]),
};

/** The repository over a connection that holds these rows of the revision. */
function repositoryWith(rows: readonly (typeof stored)[]) {
  const asked: string[] = [];
  const query = (input: { readonly text: string }) => {
    asked.push(input.text);
    return Promise.resolve({
      rows: input.text.includes('"revision_parents"') ? [[parentId]] : rows,
    });
  };
  const client = Object.assign(new pg.Client(), { query, release: () => {} });
  return {
    asked,
    repository: historyRepository({
      client,
      db: drizzle({ client }),
      actor,
      workspaceId,
      documents: createDocumentService(),
    }),
  };
}

await test('a revision has its content, its parents and its document', async () => {
  const revision = await repositoryWith([stored]).repository.revision(
    revisionId,
  );
  assert.deepEqual(revision, {
    epoch: 1,
    merged: false,
    document: new Uint8Array([1, 2, 3]),
    revisionId,
    fileId: stored.fileId,
    path: 'Plan.md',
    kind: 'note',
    deleted: false,
    parents: [parentId],
    digest: 'digest',
    size: 5,
    text: 'Text.',
    objectId: null,
    message: null,
    restoredFrom: null,
    clientTime: '2026-12-22T03:04:05.678Z',
    serverTime: '2026-12-23T00:00:00.000Z',
  });
});

await test('a revision that does not exist is null, with no second read', async () => {
  const { asked, repository } = repositoryWith([]);
  assert.equal(await repository.revision(revisionId), null);
  assert.equal(asked.length, 1);
});
