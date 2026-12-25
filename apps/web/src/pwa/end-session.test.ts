import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { getAccount, signInWithPassword } from '@tidynotebook/api-client';
import { startClient } from '../app/shown-account.ts';
import { rememberAccount } from '../app/kept-account.ts';
import { closeAccount } from './account-tabs.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  localStorage: page.localStorage,
  Event: page.Event,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const openKey = 'notesapp.open-account';
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** A server that this browser reaches while `online` is true. */
function serve(t: TestContext) {
  const server = { online: true, asked: new Array<string>() };
  t.mock.method(globalThis, 'fetch', (request: Request) => {
    if (!server.online) return Promise.reject(new TypeError('offline'));
    server.asked.push(request.url.replace('https://notes.example.test', ''));
    return Promise.resolve(Response.json({ success: true }));
  });
  page.localStorage.clear();
  startClient('https://notes.example.test');
  return server;
}

const signIn = () =>
  signInWithPassword({ body: { email: 'bob@example.com', password: 'x' } });

await test('a sign-out ends the session at once with a connection', async (t) => {
  const server = serve(t);
  closeAccount();
  await settle();
  assert.deepEqual(server.asked, ['/api/auth/sign-out']);
  assert.equal(page.localStorage.getItem(openKey), 'none');
  await getAccount();
  assert.deepEqual(server.asked, ['/api/auth/sign-out', '/api/account']);
});

await test('no request uses the session that a sign-out without a connection left', async (t) => {
  const server = serve(t);
  server.online = false;
  closeAccount();
  await settle();
  const offline = await getAccount();
  assert.equal(offline.data, undefined);
  assert.equal(offline.response, undefined);
  assert.equal(page.localStorage.getItem(openKey), 'ends');

  server.online = true;
  await Promise.all([signIn(), getAccount()]);
  assert.equal(server.asked[0], '/api/auth/sign-out');
  assert.equal(
    server.asked.filter((path) => path === '/api/auth/sign-out').length,
    1,
  );
  assert.equal(server.asked.length, 3);
});

await test('the session ends when the connection is back, with no work of the person', async (t) => {
  const server = serve(t);
  server.online = false;
  closeAccount();
  await settle();
  server.online = true;
  page.dispatchEvent(new page.Event('online'));
  await settle();
  assert.deepEqual(server.asked, ['/api/auth/sign-out']);
  assert.equal(page.localStorage.getItem(openKey), 'none');
});

await test('a late answer does not keep the account that left', (t) => {
  const server = serve(t);
  server.online = false;
  closeAccount();
  // @ts-expect-error A part of an account is sufficient here.
  rememberAccount({ accountId: 'a' });
  assert.equal(page.localStorage.getItem('notesapp.cached-account'), null);
});

await test('a full storage does not keep the session of a sign-out alive', async (t) => {
  const server = serve(t);
  const storage = page.localStorage;
  t.after(() =>
    Object.defineProperty(page, 'localStorage', {
      value: storage,
      configurable: true,
    }),
  );
  const full = {
    getItem: () => null,
    removeItem: () => undefined,
    setItem: () => {
      throw new Error('quota');
    },
  };
  Object.defineProperty(page, 'localStorage', {
    value: full,
    configurable: true,
  });
  server.online = false;
  closeAccount();
  await settle();
  assert.equal(page.localStorage.getItem(openKey), null);
  server.online = true;
  await getAccount();
  assert.deepEqual(server.asked, ['/api/auth/sign-out', '/api/account']);
});
