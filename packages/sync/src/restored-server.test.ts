/** Checks how the engine finds out that its server lost accepted work. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { syncProtocolVersion, type ChangesetInput } from '@tidynotebook/core';
import { FakeStore } from '../test-data/fake-store.ts';
import { createSyncEngine, type EngineOperations } from './engine.ts';
import type { CommitResult, SyncContext, SyncNotice } from './queue.ts';
import { pushQueue } from './queue.ts';
import {
  pullNew,
  pullPages,
  restoreSpreadMs,
  type SnapshotNetwork,
} from './snapshot.ts';

const place = ['account-1', 'workspace-1'] as const;
const key = place.join('/');

type Changes = Awaited<ReturnType<SnapshotNetwork['changes']>>;

const refused = (status: number, code: string) => ({
  ok: false as const,
  problem: { status, code, fileIds: [] },
});

const emptyPage = (nextCursor: string, nextMark?: string): Changes => ({
  ok: true,
  value: { changes: [], nextCursor, nextMark },
});

/** A server whose snapshot is empty at cursor `at`. */
function serverAt(
  at: string,
  changes: (cursor: string, mark: string | undefined) => Changes,
  known: readonly string[] = [],
) {
  const asked: (string | undefined)[] = [];
  const revisions: string[] = [];
  const network: SnapshotNetwork = {
    comparesMarks: true,
    start: () =>
      Promise.resolve({
        ok: true,
        value: { token: `at-${at}`, cursor: at, itemCount: 0, mark: `1-${at}` },
      }),
    page: (token) =>
      Promise.resolve({
        ok: true,
        value: { token, cursor: at, items: [], nextPosition: null },
      }),
    revision: (revisionId) => {
      revisions.push(revisionId);
      return Promise.resolve(
        known.includes(revisionId)
          ? {
              ok: true as const,
              value: {
                fileId: 'file',
                revisionId,
                path: 'a.md',
                fileKind: 'note' as const,
                deleted: false,
                digest: 'digest',
                text: '',
                document: null,
                epoch: null,
                serverTime: null,
              },
            }
          : refused(404, 'not_found'),
      );
    },
    changes: (cursor, _signal, _limit, mark) => {
      asked.push(mark);
      return Promise.resolve(changes(cursor, mark));
    },
  };
  return { network, asked, revisions };
}

function contextOf(facts: Partial<SyncContext> = {}) {
  const notices: SyncNotice[] = [];
  const delays: number[] = [];
  const ctx: SyncContext = {
    signal: new AbortController().signal,
    sleep: (ms) => {
      delays.push(ms);
      return Promise.resolve();
    },
    random: () => 0.5,
    id: () => 'id',
    announce: (notice) => notices.push(notice),
    ...facts,
  };
  return { ctx, notices, delays };
}

function storeAt(cursor: string): FakeStore {
  const store = new FakeStore();
  store.cursors.set(key, cursor);
  return store;
}

await test('a device keeps the mark of its position, also when nothing changed', async () => {
  const store = storeAt('5');
  const { network, asked } = serverAt('5', (cursor) =>
    emptyPage(cursor, '1-a'),
  );
  const { ctx } = contextOf();
  assert.equal(await pullNew(store, ...place, network, ctx), 'done');
  assert.equal(await store.readCursorMark(...place), '1-a');
  await pullNew(store, ...place, network, ctx);
  assert.deepEqual(asked, ['none', '1-a']);
});

await test('an older server that refuses the mark is read without it', async () => {
  const store = storeAt('5');
  const { network, asked } = serverAt('5', (cursor, mark) =>
    mark === undefined ? emptyPage(cursor) : refused(400, 'invalid_request'),
  );
  const { ctx, notices } = contextOf();
  assert.equal(await pullNew(store, ...place, network, ctx), 'done');
  assert.deepEqual(asked, ['none', undefined]);
  assert.deepEqual(notices, []);
});

await test('a replaced history gives a snapshot after a random wait', async () => {
  const store = storeAt('9');
  store.marks.set(key, '1-old');
  store.toAsk = ['lost', 'known'];
  store.sentBack = 1;
  const { network, revisions } = serverAt(
    '12',
    (cursor, mark) =>
      mark === '1-old'
        ? refused(410, 'history_replaced')
        : emptyPage(cursor, mark),
    ['known'],
  );
  const { ctx, notices, delays } = contextOf();
  assert.equal(await pullNew(store, ...place, network, ctx), 'done');
  assert.deepEqual(delays, [restoreSpreadMs / 2]);
  assert.deepEqual(store.askedRestored, [true]);
  assert.deepEqual(revisions, ['lost', 'known']);
  assert.deepEqual(store.snapshotFacts, [
    { mark: '1-12', isRestored: true, lostRevisions: new Set(['lost']) },
  ]);
  assert.deepEqual(notices, [
    { kind: 'snapshot-restart', reason: 'history-replaced' },
    { kind: 'snapshot-activated', count: 0 },
    { kind: 'work-returns', count: 1 },
  ]);
});

await test('a snapshot before the stored position says that the server went back', async () => {
  const store = storeAt('9');
  const { network } = serverAt('4', (cursor) =>
    cursor === '9' ? refused(410, 'snapshot_required') : emptyPage(cursor),
  );
  const { ctx, delays } = contextOf();
  await pullNew(store, ...place, network, ctx);
  assert.equal(store.snapshotFacts[0]?.isRestored, true);
  assert.deepEqual(delays, []);
});

await test('an accepted save that the feed never brings gives one snapshot', async () => {
  const store = storeAt('5');
  store.lostSave = true;
  const { network } = serverAt('5', (cursor) => emptyPage(cursor));
  const checked = contextOf({ checksReceipts: true });
  const read = await pullPages(store, ...place, network, checked.ctx);
  assert.deepEqual(read, { outcome: 'done', more: false });
  assert.equal(store.snapshotFacts.length, 1);
  assert.equal(store.snapshotFacts[0]?.isRestored, true);

  await pullPages(store, ...place, network, contextOf().ctx);
  assert.equal(store.snapshotFacts.length, 1);
});

/** A page with one change, as other devices send their work back too. */
const pageAfter = (cursor: string): Changes => ({
  ok: true,
  value: {
    changes: [{ file: null, purgedFileId: `file-${cursor}` }],
    nextCursor: String(Number(cursor) + 1),
    nextMark: `1-${String(Number(cursor) + 1)}`,
  },
});

await test('one restore gives one snapshot, also when the feed goes on', async () => {
  for (const lostSave of [false, true]) {
    const store = storeAt('9');
    store.marks.set(key, '1-old');
    store.lostSave = lostSave;
    const { network } = serverAt('12', (cursor, mark) => {
      if (mark === '1-old' && !lostSave)
        return refused(410, 'history_replaced');
      return Number(cursor) >= 12 && Number(cursor) < 15
        ? pageAfter(cursor)
        : emptyPage(cursor, mark);
    });
    const { ctx } = contextOf({ checksReceipts: true });
    const read = await pullPages(store, ...place, network, ctx);
    assert.deepEqual(read, { outcome: 'done', more: false });
    assert.equal(store.cursors.get(key), '15');
    assert.equal(store.snapshotFacts.length, 1);
  }
});

const waitingSave = (): ChangesetInput => ({
  workspaceId: place[1],
  mutationId: 'save',
  deviceId: 'device-test',
  expectedHeads: { note: 'lost' },
  revisions: [
    {
      id: 'mine',
      fileId: 'note',
      parents: ['lost'],
      path: 'a.md',
      deleted: false,
      content: {
        kind: 'markdown',
        document: {
          work: { kind: 'update', update: new Uint8Array([1]) },
          epoch: 1,
          observed: new Uint8Array(),
        },
      },
      clientTime: '2026-09-06T10:00:00.000Z',
      message: null,
      restoredFrom: null,
    },
  ],
});

for (const [status, code] of [
  [412, 'stale_head'],
  [422, 'invalid_graph'],
  [422, 'document_dependency_missing'],
] as const)
  await test(`a save that a restored server refuses with ${code} goes again on its state`, async () => {
    const store = storeAt('5');
    store.enqueue({
      accountId: place[0],
      input: waitingSave(),
      state: 'pending',
      digest: null,
      errorCode: null,
    });
    const heads: (string | null | undefined)[] = [];
    const commit = (input: ChangesetInput): Promise<CommitResult> => {
      const head = input.expectedHeads['note'];
      heads.push(head);
      return Promise.resolve(
        head === 'lost'
          ? refused(status, code)
          : {
              ok: true,
              value: {
                mutationId: 'save',
                revisionIds: ['mine'],
                revisions: [],
                cursor: '6',
                superseded: [],
              },
            },
      );
    };
    const { ctx, notices } = contextOf();
    const outcome = await pushQueue(
      store,
      ...place,
      {
        prepareCommit: () => Promise.resolve('digest'),
        commit,
        mutationReceipt: () => Promise.reject(new Error('unexpected receipt')),
      },
      ctx,
      async () => {
        await store.reparentQueueEntry(place[0], 'save', { note: 'served' });
        return 'done';
      },
    );
    assert.equal(outcome, 'done');
    assert.deepEqual(heads, ['lost', 'served']);
    assert.deepEqual(
      notices.map(({ kind }) => kind),
      ['pushed'],
    );
  });

await test('the engine sends no mark until both sides use marks', async () => {
  for (const [followsHistory, cursorMarks, mark] of [
    [true, true, 'none'],
    [true, false, undefined],
    [false, true, undefined],
  ] as const) {
    const store = storeAt('5');
    const { network, asked } = serverAt('5', (cursor) => emptyPage(cursor));
    const operations: EngineOperations = {
      ...network,
      prepareCommit: () => Promise.reject(new Error('unexpected')),
      commit: () => Promise.reject(new Error('unexpected')),
      mutationReceipt: () => Promise.reject(new Error('unexpected')),
      verifySession: () =>
        Promise.resolve({ ok: true, value: { accountId: place[0] } }),
      syncProtocol: () =>
        Promise.resolve({
          ok: true,
          value: { versions: [syncProtocolVersion], cursorMarks },
        }),
    };
    const { promise: isCurrent, resolve } = Promise.withResolvers<void>();
    const engine = createSyncEngine(store, ...place, {
      operations,
      followsHistory,
      announce: ({ kind }) => {
        if (kind === 'current') resolve();
      },
    });
    const running = engine.run(new AbortController().signal);
    await isCurrent;
    engine.stop();
    await running;
    assert.deepEqual(asked, [mark]);
  }
});
