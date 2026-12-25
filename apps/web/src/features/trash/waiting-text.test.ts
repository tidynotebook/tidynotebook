import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { startDocument } from '@tidynotebook/storage-browser';
import type { LocalStore } from '@tidynotebook/sync';
import { WaitingText } from './waiting-text.tsx';

const page = new Window();
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

function isStore(value: unknown): value is LocalStore {
  return typeof value === 'object';
}

async function show(t: TestContext, hasWords: boolean) {
  const copied: string[] = [];
  let mayCopy = true;
  Object.defineProperty(page.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        if (!mayCopy) throw new Error('refused');
        copied.push(text);
      },
    },
  });
  const store: unknown = {
    subscribe: () => () => {},
    waitingWords: async (
      _account: string,
      _workspace: string,
      fileIds: readonly string[],
    ) =>
      hasWords
        ? fileIds.map((fileId) => ({ fileId, sendsAtStart: false }))
        : [],
    readNoteDocument: async () => ({
      bytes: startDocument('Text mine'),
      epoch: 1,
    }),
  };
  assert.ok(isStore(store));
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  t.after(() => act(async () => root.unmount()));
  await act(async () => {
    root.render(
      createElement(WaitingText, {
        store,
        accountId: 'me',
        workspaceId: 'area',
        fileId: 'note',
      }),
    );
    // The first read loads the code of the documents.
    await import('../../lib/trash-words.ts');
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return {
    host,
    copied,
    refuseCopy: () => {
      mayCopy = false;
    },
    copy: () =>
      act(async () => {
        host.querySelector('button')?.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }),
  };
}

await test('the text that was not sent can be read and copied', async (t) => {
  const { host, copied, copy } = await show(t, true);
  assert.match(host.textContent, /This device has text that was not sent/);
  assert.match(host.textContent, /Text mine/);
  await copy();
  assert.deepEqual(copied, ['Text mine']);
  assert.match(host.textContent, /Copied/);
});

await test('a copy that the browser refuses says what to do', async (t) => {
  const { host, refuseCopy, copy } = await show(t, true);
  refuseCopy();
  await copy();
  assert.match(host.textContent, /The text was not copied/);
});

await test('a note with no such text shows nothing', async (t) => {
  const { host } = await show(t, false);
  assert.equal(host.textContent, '');
});
