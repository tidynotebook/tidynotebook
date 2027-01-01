import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { leaveAccount } from '../../app/kept-account.ts';
import { StoreContext } from '../../app/store-context.ts';

const page = new Window({ url: 'https://notes.example.test/login' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  localStorage: page.localStorage,
  HTMLElement: page.HTMLElement,
  Event: page.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
const { RemovalRefused } = await import('./removal-refused.tsx');
const { noteRefusedRemoval, refusedRemoval } =
  await import('../../app/refused-removal.ts');

const isStore = (store: unknown): store is LocalStore =>
  typeof store === 'object' && store !== null && 'clearPrivateData' in store;

const isShown = () =>
  document.body.textContent.includes('did not remove all of your data');

/** Shows the message of the sign-in page with a store that answers `clear`. */
async function openSignIn(clear: (accountId: string) => Promise<void>) {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const root = createRoot(host);
  const store: unknown = { clearPrivateData: clear };
  assert.ok(isStore(store));
  await act(async () =>
    root.render(
      createElement(
        StoreContext.Provider,
        { value: { origin: page.location.origin, store, error: null } },
        createElement(RemovalRefused),
      ),
    ),
  );
  return {
    press: (label: string) =>
      act(async () => {
        const button = [...document.querySelectorAll('button')].find(
          ({ textContent }) => textContent === label,
        );
        assert.ok(button);
        button.click();
        await new Promise((resolve) => setTimeout(resolve, 20));
      }),
    close: () => act(async () => root.unmount()),
  };
}

await test('the message comes after the sign-in page opened and stays until a try removes the data', async () => {
  page.localStorage.clear();
  leaveAccount(true);
  const cleared: string[] = [];
  let isRefused = true;
  const clear = (accountId: string) => {
    cleared.push(accountId);
    return isRefused
      ? Promise.reject(new Error('Refused.'))
      : Promise.resolve();
  };
  const signIn = await openSignIn(clear);
  assert.equal(isShown(), false);
  await act(async () => noteRefusedRemoval('a'));
  assert.ok(isShown());
  await signIn.press('Try again');
  assert.ok(isShown());
  isRefused = false;
  await signIn.press('Try again');
  assert.equal(isShown(), false);
  assert.deepEqual(cleared, ['a', 'a']);
  assert.equal(page.localStorage.getItem('notesapp.open-account'), 'ends');
  await signIn.close();
});

await test('a reload shows the message again until the person closes it', async () => {
  page.localStorage.clear();
  leaveAccount(true);
  noteRefusedRemoval('a');
  await (await openSignIn(() => Promise.resolve())).close();
  const signIn = await openSignIn(() => Promise.resolve());
  assert.ok(isShown());
  await signIn.press('Close');
  assert.equal(isShown(), false);
  assert.equal(refusedRemoval(), null);
  await signIn.close();
});
