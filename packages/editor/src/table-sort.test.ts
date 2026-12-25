/** The order that a sort gives to the rows of a table. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import {
  openDocumentSession,
  startDocument,
} from '@tidynotebook/note-document';
import { editorBinding } from '@tidynotebook/note-document/editor-bridge';
import { seededRandom } from '../../markdown/test-data/random.ts';
import { noteMarkdown, parsedWhole } from './language.ts';
import {
  addRowEdit,
  moveRowDownEdit,
  moveRowUpEdit,
  removeRowEdit,
  tableAt,
  tableData,
  tableEditSpec,
  type TableEdit,
} from './table-grid.ts';
import {
  sortedPlaces,
  sortRowsSpec,
  type SortDirection,
} from './table-sort.ts';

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
  const spec = sortRowsSpec(state, direction);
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

await test('words in a column of amounts come after its numbers', () => {
  const cells = ['TBD', '10', '', '2.5', 'n/a', '3', '1.25'];
  assert.deepEqual(sorted(cells), ['1.25', '2.5', '3', '10', 'n/a', 'TBD', '']);
  assert.deepEqual(sorted(cells, 'descending'), [
    '10',
    '3',
    '2.5',
    '1.25',
    'TBD',
    'n/a',
    '',
  ]);
  assert.deepEqual(
    sorted(['Ann', '3M', 'Zoe'], 'descending'),
    ['Zoe', 'Ann', '3M'],
    'one amount between names is a name',
  );
});

await test('a column that hides its decimal mark reads as the person writes', () => {
  const order = (cells: readonly string[], locale: string) =>
    sortedPlaces(cells, 'ascending', locale).map((place) => cells[place]);
  assert.deepEqual(order(['1.200 €', '80 €'], 'de'), ['80 €', '1.200 €']);
  assert.deepEqual(order(['1.200 €', '80 €'], 'en'), ['1.200 €', '80 €']);
  assert.deepEqual(order(['1,200', '80'], 'en'), ['80', '1,200']);
  assert.deepEqual(order(['1,200', '80'], 'de'), ['1,200', '80']);
  assert.deepEqual(order(['1.200', '80', '2.5'], 'de'), ['1.200', '2.5', '80']);
});

await test('a cell sorts without its HTML tags, but code and links keep them', () => {
  assert.deepEqual(sorted(['<b>pear</b>', 'fig', 'apple<br/>']), [
    'apple<br/>',
    'fig',
    '<b>pear</b>',
  ]);
  assert.deepEqual(sorted(['`<p>`', '', '`<a>`', '`<b>`']), [
    '`<a>`',
    '`<b>`',
    '`<p>`',
    '',
  ]);
  assert.deepEqual(sorted(['<https://b.example>', '<https://a.example>']), [
    '<https://a.example>',
    '<https://b.example>',
  ]);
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
      table('| b    | 10‸ |\n| a | 9  |  \n| c    |    |'),
      'ascending',
    ),
    table('| a | 9  |  \n| b    | 10‸ |\n| c    |    |'),
  );
  assert.equal(
    sortedNote('| N‸ |\n| --- |\n| 1 |\n| 2 |', 'descending'),
    '| N‸ |\n| --- |\n| 2 |\n| 1 |',
  );
  assert.equal(
    sortedNote('> | N |\n> |---|\n> | 2 |\n> | 1‸ |', 'ascending'),
    '> | N |\n> |---|\n> | 1‸ |\n> | 2 |',
  );
});

await test('a table that is in order does not change', () => {
  assert.equal(sortedNote('| N |\n|---|\n| 1‸ |\n| 2 |', 'ascending'), null);
  assert.equal(sortedNote('| N‸ |\n|---|', 'ascending'), null);
});

await test('a long table that the parser did not finish sorts whole', () => {
  const rows = Array.from(
    { length: 1_200 },
    (_, index) => `| ${String((index * 7) % 1_200)} | row ${String(index)} |`,
  );
  const top = '| Count | Name |\n| --- | --- |\n';
  const doc = `${top}${rows.join('\n')}\n\nEnd`;
  for (const anchor of [2, top.length + 2, doc.length - 22]) {
    const state = EditorState.create({ doc, extensions: [noteMarkdown()] });
    const spec = sortRowsSpec(state, 'ascending', anchor);
    assert.ok(spec !== null, `no sort at ${String(anchor)}`);
    const lines = state.update(spec).state.doc.toString().split('\n');
    assert.deepEqual(lines.slice(-2), ['', 'End']);
    assert.deepEqual([...lines.slice(2, -2)].sort(), [...rows].sort());
    assert.deepEqual(
      lines.slice(2, -2).map((line) => Number(/\d+/.exec(line)?.[0])),
      rows.map((_, index) => index),
    );
  }
});

type Edit = (state: EditorState) => TransactionSpec | null;

/** The stored note after one edit, written as the sync plugin does. */
function storedEdit(start: Uint8Array, edit: Edit): Uint8Array {
  const session = openDocumentSession(start);
  const { text } = editorBinding(session);
  const state = stateOf(`‸${session.text()}`);
  const spec = edit(state);
  let moved = 0;
  if (spec !== null)
    state.update(spec).changes.iterChanges((from, to, _fromB, _toB, insert) => {
      if (to > from) text.delete(from + moved, to - from);
      if (insert.length > 0) text.insert(from + moved, insert.toString());
      moved += insert.length - (to - from);
    });
  const stored = session.encode();
  session.destroy();
  return stored;
}

/** The note after two people edit it before their changes meet. */
function editedByTwo(note: string, first: Edit, second: Edit): string {
  const start = startDocument(note);
  const session = openDocumentSession(storedEdit(start, first));
  assert.ok(session.applyRemote(storedEdit(start, second)).ok);
  const text = session.text();
  session.destroy();
  return text;
}

await test('a table stays a table when a sort meets the edit of another person', () => {
  const random = seededRandom(20_261_226);
  const names = ['Ann Clark', 'Henry Moss', 'Ana Clarke', 'Hen', ''] as const;
  const directions = ['ascending', 'descending'] as const;
  for (let round = 0; round < 60; round += 1) {
    const rows = Array.from({ length: 2 + random.below(12) }, (_, index) => [
      random.pick(names),
      String(random.below(30)),
      `row ${String(index)}.`,
    ]);
    const lead = random.pick(['', '> '] as const);
    const note = [
      'Text',
      '',
      '| C0 | C1 | C2 |',
      '| --- | --- | --- |',
      ...rows.map((row) => `| ${row.join(' | ')} |`),
      '',
      'End',
    ]
      .map((line) => `${lead}${line}`)
      .join('\n');
    const sort =
      (column: number, direction: SortDirection): Edit =>
      (state) =>
        sortRowsSpec(state, direction, note.indexOf(`C${String(column)}`));
    const column = random.below(2);
    const direction = random.pick(directions);
    const row = random.below(rows.length);
    const at = note.indexOf(`row ${String(row)}.`);
    const grid =
      (edit: TableEdit): Edit =>
      (state) =>
        tableEditSpec(state, edit, at);
    for (const [name, other] of [
      ['type', () => ({ changes: { from: at + 3, insert: 'X' } })],
      ['add', grid(addRowEdit)],
      ['delete', grid(removeRowEdit)],
      ['move', grid(row === 0 ? moveRowDownEdit : moveRowUpEdit)],
      ['same sort', sort(column, direction)],
      ['other sort', sort(1 - column, random.pick(directions))],
    ] as const) {
      const merged = editedByTwo(note, sort(column, direction), other);
      const shown = `${name}\n${note}\n\n${merged}`;
      const state = stateOf(merged.replace('C0', '‸C0'));
      const table = tableAt(state, state.selection.main.head);
      assert.ok(table !== null, shown);
      const data = tableData(state, table);
      assert.deepEqual(data.header.slice(0, 3), ['C0', 'C1', 'C2'], shown);
      assert.ok(merged.endsWith(`\n${lead}\n${lead}End`), shown);
      if (name === 'type') {
        assert.ok(merged.includes('X'), shown);
        for (const cells of rows)
          assert.ok(merged.replace('X', '').includes(cells.join(' | ')), shown);
        continue;
      }
      // Without its last row, the rows that the sort puts below it have no
      // place, so they can go out of the table with their text.
      if (name === 'delete' && row === rows.length - 1) continue;
      const found = new Set(data.body.map((cells) => cells.join('|')));
      for (const [index, cells] of rows.entries())
        if (name !== 'delete' || index !== row)
          assert.ok(found.has(cells.join('|')), shown);
    }
  }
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
      const spec = sortRowsSpec(state, direction);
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
      assert.equal(sortRowsSpec(next, direction), null);
    }
  }
});
