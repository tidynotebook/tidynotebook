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

for (const [other, path, ended, reads] of [
  ['signs in', '/login', false, 1],
  ['signs in', '/invitations', false, 0],
  ['signs in', '/sign-up', true, 0],
  ['signs out', '/login', true, 1],
  ['signs out', '/login', false, 0],
] as const)
  await test(`another tab ${other}, and ${path} reads ${String(reads)} times, ended: ${String(ended)}`, async (t) => {
    page.happyDOM.setURL(page.location.origin + path);
    let refreshed = 0;
    const refresh = () => {
      refreshed += 1;
    };
    const session = {
      status: 'signed-out',
      account: null,
      ended,
      invalidate: () => {},
    } as const;
    function Page() {
      useOpenAccount(session, refresh);
      return null;
    }
    const root = createRoot(document.createElement('div'));
    t.after(() => act(async () => root.unmount()));
    await act(async () => root.render(createElement(Page)));
    page.localStorage.clear();
    if (other === 'signs in')
      page.localStorage.setItem(
        'notesapp.cached-account',
        JSON.stringify({ accountId: 'a' }),
      );
    page.dispatchEvent(
      new page.StorageEvent('storage', { key: openAccountKey }),
    );
    assert.equal(refreshed, reads);
  });
