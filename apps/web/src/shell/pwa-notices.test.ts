import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { UpdateNotice } from './pwa-notices.tsx';

const page = new Window({ url: 'https://notes.example.test/' });

/** The registration of this browser. A test sets the worker that waits. */
const waiting: { worker: object | null } = { worker: null };
const registration = Object.assign(new EventTarget(), {
  installing: null,
  update: async () => undefined,
});
Object.defineProperty(registration, 'waiting', { get: () => waiting.worker });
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
  const change = () => container.dispatchEvent(new Event('controllerchange'));

  await settle(change);
  assert.equal(host.textContent, '');
  assert.equal(reload.mock.callCount(), 0);

  waiting.worker = {};
  await settle(change);
  assert.notEqual(host.textContent, '');
  assert.equal(reload.mock.callCount(), 0);
});
