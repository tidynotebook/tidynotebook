/** The offline sign of a phone, as the status of the sidebar draws it. */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createFactStore } from '../lib/fact-store.ts';
import {
  offlineNoteLine,
  offlineSignDelayMs,
  offlineWordsMs,
} from '../lib/offline-sign.ts';
import type { SyncState } from '../lib/sync-state.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  HTMLElement: page.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
const { SyncContext } = await import('../app/sync-context.ts');
const { currentFreshness } = await import('../lib/freshness.ts');
const { freeInput } = await import('../lib/input-hold.ts');
const { NoteSaveContext } =
  await import('../features/editor/note-save-context.ts');
const { SidebarStatus } = await import('./sidebar-status.tsx');

/** Draws the status beside the button of the header, and answers what shows. */
async function open(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const holder = page.document.createElement('div');
  const slot = page.document.createElement('span');
  const button = page.document.createElement('button');
  slot.append(button);
  page.document.body.append(slot, holder);
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(holder);
  t.after(async () => {
    await act(async () => root.unmount());
    slot.remove();
    holder.remove();
  });
  const channel = {
    report: createFactStore(null, Object.is),
    connection: createFactStore('Reconnecting' as const, Object.is),
    flushDraft: () => Promise.resolve(),
    flushDraftForHandoff: () => Promise.resolve(),
    registerDraftFlush: () => () => {},
  };
  const show = (state: SyncState) =>
    act(async () =>
      root.render(
        createElement(
          NoteSaveContext.Provider,
          // @ts-expect-error The status reads only these facts of the note.
          { value: channel },
          createElement(
            SyncContext.Provider,
            {
              value: {
                state,
                noteName: null,
                requestSync: () => {},
                freshness: currentFreshness,
                inputHold: freeInput,
              },
            },
            createElement(SidebarStatus, {
              workspaceId: 'one',
              footerRef: { current: null },
              // @ts-expect-error The button of the test is no browser element.
              opener: { current: button },
            }),
          ),
        ),
      ),
    );
  const wait = (ms: number) => act(async () => t.mock.timers.tick(ms));
  return { button, slot, holder, show, wait };
}

await test('a phone shows the sign while sync waits for the connection', async (t) => {
  const { button, slot, holder, show, wait } = await open(t);
  await show({ kind: 'in-step' });
  const region = slot.querySelector('[role=status]');
  assert.notEqual(region, null, 'the region is there before its words');
  await wait(offlineSignDelayMs);
  assert.equal(button.querySelector('svg'), null);
  assert.match(holder.textContent, /Reconnecting/);

  await show({ kind: 'waiting' });
  assert.match(holder.textContent, new RegExp(offlineNoteLine));
  assert.equal(button.querySelector('svg'), null, 'not before the delay');
  await wait(offlineSignDelayMs);
  assert.notEqual(button.querySelector('svg'), null);
  assert.equal(slot.querySelector('[role=status]'), region);
  assert.equal(region?.textContent, offlineNoteLine);
  await wait(offlineWordsMs);
  assert.equal(region?.textContent, '', 'the words are heard one time');
  const id = button.getAttribute('aria-describedby') ?? '';
  assert.equal(page.document.getElementById(id)?.textContent, offlineNoteLine);

  await show({ kind: 'in-step' });
  assert.equal(button.querySelector('svg'), null);
  assert.equal(region?.textContent, '');
  assert.equal(button.hasAttribute('aria-describedby'), false);
});
