import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { configureClient } from '@tidynotebook/api-client';
import { useWorkspaceInvite } from './use-workspace-invite.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  sessionStorage: page.sessionStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

await test('an invitation that did not load without a connection can load again', async (t) => {
  configureClient('https://notes.example.test', undefined);
  let online = false;
  t.mock.method(globalThis, 'fetch', () =>
    online
      ? Promise.resolve(
          Response.json(
            { title: 'Not permitted', status: 403, code: 'forbidden' },
            { status: 403 },
          ),
        )
      : Promise.reject(new TypeError()),
  );
  const held: { invite?: ReturnType<typeof useWorkspaceInvite> } = {};
  function Probe() {
    held.invite = useWorkspaceInvite('a'.repeat(43));
    return null;
  }
  const root = createRoot(document.createElement('div'));
  await act(async () => {
    root.render(createElement(Probe));
    await settle();
  });
  assert.deepEqual(held.invite?.state, {
    kind: 'error',
    message: 'The server could not be reached. Check your connection.',
  });
  online = true;
  await act(async () => {
    held.invite?.readAgain();
    await settle();
  });
  assert.deepEqual(held.invite?.state, { kind: 'invalid' });
  act(() => root.unmount());
});
