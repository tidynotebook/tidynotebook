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
const { SavedNoteText } = await import('./saved-note-text.tsx');

const text = [
  '# One',
  '',
  '###### Six',
  '',
  '```sh',
  '# install',
  '```',
  '',
  'Text # no heading',
].join('\n');

await test('the saved text has the lines and the headings of the editor, with no sign', () => {
  const place = document.createElement('div');
  document.body.append(place);
  const root = createRoot(place);
  act(() =>
    root.render(
      createElement(SavedNoteText, {
        note: { accountId: 'a', workspaceId: 'w', fileId: 'f' },
        path: 'One.md',
        text,
        onOpenLink: () => {},
      }),
    ),
  );
  const lines = [...place.querySelectorAll('.cm-line')];
  assert.equal(lines.length, text.split('\n').length);
  const headings = lines.filter((line) => line.matches('.cm-np-heading'));
  assert.deepEqual(
    headings.map((line) => [
      /cm-np-h\d/.exec(line.className)?.[0],
      line.textContent,
    ]),
    [
      ['cm-np-h1', 'One'],
      ['cm-np-h6', 'Six'],
    ],
  );
  const content = place.querySelector('.cm-content');
  assert.equal(content?.getAttribute('contenteditable'), 'false');
  act(() => root.unmount());
  assert.equal(place.childElementCount, 0);
});
