import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { createFactStore, sameMembers } from '../../lib/fact-store.ts';
import type { NoteSaveReport } from '../../lib/save-state.ts';
import {
  type LiveStatus,
  NoteSaveContext,
  type NoteSaveChannel,
} from './note-save-context.ts';
import { SaveProblemControl } from './save-problem.tsx';

const page = new Window({ url: 'https://notes.example/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const failed: NoteSaveReport = {
  pendingSave: true,
  localWriteFailed: true,
  localWritePending: true,
  lastSavedAt: null,
};
const channel: NoteSaveChannel = {
  report: createFactStore<NoteSaveReport | null>(failed, sameMembers),
  connection: createFactStore<LiveStatus | null>(null, Object.is),
  flushDraft: () => Promise.resolve(),
  flushDraftForHandoff: () => Promise.resolve(),
  registerDraftFlush: () => () => {},
};

await test('a phone shows the mark of a save problem, and a screen reader its words', async () => {
  const element = page.document.createElement('div');
  // @ts-expect-error The document of the test is no document of the browser.
  const root = createRoot(element);
  const control = createElement(SaveProblemControl, {
    workspaceId: 'area',
    onCopyText: () => {},
  });
  await act(async () =>
    root.render(
      createElement(NoteSaveContext.Provider, { value: channel }, control),
    ),
  );
  const button = element.querySelector('button');
  assert.equal(button?.textContent, 'Not saved');
  assert.match(
    button.querySelector('svg')?.getAttribute('class') ?? '',
    /md:hidden/,
  );
  assert.equal(
    [...button.querySelectorAll('span')].at(-1)?.className,
    'max-md:sr-only',
  );
  await act(async () => root.unmount());
});
