/** An uploaded image that waits while the person loses the right to write. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { imageQueue, type ImageEditor } from './image-queue.ts';
import { useImageUpload } from './image-upload.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

for (const [reason, now, expected] of [
  [
    'the person can only read now',
    { readOnly: true, inputBlocked: true },
    { problem: 'You can only read this note.', canRetry: true },
  ],
  [
    'the note only waits for an update',
    { readOnly: false, inputBlocked: true },
    null,
  ],
] as const)
  await test(`an image that waits gets the right answer when ${reason}`, async (t) => {
    const opened: ImageEditor[] = [];
    t.mock.method(imageQueue, 'open', (_: unknown, editor: ImageEditor) => {
      opened.push(editor);
      return () => {};
    });
    const dom = page.document.createElement('div');
    const view = { composing: true, dom, state: { readOnly: false } };
    const fixed = {
      source: { store: {}, accountId: 'a', workspaceId: 'w', fileId: 'f' },
      viewRef: { current: view },
      pathRef: { current: 'Plan.md' },
      screen: {},
    };
    function Note(access: { readOnly: boolean; inputBlocked: boolean }): null {
      // @ts-expect-error The image waits, so it needs no other part of the note.
      useImageUpload({ ...fixed, ...access });
      return null;
    }
    // @ts-expect-error The document of the test is no document of the browser.
    const root = createRoot(page.document.createElement('div'));
    t.after(() => act(async () => root.unmount()));
    const show = (access: { readOnly: boolean; inputBlocked: boolean }) =>
      act(async () => root.render(createElement(Note, access)));
    await show({ readOnly: false, inputBlocked: false });
    const answer = opened[0]?.insert(
      { path: 'a.png', revisionId: 'r', name: 'a.png' },
      { place: null, replaces: 0 },
    );
    view.state.readOnly = true;
    await show(now);
    assert.deepEqual(await answer, expected);
  });
