import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import type { getAccount } from '@tidynotebook/api-client';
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
  });

await test('a late 401 goes to sign-in', async (t) => {
  const tab = await openFromDevice(t);
  await tab.fail(401);
  assert.equal(tab.session().status, 'signed-out');
  assert.equal(page.localStorage.getItem('notesapp.cached-account'), null);
});
