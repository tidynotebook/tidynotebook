import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { blockBreakAfter, earlyWordsSpec } from './early-words.ts';
import { noteMarkdown } from './language.ts';

function typed(
  doc: string,
  caret = 0,
  words = 'garden plan',
  atEnd?: boolean,
): string {
  const state = EditorState.create({
    doc,
    selection: { anchor: caret },
    extensions: [noteMarkdown()],
  });
  const next = state.update(earlyWordsSpec(state, words, atEnd)).state;
  const { head } = next.selection.main;
  return `${next.sliceDoc(0, head)}|${next.sliceDoc(head)}`;
}

await test('a new block starts after an empty line', () => {
  for (const [note, expected] of [
    ['', ''],
    [' \n', ''],
    ['Text', '\n\n'],
    ['Text\n', '\n'],
    ['Text\n\n', ''],
  ] as const)
    assert.equal(blockBreakAfter(note), expected);
});

await test('early words start an empty note, and the caret is after them', () => {
  assert.equal(typed(''), 'garden plan|');
  assert.equal(typed('', 0, '# Garden\nplan'), '# Garden\nplan|');
});

await test('early words go to the caret inside a note', () => {
  assert.equal(typed('One two', 3), 'Onegarden plan| two');
});

await test('added text goes to the end from each place of the caret', () => {
  assert.equal(typed('One two', 3, 'plan\n', true), 'One two\n\nplan\n|');
  assert.equal(typed('', 0, 'plan\n', true), 'plan\n|');
});

await test('early words are a paragraph after a note that opens at its start', () => {
  for (const [note, expected] of [
    ['# Friday', '# Friday\n\ngarden plan|'],
    ['---\ntags: a\n---\n', '---\ntags: a\n---\n\ngarden plan|'],
    ['- one\n- two\n', '- one\n- two\n\ngarden plan|'],
    ['| a |\n| - |\n| b |', '| a |\n| - |\n| b |\n\ngarden plan|'],
    ['```js\nlet a\n```\n', '```js\nlet a\n```\n\ngarden plan|'],
  ] as const)
    assert.equal(typed(note), expected);
});

await test('early words close a block that runs to the end of the note', () => {
  for (const [note, expected] of [
    ['```js\nlet a', '```js\nlet a\n```\n\ngarden plan|'],
    ['~~~~\nlet a\n', '~~~~\nlet a\n~~~~\n\ngarden plan|'],
    ['$$\na + b', '$$\na + b\n$$\n\ngarden plan|'],
    ['<!-- a', '<!-- a\n-->\n\ngarden plan|'],
    ['<!-- a -->', '<!-- a -->\n\ngarden plan|'],
    ['<pre>\na\n', '<pre>\na\n</pre>\n\ngarden plan|'],
  ] as const)
    assert.equal(typed(note), expected);
});
