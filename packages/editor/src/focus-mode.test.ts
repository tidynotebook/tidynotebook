/** Focus mode: the lines that stay in the usual color, and what is writing. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EditorSelection,
  EditorState,
  type TransactionSpec,
} from '@codemirror/state';
import { contrastRatio, derivedValue, themes } from '@tidynotebook/ui';
import { editingTransaction, taskToggleAt } from './commands.ts';
import { focusedLines, isWriting, partsOnAFill } from './focus-mode.ts';
import { noteMarkdown, parsedWhole } from './language.ts';
import { moveListItemSpec } from './list-move.ts';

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

await test('the properties are one block with their two lines of dashes', () => {
  const properties = '---\ntags: a\n---';
  assert.equal(focused('---\ntags:‸ a\n---\nOne\n'), properties);
  assert.equal(focused('---\ntags: a\n---‸\nOne\n'), properties);
  assert.equal(focused('---\ntags: a\n---\n‸One\n\nTwo'), 'One');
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

await test('a change far from the caret keeps the place of the reader', () => {
  const state = parsedWhole(
    EditorState.create({
      doc: '- [ ] a\n- [ ] b\n\nEnd',
      extensions: [noteMarkdown()],
    }),
  );
  const writes = (spec: TransactionSpec | null) => {
    assert.ok(spec !== null);
    return isWriting(state.update(spec));
  };
  const moved = moveListItemSpec(state, 0, 1);
  assert.equal(writes(taskToggleAt(state, 0)), false, 'a task box');
  const dragged = editingTransaction({ ...moved, scrollIntoView: false });
  assert.equal(writes(dragged), false, 'the drag of an item');
  assert.equal(writes(editingTransaction({ ...moved })), true, 'a move key');
  const replace = (userEvent: string) =>
    writes({ changes: { from: 0, insert: 'a' }, userEvent });
  assert.equal(replace('input.replace.all'), false, 'Replace all');
  assert.equal(replace('input.replace'), true, 'one replacement');
});

await test('quiet text is readable in each theme', () => {
  for (const part of ['.cm-np-task-mark', '.cm-np-html-mark'])
    assert.ok(
      partsOnAFill.includes(part) && partsOnAFill.includes(`${part} *`),
    );
  for (const { id, tokens } of themes) {
    const { background, textMuted, textStrong } = tokens;
    const marked = derivedValue(tokens, 'markSurface');
    assert.ok(contrastRatio(textMuted, background) >= 4.5, id);
    assert.ok(contrastRatio(textStrong, marked) >= 4.5, id);
    assert.ok(contrastRatio(tokens.accentOnFill, tokens.accentFill) >= 3, id);
  }
});
