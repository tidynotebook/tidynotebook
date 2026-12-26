import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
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

const intervals = new Set<() => void>();
Object.defineProperty(page, 'setInterval', {
  value: (run: () => void) => {
    intervals.add(run);
    return run;
  },
});
Object.defineProperty(page, 'clearInterval', {
  value: (run: () => void) => intervals.delete(run),
});

/** Draws the part for an account, and waits for its requests. */
function openPart(t: TestContext, tasks: object | undefined) {
  const account = readCachedAccount(
    JSON.stringify({
      accountId: 'a',
      preferences: { appearance: 'system', tasks },
    }),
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
  const settled = async () => {
    for (let turn = 0; turn < 10; turn += 1)
      await new Promise((resolve) => setImmediate(resolve));
  };
  const show = (confirmed: boolean) =>
    act(async () => {
      root.render(createElement(Page, { confirmed }));
      await settled();
    });
  const minute = () =>
    act(async () => {
      for (const run of [...intervals]) run();
      await settled();
    });
  return { show, minute };
}

await test('the time zone goes to the account only after the server confirmed it', async (t) => {
  const sent: string[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    sent.push(request.url);
    return Response.json({ channels: [] });
  });
  configureClient('https://notes.example.test', undefined);
  const { show } = openPart(t, undefined);
  await show(false);
  assert.equal(sent.length, 0);
  await show(true);
  assert.ok(sent.some((url) => url.endsWith('/preferences')));
});

await test('an open app tells the account that the device moved to another zone', async (t) => {
  const zone = process.env.TZ;
  t.after(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  process.env.TZ = 'Europe/Paris';
  const sent: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    if (request.url.endsWith('/preferences')) sent.push(await request.json());
    return Response.json({ channels: [] });
  });
  configureClient('https://notes.example.test', undefined);
  const { show, minute } = openPart(t, {
    timeZone: 'Europe/Paris',
    timeZoneAutomatic: true,
    version: 4,
  });
  await show(true);
  await minute();
  assert.deepEqual(sent, []);
  process.env.TZ = 'Asia/Tokyo';
  await minute();
  assert.deepEqual(sent, [
    { tasks: { deviceTimeZone: 'Asia/Tokyo', version: 4 } },
  ]);
});
