import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { startClient } from '../../app/shown-account.ts';
import { keepSetupStatus, knownSetupStatus } from '../../lib/sign-in-start.ts';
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
  page.localStorage.setItem('notesapp.open-account', 'ends');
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

const setupStatus = {
  initialized: true,
  setupCodeRequired: false,
  openRegistration: true,
  passwordReset: true,
  legalDocuments: null,
  googleSignIn: false,
  googleAccountButton: null,
  newAccountTrialSeconds: null,
  turnstileSiteKey: null,
  analytics: null,
  errorReports: false,
};

/** Shows the status with a server that does not answer. */
async function openWithNoServer(t: TestContext) {
  t.mock.method(globalThis, 'fetch', () =>
    Promise.reject(new TypeError('Failed to fetch')),
  );
  const kinds: string[] = [];
  function Probe() {
    kinds.push(useSetupStatus().status.kind);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  await act(async () => {
    root.render(createElement(Probe));
    await settle();
  });
  act(() => root.unmount());
  return kinds;
}

await test('a form from an earlier answer stays when the new read fails', async (t) => {
  page.localStorage.removeItem('notesapp.open-account');
  keepSetupStatus(setupStatus);
  assert.notEqual(knownSetupStatus(), null);
  assert.deepEqual([...new Set(await openWithNoServer(t))], ['ready']);
});

await test('no form shows while a session still ends', async (t) => {
  page.localStorage.setItem('notesapp.open-account', 'ends');
  keepSetupStatus(setupStatus);
  assert.deepEqual(
    [...new Set(await openWithNoServer(t))],
    ['loading', 'unreachable'],
  );
  page.localStorage.removeItem('notesapp.open-account');
});
