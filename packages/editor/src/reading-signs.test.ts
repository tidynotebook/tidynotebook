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

const touch = (view: EditorView, type: string): void => {
  const event = new MouseEvent(type, { bubbles: true });
  Object.defineProperty(event, 'pointerType', { value: 'touch' });
  view.contentDOM.dispatchEvent(event);
};

/** Runs without the event that tells the editor of a caret of the page. */
async function beforeThePageTells(
  run: () => void | Promise<void>,
): Promise<void> {
  const hold = (event: Event): void => event.stopImmediatePropagation();
  window.addEventListener('selectionchange', hold, true);
  await run();
  window.removeEventListener('selectionchange', hold, true);
}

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

await test('a key directly after a tap acts at the place of the tap', async () => {
  const note = 'The sum $alpha+beta$ is here\n\nSome words';
  const view = openNote(note, {});
  view.dispatch({ selection: { anchor: note.indexOf('beta') } });
  const line = view.contentDOM.querySelectorAll('.cm-line')[2]?.firstChild;
  assert.ok(line != null);
  await beforeThePageTells(() => {
    view.focus();
    touch(view, 'pointerdown');
    document.getSelection()?.collapse(line, 2);
    press(view.contentDOM, { key: 'Backspace' });
  });
  assert.equal(view.state.doc.toString(), note.replace('Some', 'Sme'));
  const selection = document.getSelection();
  assert.equal(selection?.focusNode?.textContent, 'Sme words');
  assert.equal(selection.focusOffset, 1);
  view.destroy();
});

await test('an update directly after a tap keeps the place of the tap', async () => {
  const view = openNote();
  const line = view.contentDOM.querySelectorAll('.cm-line')[4]?.firstChild;
  assert.ok(line != null);
  await beforeThePageTells(() => {
    touch(view, 'pointerdown');
    view.focus();
    document.getSelection()?.collapse(line, 2);
    touch(view, 'click');
    // The editor answers a new focus with an update of its own.
    view.dispatch({});
  });
  assert.equal(view.state.selection.main.head, text.indexOf('Some') + 2);
  const selection = document.getSelection();
  assert.ok(selection?.focusNode === line);
  assert.equal(selection.focusOffset, 2);
  view.destroy();
});

await test('an update before the end of a tap keeps the place of the tap', async () => {
  const view = openNote();
  const line = view.contentDOM.querySelectorAll('.cm-line')[4]?.firstChild;
  assert.ok(line != null);
  await beforeThePageTells(async () => {
    touch(view, 'pointerdown');
    view.focus();
    await Promise.resolve();
    document.getSelection()?.collapse(line, 2);
    view.dispatch({});
    await Promise.resolve();
    touch(view, 'click');
  });
  assert.equal(view.state.selection.main.head, text.indexOf('Some') + 2);
  view.destroy();
});

await test('a caret that the editor puts back after a touch is no tap', async () => {
  const marked = 'The sum $alpha+^beta$ is here';
  const ways: readonly (readonly [string, (view: EditorView) => void])[] = [
    [
      '**Now** ',
      (view) => view.dispatch({ changes: { from: 0, insert: '**Now** ' } }),
    ],
    ['', (view) => view.focus()],
  ];
  for (const [added, act] of ways) {
    const view = openNote(marked.replace('^', ''), {});
    view.dispatch({ selection: { anchor: marked.indexOf('^') } });
    await beforeThePageTells(async () => {
      if (added !== '') view.focus();
      touch(view, 'pointerdown');
      act(view);
      await Promise.resolve();
      press(view.contentDOM, { key: 'Backspace' });
    });
    assert.equal(
      view.state.doc.toString(),
      `${added}The sum $alphabeta$ is here`,
    );
    view.destroy();
  }
});

await test('a key acts at a last place in hidden text, with or without a touch', async () => {
  const notes = [
    'The sum $alpha+^beta$ is here',
    'See [the shed](https://shed.example/long^path) now',
    'Some **bold*^* words',
    'A [[Note^|name]] here',
  ];
  const keys: readonly (readonly [string, (text: string) => string])[] = [
    ['Backspace', (text) => text.replace(/.\^/, '')],
    ['Delete', (text) => text.replace(/\^./, '')],
    ['Enter', (text) => text.replace('^', '\n')],
    ['x', (text) => text.replace('^', 'x')],
  ];
  for (const marked of notes)
    for (const [key, expected] of keys)
      for (const isTouched of [false, true]) {
        const view = openNote(marked.replace('^', ''), {});
        view.dispatch({ selection: { anchor: marked.indexOf('^') } });
        await beforeThePageTells(() => {
          view.focus();
          // A touch that scrolls moves no caret.
          if (isTouched) touch(view, 'pointerdown');
          press(view.contentDOM, { key });
        });
        if (key === 'x') {
          // The browser writes at its own caret, so that one has to be right.
          const selection = document.getSelection();
          const node = selection?.focusNode ?? null;
          assert.ok(node !== null);
          const at = view.posAtDOM(node, selection?.focusOffset);
          view.dispatch({
            changes: { from: at, insert: key },
            userEvent: 'input.type',
          });
        }
        assert.equal(
          view.state.doc.toString(),
          expected(marked),
          `${key} in ${marked}${isTouched ? ' after a touch' : ''}`,
        );
        view.destroy();
      }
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
  touch(view, 'pointerdown');
  // A tap on a task box gives the text no focus.
  touch(view, 'click');
  t.mock.timers.tick(250);
  assert.deepEqual(signs(view), []);
  view.focus();
  touch(view, 'click');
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
