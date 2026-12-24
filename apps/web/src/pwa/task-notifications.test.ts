import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useContext } from 'react';
import { configureClient } from '@tidynotebook/api-client';
import { SessionContext } from '../app/session-context.ts';
import { readCachedAccount } from '../lib/cached-account.ts';
import TaskNotifications from './task-notifications.tsx';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  localStorage: page.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

await test('the time zone goes to the account only after the server confirmed it', async (t) => {
  const sent: string[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    sent.push(request.url);
    return Response.json({ channels: [] });
  });
  configureClient('https://notes.example.test', undefined);
  const account = readCachedAccount(
    JSON.stringify({ accountId: 'a', preferences: { appearance: 'system' } }),
  );
  assert.ok(account);
  const shownAccount = account;
  function Page({ confirmed }: { readonly confirmed: boolean }) {
    const session = useContext(SessionContext);
    return createElement(
      SessionContext.Provider,
      {
        value: {
          ...session,
          status: 'signed-in',
          account: shownAccount,
          confirmed,
        },
      },
      createElement(TaskNotifications),
    );
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  const show = (confirmed: boolean) =>
    act(async () => {
      root.render(createElement(Page, { confirmed }));
      for (let turn = 0; turn < 10; turn += 1)
        await new Promise((resolve) => setImmediate(resolve));
    });
  await show(false);
  assert.equal(sent.length, 0);
  await show(true);
  assert.ok(sent.some((url) => url.endsWith('/preferences')));
});
