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
const channelKey = 'tidy-notebook.push-channel';
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** A server that this browser reaches while `online` is true. */
function serve(t: TestContext) {
  const server = {
    online: true,
    asked: new Array<string>(),
    /** The status of an answer, for a path that does not work. */
    fails: new Map<string, number>(),
  };
  t.mock.method(globalThis, 'fetch', (request: Request) => {
    if (!server.online) return Promise.reject(new TypeError('offline'));
    const path = request.url.replace(page.location.origin, '');
    server.asked.push(path);
    const status = server.fails.get(path);
    return Promise.resolve(
      status === undefined
        ? Response.json({ success: true })
        : Response.json({ status }, { status }),
    );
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

await test('a refusal on the way to the server does not count as the end of the session', async (t) => {
  const server = serve(t);
  server.fails.set('/api/auth/sign-out', 401);
  closeAccount();
  await settle();
  assert.equal(page.localStorage.getItem(openKey), 'ends');
  assert.equal((await getAccount()).response, undefined);
  server.fails.clear();
  await getAccount();
  assert.equal(page.localStorage.getItem(openKey), 'none');
});

await test('only the session of the account removes its notification channel', async (t) => {
  const server = serve(t);
  const channel = '/api/account/notification-channels/phone';
  page.localStorage.setItem(channelKey, 'a/phone');
  server.fails.set(channel, 503).set('/api/auth/sign-out', 503);
  closeAccount();
  await settle();
  assert.equal(page.localStorage.getItem(channelKey), 'a/phone/remove');
  server.fails.delete('/api/auth/sign-out');
  await getAccount();
  assert.equal(page.localStorage.getItem(channelKey), null);
  assert.deepEqual(server.asked, [
    channel,
    '/api/auth/sign-out',
    channel,
    '/api/auth/sign-out',
    '/api/account',
  ]);
});
