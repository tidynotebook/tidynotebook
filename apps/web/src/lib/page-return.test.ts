import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { onWindowReturn } from './page-return.ts';

function createPage(context: TestContext) {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const view = new EventTarget();
  const known = {
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    window: Object.getOwnPropertyDescriptor(globalThis, 'window'),
  };
  Object.defineProperties(globalThis, {
    document: { configurable: true, value: page },
    window: { configurable: true, value: view },
  });
  context.after(() => {
    for (const name of ['document', 'window'] as const) {
      const descriptor = known[name];
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
  });
  context.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  return {
    focus: () => view.dispatchEvent(new Event('focus')),
    visibility: (state: 'hidden' | 'visible') => {
      page.visibilityState = state;
      page.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

await test('the events of one return call the listener one time', (context) => {
  const { focus, visibility } = createPage(context);
  let calls = 0;
  const stop = onWindowReturn(() => {
    calls += 1;
  });
  visibility('hidden');
  assert.equal(calls, 0);
  visibility('visible');
  focus();
  assert.equal(calls, 1);
  context.mock.timers.tick(1000);
  focus();
  assert.equal(calls, 2);
  stop();
  context.mock.timers.tick(1000);
  focus();
  visibility('visible');
  assert.equal(calls, 2);
});
