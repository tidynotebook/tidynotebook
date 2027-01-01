import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';

const page = new Window({ url: 'https://notes.example.test/' });
page.document.write('<!doctype html><body></body>');
for (const name of Object.getOwnPropertyNames(page))
  if (!(name in globalThis))
    Object.defineProperty(globalThis, name, {
      get: () => Reflect.get(page, name),
      configurable: true,
    });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
const { createEditor } = await import('@tidynotebook/editor');
const { useNoteInput } = await import('./use-note-input.ts');
const { leaveCaret } = await import('./waiting-caret.ts');

const text = '# One\n\nSome **bold** words';
const bold = text.indexOf('bold');

/** Opens a note, and gives its caret and the signs that it shows. */
function openNote(): { readonly caret: number; readonly signs: string } {
  const place = document.createElement('div');
  document.body.append(place);
  const view = createEditor(place, text, () => {});
  const viewRef = { current: view };
  function Note(): null {
    useNoteInput({
      viewRef,
      fileId: 'f',
      workingCopyId: 'w',
      inputBlocked: false,
    });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(Note)));
  const signs = Array.from(
    view.contentDOM.querySelectorAll('.cm-np-marker'),
    ({ textContent }) => textContent,
  ).join(' ');
  const caret = view.state.selection.main.head;
  act(() => root.unmount());
  view.destroy();
  return { caret, signs };
}

await test('an editor that replaces the one in use keeps the caret and its signs', () => {
  leaveCaret({ fileId: 'f', at: bold });
  assert.deepEqual(openNote(), { caret: bold, signs: '** **' });
});

await test('a note that nobody worked in opens with no sign', () => {
  leaveCaret({ fileId: 'other', at: bold });
  assert.deepEqual(openNote(), { caret: 0, signs: '' });
});
