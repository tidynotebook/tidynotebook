import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  compareInWorker,
  diffWorkerTimeoutMs,
  type DiffWorkerReady,
  type DiffWorkerResponse,
} from './diff-budget.ts';

/** A worker that says what the test tells it to say. */
class TestWorker {
  static last: TestWorker | undefined;
  onmessage:
    ((event: { data: DiffWorkerReady | DiffWorkerResponse }) => void) | null =
    null;
  onerror: (() => void) | null = null;
  terminated = false;
  constructor() {
    TestWorker.last = this;
  }
  postMessage(): void {}
  terminate(): void {
    this.terminated = true;
  }
}

Object.assign(globalThis, { window: globalThis, Worker: TestWorker });
function start(t: TestContext, count = 1) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const result = compareInWorker(
    Array.from({ length: count }, () => ({ before: 'One\n', after: 'Two\n' })),
    () => new Worker(''),
  );
  const worker = TestWorker.last;
  assert.ok(worker);
  return { result, worker, pass: (ms: number) => t.mock.timers.tick(ms) };
}

const answer = {
  data: { id: 1, results: [{ kind: 'complete', hunks: [] }] },
} as const;

await test('a worker that loads longer than the budget still gives its answer', async (t) => {
  const { result, worker, pass } = start(t);
  pass(4 * diffWorkerTimeoutMs);
  worker.onmessage?.({ data: { ready: true } });
  pass(diffWorkerTimeoutMs - 1);
  worker.onmessage?.(answer);
  assert.deepEqual(await result, [{ kind: 'complete', hunks: [] }]);
  assert.equal(worker.terminated, true);
});

await test('a comparison that is longer than the budget stops', async (t) => {
  const { result, worker, pass } = start(t);
  worker.onmessage?.({ data: { ready: true } });
  pass(diffWorkerTimeoutMs);
  assert.deepEqual(await result, [{ kind: 'limit' }]);
  assert.equal(worker.terminated, true);
});

await test('a worker that never loads leaves the comparison to this thread', async (t) => {
  const { result, worker, pass } = start(t);
  pass(10 * diffWorkerTimeoutMs);
  const [outcome] = await result;
  assert.ok(outcome?.kind === 'complete' && outcome.hunks.length === 1);
  assert.equal(worker.terminated, true);
});

await test('the comparison on this thread pauses between pairs and ends with the budget', async (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const { result, pass } = start(t, 3);
  pass(10 * diffWorkerTimeoutMs);
  now = 3 * diffWorkerTimeoutMs;
  for (let index = 0; index < 3; index += 1) {
    await Promise.resolve();
    pass(1);
  }
  assert.deepEqual(
    (await result).map(({ kind }) => kind),
    ['complete', 'limit', 'limit'],
  );
});
