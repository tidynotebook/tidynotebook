/** Checks how the engine finds out that its server lost accepted work. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  syncProtocolVersion,
  type ChangesetInput,
  type FileVersion,
  type VersionState,
} from '@tidynotebook/core';
import { FakeStore } from '../test-data/fake-store.ts';
import { createSyncEngine, type EngineOperations } from './engine.ts';
import type {
  CommitResult,
  ServerHistory,
  SyncContext,
  SyncNotice,
} from './queue.ts';
import { pushQueue } from './queue.ts';
import type { LostTask } from './task-returns.ts';
import {
  pullNew,
  pullPages,
  restoreSpreadMs,
  type SnapshotNetwork,
} from './snapshot.ts';

const place = ['account-1', 'workspace-1'] as const;

const lostTask: LostTask = {
  knownAt: null,
  completions: [],
  reopened: [],
  task: {
    id: 'call',
    workspaceId: place[1],
    title: 'Call',
    description: '',
    priority: 4,
    position: 'a',
    revision: 2,
    due: null,
    repeat: null,
    occurrenceId: 'first',
    state: 'open',
    assigneeId: null,
    source: null,
    reminders: [],
    createdBy: 'me',
    createdByGrant: null,
    trashedAt: null,
    trashToken: null,
  },
};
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
  states: Readonly<Record<string, VersionState>> = {},
) {
  const asked: (string | undefined)[] = [];
  const checked: string[] = [];
  const network: SnapshotNetwork = {
    checkVersions: (versions) => {
      checked.push(...versions.map(({ revisionId }) => revisionId));
      return Promise.resolve({
        ok: true,
        value: versions.map(
          ({ revisionId }) => states[revisionId] ?? 'unknown',
        ),
      });
    },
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
    revision: () => Promise.reject(new Error('unexpected revision')),
    changes: (cursor, _signal, _limit, mark) => {
      asked.push(mark);
      return Promise.resolve(changes(cursor, mark));
    },
  };
  return { network, asked, checked };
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

const versionsOf = (...revisionIds: string[]): FileVersion[] =>
  revisionIds.map((revisionId) => ({ fileId: 'note', revisionId }));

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
  store.toCheck = versionsOf('lost', 'known', 'purged');
  store.sentBack = 1;
  const { network, checked } = serverAt(
    '12',
    (cursor, mark) =>
      mark === '1-old'
        ? refused(410, 'history_replaced')
        : emptyPage(cursor, mark),
    { known: 'known', purged: 'purged' },
  );
  const { ctx, notices, delays } = contextOf();
  assert.equal(await pullNew(store, ...place, network, ctx), 'done');
  assert.deepEqual(delays, [restoreSpreadMs / 2]);
  assert.deepEqual(checked, ['lost', 'known', 'purged']);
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

await test('a lost version shows that the server went back, also after its feed went on', async () => {
  const store = storeAt('9');
  store.toCheck = versionsOf('lost');
  const { network } = serverAt('20', (cursor) =>
    cursor === '9' ? refused(410, 'snapshot_required') : emptyPage(cursor),
  );
  await pullNew(store, ...place, network, contextOf().ctx);
  assert.equal(store.snapshotFacts[0]?.isRestored, true);
});

await test('many versions go in several questions', async () => {
  const store = storeAt('9');
  store.toCheck = versionsOf(
    ...Array.from({ length: 450 }, (_, index) => `version-${String(index)}`),
  );
  const { network, checked } = serverAt('9', (cursor) =>
    cursor === '9' && store.snapshotFacts.length === 0
      ? refused(410, 'snapshot_required')
      : emptyPage(cursor),
  );
  const sizes: number[] = [];
  const check = network.checkVersions;
  assert.ok(check);
  network.checkVersions = (versions, signal) => {
    sizes.push(versions.length);
    return check(versions, signal);
  };
  await pullNew(store, ...place, network, contextOf().ctx);
  assert.deepEqual(sizes, [200, 200, 50]);
  assert.equal(store.snapshotFacts[0]?.lostRevisions?.size, checked.length);
});

await test('an accepted save that the server lost gives one snapshot', async () => {
  const store = storeAt('5');
  store.savesOnWay = versionsOf('lost');
  const { network } = serverAt('5', (cursor) => emptyPage(cursor));
  const { ctx } = contextOf({ history: { isUnchecked: true } });
  const read = await pullPages(store, ...place, network, ctx);
  assert.deepEqual(read, { outcome: 'done', more: false });
  assert.equal(store.snapshotFacts.length, 1);
  assert.equal(store.snapshotFacts[0]?.isRestored, true);
});

for (const state of ['known', 'purged'] as const)
  await test(`an accepted save that is ${state} gives no snapshot`, async () => {
    const store = storeAt('5');
    store.savesOnWay = versionsOf('save');
    const { network, checked } = serverAt('5', (cursor) => emptyPage(cursor), {
      save: state,
    });
    const read = await pullPages(
      store,
      ...place,
      network,
      contextOf({ history: { isUnchecked: true } }).ctx,
    );
    assert.deepEqual(read, { outcome: 'done', more: false });
    assert.deepEqual(checked, ['save']);
    assert.equal(store.snapshotFacts.length, 0);
  });

await test('a question with no answer keeps the feed where it is', async () => {
  for (const [problem, outcome] of [
    [refused(401, 'unauthorized'), 'paused'],
    [refused(403, 'forbidden'), 'access-lost'],
    [refused(404, 'route_not_found'), 'deferred'],
  ] as const) {
    const store = storeAt('5');
    store.savesOnWay = versionsOf('save');
    const { network, asked } = serverAt('5', (cursor) => emptyPage(cursor));
    network.checkVersions = () => Promise.resolve(problem);
    const read = await pullPages(
      store,
      ...place,
      network,
      contextOf({ history: { isUnchecked: true } }).ctx,
    );
    assert.deepEqual(read, { outcome, more: false });
    assert.deepEqual(asked, []);
  }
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
    if (lostSave) store.savesOnWay = versionsOf('lost');
    const { network } = serverAt('12', (cursor, mark) => {
      if (mark === '1-old' && !lostSave)
        return refused(410, 'history_replaced');
      return Number(cursor) >= 12 && Number(cursor) < 15
        ? pageAfter(cursor)
        : emptyPage(cursor, mark);
    });
    const { ctx } = contextOf({ history: { isUnchecked: true } });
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
    const { ctx, notices } = contextOf({ history: { isUnchecked: false } });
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

for (const [followsHead, ends] of [
  [true, 'pushed'],
  [false, 'preserved'],
] as const)
  await test(`a save on a version that only an open editor knew is ${ends}`, async () => {
    const store = storeAt('5');
    store.enqueue({
      accountId: place[0],
      input: waitingSave(),
      state: 'pending',
      digest: null,
      errorCode: null,
    });
    store.followsHead = async (mutationId) => {
      if (followsHead)
        await store.reparentQueueEntry(place[0], mutationId, {
          note: 'served',
        });
      return followsHead;
    };
    const { ctx, notices } = contextOf({ history: { isUnchecked: false } });
    await pushQueue(
      store,
      ...place,
      {
        prepareCommit: () => Promise.resolve('digest'),
        commit: ({ expectedHeads }) =>
          Promise.resolve(
            expectedHeads['note'] === 'lost'
              ? refused(422, 'invalid_graph')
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
          ),
        mutationReceipt: () => Promise.reject(new Error('unexpected receipt')),
      },
      ctx,
      () => Promise.resolve('done'),
    );
    assert.deepEqual(
      notices.map(({ kind }) => kind),
      [ends],
    );
  });

await test('the engine asks nothing until both sides follow the history', async () => {
  for (const [
    followsHistory,
    cursorMarks,
    versionChecks,
    taskReturns,
    mark,
  ] of [
    [true, true, true, true, 'none'],
    [true, false, true, true, undefined],
    [true, true, false, true, undefined],
    [true, true, true, false, undefined],
    [false, true, true, true, undefined],
  ] as const) {
    const store = storeAt('5');
    store.savesOnWay = versionsOf('save');
    store.toCheck = versionsOf('version');
    const { network, asked, checked } = serverAt(
      '5',
      (cursor) =>
        store.snapshotFacts.length === 0
          ? refused(410, 'snapshot_required')
          : emptyPage(cursor),
      { save: 'known', version: 'known' },
    );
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
          value: {
            versions: [syncProtocolVersion],
            cursorMarks,
            versionChecks,
            taskReturns,
          },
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
    const follows = mark !== undefined;
    assert.deepEqual(asked, follows ? ['none', '1-5'] : [mark, mark]);
    assert.deepEqual(checked, follows ? ['save', 'version'] : []);
    assert.deepEqual(
      store.snapshotFacts,
      follows
        ? [{ mark: '1-5', isRestored: false, lostRevisions: new Set() }]
        : [{}],
    );
  }
});

/** An engine that gives to-dos back, and the ones that its server got. */
function returningEngine(
  store: FakeStore,
  network: SnapshotNetwork,
  options: Partial<Parameters<typeof createSyncEngine>[3]> = {},
) {
  const returned: string[] = [];
  const { promise: isBack, resolve } = Promise.withResolvers<void>();
  const unexpected = () => Promise.reject(new Error('unexpected'));
  const engine = createSyncEngine(store, ...place, {
    followsHistory: true,
    sleep: (ms, signal) =>
      ms === 15_000
        ? new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error('end')));
          })
        : Promise.resolve(),
    announce: ({ kind }) => {
      if (kind === 'tasks-returned') resolve();
    },
    operations: {
      ...network,
      prepareCommit: unexpected,
      commit: unexpected,
      mutationReceipt: unexpected,
      sendTask: unexpected,
      returnTasks: ({ tasks }) => {
        returned.push(...tasks.map(({ id }) => id));
        return Promise.resolve({
          ok: true,
          value: tasks.map(({ id }) => ({ taskId: id, result: 'returned' })),
        });
      },
      verifySession: () =>
        Promise.resolve({ ok: true, value: { accountId: place[0] } }),
      syncProtocol: () =>
        Promise.resolve({
          ok: true,
          value: {
            versions: [syncProtocolVersion],
            cursorMarks: true,
            versionChecks: true,
            taskReturns: true,
          },
        }),
    },
    ...options,
  });
  return { engine, returned, isBack };
}

await test('a restored server gets the to-dos back in the next pass, without a new wake', async () => {
  const store = storeAt('9');
  store.marks.set(key, '1-old');
  const { network } = serverAt('4', (cursor, mark) =>
    mark === '1-old' ? refused(410, 'history_replaced') : emptyPage(cursor),
  );
  const activate = store.activateSnapshot.bind(store);
  store.activateSnapshot = async (...args) => {
    const sentBack = await activate(...args);
    store.lostTasks = [lostTask];
    return sentBack;
  };
  const { engine, returned, isBack } = returningEngine(store, network);
  const running = engine.run(new AbortController().signal);
  await isBack;
  engine.stop();
  await running;
  assert.deepEqual(returned, ['call']);
});

await test('a tab gives back the to-dos whose loss another tab found', async () => {
  for (const isPaused of [false, true]) {
    const store = storeAt('5');
    const { network } = serverAt('5', (cursor) => emptyPage(cursor, '1-5'));
    let time = 0;
    let holds = 0;
    const { engine, returned, isBack } = returningEngine(store, network, {
      clock: () => time,
      leaseTtlMs: 30_000,
      sleep: () => {
        if (holds === 2) {
          // Another tab had the lease and ended before it gave them back.
          store.lostTasks = [lostTask];
          if (isPaused) time += 60_000;
        }
        return new Promise((done) => setTimeout(done));
      },
      lease: {
        hold: () => {
          holds += 1;
          return Promise.resolve(isPaused || holds !== 3);
        },
        release: () => Promise.resolve(),
      },
    });
    const running = engine.run(new AbortController().signal);
    await isBack;
    engine.stop();
    await running;
    assert.deepEqual(returned, ['call']);
  }
});

await test('only an accepted command that the feed left out makes the engine look for lost to-dos', async () => {
  const entry = {
    sequence: 1,
    mutationId: 'edit',
    digest: 'digest',
    refusal: null,
    conflicts: [],
    command: {
      operation: 'restoreTask' as const,
      taskId: 'call',
      body: { mutationId: 'edit', deviceId: 'device', seenRevision: 1 },
    },
    accepted: {
      kind: 'applied' as const,
      task: lostTask.task,
      conflicts: [],
    },
  };
  for (const isRead of [true, false]) {
    const store = storeAt('5');
    let lists = 0;
    store.tasks.list = () => {
      lists += 1;
      return Promise.resolve(isRead && lists > 1 ? [] : [entry]);
    };
    const { network } = serverAt('5', (cursor) => emptyPage(cursor, '1-5'));
    const history: ServerHistory = { isUnchecked: true };
    const { ctx } = contextOf({ history });
    const { more } = await pullPages(store, ...place, network, ctx);
    assert.equal(more, !isRead);
    assert.equal(history.lostTasks, isRead ? undefined : 'waits');
  }
});
