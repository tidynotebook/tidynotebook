import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import type { Preferences } from '@tidynotebook/api-client';
import { readCachedAccount } from '../lib/cached-account.ts';
import { showAccount, startClient } from './shown-account.ts';
import { useThemeLoader } from './theme-loader.ts';
import type { ThemeValue } from './theme-context.ts';

const page = new Window({ url: 'https://notes.example' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

await test('a change of light or dark leaves out a family that the account did not prove', async (t) => {
  const sent: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    sent.push(await request.json());
    return Response.json({});
  });
  startClient('https://notes.example');
  page.localStorage.setItem('notesapp.theme-family', 'custom-gone');
  const account = readCachedAccount(
    JSON.stringify({ accountId: 'me', preferences: { appearance: 'system' } }),
  );
  assert.ok(account);
  let theme: ThemeValue | null = null;
  function Page({
    stored,
  }: {
    readonly stored: Preferences | null;
  }): ReactNode {
    theme = useThemeLoader(stored);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  t.after(() => act(async () => root.unmount()));
  const show = (stored: Preferences | null) =>
    act(async () => {
      root.render(createElement(Page, { stored }));
      await import('./theme-painter.ts');
    });
  const syncError = (): string | null => {
    assert.ok(theme);
    return theme.syncError;
  };
  const choose = (choice: 'light' | 'dark') =>
    act(async () => {
      assert.ok(theme);
      theme.setChoice(choice);
      await new Promise((resolve) => setImmediate(resolve));
    });

  await show(null);
  await choose('dark');
  assert.deepEqual(sent, [{ appearance: 'dark' }]);
  assert.equal(
    page.localStorage.getItem('notesapp.theme-family'),
    'custom-gone',
  );
  await show(account.preferences);
  await choose('light');
  assert.deepEqual(sent[1], { appearance: 'light', themeFamily: 'default' });

  t.after(() => showAccount(null));
  const seen = { accountId: 'me', recheck: () => {} };
  showAccount({ ...seen, confirmed: false });
  await choose('dark');
  assert.equal(sent.length, 2);
  assert.equal(page.localStorage.getItem('notesapp.theme'), 'dark');
  assert.match(syncError() ?? '', /not on your account yet/);
  showAccount({ ...seen, confirmed: true });
  await choose('light');
  assert.equal(sent.length, 3);
  assert.equal(syncError(), null);
});
