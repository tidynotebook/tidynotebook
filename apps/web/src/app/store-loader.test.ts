import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { readCachedAccount } from '../lib/cached-account.ts';
import { clearOtherAccounts, useIdleAccountReset } from './store-loader.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  localStorage: page.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

await test('a late removal leaves the data of an account that another tab opened', async () => {
  const cleared: (string | null)[] = [];
  const openNow = (accountId: string) =>
    page.localStorage.setItem(
      'notesapp.cached-account',
      JSON.stringify({ accountId }),
    );
  /** A store whose code loads while another tab opens an account. */
  const storeDuring = (load: () => void) => ({
    clearIdleAccounts: async (
      accountId: string | null,
      stillSignedIn?: () => boolean,
    ) => {
      await Promise.resolve();
      load();
      if (stillSignedIn?.() === true) cleared.push(accountId);
      return [];
    },
  });
  openNow('a');
  await clearOtherAccounts(
    storeDuring(() => openNow('b')),
    'a',
  );
  assert.deepEqual(cleared, []);
  await clearOtherAccounts(
    storeDuring(() => openNow('a')),
    'a',
  );
  await clearOtherAccounts(
    storeDuring(() => page.localStorage.clear()),
    'a',
  );
  assert.deepEqual(cleared, ['a', 'a']);
});

await test('the data of other accounts stays until the server confirms the account', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const cleared: (string | null)[] = [];
  const isStore = (value: unknown): value is LocalStore =>
    typeof value === 'object';
  const store: unknown = {
    clearIdleAccounts: async (accountId: string | null) => {
      cleared.push(accountId);
      return [];
    },
  };
  assert.ok(isStore(store));
  const localStore = store;
  const account = readCachedAccount(
    JSON.stringify({ accountId: 'a', preferences: { appearance: 'system' } }),
  );
  function Page({ confirmed }: { readonly confirmed: boolean }): ReactNode {
    useIdleAccountReset(localStore, { account, confirmed });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  const show = async (confirmed: boolean) => {
    await act(async () => root.render(createElement(Page, { confirmed })));
    t.mock.timers.tick(10_000);
  };
  await show(false);
  assert.deepEqual(cleared, []);
  await show(true);
  assert.deepEqual(cleared, ['a']);
});
