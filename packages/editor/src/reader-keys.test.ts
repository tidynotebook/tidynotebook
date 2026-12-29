/** A note that a person can only read, with each key of the editor. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { keymap, runScopeHandlers, type EditorView } from '@codemirror/view';
import { Window } from 'happy-dom';
import { createEditor, setEditorReadOnly } from './create-editor.ts';

const page = new Window({ url: 'https://notes.test/' });
Object.assign(globalThis, {
  window: page,
  document: page.document,
  MutationObserver: page.MutationObserver,
  ResizeObserver: page.ResizeObserver,
  KeyboardEvent: page.KeyboardEvent,
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  HTMLElement: page.HTMLElement,
  Element: page.Element,
  Node: page.Node,
});

const text = [
  '# Heading',
  '- one',
  '- [ ] task',
  '1. first',
  '> quote',
  '```js',
  'let a',
  '```',
  '| A | B |',
  '| --- | --- |',
  '| 1 | 2 |',
  'Text **bold** [link](https://example.com) #tag',
].join('\n');

function openNote(readOnly = true): EditorView {
  const parent = document.createElement('div');
  document.body.append(parent);
  return createEditor(parent, text, () => {}, { readOnly });
}

await test('no key changes a text that a person can only read', () => {
  const view = openNote();
  const start = view.state;
  const bindings = start.facet(keymap).flat();
  assert.ok(bindings.length > 100);
  const changed = new Set<string>();
  for (let row = 1; row <= start.doc.lines; row += 1)
    for (const { key, mac, run, shift } of bindings)
      for (const command of [run, shift]) {
        if (command === undefined) continue;
        const { from, to } = start.doc.line(row);
        view.dispatch({ selection: { anchor: from + 2, head: to } });
        command(view);
        if (view.state.doc.eq(start.doc)) continue;
        changed.add(String(key ?? mac));
        view.setState(start);
      }
  assert.deepEqual([...changed], []);
  view.destroy();
});

await test('Tab leaves a text that a person can only read', () => {
  const view = openNote();
  for (let at = 0; at <= text.length; at += 1) {
    view.dispatch({ selection: { anchor: at } });
    for (const shiftKey of [false, true]) {
      const key = new KeyboardEvent('keydown', { key: 'Tab', shiftKey });
      assert.equal(runScopeHandlers(view, key, 'editor'), false, String(at));
    }
  }
  view.destroy();
});

await test('a text takes the focus of the keyboard while nobody can change it', () => {
  const view = openNote();
  const { contentDOM } = view;
  assert.equal(contentDOM.getAttribute('tabindex'), '0');
  assert.equal(contentDOM.getAttribute('contenteditable'), 'false');
  assert.equal(contentDOM.getAttribute('aria-readonly'), 'true');
  setEditorReadOnly(view, false);
  assert.equal(contentDOM.getAttribute('tabindex'), null);
  assert.equal(contentDOM.getAttribute('aria-readonly'), null);
  assert.equal(contentDOM.getAttribute('contenteditable'), 'true');
  view.destroy();
});
