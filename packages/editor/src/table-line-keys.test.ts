/** Home and End at the edge of a row of a table. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { noteMarkdown, parsedWhole } from './language.ts';
import { atRowEdge } from './table-line-keys.ts';

/** The edges of the row at which the caret `‸` stands. */
function edgesAt(text: string): readonly string[] {
  const state = parsedWhole(
    EditorState.create({
      doc: text.replace('‸', ''),
      selection: { anchor: text.indexOf('‸') },
      extensions: [noteMarkdown()],
    }),
  );
  return (['start', 'end'] as const).filter((edge) => atRowEdge(state, edge));
}

await test('Home and End stay in the row when the caret is at its edge', () => {
  for (const [cells, edges] of [
    ['| one | two‸ |', ['end']],
    ['|one|two‸|', ['end']],
    ['| ‸one | two |', ['start']],
    ['|‸one|two|', ['start']],
    ['| one‸ | two |', []],
    ['| one | tw‸o |', []],
    ['| one | ‸ |', ['end']],
    ['| ‸ | two |', ['start']],
  ] as const) {
    const rows = `| A | B |\n| --- | --- |\n${cells}`;
    assert.deepEqual(edgesAt(rows), edges, cells);
    assert.deepEqual(edgesAt(`${rows}\n| x | y |\n\nEnd`), edges, cells);
  }
  assert.deepEqual(edgesAt('| A | B‸ |\n| --- | --- |\n| a | b |'), ['end']);
});

await test('Home and End keep their work outside a table', () => {
  assert.deepEqual(edgesAt('Text‸\n\n| A |\n| --- |\n'), []);
  assert.deepEqual(edgesAt('| A |\n| --- |\n| a |\n\n‸End'), []);
});
