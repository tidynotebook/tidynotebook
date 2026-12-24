/** The order that a sort gives to the rows of a table. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { seededRandom } from '../../markdown/test-data/random.ts';
import { noteMarkdown, parsedWhole } from './language.ts';
import { tableAt, tableData, tableEditSpec } from './table-grid.ts';
import { sortedPlaces, sortRowsEdit } from './table-sort.ts';

function sorted(
  cells: readonly string[],
  direction: 'ascending' | 'descending' = 'ascending',
): readonly (string | undefined)[] {
  return sortedPlaces(cells, direction).map((place) => cells[place]);
}

function stateOf(text: string): EditorState {
  return parsedWhole(
    EditorState.create({
      doc: text.replace('‸', ''),
      selection: { anchor: text.indexOf('‸') },
      extensions: [noteMarkdown()],
    }),
  );
}

/** The note after a sort at the caret, or null when nothing changes. */
function sortedNote(
  text: string,
  direction: 'ascending' | 'descending',
): string | null {
  const state = stateOf(text);
  const spec = tableEditSpec(state, sortRowsEdit(direction));
  if (spec === null) return null;
  const next = state.update(spec).state;
  const caret = next.selection.main.head;
  return `${next.sliceDoc(0, caret)}‸${next.sliceDoc(caret)}`;
}

await test('words sort without their case and their marks', () => {
  assert.deepEqual(sorted(['pear', '**Apple**', '[fig](z.md)', '`banana`']), [
    '**Apple**',
    '`banana`',
    '[fig](z.md)',
    'pear',
  ]);
  assert.deepEqual(sorted(['[[z|Ant]]', '[[Bee]]', '==Aal==']), [
    '==Aal==',
    '[[z|Ant]]',
    '[[Bee]]',
  ]);
});

await test('numbers in words and dates sort by their value', () => {
  assert.deepEqual(sorted(['item 10', 'item 2', 'Item 1']), [
    'Item 1',
    'item 2',
    'item 10',
  ]);
  assert.deepEqual(sorted(['2026-10-01', '2026-09-30', '2025-12-31']), [
    '2025-12-31',
    '2026-09-30',
    '2026-10-01',
  ]);
  assert.deepEqual(sorted(['1.10.0', '1.9.2', '1.2']), [
    '1.2',
    '1.9.2',
    '1.10.0',
  ]);
});

await test('a column of amounts sorts by its numbers', () => {
  for (const cells of [
    ['-20', '-3.5', '0', '1.25', '1.5', '10'],
    ['$2.50', '$10', '$1,200', '$1,200.50', '$1,000,000'],
    ['0,5 kg', '1,25 kg', '1,5 kg', '12 kg', '1.200 kg'],
    ['1.200,50 €', '2.000 €', '10.000 €'],
    ['1.500', '1.200.000', '1.200.001'],
    ['2 %', '10%', '100 %'],
    ['\u22125', '-4', '+1'],
    ['-$5', '$-4', '$1'],
    ["1'000", '2 000', '10 000'],
  ]) {
    assert.deepEqual(sorted([...cells].reverse()), cells);
    assert.deepEqual(sorted(cells, 'descending'), [...cells].reverse());
  }
});

await test('an empty cell goes to the end and equal cells keep their order', () => {
  assert.deepEqual(sorted(['b', '', 'a']), ['a', 'b', '']);
  assert.deepEqual(sorted(['b', '', 'a'], 'descending'), ['b', 'a', '']);
  assert.deepEqual(sorted(['2', '', '10']), ['2', '10', '']);
  assert.deepEqual(
    sortedPlaces(['a', 'A', 'b', 'a'], 'ascending'),
    [0, 1, 3, 2],
  );
  assert.deepEqual(
    sortedPlaces(['a', 'A', 'b', 'a'], 'descending'),
    [2, 0, 1, 3],
  );
});

await test('the rows move whole, below their header, with the caret', () => {
  const table = (rows: string) =>
    `Text\n\n| Name | Cost |\n| ---- | ---: |\n${rows}\n\nEnd`;
  assert.equal(
    sortedNote(
      table('| b    | 10‸ |\n| a    | 9  |\n| c    |    |'),
      'ascending',
    ),
    table('| a    |    9 |\n| b    |   10‸ |\n| c    |      |')
      .replace('|    9 |', '| 9    |')
      .replace('|   10‸ |', '| 10‸   |'),
  );
  assert.equal(
    sortedNote('| N‸ |\n| --- |\n| 1 |\n| 2 |', 'descending'),
    '| N‸   |\n| --- |\n| 2   |\n| 1   |',
  );
});

await test('a table that is in order does not change', () => {
  assert.equal(sortedNote('| N |\n|---|\n| 1‸ |\n| 2 |', 'ascending'), null);
  assert.equal(sortedNote('| N‸ |\n|---|', 'ascending'), null);
});

await test('a sort of random tables keeps each row and does not sort again', () => {
  const random = seededRandom(20_261_225);
  const cells = [
    '',
    'a',
    'B',
    '10',
    '2',
    '1,5',
    '$3',
    '**x**',
    'é',
    'a\\|b',
  ] as const;
  for (let round = 0; round < 200; round += 1) {
    const rows = Array.from(
      { length: 1 + random.below(8) },
      (_, index) => `| ${random.pick(cells)} | ${String(index)} |`,
    );
    const state = stateOf(`| ‸K | N |\n| --- | --- |\n${rows.join('\n')}\n`);
    for (const direction of ['ascending', 'descending'] as const) {
      const spec = tableEditSpec(state, sortRowsEdit(direction));
      if (spec === null) continue;
      const next = parsedWhole(state.update(spec).state);
      const [before, after] = [state, next].map((each) => {
        const table = tableAt(each, 2);
        assert.ok(table !== null);
        return tableData(each, table);
      });
      assert.deepEqual(after?.header, before?.header);
      assert.deepEqual(
        after?.body.map((row) => row.join('|')).sort(),
        before?.body.map((row) => row.join('|')).sort(),
      );
      assert.equal(tableEditSpec(next, sortRowsEdit(direction)), null);
    }
  }
});
