import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { noteMarkdownExtensions } from './language.ts';
import { parsedWhole } from './language.ts';
import { tableGridEditing } from './table-grid.ts';
import { typedSeparator } from './typed-separator.ts';

/** A note after one typed change, with the caret as `‸`. */
function typed(
  doc: string,
  change: {
    readonly from: number;
    readonly to: number;
    readonly insert: string;
  },
  caret: number,
): string {
  const extensions = [
    noteMarkdownExtensions({ headless: true }),
    tableGridEditing(),
    typedSeparator,
  ];
  const { state } = parsedWhole(EditorState.create({ doc, extensions })).update(
    {
      changes: change,
      selection: { anchor: caret },
      userEvent: 'input.type',
    },
  );
  const { head } = state.selection.main;
  return `${state.sliceDoc(0, head)}‸${state.sliceDoc(head)}`;
}

await test('a letter that comes with the separator after its cell adds no pipe', () => {
  const doc = '|a|b|\n|---|---|\n|1|**bold**|\n\nOutro';
  const from = doc.lastIndexOf('|');
  const expected = '|a|b|\n|---|---|\n|1|**bold**x‸|\n\nOutro';
  for (const to of [from + 1, from + 2])
    assert.equal(typed(doc, { from, to, insert: 'x|' }, from + 1), expected);
});

await test('a pipe that a person types over a separator stays escaped', () => {
  const doc = '| a | b |\n| - | - |\n| 1 | 2 |\n\nOutro';
  const from = doc.lastIndexOf('|');
  const change = { from, to: from + 1, insert: '|' };
  assert.ok(typed(doc, change, from + 1).includes('2\\|‸ |'));
});
