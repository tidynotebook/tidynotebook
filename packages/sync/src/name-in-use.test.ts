import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChangesetInput } from '@tidynotebook/core';
import { FakeStore } from '../test-data/fake-store.ts';
import type { QueueEntry } from './local-port.ts';
import { numberedPath } from './name-in-use.ts';
import {
  pushQueue,
  type PushOutcome,
  type QueueNetwork,
  type SyncNotice,
} from './queue.ts';

const accountId = 'me';
const workspaceId = 'area';

const save = (
  fileId: string,
  id: string,
  options: { head?: string; parent?: string; path?: string } = {},
): QueueEntry => ({
  accountId,
  state: 'pending',
  digest: null,
  errorCode: null,
  input: {
    workspaceId,
    mutationId: `save-${id}`,
    deviceId: 'device',
    expectedHeads: { [fileId]: options.head ?? null },
    revisions: [
      {
        id,
        fileId,
        parents: options.parent === undefined ? [] : [options.parent],
        path: options.path ?? 'New note.md',
        deleted: false,
        content: {
          kind: 'markdown',
          document: {
            work: { kind: 'update', update: new TextEncoder().encode(id) },
            epoch: 1,
            observed: new Uint8Array(),
          },
        },
        clientTime: '2026-12-25T10:00:00.000Z',
        message: null,
        restoredFrom: null,
      },
    ],
  },
});

/** A server that holds the names in `taken`, and checks the last name. */
function server(taken: readonly string[]) {
  const sent: string[][] = [];
  const net: QueueNetwork = {
    prepareCommit: async (input) => JSON.stringify(input.revisions),
    mutationReceipt: async () => ({
      ok: true,
      value: { status: 'absent', accepted: null },
    }),
    commit: async (input: ChangesetInput) => {
      sent.push(input.revisions.map(({ id, path }) => `${id}: ${path}`));
      const last = new Map(input.revisions.map((r) => [r.fileId, r.path]));
      const [clash] = [...last].find(([, path]) => taken.includes(path)) ?? [];
      if (clash !== undefined)
        return {
          ok: false,
          problem: { status: 409, code: 'path_conflict', fileIds: [clash] },
        };
      return {
        ok: true,
        value: {
          mutationId: input.mutationId,
          revisionIds: input.revisions.map(({ id }) => id),
          revisions: [],
          cursor: '1',
          superseded: [],
        },
      };
    },
  };
  return { net, sent };
}

/** Runs one push. The pull brings the notes that the server holds. */
async function push(
  store: FakeStore,
  net: QueueNetwork,
  taken: readonly string[],
  pulled: PushOutcome = 'done',
) {
  const notices: SyncNotice[] = [];
  store.listHeldPaths = async () => [
    ...taken.map((path) => ({ fileId: `other ${path}`, path })),
    ...[...store.entries.values()].flatMap(({ input }) =>
      input.revisions.map(({ fileId, path }) => ({ fileId, path })),
    ),
  ];
  const outcome = await pushQueue(
    store,
    accountId,
    workspaceId,
    net,
    {
      signal: new AbortController().signal,
      sleep: async () => {},
      random: () => 0,
      id: () => 'id',
      announce: (notice) => notices.push(notice),
    },
    async () => pulled,
  );
  return { outcome, kinds: notices.map(({ kind }) => kind) };
}

await test('a new note whose name is in use gets the next free name', async () => {
  const taken = ['New note.md', 'new note 2.md'];
  const store = new FakeStore();
  store.enqueue(save('mine', 'first'));
  const { net, sent } = server(taken);
  const { outcome, kinds } = await push(store, net, taken);
  assert.equal(outcome, 'done');
  assert.deepEqual(sent, [
    ['first: New note.md'],
    ['first: New note.md', 'first-moved: New note 3.md'],
  ]);
  assert.deepEqual(kinds, ['pushed']);
  assert.equal(store.entries.size, 0);
  assert.equal(store.recovery.length, 0);
});

await test('the later saves of the new note go with it, and other notes too', async () => {
  const taken = ['New note.md'];
  const store = new FakeStore();
  store.enqueue(save('mine', 'first'));
  store.enqueue(save('other', 'other', { path: 'Other.md' }));
  store.enqueue(save('mine', 'second', { parent: 'first' }));
  const { net, sent } = server(taken);
  await push(store, net, taken);
  assert.deepEqual(sent.slice(-2), [
    [
      'first: New note.md',
      'second: New note.md',
      'second-moved: New note 2.md',
    ],
    ['other: Other.md'],
  ]);
  assert.equal(store.entries.size, 0);
  assert.equal(store.recovery.length, 0);
});

await test('a name that the person chose since then stays', async () => {
  const taken = ['New note.md'];
  const store = new FakeStore();
  store.enqueue({ ...save('mine', 'first'), state: 'sending', digest: 'old' });
  store.enqueue(
    save('mine', 'second', { parent: 'first', path: 'Shopping.md' }),
  );
  const { net, sent } = server(taken);
  await push(store, net, taken);
  assert.deepEqual(sent.at(-1), ['first: New note.md', 'second: Shopping.md']);
  assert.equal(store.recovery.length, 0);
});

await test('a name that stays in use goes to Needs attention, with no endless try', async () => {
  const store = new FakeStore();
  store.enqueue(save('mine', 'first'));
  const { net, sent } = server(['New note.md', 'New note 2.md']);
  const { kinds } = await push(store, net, []);
  assert.ok(sent.length < 6);
  assert.ok(kinds.includes('preserved'));
  assert.equal(store.recovery[0]?.code, 'path_conflict');
});

await test('a rename of a note that the server has waits for the person', async () => {
  const store = new FakeStore();
  store.enqueue(save('mine', 'first', { head: 'head', path: 'Taken.md' }));
  const { net, sent } = server(['Taken.md']);
  await push(store, net, ['Taken.md']);
  assert.equal(sent.length, 1);
  assert.equal(store.recovery[0]?.code, 'path_conflict');
});

await test('a new note keeps its save when the pull has no connection', async () => {
  const store = new FakeStore();
  store.enqueue(save('mine', 'first'));
  const { net } = server(['New note.md']);
  const { outcome } = await push(store, net, [], 'deferred');
  assert.equal(outcome, 'deferred');
  assert.equal(store.entries.size, 1);
  assert.equal(store.recovery.length, 0);
});

await test('a free name counts from two and ignores the case', () => {
  assert.equal(numberedPath('a/Plan.md', ['a/plan 2.md']), 'a/Plan 3.md');
  assert.equal(numberedPath('Plan', []), 'Plan 2');
});
