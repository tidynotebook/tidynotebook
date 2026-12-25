/** Focus mode: the lines that stay in the usual color, and what is writing. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorSelection, EditorState } from '@codemirror/state';
import { focusedLines, isWriting } from './focus-mode.ts';
import { noteMarkdown, parsedWhole } from './language.ts';

/** The focused text of a note with `‸` at the caret or at both ends. */
function focused(text: string): string {
  const [before = '', middle = '', after] = text.split('‸');
  const anchor = before.length;
  const head = after === undefined ? anchor : anchor + middle.length;
  const state = parsedWhole(
    EditorState.create({
      doc: `${before}${middle}${after ?? ''}`,
      selection: EditorSelection.single(anchor, head),
      extensions: [noteMarkdown()],
    }),
  );
  const { from, to } = focusedLines(state);
  return state.sliceDoc(from, to);
}

await test('the block of the caret stays in the usual color', () => {
  assert.equal(focused('One\n\nTwo a\ntwo‸ b\n\nThree\n'), 'Two a\ntwo b');
  assert.equal(focused('# Head‸\nText\n'), '# Head');
  assert.equal(focused('Text\n\n- a\n- b‸\n  - c\n\nEnd'), '- a\n- b\n  - c');
  assert.equal(focused('A\n\n```\nx‸\n```\n\nB'), '```\nx\n```');
  assert.equal(focused('One‸\n\nTwo'), 'One');
  assert.equal(focused('One\n\n‸Two'), 'Two');
});

await test('an empty line is a place of its own', () => {
  assert.equal(focused('One\n\n‸\n\nTwo'), '');
  assert.equal(focused('‸'), '');
});

await test('a selection keeps each block that it touches', () => {
  assert.equal(focused('One\n\nT‸wo\n\nThr‸ee\n\nFour'), 'Two\n\nThree');
});

await test('only text that a person writes moves the line to the middle', () => {
  const state = EditorState.create({ doc: 'One' });
  const change = { changes: { from: 0, insert: 'a' } };
  const writes = (userEvent?: string) =>
    isWriting(
      state.update({
        ...change,
        ...(userEvent === undefined ? {} : { userEvent }),
      }),
    );
  assert.equal(writes('input.type'), true);
  assert.equal(writes('delete.backward'), true);
  assert.equal(writes(), false, 'a change of another device');
  assert.equal(writes('undo'), false);
  assert.equal(
    isWriting(state.update({ selection: { anchor: 1 }, userEvent: 'select' })),
    false,
  );
});
