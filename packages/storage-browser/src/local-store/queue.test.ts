import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import type { AcceptedChangeset } from '@tidynotebook/core';
import type { Draft, QueueEntry } from '@tidynotebook/sync';
import { openLocalStore } from './index.ts';

const accountId = 'account-1';
const workspaceId = 'workspace-1';
const fileId = 'note-1';

/** The part of one accepted batch that belongs to one save of it. */
function resultOf(entry: QueueEntry): AcceptedChangeset {
  return {
    mutationId: entry.input.mutationId,
    revisionIds: entry.input.revisions.map((revision) => revision.id),
    cursor: '7',
    superseded: [],
    revisions: entry.input.revisions.map((revision) => ({
      revisionId: revision.id,
      fileId: revision.fileId,
      parents: revision.parents,
      path: revision.path,
      deleted: revision.deleted,
      digest: 'digest',
      size: 1,
      actorAccountId: accountId,
      serverTime: revision.clientTime,
      message: revision.message,
      epoch: 1,
      acceptedState: null,
      merged: true,
    })),
  };
}

await test('the answer to a batch applies to every save or to none', async (t) => {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  for (const [index, text] of ['one', 'one two'].entries()) {
    const draft: Draft = {
      accountId,
      workspaceId,
      workingCopyId: 'copy-1',
      fileId,
      baseRevisionId: null,
      text,
      path: 'note.md',
      deleted: false,
      sequence: index + 1,
    };
    await store.saveDraft(draft);
    await store.checkpoint(draft, null, 'text');
  }
  const pending = () => store.pending(accountId, workspaceId);
  const waiting = await pending();
  const [first, second] = waiting.map(resultOf);
  assert.ok(first && second);

  await assert.rejects(
    store.acknowledge(accountId, [
      first,
      {
        ...second,
        get revisionIds(): readonly string[] {
          throw new Error('The write stopped.');
        },
      },
    ]),
  );
  assert.deepEqual(await pending(), waiting);

  await store.acknowledge(accountId, [first, second]);
  assert.deepEqual(await pending(), []);
  const saved = await store.readFileSaveSnapshot(
    accountId,
    workspaceId,
    fileId,
  );
  assert.equal(saved.acceptedHeadRevisionId, second.revisionIds[0]);
  const reviews = await store.listReviews(accountId, workspaceId, fileId);
  assert.deepEqual(
    reviews.map((review) => review.cause),
    [{ kind: 'merge', revisionId: second.revisionIds[0] }],
  );
});
