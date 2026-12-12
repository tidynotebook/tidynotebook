/**
 * The plans of the statements that read many rows of one workspace and look
 * up a revision, content, file, or note document for each row, when the
 * statistics do not know the workspace (task T-143).
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import { commitChangeset, maxFilesPerChangeset } from '@tidynotebook/core';
import {
  createDocumentService,
  openWorkspaceStore,
} from '@tidynotebook/storage-server';
import {
  changeset,
  createDisposableDatabase,
  memberActor,
  revision,
  seedWorkspace,
} from './support/database.ts';
import {
  assertKeyLookups,
  skewStatistics,
  type KeyLookup,
} from './support/query-plans.ts';
import {
  changeSummaries,
  historyVersions,
  portableLinkSources,
  snapshotRevisionBatch,
  syncFeed,
} from '../../packages/storage-server/dist/key-lookup-queries.js';
import {
  publicationAttachmentHeads,
  publicationNotes,
} from '../../packages/storage-server/dist/workspace-store/publications-repository.js';

const database = await createDisposableDatabase();
const content = openWorkspaceStore(
  database.runtimeUrl,
  createDocumentService(),
  { poolSize: 1 },
);
const owner = new pg.Pool({ connectionString: database.migrationUrl, max: 1 });
const runtime = new pg.Pool({ connectionString: database.runtimeUrl, max: 1 });

const accountId = randomUUID();
const known = randomUUID();
await seedWorkspace(database, known, [{ accountId, role: 'owner' }]);
const accepted = await commitChangeset(
  content,
  memberActor(accountId, known),
  changeset(
    known,
    Array.from({ length: maxFilesPerChangeset }, (_, index) =>
      revision({ fileId: randomUUID(), path: `plan-${String(index)}.md` }),
    ),
  ),
  'key-lookup-plan-seed',
);
assert.equal(accepted.ok, true, JSON.stringify(accepted));
const restore = await skewStatistics(
  owner,
  ['files', 'revisions', 'contents', 'sync_changes', 'note_documents'],
  known,
);
const unknown = randomUUID();
const client = await runtime.connect();

const revisionKey: KeyLookup = ['revisions', /\bid = /];
const contentKey: KeyLookup = ['contents', /\bdigest = /];
const fileKey: KeyLookup = ['files', /\bid = /];
const documentKey: KeyLookup = ['note_documents', /\bfile_id = /];
const manyIds = (count: number) =>
  Array.from({ length: count }, () => randomUUID());

await test('the note list of a folder link looks up each head and its text by key', async () => {
  await assertKeyLookups(
    client,
    'publication notes',
    publicationNotes,
    [unknown, null, 'plan-%', null, 1000],
    [revisionKey, contentKey],
  );
});

await test('the attachments of a published note look up each head by key', async () => {
  await assertKeyLookups(
    client,
    'publication attachment heads',
    publicationAttachmentHeads,
    [
      unknown,
      Array.from({ length: 200 }, (_, index) => `a-${String(index)}.png`),
      1000,
    ],
    [revisionKey],
  );
});

await test('the source notes of moved links look up each head and its text by key', async () => {
  await assertKeyLookups(
    client,
    'portable link sources',
    portableLinkSources,
    [unknown, manyIds(200)],
    [revisionKey, contentKey],
  );
});

await test('the history of a file looks up the content of each version by key', async () => {
  await assertKeyLookups(
    client,
    'history versions',
    historyVersions,
    [unknown, randomUUID(), randomUUID(), 51],
    [contentKey, ['revisions', /\bid = /, 'parent']],
  );
});

await test('a snapshot batch looks up each revision, content, file, and document by key', async () => {
  await assertKeyLookups(
    client,
    'snapshot revision batch',
    snapshotRevisionBatch,
    [unknown, manyIds(500), 1_000_000],
    [revisionKey, contentKey, fileKey, documentKey],
  );
});

await test('the sync feed looks up the revision, file, and document of each change by key', async () => {
  await assertKeyLookups(
    client,
    'sync feed',
    syncFeed('true'),
    [unknown, 0, 100_000],
    [revisionKey, fileKey, documentKey],
  );
});

await test('the change summaries look up the revision and file of each change by key', async () => {
  await assertKeyLookups(
    client,
    'change summaries',
    changeSummaries,
    [unknown, null, null, null, null, true, true, 1000],
    [revisionKey, fileKey],
  );
});

// Teardown
client.release();
try {
  await restore();
} finally {
  await Promise.all([owner.end(), runtime.end()]);
  await content.close();
  await database.destroy();
}
