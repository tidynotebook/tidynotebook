import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import {
  configureClient,
  type Account,
  type getAccount,
} from '@tidynotebook/api-client';
import { readCachedAccount } from '../lib/cached-account.ts';
import { webLogger } from '../logging.ts';
import { isConfirmedAccount } from './shown-account.ts';
import { useSessionLoader } from './session-loader.ts';

type AccountRead = ReturnType<typeof getAccount<false>>;

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  localStorage: page.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const settle = () => new Promise((resolve) => setImmediate(resolve));

function accountOf(accountId: string): Account {
  const account = readCachedAccount(
    JSON.stringify({ accountId, preferences: { appearance: 'system' } }),
  );
  assert.ok(account);
  return account;
}

/** A page that opened from the device, and the late answer of its account. */
async function openFromDevice(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  page.localStorage.setItem(
    'notesapp.cached-account',
    JSON.stringify({
      accountId: 'a',
      preferences: { appearance: 'system' },
    }),
  );
  const answer = Promise.withResolvers<Awaited<AccountRead>>();
  let shown: ReturnType<typeof useSessionLoader> | null = null;
  function Page(): ReactNode {
    shown = useSessionLoader(0, answer.promise);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  await act(async () => root.render(createElement(Page)));
  await act(async () => {
    t.mock.timers.tick(2_000);
    for (let turn = 0; turn < 50 && shown?.status === 'loading'; turn += 1)
      await settle();
  });
  const session = () => {
    assert.ok(shown);
    return shown;
  };
  assert.equal(session().status, 'signed-in');
  assert.equal(session().confirmed, false);
  return {
    session,
    open: (accountId: string) =>
      act(async () => {
        answer.resolve({
          data: accountOf(accountId),
          error: undefined,
          request: new Request('https://notes.example.test/api/account'),
          response: new Response(),
        });
        for (let turn = 0; turn < 10; turn += 1) await settle();
      }),
    fail: (status: number) =>
      act(async () => {
        answer.resolve({
          data: undefined,
          error: {
            type: 'about:blank',
            title: 'Refused',
            status,
            code: 'refused',
            requestId: 'one',
          },
          request: new Request('https://notes.example.test/api/account'),
          response: new Response(null, { status }),
        });
        for (let turn = 0; turn < 10; turn += 1) await settle();
      }),
  };
}

for (const status of [403, 404, 408, 429, 502])
  await test(`a late ${status} keeps the person in the notes of the device`, async (t) => {
    const tab = await openFromDevice(t);
    await tab.fail(status);
    assert.equal(tab.session().status, 'signed-in');
    assert.equal(tab.session().account?.accountId, 'a');
    assert.equal(tab.session().confirmed, false);
    assert.equal(tab.session().error, null);
    assert.equal(tab.session().ended, false);
  });

for (const [status, expected] of [
  [200, 'signed-in'],
  [401, 'signed-out'],
] as const)
  await test(`a start with a ${status} and no account is ${expected}`, async (t) => {
    // The logger reads the build mode, which only the bundler sets.
    t.mock.method(webLogger, 'emit', () => {});
    page.localStorage.setItem(
      'notesapp.cached-account',
      JSON.stringify({
        accountId: 'a',
        preferences: { appearance: 'system' },
      }),
    );
    const read = Promise.resolve<Awaited<AccountRead>>({
      data: undefined,
      error: {
        type: 'about:blank',
        title: 'No account',
        status: status === 200 ? 0 : status,
        code: 'no_account',
        requestId: '',
      },
      request: new Request('https://notes.example.test/api/account'),
      response: new Response(null, { status }),
    });
    let shown: ReturnType<typeof useSessionLoader> | null = null;
    function Page(): ReactNode {
      shown = useSessionLoader(0, read);
      return null;
    }
    const session = () => {
      assert.ok(shown);
      return shown;
    };
    const root = createRoot(document.createElement('div'));
    t.after(() => act(async () => root.unmount()));
    await act(async () => root.render(createElement(Page)));
    await act(async () => {
      for (let turn = 0; turn < 50 && session().status === 'loading'; turn += 1)
        await settle();
    });
    assert.equal(session().status, expected);
    assert.equal(session().confirmed, false);
    assert.equal(session().error, null);
  });

await test('a late 401 goes to sign-in', async (t) => {
  const tab = await openFromDevice(t);
  await tab.fail(401);
  assert.equal(tab.session().status, 'signed-out');
  assert.equal(tab.session().ended, true);
  assert.equal(page.localStorage.getItem('notesapp.cached-account'), null);
});

await test('the account of the device counts as confirmed only after the server named it', async (t) => {
  const tab = await openFromDevice(t);
  assert.equal(isConfirmedAccount('a'), false);
  const settings = accountOf('a').preferences;
  const other = { ...settings, appearance: 'dark' as const };
  const adopt = () =>
    act(async () => {
      tab.session().adoptPreferences(other);
      tab.session().adoptProfileName('Other');
    });
  await adopt();
  assert.equal(tab.session().account?.preferences.appearance, 'system');
  assert.notEqual(tab.session().account?.name, 'Other');
  assert.doesNotMatch(
    page.localStorage.getItem('notesapp.cached-account') ?? '',
    /dark|Other/,
  );
  await tab.open('a');
  assert.equal(tab.session().confirmed, true);
  assert.equal(isConfirmedAccount('a'), true);
  assert.equal(isConfirmedAccount('b'), false);
  await adopt();
  assert.equal(tab.session().account?.preferences.appearance, 'dark');
  assert.equal(tab.session().account?.name, 'Other');
});

for (const late of ['401', 'account a'])
  await test(`a first answer of ${late} after a newer read changes nothing`, async (t) => {
    t.mock.method(globalThis, 'fetch', async () =>
      Response.json(accountOf('b')),
    );
    configureClient('https://notes.example.test', undefined);
    const tab = await openFromDevice(t);
    await act(async () => {
      tab.session().recheck();
      for (
        let turn = 0;
        turn < 100 && tab.session().account?.accountId !== 'b';
        turn += 1
      )
        await settle();
    });
    assert.equal(tab.session().account?.accountId, 'b');
    await (late === '401' ? tab.fail(401) : tab.open('a'));
    assert.equal(tab.session().account?.accountId, 'b');
    assert.equal(tab.session().status, 'signed-in');
  });

for (const [name, key, answer] of [
  ['out', 'none', 'signed-out'],
  ['in to another account', 'b', 'signed-in'],
] as const)
  await test(`a first answer from before another tab signed ${name} is read again`, async (t) => {
    t.mock.method(globalThis, 'fetch', async () =>
      answer === 'signed-in'
        ? Response.json(accountOf('b'))
        : Response.json({}, { status: 401 }),
    );
    configureClient('https://notes.example.test', undefined);
    const tab = await openFromDevice(t);
    page.localStorage.setItem('notesapp.open-account', key);
    page.localStorage.removeItem('notesapp.cached-account');
    await tab.open('a');
    assert.equal(tab.session().status, answer);
    assert.equal(
      tab.session().account?.accountId,
      answer === 'signed-in' ? 'b' : undefined,
    );
    assert.equal(tab.session().ended, false);
    assert.equal(page.localStorage.getItem('notesapp.open-account'), key);
  });

await test('a session that ends while the person works says so', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({}, { status: 401 }),
  );
  configureClient('https://notes.example.test', undefined);
  const tab = await openFromDevice(t);
  await tab.open('a');
  await act(async () => {
    tab.session().recheck();
    for (
      let turn = 0;
      turn < 100 && tab.session().status === 'signed-in';
      turn += 1
    )
      await settle();
  });
  assert.equal(tab.session().status, 'signed-out');
  assert.equal(tab.session().ended, true);
});
