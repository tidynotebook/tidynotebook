import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { openAccountKey } from './kept-account.ts';
import { useOpenAccount } from './open-account.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

for (const [path, reads] of [
  ['/login', 1],
  ['/invitations', 0],
  ['/sign-up', 0],
] as const)
  await test(`a sign-in in another tab reads the account ${String(reads)} times on ${path}`, async (t) => {
    page.happyDOM.setURL(page.location.origin + path);
    let refreshed = 0;
    const refresh = () => {
      refreshed += 1;
    };
    const session = {
      status: 'signed-out',
      account: null,
      invalidate: () => {},
    } as const;
    function Page() {
      useOpenAccount(session, refresh);
      return null;
    }
    const root = createRoot(document.createElement('div'));
    t.after(() => act(async () => root.unmount()));
    await act(async () => root.render(createElement(Page)));
    page.localStorage.setItem(
      'notesapp.cached-account',
      JSON.stringify({ accountId: 'a' }),
    );
    page.dispatchEvent(
      new page.StorageEvent('storage', { key: openAccountKey }),
    );
    assert.equal(refreshed, reads);
  });
