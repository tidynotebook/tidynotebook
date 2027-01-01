/** Each place of the application that shows the version of the page. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { SessionContext, type SessionValue } from '../app/session-context.ts';
import { readCachedAccount } from '../lib/cached-account.ts';

const window = new Window({ url: 'http://localhost/' });
const matchMedia = () => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
});
Object.assign(window, { matchMedia });
Object.assign(globalThis, {
  window,
  document: window.document,
  Element: window.Element,
  Event: window.Event,
  HTMLElement: window.HTMLElement,
  MutationObserver: window.MutationObserver,
  Node: window.Node,
  matchMedia,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  getComputedStyle: window.getComputedStyle.bind(window),
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import('react-dom/client');
const { AccountMenu } = await import('./account-menu.tsx');
const { RouteBoundary } = await import('./route-error.tsx');
const { webLogger } = await import('../logging.ts');
const { SettingsVersion } =
  await import('../features/accounts/settings-version.tsx');
const { SettingsModal } =
  await import('../features/accounts/account-settings.tsx');

const version = '0.39.0+main.f42ca30f';
document.documentElement.dataset['version'] = version;

async function draw(t: TestContext, content: ReactNode): Promise<Element> {
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  t.after(async () => {
    await act(async () => root.unmount());
    place.remove();
  });
  await act(async () => root.render(content));
  return place;
}

await test('Settings shows the version, and a press copies it', async (t) => {
  const copied: string[] = [];
  t.mock.getter(globalThis, 'navigator', () => ({
    clipboard: { writeText: async (text: string) => void copied.push(text) },
  }));
  const place = await draw(t, createElement(SettingsVersion));
  const button = place.querySelector('button');
  assert.equal(button?.textContent, `Version ${version}`);
  await act(async () => button.click());
  assert.deepEqual(copied, [version]);
  assert.equal(button.textContent, 'Copied');
});

await test('the list of Settings ends with the version', async (t) => {
  t.mock.method(globalThis, 'fetch', () => new Promise(() => {}));
  const session: SessionValue = {
    status: 'signed-in',
    account: readCachedAccount(
      JSON.stringify({
        accountId: 'me',
        preferences: { appearance: 'system' },
      }),
    ),
    error: null,
    confirmed: true,
    ended: false,
    refresh: () => {},
    recheck: () => {},
    signOut: () => Promise.resolve(),
    adoptPreferences: () => {},
    adoptProfileName: () => {},
  };
  await draw(
    t,
    createElement(
      MemoryRouter,
      null,
      createElement(
        SessionContext.Provider,
        { value: session },
        createElement(SettingsModal, {
          workspaceId: 'notes',
          initial: 'M',
          value: '',
          onChoose: () => {},
          onClose: () => {},
          returnFocus: undefined,
          onImport: undefined,
        }),
      ),
    ),
  );
  const navigation = document.querySelector('.ui-settings-navigation');
  assert.equal(navigation?.lastElementChild?.textContent, `Version ${version}`);
});

await test('a second copy shows its result for the full time', async (t) => {
  t.mock.getter(globalThis, 'navigator', () => ({
    clipboard: { writeText: async () => {} },
  }));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(window, 'setTimeout', globalThis.setTimeout);
  t.mock.method(window, 'clearTimeout', globalThis.clearTimeout);
  const place = await draw(t, createElement(SettingsVersion));
  const button = place.querySelector('button');
  await act(async () => button?.click());
  await act(async () => t.mock.timers.tick(1900));
  await act(async () => button?.click());
  await act(async () => t.mock.timers.tick(1900));
  assert.equal(button?.textContent, 'Copied');
  await act(async () => t.mock.timers.tick(100));
  assert.equal(button.textContent, `Version ${version}`);
});

await test('the account menu ends with the version', async (t) => {
  const place = await draw(
    t,
    createElement(AccountMenu, {
      portal: {
        open: async () => {},
        busy: false,
        busyText: '',
        error: '',
        reset: () => {},
      },
      openSettings: () => {},
      openShortcuts: () => {},
      signOut: () => {},
      isSigningOut: false,
    }),
  );
  await act(async () => place.querySelector('button')?.click());
  assert.ok(document.querySelector('app-version'));
});

await test('a page that did not load shows the version', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(webLogger, 'emit', () => {});
  const Broken = (): never => {
    throw new Error('Importing a module script failed.');
  };
  const place = await draw(
    t,
    createElement(
      MemoryRouter,
      null,
      createElement(RouteBoundary, {
        scope: 'page',
        children: createElement(Broken),
      }),
    ),
  );
  assert.match(place.textContent, /This page did not load/);
  assert.ok(place.querySelector('app-version'));
});
