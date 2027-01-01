/** The key of a Mac that deletes to the start of the row. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { undo } from '@codemirror/commands';
import { forceParsing } from '@codemirror/language';
import { EditorSelection, type SelectionRange } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { Window } from 'happy-dom';
import { createEditor } from '../create-editor.ts';
import { deleteToRowStart } from './row-deletion.ts';

const page = new Window({ url: 'https://notes.test/' });
Object.assign(globalThis, {
  window: page,
  document: page.document,
  MutationObserver: page.MutationObserver,
  ResizeObserver: page.ResizeObserver,
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  HTMLElement: page.HTMLElement,
  Element: page.Element,
  Node: page.Node,
});

const noPlace = (): null => null;

/**
 * Opens a note whose text has `¦` at the start of each later row and `‸` at the
 * caret. A page without layout has no rows, so the view takes them from here.
 * `edge` is the place at the left edge of each row, where the editor deletes to.
 */
function openRows(text: string, edge = 0): EditorView {
  const caret = text.replaceAll('¦', '').indexOf('‸');
  const rows = Array.from(text.replace('‸', '').matchAll(/¦/g)).map(
    ({ index }, before) => index - before,
  );
  const parent = document.createElement('div');
  document.body.append(parent);
  const view = createEditor(parent, text.replaceAll(/[¦‸]/g, ''), () => {});
  view.dispatch({ selection: { anchor: caret } });
  return Object.assign(view, {
    coordsAtPos: (at: number) => {
      const line = view.state.doc.lineAt(at).number;
      const row = line * 10 + rows.filter((start) => start <= at).length;
      return { left: 0, right: 0, top: row * 26, bottom: row * 26 + 20 };
    },
    moveToLineBoundary: ({ head }: SelectionRange) =>
      EditorSelection.cursor(view.state.doc.lineAt(head).from + edge),
  });
}

/** The text after the key, with `‸` at the caret. */
function afterKey(text: string, edge?: number): string {
  const view = openRows(text, edge);
  const before = view.state;
  assert.equal(deleteToRowStart(view), true, text);
  const { doc, selection } = view.state;
  const { head } = selection.main;
  undo(view);
  assert.equal(view.state.doc.toString(), before.doc.toString());
  assert.equal(view.state.selection.main.head, before.selection.main.head);
  view.destroy();
  return `${doc.sliceString(0, head)}‸${doc.sliceString(head)}`;
}

await test('the key leaves no hidden mark on the first row', () => {
  for (const [text, edge] of [
    ['**bold** word‸', 2],
    ['*it* word‸', 1],
    ['~~old~~ word‸', 2],
    ['==hi== word‸', 2],
    ['`code` word‸', 1],
    ['[label](https://e.example) word‸', 1],
    ['[[Note]] word‸', 2],
    ['<u>y</u> word‸', 3],
    ['## **bold** word‸', 5],
    ['> [label](https://e.example) text‸', 3],
    ['- **bold** word‸', 4],
    ['1. `code` word‸', 4],
    ['- [ ] **bold** task‸', 2],
    ['> - [ ] task in a quote‸', 3],
    ['**bold‸**', 2],
    ['**bold*‸*', 2],
  ] as const)
    assert.equal(afterKey(text, edge), '‸', text);
});

await test('a nested item keeps its indentation, as a plain item does', () => {
  assert.equal(afterKey('- a\n  - **b** c‸', 2), '- a\n  ‸');
  assert.equal(afterKey('- a\n  - [ ] b c‸', 3), '- a\n  ‸');
});

await test('on a later row the key deletes that row only', () => {
  for (const [text, expected] of [
    ['- one two ¦three four‸', '- one two ‸'],
    ['> - [ ] one two ¦three‸ four', '> - [ ] one two ‸ four'],
    ['1. one ¦two ¦**three** four‸', '1. one two ‸'],
    ['one ¦[two](https://e.example) three‸', 'one ‸'],
    // At the start of a row there is only the letter before it.
    ['- one two ¦‸three', '- one two‸three'],
    ['one 👩‍👧¦‸two', 'one ‸two'],
    ['one ¦\\*two three‸', 'one ‸'],
  ] as const)
    assert.equal(afterKey(text), expected);
});

await test('a construct that loses a part of its text keeps both marks', () => {
  for (const [text, expected] of [
    ['a **one ¦two** three‸', 'a **one** ‸'],
    ['a **one *two ¦three* four** five‸', 'a **one *two*** ‸'],
    ['a <u>one ¦two</u> three‸', 'a <u>one</u> ‸'],
    [
      'a [one ¦two](https://e.example "t") three‸',
      'a [one](https://e.example "t") ‸',
    ],
    ['a [[Note|one ¦two]] three‸', 'a [[Note|one]] ‸'],
    ['a <u>**one ¦two**</u> three‸', 'a <u>**one**</u> ‸'],
    ['a **one ¦two‸** three', 'a **one** ‸ three'],
    ['a **two thr‸ee** four', '**‸ee** four'],
    ['a [two thr‸ee](https://e.example) four', '[‸ee](https://e.example) four'],
    ['a **two‸ three** four', '‸ **three** four'],
    // The caret stands at the first letter of the text.
    ['a **b** c **‸two** d', '**‸two** d'],
    ['a `b` c `‸two` d', '`‸two` d'],
    [
      '[a](https://e.example) [‸b](https://f.example)',
      '[‸b](https://f.example)',
    ],
    ['**‸two** d', '‸two** d'],
  ] as const)
    assert.equal(afterKey(text), expected);
});

await test('a mark is written only where Markdown reads it', () => {
  for (const [text, expected] of [
    // Two parts with the same marks become one.
    ['a **one-¦two** b **so‸me** c', 'a **one-‸me** c'],
    ['a ~~one-¦two~~ b ~~so‸me~~ c', 'a ~~one-‸me~~ c'],
    ['**中文¦中文** 中文 **中‸文** 中文', '**中文‸文** 中文'],
    ['`中文¦中文` 中文 `中‸文` 中文', '`中文‸文` 中文'],
    ['a **one ¦two** b **‸some** c', 'a **one ‸some** c'],
    ['a **one-¦two** b **‸some** c', 'a **one-‸some** c'],
    ['a ==one ¦two== b ==‸some== c', 'a ==one ‸some== c'],
    ['a `one ¦two` b `‸some` c', 'a `one ‸some` c'],
    ['a <u>one ¦two</u> b <u>‸some</u> c', 'a <u>one ‸some</u> c'],
    ['a **one ¦two** b *‸some* c', 'a **one** *‸some* c'],
    ['a **one-¦two** b *so‸me* c', 'a one-‸me c'],
    // A closing mark after a hyphen and before a letter is no mark.
    ['a **one-¦two** ‸and', 'a one-‸and'],
    ['a **one-¦two** ‸', 'a **one-**‸'],
    ['**中文¦中文** ‸中文', '**中文**‸中文'],
    [
      'a **[one-¦two](https://e.example) b** ‸c',
      'a [one-](https://e.example)‸c',
    ],
  ] as const)
    assert.equal(afterKey(text), expected);
});

await test('a slow parser takes no mark away', (t) => {
  for (const step of [30, 1000]) {
    const list = '- item\n'.repeat(2000);
    const view = openRows(`${list}- a **one ¦two** three‸`);
    forceParsing(view, view.state.doc.length, 60_000);
    let now = Date.now();
    const clock = t.mock.method(Date, 'now', () => (now += step));
    deleteToRowStart(view);
    clock.mock.restore();
    assert.equal(view.state.doc.line(2001).text, '- a **one** ', `${step} ms`);
    view.destroy();
  }
});

await test('a construct that starts on a line before ends there', () => {
  for (const [text, expected, edge] of [
    ['**one\n¦two** three‸', '**one**\n‸'],
    ['**one\ntwo\n¦three** four‸', '**one\ntwo**\n‸'],
    ['> ==one\n¦> two== three‸', '> ==one==\n‸'],
    ['- **one\n  two** three‸', '- **one**\n  ‸', 2],
    ['a **one‸\ntwo** b', '‸\n**two** b'],
    ['> a [one‸\n> two](https://e.example)', '‸\n> [two](https://e.example)'],
    ['a **one\n¦two‸\nthree** b', 'a **one**\n‸\n**three** b'],
    ['a **one\n¦two‸ three** b', 'a **one\n‸ three** b'],
  ] as const)
    assert.equal(afterKey(text, edge), expected);
});

await test('the editor acts where the page does not show the row', () => {
  const view = openRows('**bold** word‸');
  Object.assign(view, { coordsAtPos: noPlace });
  assert.equal(deleteToRowStart(view), false);
  view.destroy();

  const partly = openRows('**bold** word‸');
  const place = { left: 0, right: 0, top: 26, bottom: 46 };
  Object.assign(partly, {
    coordsAtPos: (at: number) => (at < 4 ? null : place),
  });
  assert.equal(deleteToRowStart(partly), false);
  partly.destroy();
});

await test('a cell of a table and the start of a line keep their key', () => {
  for (const text of ['a\n‸**b**', '| a | **b** c‸ |\n| - | - |']) {
    const view = openRows(text);
    assert.equal(deleteToRowStart(view), false);
    view.destroy();
  }
});
