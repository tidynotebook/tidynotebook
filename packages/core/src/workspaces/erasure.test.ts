import assert from 'node:assert/strict';
import test from 'node:test';
import {
  runWorkspaceErasure,
  type WorkspaceErasureOptions,
  type WorkspaceErasureStore,
} from './erasure.ts';

type Event =
  | { readonly kind: 'queue'; readonly queued: number; readonly age: number }
  | { readonly kind: 'overdue'; readonly age: number; readonly bound: number }
  | {
      readonly kind: 'failed';
      readonly errorClass: string;
      readonly attempts: number;
    };

function recorder(): {
  events: Event[];
  report: Parameters<typeof runWorkspaceErasure>[1];
} {
  const events: Event[] = [];
  return {
    events,
    report: {
      queue: (queued, age) => events.push({ kind: 'queue', queued, age }),
      overdue: (age, bound) => events.push({ kind: 'overdue', age, bound }),
      failed: (errorClass, attempts) =>
        events.push({ kind: 'failed', errorClass, attempts }),
    },
  };
}

/** A queue of workspaces, each with a number of batches left. */
function fakeStore(
  batches: Map<string, number>,
  requestedAt: Date,
  fail: ReadonlySet<string> = new Set(),
): WorkspaceErasureStore & { readonly calls: string[] } {
  const calls: string[] = [];
  const failures = new Map<string, number>();
  return {
    calls,
    erasureQueue: () => {
      const waiting = [...batches.keys()].sort(
        (a, b) => (failures.get(a) ?? 0) - (failures.get(b) ?? 0),
      );
      return Promise.resolve({
        nextWorkspaceId: waiting[0] ?? null,
        queued: waiting.length,
        oldestRequestedAt: waiting.length === 0 ? null : requestedAt,
      });
    },
    eraseWorkspaceBatch: (workspaceId) => {
      calls.push(workspaceId);
      if (fail.has(workspaceId))
        return Promise.reject(
          Object.assign(new Error('secret detail'), { kind: 'timeout' }),
        );
      const left = (batches.get(workspaceId) ?? 0) - 1;
      if (left <= 0) batches.delete(workspaceId);
      else batches.set(workspaceId, left);
      return Promise.resolve(left <= 0);
    },
    noteErasureFailure: (workspaceId) => {
      const attempts = (failures.get(workspaceId) ?? 0) + 1;
      failures.set(workspaceId, attempts);
      return Promise.resolve(attempts);
    },
  };
}

function options(now: () => Date): WorkspaceErasureOptions {
  return { batchRows: 10, budgetMs: 1000, boundMs: 60_000, now };
}

await test('a run erases every queued workspace in batches', async () => {
  const now = new Date('2026-12-08T10:00:00Z');
  const store = fakeStore(
    new Map([
      ['a', 3],
      ['b', 1],
    ]),
    now,
  );
  const { events, report } = recorder();

  assert.equal(
    await runWorkspaceErasure(
      store,
      report,
      options(() => now),
    ),
    'completed',
  );

  assert.deepEqual(store.calls, ['a', 'a', 'a', 'b']);
  assert.deepEqual(events, [{ kind: 'queue', queued: 0, age: 0 }]);
});

await test('a run stops at its budget and reports the queue age', async () => {
  let clock = new Date('2026-12-08T10:00:00Z').getTime();
  const requested = new Date(clock - 5000);
  const store = fakeStore(new Map([['a', 100]]), requested);
  const { events, report } = recorder();

  await runWorkspaceErasure(
    store,
    report,
    options(() => {
      clock += 300;
      return new Date(clock);
    }),
  );

  assert.ok(store.calls.length > 0 && store.calls.length < 100);
  assert.equal(events.length, 1);
  assert.equal(events[0]?.kind, 'queue');
});

await test('a failed batch is counted with its class and not its message', async () => {
  const now = new Date('2026-12-08T10:00:00Z');
  const store = fakeStore(new Map([['a', 1]]), now, new Set(['a']));
  const { events, report } = recorder();

  assert.equal(
    await runWorkspaceErasure(
      store,
      report,
      options(() => now),
    ),
    'failed',
  );

  assert.deepEqual(events, [
    { kind: 'failed', errorClass: 'Error:timeout', attempts: 1 },
    { kind: 'queue', queued: 1, age: 0 },
  ]);
  assert.equal(JSON.stringify(events).includes('secret'), false);
});

await test('an erasure older than the bound is reported as overdue', async () => {
  const now = new Date('2026-12-08T10:00:00Z');
  const requested = new Date(now.getTime() - 120_000);
  const store = fakeStore(new Map([['a', 1]]), requested, new Set(['a']));
  const { events, report } = recorder();

  await runWorkspaceErasure(
    store,
    report,
    options(() => now),
  );

  assert.deepEqual(events.at(-1), { kind: 'overdue', age: 120, bound: 60 });
});

await test('an erasure that waits for its object cleanup past the bound is overdue', async () => {
  const now = new Date('2026-12-08T10:00:00Z');
  const requested = new Date(now.getTime() - 120_000);
  const store: WorkspaceErasureStore = {
    erasureQueue: () =>
      Promise.resolve({
        nextWorkspaceId: null,
        queued: 1,
        oldestRequestedAt: requested,
      }),
    eraseWorkspaceBatch: () => assert.fail('no batch is due'),
    noteErasureFailure: () => assert.fail('no batch failed'),
  };
  const { events, report } = recorder();

  await runWorkspaceErasure(
    store,
    report,
    options(() => now),
  );

  assert.deepEqual(events, [
    { kind: 'queue', queued: 1, age: 120 },
    { kind: 'overdue', age: 120, bound: 60 },
  ]);
});

await test('a run that cannot record a failure still reports the queue it read', async () => {
  const now = new Date('2026-12-08T10:00:00Z');
  const store: WorkspaceErasureStore = {
    erasureQueue: () =>
      Promise.resolve({
        nextWorkspaceId: 'a',
        queued: 1,
        oldestRequestedAt: now,
      }),
    eraseWorkspaceBatch: () => Promise.reject(new Error('batch')),
    noteErasureFailure: () => Promise.reject(new Error('record')),
  };
  const { events, report } = recorder();

  await assert.rejects(
    runWorkspaceErasure(
      store,
      report,
      options(() => now),
    ),
    /record/,
  );

  assert.deepEqual(events, [
    { kind: 'failed', errorClass: 'Error', attempts: 0 },
    { kind: 'queue', queued: 1, age: 0 },
  ]);
});

await test('a queue read that fails after one batch reports the last queue state', async () => {
  const now = new Date('2026-12-08T10:00:00Z');
  let reads = 0;
  const store: WorkspaceErasureStore = {
    erasureQueue: () =>
      reads++ === 0
        ? Promise.resolve({
            nextWorkspaceId: 'a',
            queued: 1,
            oldestRequestedAt: now,
          })
        : Promise.reject(new Error('read')),
    eraseWorkspaceBatch: () => Promise.resolve(false),
    noteErasureFailure: () => Promise.resolve(1),
  };
  const { events, report } = recorder();

  await assert.rejects(
    runWorkspaceErasure(
      store,
      report,
      options(() => now),
    ),
    /read/,
  );

  assert.deepEqual(events, [
    { kind: 'failed', errorClass: 'Error', attempts: 0 },
    { kind: 'queue', queued: 1, age: 0 },
  ]);
});
