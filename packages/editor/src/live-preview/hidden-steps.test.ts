/** The keys that select and delete beside marks that the live preview hides. */
import assert from 'node:assert/strict';
import test from 'node:test';
import * as commands from '@codemirror/commands';
import {
  EditorSelection,
  type SelectionRange,
  type Transaction,
} from '@codemirror/state';
import { EditorView, runScopeHandlers, type Command } from '@codemirror/view';
import { Window } from 'happy-dom';
import { createEditor } from '../create-editor.ts';
import { deleteWithMarks } from '../hanging-source.ts';

const page = new Window({ url: 'https://notes.test/' });
Object.assign(globalThis, {
  window: page,
  document: page.document,
  MutationObserver: page.MutationObserver,
  ResizeObserver: page.ResizeObserver,
  KeyboardEvent: page.KeyboardEvent,
  CompositionEvent: page.CompositionEvent,
  FocusEvent: page.FocusEvent,
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  HTMLElement: page.HTMLElement,
  Element: page.Element,
  Node: page.Node,
});

const parentBox = () => {
  const parent = document.createElement('div');
  document.body.append(parent);
  return parent;
};

const openNote = (doc: string) => createEditor(parentBox(), doc, () => {});

const notes = [
  'See [the plan](https://example.com/plan) now',
  'Open [[Projects/Budget 2027|the budget]] now',
  'a **bold** b',
  '**[b l](https://b.io)** t',
  'a `code` ~~old~~ *it* ==hi== b',
  'x[^1] <u>y</u> z\n\n[^1]: Note',
  '## One\n\n- [ ] **two** words\n\n> 3 [a](b)',
];

const deletes = {
  Backspace: commands.deleteCharBackward,
  'Shift-Backspace': commands.deleteCharBackwardStrict,
  Delete: commands.deleteCharForward,
  'Mod-Backspace': commands.deleteGroupBackward,
  'Mod-Delete': commands.deleteGroupForward,
  'Mod-Delete on Windows': commands.deleteGroupForwardWin,
  'Cmd-Backspace': commands.deleteLineBoundaryBackward,
  'Cmd-Delete': commands.deleteLineBoundaryForward,
  'Ctrl-k': commands.deleteToLineEnd,
  'to the start of the line': commands.deleteToLineStart,
};

/** The text after one command. The view itself keeps its text. */
function textAfter(view: EditorView, command: Command): string {
  let text = view.state.doc.toString();
  Object.assign(view, {
    dispatch: (transaction: Transaction) => {
      text = transaction.newDoc.toString();
    },
  });
  command(view);
  Reflect.deleteProperty(view, 'dispatch');
  return text;
}

/**
 * A page without layout has no rows, so each line is one row. It starts at its
 * text, after the `marks` that hang beside it.
 */
function withRows(view: EditorView, marks = 0): EditorView {
  return Object.assign(view, {
    moveToLineBoundary: ({ head }: SelectionRange, forward: boolean) => {
      const { from, to } = view.state.doc.lineAt(head);
      return EditorSelection.cursor(forward ? to : from + marks);
    },
  });
}

await test('each delete key changes the same Markdown as in a plain editor', () => {
  for (const doc of notes) {
    const note = withRows(openNote(doc));
    const plain = withRows(new EditorView({ doc, parent: parentBox() }));
    for (let anchor = 0; anchor <= doc.length; anchor += 1)
      for (const head of [anchor, anchor + 2, anchor + 7]) {
        if (head > doc.length) continue;
        note.dispatch({ selection: { anchor, head } });
        const { main } = note.state.selection;
        plain.dispatch({ selection: { anchor: main.anchor, head: main.head } });
        for (const [key, command] of Object.entries(deletes))
          assert.equal(
            textAfter(note, command),
            textAfter(plain, command),
            `${key} at ${String(anchor)} to ${String(head)} of ${doc}`,
          );
      }
    note.destroy();
    plain.destroy();
  }
});

await test('a delete to the start of a row takes the marks that hang before it', () => {
  for (const [doc, marks] of [
    ['## Buy milk today', 3],
    ['> quoted text', 2],
    ['> > ## Both', 7],
    // The row starts at the first letter, after marks that are hidden.
    ['## **bold** word', 5],
    ['> [label](https://example.com) text', 3],
    ['> - [ ] task in quote', 3],
  ] as const) {
    const note = withRows(openNote(doc), marks);
    const plain = withRows(new EditorView({ doc, parent: parentBox() }));
    for (let at = 0; at <= doc.length; at += 1) {
      note.dispatch({ selection: { anchor: at } });
      plain.dispatch({ selection: { anchor: at } });
      const expected = textAfter(plain, commands.deleteLineBoundaryBackward);
      const isDone = { value: false };
      const text = textAfter(note, (view) => {
        isDone.value = deleteWithMarks(view);
        return isDone.value;
      });
      assert.equal(isDone.value, true);
      assert.equal(text, expected, `${doc} at ${String(at)}`);
    }
    note.destroy();
    plain.destroy();
  }
  // A later row of a line that wraps keeps its own start.
  const wrapped = openNote('## **bold** word and more');
  Object.assign(wrapped, {
    moveToLineBoundary: ({ head }: SelectionRange) =>
      EditorSelection.cursor(head < 17 ? 5 : 17),
  });
  wrapped.dispatch({ selection: { anchor: 20 } });
  assert.equal(deleteWithMarks(wrapped), false);
  wrapped.destroy();
  // The indentation of an item is no mark, and its row starts after it.
  const item = withRows(openNote('- one\n  - two'), 2);
  item.dispatch({ selection: { anchor: item.state.doc.length } });
  assert.equal(deleteWithMarks(item), false);
  item.destroy();
});

await test('a key ends the wait after a click, so it meets the open source', () => {
  const doc = 'The area is $a^2$ here';
  const after = doc.indexOf('$ here') + 1;
  for (const [key, keyCode, at, expected] of [
    ['Backspace', 8, after, 'The area is $a^2 here'],
    ['Delete', 46, after - 5, 'The area is a^2$ here'],
  ] as const) {
    const view = openNote(doc);
    view.dispatch({ selection: { anchor: at }, userEvent: 'select.pointer' });
    view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key, keyCode, bubbles: true }),
    );
    assert.equal(view.state.doc.toString(), expected);
    view.destroy();
  }
});

await test('a composition that stops without its event leaves no source in the line', () => {
  const view = openNote('## One');
  view.dispatch({ selection: { anchor: 2 } });
  const composes = () => view.dom.hasAttribute('data-composes-source');
  const start = () => {
    view.contentDOM.dispatchEvent(
      new CompositionEvent('compositionstart', { bubbles: true }),
    );
  };
  start();
  assert.equal(composes(), true);
  view.dispatch({ selection: { anchor: 1 } });
  assert.equal(composes(), true);
  view.contentDOM.dispatchEvent(new FocusEvent('blur'));
  assert.equal(composes(), false);

  start();
  assert.equal(composes(), true);
  // CodeMirror ends the composition itself at a key that is no part of it.
  view.contentDOM.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'F2', keyCode: 113, bubbles: true }),
  );
  view.dispatch({ selection: { anchor: 0 } });
  assert.equal(composes(), false);
  view.destroy();
});

/** Each place of the head while a person presses one key again and again. */
function headsOf(
  doc: string,
  start: number,
  init: KeyboardEventInit,
  presses: number,
): readonly number[] {
  const view = openNote(doc);
  view.dispatch({ selection: { anchor: start } });
  const heads = Array.from({ length: presses }, () => {
    assert.ok(
      runScopeHandlers(view, new KeyboardEvent('keydown', init), 'editor'),
    );
    assert.equal(
      view.state.selection.main.anchor,
      init.shiftKey === true ? start : view.state.selection.main.head,
    );
    return view.state.selection.main.head;
  });
  view.destroy();
  return heads;
}

await test('Shift and an arrow step over hidden marks at one time', () => {
  const doc = 'x [ab](https://l.example "t") y';
  const right = { key: 'ArrowRight', keyCode: 39, shiftKey: true };
  const left = { key: 'ArrowLeft', keyCode: 37, shiftKey: true };
  const end = doc.length;
  assert.deepEqual(headsOf(doc, 0, right, 7), [
    1,
    2,
    3,
    4,
    5,
    end - 2,
    end - 1,
  ]);
  assert.deepEqual(headsOf(doc, end, left, 7), [
    end - 1,
    end - 2,
    5,
    4,
    3,
    2,
    1,
  ]);
  const words = { ...right, ctrlKey: true };
  assert.deepEqual(headsOf(doc, 0, words, 4), [1, 3, 5, end - 2]);
});

await test('an arrow without Shift stops at each character of the source', () => {
  const doc = 'x [ab](c) y';
  const heads = headsOf(doc, 0, { key: 'ArrowRight', keyCode: 39 }, doc.length);
  assert.deepEqual(
    heads,
    Array.from(doc, (_, index) => index + 1),
  );
});
