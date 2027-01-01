import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { UpdateNotice } from './update-notice.tsx';
import './pwa-notices.tsx';

const page = new Window({ url: 'https://notes.example.test/' });

/** The registration of this browser. The test moves its workers. */
const workers: { active: object | null; waiting: object | null } = {
  active: null,
  waiting: null,
};
const installing = new EventTarget();
const registration = Object.assign(new EventTarget(), {
  installing,
  update: async () => undefined,
});
Object.defineProperties(registration, {
  active: { get: () => workers.active },
  waiting: { get: () => workers.waiting },
});
const container = Object.assign(new EventTarget(), {
  getRegistration: async () => registration,
});
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: { serviceWorker: container, onLine: true, userAgent: '' },
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

await test('the first worker that takes the page shows nothing and reloads nothing', async (t) => {
  const reload = t.mock.method(page.location, 'reload', () => {});
  const host = document.createElement('div');
  const root = createRoot(host);
  t.after(() => act(async () => root.unmount()));
  const settle = (run: () => void) =>
    act(async () => {
      run();
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  const nothing = async (): Promise<void> => {};
  await settle(() =>
    root.render(
      createElement(UpdateNotice, {
        store: null,
        ownerId: 'tab',
        required: false,
        onFlushDrafts: nothing,
        onStopQueue: nothing,
      }),
    ),
  );
  // The browser reports the first worker as waiting before it starts it.
  workers.waiting = {};
  await settle(() => installing.dispatchEvent(new Event('statechange')));
  assert.equal(host.textContent, '');
  Object.assign(workers, { active: {}, waiting: null });
  await settle(() => container.dispatchEvent(new Event('controllerchange')));
  assert.equal(host.textContent, '');
  assert.equal(reload.mock.callCount(), 0);

  workers.waiting = {};
  await settle(() => installing.dispatchEvent(new Event('statechange')));
  assert.notEqual(host.textContent, '');
  assert.equal(reload.mock.callCount(), 0);
});
