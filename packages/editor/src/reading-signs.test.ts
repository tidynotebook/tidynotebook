/** The signs of a note stay hidden until a person puts the caret in its text. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { Window } from 'happy-dom';
import { taskToggleAt } from './commands.ts';
import { createEditor } from './create-editor.ts';
import { showFoundPlace } from './found-place.ts';
import type { RichWidgetResolvers } from './widgets.ts';

const page = new Window({ url: 'https://notes.test/' });
Object.assign(globalThis, {
  window: page,
  document: page.document,
  MutationObserver: page.MutationObserver,
  ResizeObserver: page.ResizeObserver,
  KeyboardEvent: page.KeyboardEvent,
  MouseEvent: page.MouseEvent,
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  HTMLElement: page.HTMLElement,
  Element: page.Element,
  Node: page.Node,
});

const text = '# One\n\n- [ ] task\n\nSome **bold** words';
const bold = text.indexOf('bold');

function openNote(note = text, rich?: RichWidgetResolvers): EditorView {
  const parent = document.createElement('div');
  document.body.append(parent);
  return createEditor(parent, note, () => {}, { rich });
}

const signs = (view: EditorView): readonly string[] =>
  Array.from(
    view.contentDOM.querySelectorAll('.cm-np-marker'),
    ({ textContent }) => textContent,
  );

const press = (target: EventTarget, init: KeyboardEventInit): void => {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
  );
};

await test('a note that opens shows no sign, also with the focus of the application', () => {
  const view = openNote();
  assert.deepEqual(signs(view), []);
  view.focus();
  assert.equal(view.hasFocus, true);
  assert.deepEqual(signs(view), []);
  // The place of the last time, a heading of the outline and a found place.
  view.dispatch({ selection: { anchor: bold } });
  assert.deepEqual(signs(view), []);
  showFoundPlace(view, { from: bold, to: bold + 4 });
  assert.deepEqual(signs(view), []);
  const toggle = taskToggleAt(view.state, text.indexOf('task'));
  assert.ok(toggle !== null);
  view.dispatch(toggle);
  assert.deepEqual(signs(view), []);
  for (const key of ['Shift', 'Escape', 'Tab']) press(view.contentDOM, { key });
  press(view.contentDOM, { key: 's', ctrlKey: true });
  press(view.dom, { key: 'a' });
  assert.deepEqual(signs(view), []);
  view.destroy();
});

await test('a caret that moves, a selection and a typed letter show the signs', () => {
  const ways: readonly TransactionSpec[] = [
    { selection: { anchor: 2 }, userEvent: 'select' },
    {
      changes: { from: 2, insert: 'x' },
      selection: { anchor: 3 },
      userEvent: 'input.type',
    },
  ];
  for (const way of ways) {
    const view = openNote();
    view.dispatch(way);
    assert.deepEqual(signs(view), ['#']);
    view.destroy();
  }
});

await test('a key acts on the signs that it shows', () => {
  const view = openNote();
  view.focus();
  // The caret stands at the start already, so this key moves nothing.
  press(view.contentDOM, { key: 'ArrowLeft' });
  assert.equal(view.state.selection.main.head, 0);
  assert.deepEqual(signs(view), ['#']);
  view.destroy();
});

await test('a key directly after a tap leaves the caret of the tap', () => {
  const view = openNote();
  view.focus();
  const line = view.contentDOM.querySelectorAll('.cm-line')[4]?.firstChild;
  assert.ok(line != null);
  // A browser moves its caret first, and tells the editor of it later.
  const hold = (event: Event): void => event.stopImmediatePropagation();
  window.addEventListener('selectionchange', hold, true);
  const selection = document.getSelection();
  selection?.collapse(line, 2);
  press(view.contentDOM, { key: 'z' });
  assert.ok(selection?.focusNode === line);
  assert.equal(selection.focusOffset, 2);
  assert.deepEqual(signs(view), []);
  window.removeEventListener('selectionchange', hold, true);
  view.destroy();
});

await test('a press of the pointer shows the signs after it ends', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const view = openNote();
  view.dispatch({ selection: { anchor: 3 }, userEvent: 'select.pointer' });
  assert.deepEqual(signs(view), []);
  t.mock.timers.tick(250);
  assert.deepEqual(signs(view), ['#']);
  view.destroy();
});

await test('a lost focus keeps the signs, so no text moves', () => {
  const view = openNote();
  view.focus();
  view.dispatch({ selection: { anchor: bold }, userEvent: 'select' });
  assert.deepEqual(signs(view), ['**', '**']);
  view.contentDOM.blur();
  assert.equal(view.hasFocus, false);
  assert.deepEqual(signs(view), ['**', '**']);
  view.destroy();
});

await test('a tap at the place of the caret shows the signs', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const view = openNote();
  const point = (type: string, pointerType: string) => {
    const event = new MouseEvent(type, { bubbles: true });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    view.contentDOM.dispatchEvent(event);
  };
  point('pointerdown', 'touch');
  // A tap on a task box gives the text no focus.
  point('click', 'touch');
  t.mock.timers.tick(250);
  assert.deepEqual(signs(view), []);
  view.focus();
  point('click', 'touch');
  t.mock.timers.tick(250);
  assert.deepEqual(signs(view), ['#']);
  view.destroy();
});

await test('a found place in hidden text shows its source', () => {
  const note = '# One\n\nSee [the shed](https://shed.example/longpath) now';
  const show = (word: string): readonly string[] => {
    const view = openNote(note);
    const from = note.indexOf(word);
    showFoundPlace(view, { from, to: from + word.length });
    const marks = view.contentDOM.querySelectorAll('.cm-searchMatch');
    assert.equal(
      Array.from(marks, ({ textContent }) => textContent).join(''),
      word,
    );
    const shown = signs(view);
    view.destroy();
    return shown;
  };
  assert.ok(show('longpath').length > 0);
  assert.deepEqual(show('the shed'), []);
  assert.deepEqual(show('now'), []);
});

await test('a press on a drawn formula or diagram opens its source', () => {
  const sources = ['$x + 1$', '$$\nx + 1\n$$', '```mermaid\ngraph TD\n```'];
  for (const source of sources) {
    const view = openNote(`Some words\n\n${source}\n`, {});
    const drawn = view.contentDOM.querySelector('[data-notesapp-rich]');
    assert.ok(drawn !== null, source);
    drawn.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
    );
    assert.ok(
      view.contentDOM.querySelector('[data-notesapp-rich]') === null,
      source,
    );
    view.destroy();
  }
});
