import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyActor, type Role } from '../identity/actor.ts';
import {
  listTaggedNotes,
  listTags,
  maxTagPageSize,
  type TagReads,
  type TagStore,
} from './tags.ts';

const workspaceId = 'w0000000-0000-4000-8000-000000000001';
const accountId = 'a0000000-0000-4000-8000-000000000001';

const verified = verifyActor(accountId, [{ workspaceId, actions: ['read'] }]);
if (!verified.ok) throw new Error('The test actor was rejected.');
const actor = verified.value;

const rows = ['a', 'b', 'c'].map((key) => ({ key, name: key, notes: 1 }));
const notes = ['a.md', 'b.md', 'c.md'].map((path) => ({
  fileId: path,
  path,
  revisionId: path,
}));

/** A store with three tags and three notes that records the asked limits. */
function open(role: Role | null, unread = 0) {
  const limits: number[] = [];
  const fills: string[] = [];
  const workloads: (string | undefined)[] = [];
  let left = unread;
  const reads: TagReads = {
    role: () => Promise.resolve(role),
    notesToRead: () => Promise.resolve(left),
    tags: (limit, after = '') => {
      limits.push(limit);
      return Promise.resolve(
        rows.filter(({ key }) => key > after).slice(0, limit),
      );
    },
    taggedNotes: (_key, limit, after) => {
      limits.push(limit);
      return Promise.resolve(
        notes.filter(({ path }) => path > (after?.path ?? '')).slice(0, limit),
      );
    },
  };
  const store: TagStore = {
    transact: (_actor, _workspaceId, run, options) => {
      workloads.push(options?.workload);
      return run(reads);
    },
    fillTags: (_actor, id) => {
      fills.push(id);
      left = Math.max(0, left - 10);
      return Promise.resolve();
    },
  };
  return { store, limits, fills, workloads };
}

await test('the pages of the tags and of the notes give each row one time', async () => {
  const { store } = open('viewer');
  const first = await listTags(store, actor, workspaceId, { limit: 2 });
  assert.deepEqual(first, {
    ok: true,
    value: { tags: rows.slice(0, 2), next: 'b', notesToRead: 0 },
  });
  assert.deepEqual(
    await listTags(store, actor, workspaceId, { limit: 2, after: 'b' }),
    { ok: true, value: { tags: rows.slice(2), next: null, notesToRead: 0 } },
  );
  const page = await listTaggedNotes(store, actor, workspaceId, 'a', {
    limit: 2,
  });
  assert.deepEqual(page, {
    ok: true,
    value: { notes: notes.slice(0, 2), next: notes[1], notesToRead: 0 },
  });
  assert.deepEqual(
    await listTaggedNotes(store, actor, workspaceId, 'a', {
      limit: 2,
      after: { path: 'b.md', fileId: 'b.md' },
    }),
    { ok: true, value: { notes: notes.slice(2), next: null, notesToRead: 0 } },
  );
});

await test('a page never holds more than its largest size', async () => {
  const { store, limits } = open('owner');
  for (const limit of [undefined, 1_000_000, 0])
    await listTags(store, actor, workspaceId, { limit });
  assert.deepEqual(limits, [maxTagPageSize + 1, maxTagPageSize + 1, 2]);
});

await test('the list of all tags has the time of a large read', async () => {
  const { store, workloads } = open('viewer');
  await listTags(store, actor, workspaceId);
  await listTaggedNotes(store, actor, workspaceId, 'a');
  assert.deepEqual(workloads, ['bulkRead', undefined]);
});

await test('an account with no role reads no tag', async () => {
  const { store, limits, fills } = open(null, 5);
  for (const answer of [
    await listTags(store, actor, workspaceId),
    await listTaggedNotes(store, actor, workspaceId, 'a'),
  ])
    assert.equal(answer.ok ? null : answer.error.code, 'forbidden');
  assert.deepEqual(limits, []);
  assert.deepEqual(fills, []);
});

await test('a read fills the tags that are not there, and tells what is left', async () => {
  const { store, fills } = open('viewer', 15);
  const first = await listTags(store, actor, workspaceId);
  assert.equal(first.ok && first.value.notesToRead, 5);
  const second = await listTaggedNotes(store, actor, workspaceId, 'a');
  assert.equal(second.ok && second.value.notesToRead, 0);
  await listTags(store, actor, workspaceId);
  assert.deepEqual(fills, [workspaceId, workspaceId]);
});
