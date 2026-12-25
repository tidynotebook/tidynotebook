import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { startClient } from '../../app/shown-account.ts';
import { useSetupStatus } from './use-setup-status.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  localStorage: page.localStorage,
  Event: page.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

await test('the sign-in page says that the last session did not end, and reads again with a connection', async (t) => {
  startClient('https://notes.example.test');
  page.localStorage.setItem('notesapp.open-account', 'ending');
  let ends = false;
  t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(Response.json({}, { status: ends ? 200 : 503 })),
  );
  const held: { now?: ReturnType<typeof useSetupStatus>['status'] } = {};
  function Probe() {
    held.now = useSetupStatus().status;
    return null;
  }
  const root = createRoot(document.createElement('div'));
  await act(async () => {
    root.render(createElement(Probe));
    await settle();
  });
  assert.equal(held.now?.kind, 'unreachable');
  assert.match(
    held.now?.kind === 'unreachable' ? held.now.message : '',
    /did not end the last session/,
  );
  ends = true;
  await act(async () => {
    page.dispatchEvent(new page.Event('online'));
    await settle();
  });
  assert.equal(held.now?.kind, 'ready');
  act(() => root.unmount());
});
