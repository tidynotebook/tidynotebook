/** The focus in the choice windows of Settings while a choice is saved. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, useContext, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { configureClient } from '@tidynotebook/api-client';
import { SessionContext } from '../../app/session-context.ts';
import { readCachedAccount } from '../../lib/cached-account.ts';
import { GeneralSettings } from './general-settings.tsx';
import { TaskSettings } from './task-settings.tsx';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  localStorage: page.localStorage,
  sessionStorage: page.sessionStorage,
  Event: page.Event,
  Node: page.Node,
  Element: page.Element,
  HTMLElement: page.HTMLElement,
  MutationObserver: page.MutationObserver,
  ResizeObserver: page.ResizeObserver,
  getComputedStyle: page.getComputedStyle.bind(page),
  matchMedia: page.matchMedia.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const account = readCachedAccount(
  JSON.stringify({ accountId: 'me', preferences: { appearance: 'system' } }),
);

for (const [name, Settings, row, next] of [
  ['Automatic reminder', TaskSettings, 'Automatic reminder', '30'],
  ['Open first', GeneralSettings, 'Open first', 'notes'],
] as const)
  await test(`${name} keeps the focus during a save and after a failed one`, async (t) => {
    let writes = 0;
    let fail = (): void => {};
    t.mock.method(globalThis, 'fetch', (request: Request) => {
      if (request.method === 'GET')
        return Promise.resolve(Response.json({}, { status: 404 }));
      writes += 1;
      return new Promise((_, reject) => {
        fail = () => reject(new TypeError('No connection'));
      });
    });
    configureClient('https://notes.example.test', undefined);
    assert.ok(account);
    function App(): ReactNode {
      const session = useContext(SessionContext);
      return createElement(
        SessionContext.Provider,
        {
          value: { ...session, status: 'signed-in', account, confirmed: true },
        },
        createElement(Settings),
      );
    }
    const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
    const root = createRoot(
      document.body.appendChild(document.createElement('div')),
    );
    t.after(() => act(async () => root.unmount()));
    await act(async () => {
      root.render(createElement(MemoryRouter, null, createElement(App)));
      await settled();
    });
    const button = [...document.querySelectorAll('button')].find((item) =>
      item.textContent.includes(row),
    );
    assert.ok(button);
    await act(async () => {
      button.click();
      await settled();
    });
    const select = document.querySelector('select');
    assert.ok(select);
    const choose = () =>
      act(async () => {
        select.value = next;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await settled();
      });
    select.focus();
    await choose();
    assert.equal(writes, 1);
    assert.equal(select.matches(':disabled'), false);
    assert.equal(select.closest('fieldset'), null);
    assert.equal(select.getAttribute('aria-disabled'), 'true');
    assert.ok(document.activeElement === select);
    await choose();
    assert.equal(writes, 1, 'a second choice during the save does nothing');
    await act(async () => {
      fail();
      await settled();
    });
    assert.match(document.body.textContent, /did not change\. Try again/);
    assert.equal(select.getAttribute('aria-disabled'), 'false');
    assert.ok(document.activeElement === select);
    await choose();
    assert.equal(writes, 2, 'the choice works again');
  });
