import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import {
  openDocumentSession,
  startDocument,
} from '@tidynotebook/note-document';
import { editorBinding } from '@tidynotebook/note-document/editor-bridge';
import { compositionSteps } from './composition-step.ts';

type Change = {
  /** The words that take the place of the text from `from` to the end. */
  readonly text: string;
  readonly from: number;
  readonly event: string;
  /** The time since the last change, in milliseconds. */
  readonly pause: number;
};

const start = 'input.type.compose.start';
const more = 'input.type.compose';

/** The text after each undo, from the last change to the first text. */
function undone(first: string, changes: readonly Change[], isAndroid = false) {
  const session = openDocumentSession(startDocument(first));
  const { text, undoManager } = editorBinding(session);
  const origin = {};
  undoManager.addTrackedOrigin(origin);
  const join = compositionSteps(undoManager, isAndroid);
  let state = EditorState.create({ doc: first });
  for (const { text: insert, from, event, pause } of changes) {
    if (undoManager.lastChange > 0) undoManager.lastChange -= pause;
    const change = { from, to: state.doc.length, insert };
    const transaction = state.update({ changes: change, userEvent: event });
    join(transaction);
    text.doc?.transact(() => {
      text.delete(from, state.doc.length - from);
      text.insert(from, insert);
    }, origin);
    state = transaction.state;
  }
  const seen = [text.toString()];
  while (undoManager.undo() !== null) seen.push(text.toString());
  session.destroy();
  return seen;
}

await test('a slow word of an input method is one undo step', () => {
  assert.deepEqual(
    undone('A ', [
      { from: 2, text: 'k', event: start, pause: 0 },
      { from: 2, text: 'か', event: more, pause: 900 },
      { from: 2, text: 'かn', event: more, pause: 9000 },
      { from: 2, text: '漢', event: more, pause: 900 },
    ]),
    ['A 漢', 'A '],
  );
});

await test('one undo gives back the text that a slow word replaced', () => {
  assert.deepEqual(
    undone('Old words', [
      { from: 0, text: 'k', event: start, pause: 0 },
      { from: 0, text: 'か', event: more, pause: 900 },
    ]),
    ['か', 'Old words'],
  );
});

await test('a pause between two words starts a new step', () => {
  const words = (pause: number): readonly Change[] => [
    { from: 0, text: 'k', event: start, pause: 0 },
    { from: 0, text: 'か', event: more, pause: 900 },
    { from: 1, text: 'n', event: start, pause },
    { from: 1, text: 'に', event: more, pause: 900 },
  ];
  assert.deepEqual(undone('', words(900)), ['かに', 'か', '']);
  assert.deepEqual(undone('', words(100)), ['かに', '']);
});

await test('usual typing keeps its steps', () => {
  assert.deepEqual(
    undone('', [
      { from: 0, text: 'a', event: 'input.type', pause: 0 },
      { from: 1, text: 'b', event: 'input.type', pause: 900 },
    ]),
    ['ab', 'a', ''],
  );
});

await test('a new word after a pause is a new step in a long composition', () => {
  const changes: readonly Change[] = [
    { from: 0, text: 'o', event: start, pause: 0 },
    { from: 1, text: 'ne', event: more, pause: 900 },
    { from: 3, text: ' ', event: more, pause: 900 },
    { from: 4, text: 't', event: more, pause: 100 },
    { from: 5, text: 'wo', event: more, pause: 900 },
  ];
  assert.deepEqual(undone('', changes, true), ['one two', 'one', '']);
  assert.deepEqual(undone('', changes), ['one two', '']);
});
