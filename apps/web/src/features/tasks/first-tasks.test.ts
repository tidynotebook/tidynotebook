import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { configureClient } from '@tidynotebook/api-client';
import type { LocalChange } from '@tidynotebook/sync';
import { keepLoadingFirstTasks } from './first-tasks.ts';

const accountId = '11111111-1111-4111-8111-111111111111';
const workspaceId = '22222222-2222-4222-8222-222222222222';

function fixture(t: TestContext) {
  configureClient('https://notes.example.test', undefined);
  const page = Object.assign(new EventTarget(), {
    setTimeout: t.mock.fn((_run: () => void, _ms: number) => 1),
    clearTimeout: t.mock.fn(),
  });
  Object.defineProperty(globalThis, 'window', {
    value: page,
    configurable: true,
  });
  const screen = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
  });
  Object.defineProperty(globalThis, 'document', {
    value: screen,
    configurable: true,
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'document');
  });
  const answers: ((answer: Response) => void)[] = [];
  t.mock.method(
    globalThis,
    'fetch',
    (request: Request) =>
      new Promise<Response>((resolve, reject) => {
        answers.push(resolve);
        request.signal.addEventListener('abort', () =>
          reject(new DOMException('The request stopped.', 'AbortError')),
        );
      }),
  );
  const listeners = new Set<(change: LocalChange) => void>();
  const cacheOpenTasks = t.mock.fn(() => Promise.resolve());
  const store = {
    subscribe(listener: (change: LocalChange) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    tasks: { cacheOpenTasks },
  };
  const controller = new AbortController();
  const unreached: boolean[] = [];
  const watch = (signal = controller.signal) =>
    keepLoadingFirstTasks(store, accountId, workspaceId, signal, (value) =>
      unreached.push(value),
    );
  return {
    page,
    screen,
    answers,
    cacheOpenTasks,
    controller,
    unreached,
    watch,
    publish: (change: LocalChange) => {
      for (const listener of listeners) listener(change);
    },
  };
}

const listed = () => Response.json({ tasks: [], nextCursor: null });
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

await test('callers at the same time share one read of the open tasks', async (t) => {
  const f = fixture(t);
  f.watch();
  f.watch();
  await settle();
  assert.equal(f.answers.length, 1);
  f.answers[0]?.(listed());
  await settle();
  assert.equal(f.cacheOpenTasks.mock.callCount(), 1);
  assert.deepEqual(f.unreached, [false, false]);
});

await test('an answer after a sign-out does not bring the tasks back', async (t) => {
  const f = fixture(t);
  f.watch();
  await settle();
  f.publish({ accountId, workspaceId, fileId: null, kind: 'reset' });
  f.answers[0]?.(listed());
  await settle();
  assert.equal(f.cacheOpenTasks.mock.callCount(), 0);
});

await test('an answer after every caller left is not stored', async (t) => {
  const f = fixture(t);
  f.watch();
  await settle();
  f.controller.abort();
  f.answers[0]?.(listed());
  await settle();
  assert.equal(f.cacheOpenTasks.mock.callCount(), 0);
});

await test('a failed read sets one retry, also when the page got the focus', async (t) => {
  const f = fixture(t);
  f.watch();
  f.page.dispatchEvent(new Event('focus'));
  await settle();
  f.answers[0]?.(Response.json({}, { status: 500 }));
  await settle();
  assert.deepEqual(f.unreached, [true]);
  assert.equal(f.page.setTimeout.mock.callCount(), 1);
  f.controller.abort();
  f.page.setTimeout.mock.calls[0]?.arguments[0]();
  await settle();
  assert.equal(f.answers.length, 1);
});

await test('a return to the page repeats a read that does not answer', async (t) => {
  const f = fixture(t);
  f.watch();
  await settle();
  f.screen.visibilityState = 'hidden';
  f.screen.dispatchEvent(new Event('visibilitychange'));
  await settle();
  assert.equal(f.answers.length, 1);
  f.screen.visibilityState = 'visible';
  f.screen.dispatchEvent(new Event('visibilitychange'));
  await settle();
  assert.equal(f.answers.length, 2);
  f.answers[1]?.(listed());
  await settle();
  assert.equal(f.cacheOpenTasks.mock.callCount(), 1);
  assert.deepEqual(f.unreached, [false]);
});
