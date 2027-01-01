/**
 * The table grid checks.
 *
 * The model, the writer, the commands and the three filters are functions of
 * `EditorState`, so every rule is proved here without a view. The notation
 * marks the selection inside the source: `‸` is a cursor, `«text»` a range.
 */
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import {
  EditorSelection,
  StateEffect,
  EditorState,
  type TransactionSpec,
} from '@codemirror/state';
import {
  history,
  undoDepth,
  redoDepth,
  undo,
  redo,
} from '@codemirror/commands';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { BlockWrapper } from '@codemirror/view';
import { formatContextOf } from './format-context.ts';
import { noteMarkdownExtensions, parsedWhole } from './language.ts';
import {
  type TableData,
  type TableEdit,
  moveColumnEdit,
  moveRowEdit,
  alignColumnEdit,
  insertColumnLeftEdit,
  insertRowAboveEdit,
  addColumnEdit,
  addRowEdit,
  appendColumnEdit,
  appendRowEdit,
  cellAboveEdit,
  cellBelowEdit,
  cellText,
  pastedCells,
  gridParts,
  measurableRange,
  nextCellEdit,
  previousCellEdit,
  removeColumnEdit,
  removeRowEdit,
  tableAt,
  tablesIn,
  tableData,
  tableEditSpec,
  tableGridEditing,
  writeTable,
  type TableBox,
} from './table-grid.ts';
import { drawnRows, type DrawnCell } from './table-measure.ts';

// A table is read from the tree within a time budget, and a busy machine can
// end that budget. The clock stands still, so only a test that moves it
// meets the end of a budget.
mock.method(Date, 'now', () => 0);

/** Builds a state from text that marks its selection. */
function stateOf(source: string, editing = false): EditorState {
  const extensions = [
    noteMarkdownExtensions({ headless: true }),
    editing ? tableGridEditing() : [],
  ];
  const start = source.indexOf('«');
  if (start !== -1) {
    const rest = source.replace('«', '');
    const end = rest.indexOf('»');
    return parsedWhole(
      EditorState.create({
        doc: rest.replace('»', ''),
        selection: { anchor: start, head: end },
        extensions,
      }),
    );
  }
  const cursor = source.indexOf('‸');
  assert.notEqual(cursor, -1, 'the source needs a cursor or a range');
  return parsedWhole(
    EditorState.create({
      doc: source.replace('‸', ''),
      selection: { anchor: cursor },
      extensions,
    }),
  );
}

/** The longest text that each column of a table draws. */
function columnLengths(state: EditorState, table: TableBox): number[] {
  const rows = table.rows.filter((row) => row.kind !== 'delimiter');
  const tree = ensureSyntaxTree(state, table.to, 1_000) ?? syntaxTree(state);
  const lengths: number[] = [];
  for (const cells of drawnRows(state, tree, rows))
    cells.forEach(({ text }, column) => {
      lengths[column] = Math.max(lengths[column] ?? 0, text.length);
    });
  return lengths;
}

/** The document of a state with its selection marked. */
function marked(state: EditorState): string {
  const { from, to } = state.selection.main;
  const text = state.doc.toString();
  return from === to
    ? `${text.slice(0, from)}‸${text.slice(from)}`
    : `${text.slice(0, from)}«${text.slice(from, to)}»${text.slice(to)}`;
}

/** Applies a spec and returns the marked document. */
function applied(state: EditorState, spec: TransactionSpec | null): string {
  assert.notEqual(spec, null, 'the command declined');
  if (spec === null) return '';
  return marked(state.update(spec).state);
}

/** An aligned table of two columns and one body row. */
const aligned = '| a   | b   |\n| --- | --- |\n| 1   | 2   |';

/** The table of a state, read and written again. */
function rewritten(source: string): string {
  const state = stateOf(`${source}‸`);
  const table = tableAt(state, 1);
  assert.notEqual(table, null, 'no table');
  if (table === null) return '';
  return writeTable(tableData(state, table)).text;
}

await test('an aligned table is written back as it is', () => {
  assert.equal(rewritten(aligned), aligned);
});

await test('a headless table round trip completes after the cold parse budget ends', (t) => {
  let time = 0;
  const clock = t.mock.method(Date, 'now', () => (time += 100));
  try {
    assert.equal(rewritten(aligned), aligned);
  } finally {
    clock.mock.restore();
  }
});

await test('the writer aligns the columns and keeps the colons', () => {
  assert.equal(
    rewritten('| a | bbbbb |\n| :-- | --: |\n|1|2|'),
    '| a   | bbbbb |\n| :-- | ----: |\n| 1   | 2     |',
  );
  assert.equal(
    rewritten('| a | bbbbb |\n|:--|--:|\n|1|2|'),
    '| a   | bbbbb |\n|:----|------:|\n| 1   | 2     |',
  );
  assert.equal(
    rewritten('a | b\n:-: | ---\n1 | 2'),
    '| a   | b   |\n| :-: | --- |\n| 1   | 2   |',
  );
});

await test('a cell that a row holds beyond the header is kept', () => {
  assert.equal(
    rewritten('| a | b |\n| --- | --- |\n| 1 | 2 | 3 |'),
    '| a   | b   |     |\n| --- | --- | --- |\n| 1   | 2   | 3   |',
  );
});

await test('a table in a quote keeps its quote on every line', () => {
  const state = stateOf('> | a | b |\n> | --- | --- |\n> | 1 | 2 |‸');
  const table = tableAt(state, 4);
  assert.notEqual(table, null);
  if (table === null) return;
  assert.equal(
    writeTable(tableData(state, table)).text,
    '| a   | b   |\n> | --- | --- |\n> | 1   | 2   |',
  );
});

await test('Tab moves to the next cell and selects its text', () => {
  const state = stateOf('| a‸   | b   |\n| --- | --- |\n| 1   | 2   |');
  assert.equal(
    applied(state, tableEditSpec(state, nextCellEdit)),
    '| a   | «b»   |\n| --- | --- |\n| 1   | 2   |',
  );
  const endOfRow = stateOf('| a   | b‸   |\n| --- | --- |\n| 1   | 2   |');
  assert.equal(
    applied(endOfRow, tableEditSpec(endOfRow, nextCellEdit)),
    '| a   | b   |\n| --- | --- |\n| «1»   | 2   |',
  );
});

await test('Tab in the last cell adds a row', () => {
  const state = stateOf('| a   | b   |\n| --- | --- |\n| 1   | 2‸   |');
  assert.equal(
    applied(state, tableEditSpec(state, nextCellEdit)),
    '| a   | b   |\n| --- | --- |\n| 1   | 2   |\n| ‸    |     |',
  );
});

await test('Shift and Tab moves back and declines in the first cell', () => {
  const state = stateOf('| a   | b   |\n| --- | --- |\n| 1‸   | 2   |');
  assert.equal(
    applied(state, tableEditSpec(state, previousCellEdit)),
    '| a   | «b»   |\n| --- | --- |\n| 1   | 2   |',
  );
  const first = stateOf('| a‸   | b   |\n| --- | --- |\n| 1   | 2   |');
  assert.equal(tableEditSpec(first, previousCellEdit), null);
});

await test('Enter moves down, and adds a row under the last one', () => {
  const header = stateOf('| a   | b‸   |\n| --- | --- |\n| 1   | 2   |');
  assert.equal(
    applied(header, tableEditSpec(header, cellBelowEdit)),
    '| a   | b   |\n| --- | --- |\n| 1   | 2‸   |',
  );
  const last = stateOf('| a   | b   |\n| --- | --- |\n| 1   | 2‸   |');
  assert.equal(
    applied(last, tableEditSpec(last, cellBelowEdit)),
    '| a   | b   |\n| --- | --- |\n| 1   | 2   |\n|     | ‸    |',
  );
});

await test('Shift and Enter moves up, and stays in the header', () => {
  const body = stateOf('| a   | b   |\n| --- | --- |\n| 1‸   | 2   |');
  assert.equal(
    applied(body, tableEditSpec(body, cellAboveEdit)),
    '| a‸   | b   |\n| --- | --- |\n| 1   | 2   |',
  );
  const header = stateOf('| a‸   | b   |\n| --- | --- |\n| 1   | 2   |');
  assert.equal(
    applied(header, tableEditSpec(header, cellAboveEdit)),
    '| a‸   | b   |\n| --- | --- |\n| 1   | 2   |',
  );
});

await test('the header row and the last column cannot be removed', () => {
  const header = stateOf('| a‸   | b   |\n| --- | --- |\n| 1   | 2   |');
  assert.equal(tableEditSpec(header, removeRowEdit), null);
  const one = stateOf('| a‸   |\n| --- |\n| 1   |');
  assert.equal(tableEditSpec(one, removeColumnEdit), null);
});

await test('navigation keeps source and a table edit aligns it', () => {
  const state = stateOf('|a|bb|\n|-|-|\n|1‸|2|');
  assert.equal(
    applied(state, tableEditSpec(state, cellAboveEdit)),
    '|a‸|bb|\n|-|-|\n|1|2|',
  );
  assert.equal(
    applied(state, tableEditSpec(state, alignColumnEdit('right'))),
    '| a   | bb  |\n|-:|-|\n| 1‸   | 2   |',
  );
});

await test('a command outside a table declines', () => {
  const state = stateOf('Text‸');
  assert.equal(tableEditSpec(state, nextCellEdit), null);
});

await test('a command changes no character that it keeps', () => {
  // The changes are the smallest ones, so the text of a cell the command did
  // not touch is never replaced, and a remote edit of it survives.
  const moved = stateOf(`${aligned.replace('| a   ', '| a‸   ')}`);
  const move = tableEditSpec(moved, nextCellEdit);
  assert.notEqual(move, null);
  assert.equal(moved.update(move ?? {}).changes.empty, true);

  const state = stateOf(aligned.replace('| a   ', '| a‸   '));
  const spec = tableEditSpec(state, addColumnEdit);
  assert.notEqual(spec, null);
  const changes = state.update(spec ?? {}).changes;
  const kept = [
    aligned.indexOf('b'),
    aligned.indexOf('1'),
    aligned.indexOf('2'),
  ];
  changes.iterChangedRanges((fromA, toA) => {
    for (const at of kept)
      assert.ok(
        at < fromA || at >= toA,
        `the change covers ${aligned[at] ?? ''}`,
      );
  });
});

/** The head after one move of a person to `pos`. */
function moved(
  source: string,
  pos: number,
  userEvent: 'select' | 'select.pointer',
): number {
  const state = stateOf(source, true);
  return state.update({ selection: { anchor: pos }, userEvent }).state.selection
    .main.head;
}

await test('a pointer in the padding of a cell places the caret at its text', () => {
  const at = '| a‸   | b   |\n| --- | --- |\n| 1   | 2   |';
  const doc = aligned;
  // After the text of `b`, in its padding.
  assert.equal(
    moved(at, doc.indexOf('b') + 2, 'select.pointer'),
    doc.indexOf('b') + 1,
  );
  // In the padding before the text of `b`.
  assert.equal(
    moved(at, doc.indexOf('b') - 1, 'select.pointer'),
    doc.indexOf('b'),
  );
});

await test('an empty cell takes the caret one space after its separator', () => {
  const doc = '| a   | b   |\n| --- | --- |\n|     | 2   |';
  const source = doc.replace('| a', '| a‸');
  const row = doc.lastIndexOf('\n') + 1;
  assert.equal(moved(source, row + 4, 'select.pointer'), row + 2);
});

await test('the caret never stands on the delimiter row', () => {
  const source = aligned.replace('| b   ', '| b‸   ');
  const delimiter = aligned.indexOf('| ---', 5);
  // A move down from the header lands in the body, in the same column.
  assert.equal(
    moved(source, delimiter + 9, 'select'),
    aligned.indexOf('2') + 1,
  );
});

await test('an arrow along a row steps from one cell text to the next', () => {
  const source = aligned.replace('| a   ', '| a‸   ');
  const doc = aligned;
  // Right from the end of `a` lands in the padding, and goes on to `b`.
  assert.equal(moved(source, doc.indexOf('a') + 2, 'select'), doc.indexOf('b'));
  // Right from the end of the last cell of a row goes to the next row.
  const endOfB = aligned.replace('| b   ', '| b‸   ');
  assert.equal(moved(endOfB, doc.indexOf('b') + 2, 'select'), doc.indexOf('1'));
  // Left from the start of `b` goes to the end of `a`.
  const startOfB = aligned.replace('| b', '| ‸b');
  assert.equal(
    moved(startOfB, doc.indexOf('b') - 1, 'select'),
    doc.indexOf('a') + 1,
  );
});

await test('End stops at the last cell of the row', () => {
  const source = aligned.replace('| a   ', '| a‸   ');
  const lineEnd = aligned.indexOf('\n');
  assert.equal(moved(source, lineEnd, 'select'), aligned.indexOf('b') + 1);
});

await test('a selected range and a move by a program keep their place', () => {
  const state = stateOf(aligned.replace('| a', '| ‸a'), true);
  const range = state.update({
    selection: EditorSelection.range(0, 12),
    userEvent: 'select',
  }).state.selection.main;
  assert.deepEqual([range.from, range.to], [0, 12]);
  const program = state.update({ selection: { anchor: 4 } }).state.selection
    .main;
  assert.equal(program.head, 4);
});

/**
 * The marked document after one edit of a person at `from` to `to`.
 *
 * The edit runs through the editing extensions, so the filters of the table
 * decide what it does, as they do for a key press.
 */
function edited(
  source: string,
  change: {
    readonly from: number;
    readonly to: number;
    readonly insert?: string;
  },
  userEvent: string,
): string {
  const state = stateOf(source, true);
  const insert = change.insert ?? '';
  return marked(
    state.update({
      changes: { from: change.from, to: change.to, insert },
      selection: { anchor: change.from + insert.length },
      userEvent,
    }).state,
  );
}

/** Backspace at the caret of a marked source, `times` times. */
function backspaces(source: string, times: number): string {
  let current = source;
  for (let index = 0; index < times; index += 1) {
    const head = current.indexOf('‸');
    if (head === 0) break;
    current = edited(current, { from: head - 1, to: head }, 'delete.backward');
  }
  return current;
}

await test('Backspace through a cell empties it and never removes it', () => {
  // The fault the owner met: the padding went after the text, the cell was
  // left with no width, and the row lost it.
  const start = '| ab‸  | c   |\n| --- | --- |\n| 1   | 2   |';
  assert.equal(
    backspaces(start, 8),
    '| ‸    | c   |\n| --- | --- |\n| 1   | 2   |',
  );
  const tight = '|a‸|b|\n|-|-|\n|1|2|';
  assert.equal(backspaces(tight, 3), '| ‸    | b   |\n|-|-|\n| 1   | 2   |');
});

await test('Delete at the end of a cell keeps the next cell', () => {
  const start = '| a‸   | b   |\n| --- | --- |\n| 1   | 2   |';
  let current = start;
  for (let index = 0; index < 6; index += 1) {
    const head = current.indexOf('‸');
    current = edited(current, { from: head, to: head + 1 }, 'delete.forward');
  }
  assert.equal(current, start);
});

await test('a selection across two cells clears their text', () => {
  const doc = aligned;
  assert.equal(
    edited(
      `${doc}‸`,
      { from: doc.indexOf('a'), to: doc.indexOf('b') + 1 },
      'delete.selection',
    ),
    '| ‸    |     |\n| --- | --- |\n| 1   | 2   |',
  );
});

await test('a selection across two rows clears their text and keeps both', () => {
  const doc = aligned;
  assert.equal(
    edited(
      `${doc}‸`,
      { from: doc.indexOf('b'), to: doc.indexOf('1') + 1 },
      'delete.selection',
    ),
    '| a   | ‸    |\n| --- | --- |\n|     | 2   |',
  );
});

await test('a cut of a whole row leaves the row with empty cells', () => {
  const doc = `${aligned}\n| 3   | 4   |`;
  const row = doc.lastIndexOf('\n') + 1;
  assert.equal(
    edited(`${doc}‸`, { from: row, to: doc.length }, 'delete.cut'),
    '| a   | b   |\n| --- | --- |\n| 1   | 2   |\n| ‸    |     |',
  );
});

await test('a selection from the text above into a table keeps the table', () => {
  const doc = `Intro\n\n${aligned}`;
  assert.equal(
    edited(
      `${doc}‸`,
      { from: 0, to: doc.indexOf('a') + 1 },
      'delete.selection',
    ),
    '‸\n|     | b   |\n| --- | --- |\n| 1   | 2   |',
  );
});

await test('new text over the text above and a cell has the caret after it', () => {
  const doc = `Intro\n\n${aligned}`;
  const to = doc.indexOf('a') + 1;
  const rest = '\n|     | b   |\n| --- | --- |\n| 1   | 2   |';
  const over = (from: number, insert: string, event: string): string =>
    edited(`${doc}‸`, { from, to, insert }, event);
  assert.equal(over(2, 'x', 'input.type'), `Inx‸${rest}`);
  assert.equal(over(0, 'two words', 'input.paste'), `two words‸${rest}`);
  const under = `${aligned}\n\n${doc}`;
  const change = {
    from: under.indexOf('\n\n') + 1,
    to: under.lastIndexOf('a') + 1,
    insert: 'xy',
  };
  assert.equal(
    edited(`${under}‸`, change, 'input.type'),
    `${aligned}\n\nxy‸${rest}`,
  );
});

await test('a selection from a table into the text below keeps the table', () => {
  const doc = `${aligned}\n\nOutro`;
  assert.equal(
    edited(
      `${doc}‸`,
      { from: doc.indexOf('2'), to: doc.indexOf('tro') },
      'delete.selection',
    ),
    // The blank line under the table stays, so the rest of the text is not
    // read as one more row of it.
    '| a   | b   |\n| --- | --- |\n| 1   | ‸    |\n\ntro',
  );
});

await test('the text under a table never joins it as a row', () => {
  // Regression: Backspace at the start of the text under a table removed the
  // blank line between them, and GFM read the text as a new row.
  const doc = `${aligned}\n\nOutro`;
  const outro = doc.indexOf('Outro');
  assert.equal(
    edited(
      `${doc.slice(0, outro)}‸${doc.slice(outro)}`,
      { from: outro - 1, to: outro },
      'delete.backward',
    ),
    `${aligned}\n‸\nOutro`,
  );
  // Text written on the blank line starts under it, and not in the table.
  const blank = doc.indexOf('\n\n') + 1;
  assert.equal(
    edited(`${doc}‸`, { from: blank, to: blank, insert: 'x' }, 'input.type'),
    `${aligned}\n\nx‸\nOutro`,
  );
  // The same on a blank line that has a space.
  const spaced = `${aligned}\n \nOutro`;
  assert.equal(
    edited(
      `${spaced}‸`,
      { from: blank + 1, to: blank + 1, insert: 'x' },
      'input.type',
    ),
    `${aligned}\n\n x‸\nOutro`,
  );
  // A table with text right under it already is left as it stands.
  const joined = `${aligned}\nOutro`;
  assert.equal(
    edited(
      `${joined}‸`,
      { from: joined.length, to: joined.length, insert: '!' },
      'input.type',
    ),
    `${joined}!‸`,
  );
});

await test('the line break between two rows and the delimiter row stay', () => {
  const doc = aligned;
  const text = (source: string): string => source.replace('‸', '');
  const header = doc.indexOf('\n');
  assert.equal(
    text(
      edited(`${doc}‸`, { from: header, to: header + 1 }, 'delete.backward'),
    ),
    aligned,
  );
  const delimiter = doc.indexOf('| ---');
  assert.equal(
    text(
      edited(
        `${doc}‸`,
        { from: delimiter, to: delimiter + 13 },
        'delete.selection',
      ),
    ),
    aligned,
  );
});

await test('typing inside the text of a cell is left as it is', () => {
  // The common case is not rewritten, so it costs nothing and an IME or an
  // undo meets the plain edit.
  const doc = aligned;
  const at = doc.indexOf('a') + 1;
  assert.equal(
    edited(`${doc}‸`, { from: at, to: at, insert: 'x' }, 'input.type'),
    '| ax‸   | b   |\n| --- | --- |\n| 1   | 2   |',
  );
});

await test('a deletion of the whole table removes it', () => {
  const doc = `Intro\n\n${aligned}\n\nOutro`;
  const state = stateOf(`${doc}‸`, true);
  const from = doc.indexOf('| a');
  const to = from + aligned.length;
  const next = state.update({
    changes: { from, to },
    userEvent: 'delete.selection',
  }).state;
  assert.equal(next.doc.toString(), 'Intro\n\n\n\nOutro');
});

await test('work of another device may change the separators', () => {
  const state = stateOf(aligned.replace('| a', '| ‸a'), true);
  const next = state.update({ changes: { from: 0, to: 1 } }).state;
  assert.equal(next.doc.toString(), aligned.slice(1));
});

await test('a pipe typed into a cell is escaped', () => {
  const doc = aligned;
  const at = doc.indexOf('a') + 1;
  assert.equal(
    edited(`${doc}‸`, { from: at, to: at, insert: '|' }, 'input.type'),
    '| a\\|‸ | b   |\n| --- | --- |\n| 1   | 2   |',
  );
});

await test('a letter that comes with the separator after its cell adds no pipe', () => {
  const doc =
    '| a   | b        |\n| --- | -------- |\n| 1   | **bold** |\n\nOutro';
  const pipe = doc.lastIndexOf('|');
  const written =
    '| a   | b         |\n| --- | --------- |\n| 1   | **bold**x‸ |\n\nOutro';
  for (const to of [pipe + 1, pipe + 2])
    assert.equal(
      edited(`${doc}‸`, { from: pipe, to, insert: 'x|' }, 'input.type'),
      written,
    );
});

await test('a pasted line break in a cell becomes a space', () => {
  const doc = aligned;
  const at = doc.indexOf('a') + 1;
  assert.equal(
    edited(`${doc}‸`, { from: at, to: at, insert: 'x\ny' }, 'input.paste'),
    '| ax y‸ | b   |\n| ---- | --- |\n| 1    | 2   |',
  );
});

await test('text typed outside a table is left as it is', () => {
  const state = stateOf(`Text‸\n\n${aligned}`, true);
  const next = state.update({
    changes: { from: 4, insert: '|\n' },
    userEvent: 'input.type',
  }).state;
  assert.ok(next.doc.toString().startsWith('Text|\n'));
});

await test('the text of a cell escapes a bare pipe and joins its lines', () => {
  assert.equal(cellText('a|b', false), 'a\\|b');
  assert.equal(cellText('a\\|b', false), 'a\\|b');
  assert.equal(cellText('|b', true), '|b');
  assert.equal(cellText('a\r\nb\nc', false), 'a b c');
});

await test('the format context states the row and the columns of the caret', () => {
  assert.deepEqual(formatContextOf(stateOf(aligned.replace('| a', '| a‸'))), {
    table: true,
    bodyRow: false,
    row: 0,
    rows: 2,
    column: 0,
    columns: 2,
    align: null,
    itemUp: false,
    itemDown: false,
    itemIn: false,
    itemOut: false,
  });
  assert.deepEqual(formatContextOf(stateOf(aligned.replace('| 1', '| 1‸'))), {
    table: true,
    bodyRow: true,
    row: 1,
    rows: 2,
    column: 0,
    columns: 2,
    align: null,
    itemUp: false,
    itemDown: false,
    itemIn: false,
    itemOut: false,
  });
});

await test('the format context states whether the caret is in a table', () => {
  assert.equal(
    formatContextOf(stateOf(aligned.replace('| a', '| a‸'))).table,
    true,
  );
  assert.equal(formatContextOf(stateOf(`Text‸\n\n${aligned}`)).table, false);
});

await test('each table gets one wrapper and atomic separators', () => {
  const doc = `${aligned}\n\nText\n\n${aligned}`;
  const state = stateOf(`${doc}‸`);
  const parts = gridParts(state, [{ from: 0, to: doc.length }]);
  const wrappers: [number, number][] = [];
  for (let cursor = parts.wrappers.iter(); cursor.value !== null; cursor.next())
    wrappers.push([cursor.from, cursor.to]);
  const second = doc.lastIndexOf('| a');
  assert.deepEqual(wrappers, [
    [0, aligned.length],
    [second, second + aligned.length],
  ]);
  const atomic: string[] = [];
  parts.atomic.between(0, aligned.length, (from, to) => {
    atomic.push(doc.slice(from, to));
  });
  // Three pipes for each of two rows, and the whole delimiter row.
  assert.deepEqual(atomic, ['|', '|', '|', '| --- | --- |', '|', '|', '|']);
});

await test('a drag moves a body row, and the header row stays first', () => {
  // A handle names its cell, wherever the caret is.
  const doc = `Text‸\n\n${aligned}\n| 3   | 4   |\n| 5   | 6   |`;
  const state = stateOf(doc);
  const five = doc.indexOf('5');
  assert.equal(
    applied(state, tableEditSpec(state, moveRowEdit(1), five)),
    'Text\n\n| a   | b   |\n| --- | --- |\n| 5‸   | 6   |\n| 1   | 2   |\n| 3   | 4   |',
  );
  const header = doc.indexOf('a');
  assert.equal(tableEditSpec(state, moveRowEdit(2), header), null);
  assert.equal(tableEditSpec(state, moveRowEdit(0), five), null);
});

await test('a drag moves a column with its alignment', () => {
  const doc =
    'Text‸\n\n| a   | b   | c   |\n| --- | --: | --- |\n| 1   | 2   | 3   |';
  const state = stateOf(doc);
  assert.equal(
    applied(state, tableEditSpec(state, moveColumnEdit(2), doc.indexOf('b'))),
    'Text\n\n| a   | c   | b‸   |\n| --- | --- | --: |\n| 1   | 3   | 2   |',
  );
  assert.equal(tableEditSpec(state, moveColumnEdit(3), doc.indexOf('b')), null);
});

await test('a space typed at the end of a cell stays before the next text', () => {
  // A rewrite reads the whole text of a cell, so the space that a person just
  // typed is text and not padding.
  const doc = aligned;
  const at = doc.indexOf('a') + 1;
  const spaced = edited(
    `${doc}‸`,
    { from: at, to: at, insert: ' ' },
    'input.type',
  );
  const head = spaced.indexOf('‸');
  assert.equal(
    edited(spaced, { from: head, to: head, insert: '|' }, 'input.type'),
    '| a \\|‸ | b   |\n| ---- | --- |\n| 1    | 2   |',
  );
});

await test('pasted text that holds cells is read as rows of cells', () => {
  // A copied row of this editor, a copied table, and a range of a
  // spreadsheet, which arrives with tabs.
  assert.deepEqual(pastedCells('Alice | Engineer | Core'), [
    ['Alice', 'Engineer', 'Core'],
  ]);
  assert.deepEqual(
    pastedCells('| a   | b   |\n| --- | --- |\n| 1   | 2   |\n'),
    [
      ['a', 'b'],
      ['1', '2'],
    ],
  );
  assert.deepEqual(pastedCells('x\ty\r\nz\tw'), [
    ['x', 'y'],
    ['z', 'w'],
  ]);
  // An escaped pipe is text of its cell.
  assert.deepEqual(pastedCells('a \\| b | c'), [['a \\| b', 'c']]);
  // Text of one cell is not a grid, even with line breaks: a paragraph
  // pasted into a cell stays in that cell.
  assert.equal(pastedCells('plain words'), null);
  assert.equal(pastedCells('two\nlines'), null);
});

await test('a copied row pasted into a row fills its cells', () => {
  const doc = `${aligned}\n| 3   | 4   |`;
  const at = doc.lastIndexOf('| 3') + 2;
  assert.equal(
    edited(
      `${doc}‸`,
      { from: at, to: at + 1, insert: '| x   | y   |' },
      'input.paste',
    ),
    '| a   | b   |\n| --- | --- |\n| 1   | 2   |\n| x   | y‸   |',
  );
});

await test('a paste of more cells than the table holds grows the table', () => {
  const doc = aligned;
  const at = doc.indexOf('2');
  assert.equal(
    edited(
      `${doc}‸`,
      { from: at, to: at + 1, insert: 'p\tq\nr\ts' },
      'input.paste',
    ),
    '| a   | b   |     |\n| --- | --- | --- |\n| 1   | p   | q   |\n|     | r   | s‸   |',
  );
});

await test('a row goes above the row of the caret, never above the header', () => {
  const body = stateOf('| a   | b   |\n| --- | --- |\n| 1‸   | 2   |');
  assert.equal(
    applied(body, tableEditSpec(body, insertRowAboveEdit)),
    '| a   | b   |\n| --- | --- |\n| ‸    |     |\n| 1   | 2   |',
  );
  const header = stateOf('| a‸   | b   |\n| --- | --- |\n| 1   | 2   |');
  assert.equal(tableEditSpec(header, insertRowAboveEdit), null);
});

await test('a column goes left of the column of the caret', () => {
  const state = stateOf('| a‸   | b   |\n| --- | --- |\n| 1   | 2   |');
  assert.equal(
    applied(state, tableEditSpec(state, insertColumnLeftEdit)),
    '| ‸    | a   | b   |\n| --- | --- | --- |\n|     | 1   | 2   |',
  );
});

await test('a column takes the alignment a person sets', () => {
  const state = stateOf('| a   | b‸   |\n| --- | --- |\n| 1   | 2   |');
  assert.equal(
    applied(state, tableEditSpec(state, alignColumnEdit('right'))),
    '| a   | b‸   |\n| --- | --: |\n| 1   | 2   |',
  );
  const centred = stateOf('| a   | b‸   |\n| --- | --: |\n| 1   | 2   |');
  assert.equal(
    applied(centred, tableEditSpec(centred, alignColumnEdit(null))),
    '| a   | b‸   |\n| --- | --- |\n| 1   | 2   |',
  );
});

await test('an add bar adds a row or a column at the end, from any cell', () => {
  // The bar under the table and the bar at its right edge act on the table and
  // not on the cell of the caret, so a press from the header adds at the end
  // all the same.
  const inHeader = stateOf(aligned.replace('| a   ', '| a‸   '));
  assert.equal(
    applied(inHeader, tableEditSpec(inHeader, appendRowEdit)),
    '| a   | b   |\n| --- | --- |\n| 1   | 2   |\n| ‸    |     |',
  );
  assert.equal(
    applied(inHeader, tableEditSpec(inHeader, appendColumnEdit)),
    '| a   | b   | ‸    |\n| --- | --- | --- |\n| 1   | 2   |     |',
  );
  const inBody = stateOf(aligned.replace('| 1   ', '| 1‸   '));
  assert.equal(
    applied(inBody, tableEditSpec(inBody, appendColumnEdit)),
    '| a   | b   | ‸    |\n| --- | --- | --- |\n| 1   | 2   |     |',
  );
});

await test('empty cells without padding keep their column in the table model', () => {
  const state = stateOf('| a | b | c |\n| --- | --- | --- |\n|x||z|‸');
  const table = tableAt(state, 1);
  assert.ok(table);
  assert.deepEqual(tableData(state, table).body, [['x', '', 'z']]);
});

await test('column tracks include the full large table and change only with text', () => {
  const source =
    '| Date | Value |\n| --- | --- |\n' +
    '| short | 1 |\n'.repeat(2000) +
    '| longestwordinthetable | 2 |';
  const state = stateOf(source + '‸');
  const table = tableAt(state, 1);
  assert.ok(table);
  const tracks = columnLengths(state, table);
  const offscreen = tableAt(state, source.length - 2);
  assert.ok(offscreen);
  assert.deepEqual(columnLengths(state, offscreen), tracks);
  assert.deepEqual(tracks, [21, 5]);
  // This model check needs the edited table, independent of the view parse budget.
  const edited = parsedWhole(
    state.update({
      changes: {
        from: source.indexOf('longestwordinthetable'),
        to: source.indexOf('longestwordinthetable') + 21,
        insert: 'x',
      },
    }).state,
  );
  const changed = tableAt(edited, 1);
  assert.ok(changed);
  assert.notDeepEqual(columnLengths(edited, changed), tracks);
});

await test('the first viewport sizes a table from its last row before background parsing', () => {
  const doc =
    '| Date | Value |\n| --- | --- |\n' +
    '| short | 1 |\n'.repeat(2000) +
    '| longestwordinthetable | 2 |\n\nAfter';
  const state = EditorState.create({
    doc,
    extensions: noteMarkdownExtensions({ headless: true }),
  });
  const table = tablesIn(state, 0, 100)[0];
  assert.ok(table);
  assert.equal(table.rows.length, 2003);
  assert.deepEqual(columnLengths(state, table), [21, 5]);
});

await test('a cell is measured with the text and the marks that it draws', () => {
  const source =
    '| H | Link |\n| --- | --- |\n| a  **b** `c` | [d](https://e.example) |';
  const state = stateOf(source + '‸');
  const table = tableAt(state, 1);
  assert.ok(table);
  const body = (
    from?: number,
    to = from,
    caret: number | null = null,
  ): readonly DrawnCell[] | undefined =>
    drawnRows(
      state,
      syntaxTree(state),
      table.rows.slice(2),
      from === undefined || to === undefined ? undefined : { from, to, caret },
    )[0];
  assert.deepEqual(body(), [
    {
      text: 'a  b c',
      marks: [
        { className: 'cm-np-bold', from: 3, to: 4 },
        { className: 'cm-np-code', from: 5, to: 6 },
      ],
    },
    { text: 'd', marks: [{ className: 'cm-np-link', from: 0, to: 1 }] },
  ]);
  const link = source.indexOf('d]');
  assert.equal(body(link)?.[1]?.text, '[d](https://e.example)');
  const start = source.indexOf('a  ');
  const texts = (caret: number | null = null) =>
    body(start, link + 1, caret)?.map(({ text }) => text);
  assert.deepEqual(texts(), ['a  b c', 'd']);
  assert.deepEqual(texts(link), ['a  b c', '[d](https://e.example)']);
});

await test('new and inserted columns have fallback tracks before measurement', () => {
  for (const edit of [insertColumnLeftEdit, addColumnEdit, appendColumnEdit]) {
    const state = stateOf('| A | B |\n| --- | --- |\n| x | y |‸');
    const spec = tableEditSpec(state, edit, 2);
    assert.ok(spec);
    const updated = state.update(spec).state;
    const table = tablesIn(updated, 0, updated.doc.length)[0];
    assert.ok(table);
    const parts = gridParts(
      updated,
      [{ from: 0, to: updated.doc.length }],
      new Map([[table.from, { columns: 2, tracks: '1px 1px', rules: 'none' }]]),
    );
    const wrappers = parts.wrappers.iter();
    assert.ok(wrappers.value);
    assert.ok(
      wrappers.value.eq(
        BlockWrapper.create({
          tagName: 'div',
          attributes: {
            class: 'cm-np-table',
            style:
              '--notes-table-columns: repeat(3, var(--container-table-cell-min)); --notes-table-rules: none',
          },
        }),
      ),
    );
  }
});

await test('cell navigation preserves unformatted long table source', () => {
  const doc =
    '| A | B |\n| --- | --- |\n' +
    '| short | x |\n'.repeat(300) +
    '| ' +
    'token'.repeat(100) +
    ' | y |';
  const state = stateOf(doc + '‸');
  const table = tablesIn(state, 0, state.doc.length)[0];
  assert.ok(table);
  const first = table.rows[0]?.cells[0];
  assert.ok(first);
  const spec = tableEditSpec(state, nextCellEdit, first.textFrom);
  assert.ok(spec);
  const transaction = state.update(spec);
  assert.equal(transaction.docChanged, false);
  assert.equal(transaction.state.doc.toString(), doc);
  assert.equal(
    transaction.state.sliceDoc(
      transaction.state.selection.main.from,
      transaction.state.selection.main.to,
    ),
    'B',
  );
  let moved = transaction.state;
  for (const edit of [
    ...Array.from({ length: 100 }, () => nextCellEdit),
    ...Array.from({ length: 100 }, () => previousCellEdit),
  ]) {
    const step = tableEditSpec(moved, edit);
    assert.ok(step);
    const next = moved.update(step);
    assert.equal(next.docChanged, false);
    moved = next.state;
  }
  assert.equal(moved.doc.toString(), doc);
  assert.equal(
    moved.sliceDoc(moved.selection.main.from, moved.selection.main.to),
    'B',
  );
});

await test('navigation preserves recent input and its document undo history', () => {
  let state = stateOf(
    '| A | B |\n| --- | --- |\n| one‸ | two |\n| three | four |',
    true,
  );
  state = state.update({
    effects: StateEffect.appendConfig.of(history()),
  }).state;
  const original = state.doc.toString();
  state = state.update({
    changes: { from: state.selection.main.head, insert: ' typed' },
    userEvent: 'input.type',
  }).state;
  state = state.update({
    changes: { from: state.selection.main.head, insert: ' pasted' },
    userEvent: 'input.paste',
  }).state;
  const bytes = state.doc.toString();
  const depth = undoDepth(state);
  const redo = redoDepth(state);
  assert.ok(depth > 0);
  for (const edit of [
    nextCellEdit,
    nextCellEdit,
    previousCellEdit,
    cellAboveEdit,
    cellBelowEdit,
  ]) {
    const spec = tableEditSpec(state, edit);
    assert.ok(spec);
    const transaction = state.update(spec);
    assert.equal(transaction.docChanged, false);
    state = transaction.state;
    assert.equal(state.doc.toString(), bytes);
    assert.equal(undoDepth(state), depth);
    assert.equal(redoDepth(state), redo);
  }
  while (undoDepth(state) > 0)
    assert.ok(
      undo({
        state,
        dispatch: (transaction) => {
          state = transaction.state;
        },
      }),
    );
  assert.equal(state.doc.toString(), original);
});

await test('navigation selects source across row boundaries and inline syntax', () => {
  const values = [
    'a\\|b',
    '`code`',
    '**bold**',
    '日本語 👩🏽‍🚀',
    '',
    '[link](https://example.test)',
  ];
  let state = stateOf(
    '| A‸ | B | C |\n| --- | --- | --- |\n| ' +
      values.slice(0, 3).join(' | ') +
      ' |\n| ' +
      values.slice(3).join(' | ') +
      ' |',
  );
  const bytes = state.doc.toString();
  const selected = [];
  for (let i = 0; i < 8; i++) {
    const spec = tableEditSpec(state, nextCellEdit);
    assert.ok(spec);
    const transaction = state.update(spec);
    assert.equal(transaction.docChanged, false);
    state = transaction.state;
    selected.push(
      state.sliceDoc(state.selection.main.from, state.selection.main.to),
    );
    assert.equal(state.doc.toString(), bytes);
  }
  assert.deepEqual(selected, ['B', 'C', ...values]);
  for (let i = 0; i < 8; i++) {
    const spec = tableEditSpec(state, previousCellEdit);
    assert.ok(spec);
    const transaction = state.update(spec);
    assert.equal(transaction.docChanged, false);
    state = transaction.state;
  }
  assert.equal(
    state.sliceDoc(state.selection.main.from, state.selection.main.to),
    'A',
  );
  assert.equal(state.doc.toString(), bytes);
});

await test('navigation materializes missing and zero-length cells with the writer', () => {
  for (const row of ['| x |', '| x ||']) {
    const state = stateOf(
      '| A | B |\n| --- | --- |\n' + row.replace('x', 'x‸'),
    );
    const spec = tableEditSpec(state, nextCellEdit);
    assert.ok(spec);
    const transaction = state.update(spec);
    assert.equal(transaction.docChanged, true);
    const table = tablesIn(
      transaction.state,
      0,
      transaction.state.doc.length,
    )[0];
    assert.ok(table);
    const cell = table.rows[2]?.cells[1];
    assert.ok(cell && cell.to > cell.from);
    assert.equal(transaction.state.selection.main.head, cell.textTo);
  }
});

await test('a one-space empty cell keeps its caret inside its text mark', () => {
  const state = stateOf('| A | B |\n| --- | --- |\n| x‸ | |');
  const spec = tableEditSpec(state, nextCellEdit);
  assert.ok(spec);
  const transaction = state.update(spec);
  assert.equal(transaction.docChanged, false);
  const table = tablesIn(transaction.state, 0, transaction.state.doc.length)[0];
  const cell = table?.rows[2]?.cells[1];
  assert.ok(cell);
  assert.equal(transaction.state.selection.main.head, cell.from);
  assert.ok(cell.textFrom < cell.to);
});

await test('long-table last-row creation preserves cells and exact serializer output', () => {
  const source =
    'Before\n\n| Text | Value | Empty |\n| --- | --- | --- |\n' +
    Array.from(
      { length: 300 },
      (_, row) =>
        '| ' +
        (row === 299 ? 'token'.repeat(100) : 'same prose') +
        ' | ' +
        row +
        ' | |',
    ).join('\n') +
    '\n\nAfter';
  let state = stateOf(source + '‸');
  state = state.update({
    effects: StateEffect.appendConfig.of(history()),
  }).state;
  const table = tablesIn(state, 0, state.doc.length)[0];
  assert.ok(table);
  const cell = table.rows.at(-1)?.cells[2];
  assert.ok(cell);
  const data = tableData(state, table);
  const expected = writeTable({
    ...data,
    body: [...data.body, data.alignments.map(() => '')],
  });
  const spec = tableEditSpec(state, nextCellEdit, cell.textFrom);
  assert.ok(spec);
  const transaction = state.update({ ...spec, userEvent: 'input.format' });
  const output =
    source.slice(0, table.from) + expected.text + source.slice(table.to);
  assert.equal(transaction.state.doc.toString(), output);
  assert.equal(
    transaction.state.selection.main.head,
    table.from + expected.cell({ row: 301, column: 0 }).to,
  );
  transaction.changes.iterChangedRanges((from, to) => {
    assert.ok(from >= table.from && to <= table.to);
    for (const row of table.rows.filter((row) => row.kind !== 'delimiter'))
      for (const cell of row.cells)
        if (cell.textFrom < cell.textTo)
          assert.ok(
            to <= cell.textFrom || from >= cell.textTo,
            'Kept cell text must not be replaced.',
          );
  });
  state = transaction.state;
  assert.ok(
    undo({
      state,
      dispatch: (transaction) => {
        state = transaction.state;
      },
    }),
  );
  assert.equal(state.doc.toString(), source);
  assert.ok(
    redo({
      state,
      dispatch: (transaction) => {
        state = transaction.state;
      },
    }),
  );
  assert.equal(state.doc.toString(), output);
});

await test('structural table edits match serialization with repeated and inline content', () => {
  const values = [
    'same',
    'same',
    '',
    ' a  b ',
    'a\\|b',
    '**bold** `code`',
    '日本語 👩🏽‍🚀',
    '[link](https://example.test)',
  ];
  const edits: readonly TableEdit[] = [
    addRowEdit,
    insertRowAboveEdit,
    removeRowEdit,
    addColumnEdit,
    insertColumnLeftEdit,
    removeColumnEdit,
    moveRowEdit(0),
    moveColumnEdit(0),
    alignColumnEdit('right'),
  ];
  for (const count of [1, 3, 130])
    for (const columns of [2, 7]) {
      const data: TableData = {
        lead: '',
        alignments: Array.from({ length: columns }, () => null),
        header: Array.from(
          { length: columns },
          (_, index) => values[index % values.length] ?? '',
        ),
        body: Array.from({ length: count }, (_, row) =>
          Array.from(
            { length: columns },
            (_, column) => values[(row + column) % values.length] ?? '',
          ),
        ),
      };
      const original = writeTable(data).text;
      const state = stateOf('Before\n\n' + original + '\n\nAfter‸');
      const table = tablesIn(state, 0, state.doc.length)[0];
      assert.ok(table);
      const parsed = tableData(state, table);
      const at = { row: Math.min(2, count), column: 1 };
      const cell = table.rows[at.row + 1]?.cells[at.column];
      assert.ok(cell);
      for (const edit of edits) {
        const result = edit(parsed, at);
        if (result === null) continue;
        const spec = tableEditSpec(state, edit, cell.textFrom);
        assert.ok(spec);
        const transaction = state.update(spec);
        const expected = writeTable(result.data);
        assert.equal(
          transaction.state.doc.toString(),
          'Before\n\n' + expected.text + '\n\nAfter',
        );
        assert.equal(
          transaction.state.selection.main.head,
          table.from + expected.cell(result.target).to,
        );
      }
    }
});

await test('capped table diff fallback retains exact large changed-cell text', () => {
  const before: TableData = {
    lead: '',
    alignments: [null, null],
    header: ['A', 'B'],
    body: Array.from({ length: 130 }, () => ['a'.repeat(300), '👩🏽‍🚀'.repeat(60)]),
  };
  const after: TableData = {
    ...before,
    body: Array.from({ length: 130 }, () => ['b'.repeat(300), '👨🏽‍🚀'.repeat(60)]),
  };
  const state = stateOf(writeTable(before).text + '‸');
  const spec = tableEditSpec(
    state,
    () => ({ data: after, target: { row: 130, column: 1 }, select: 'end' }),
    2,
  );
  assert.ok(spec);
  const transaction = state.update(spec);
  const expected = writeTable(after);
  assert.equal(transaction.state.doc.toString(), expected.text);
  assert.equal(
    transaction.state.selection.main.head,
    expected.cell({ row: 130, column: 1 }).to,
  );
});

await test('a scroll target moves off hidden table syntax to the text beside it', () => {
  // Each mark stands where a range ends; the table has a leading and a
  // trailing pipe, an empty cell, a header and a body row.
  const doc =
    'Intro\n\n| Head A | Head B |\n| --- | --- |\n| one | |\n| two | three |\n\nEnd';
  const state = parsedWhole(
    EditorState.create({
      doc,
      extensions: [noteMarkdownExtensions({ headless: true })],
    }),
  );
  const at = (text: string, offset = 0) => doc.indexOf(text) + offset;
  const target = (anchor: number, head: number) => {
    const range = measurableRange(state, EditorSelection.range(anchor, head));
    return [range.anchor, range.head];
  };
  const caret = (pos: number) => {
    const range = measurableRange(state, EditorSelection.cursor(pos));
    assert.equal(range.empty, true, 'an empty range stays empty');
    return range.head;
  };
  // Text inside a cell, and text outside the table, stay.
  assert.deepEqual(target(at('wo'), at('wo', 2)), [at('wo'), at('wo', 2)]);
  assert.equal(caret(at('Intro', 2)), at('Intro', 2));
  // Trailing pipe: the end of the text before it.
  const afterThree = at('three |', 7);
  assert.equal(caret(afterThree), at('three', 5));
  // Internal pipe, forward and backward: each end moves inward, and the
  // direction stays.
  assert.deepEqual(target(at('two'), at('two |', 5)), [
    at('two'),
    at('two', 3),
  ]);
  assert.deepEqual(target(at('two |', 5), at('two')), [
    at('two', 3),
    at('two'),
  ]);
  // Leading pipe as the start of a range: the start of the text after it.
  const rowStart = at('| two');
  assert.deepEqual(target(rowStart, at('two', 3)), [at('two'), at('two', 3)]);
  // A range that covers a pipe alone becomes the caret before it.
  const pipe = at('two |', 4);
  assert.deepEqual(target(pipe, pipe + 1), [at('two', 3), at('two', 3)]);
  // An empty cell holds no text and is passed over: the end of "one".
  const emptyCell = at('one | |', 7);
  assert.equal(caret(emptyCell), at('one', 3));
  // The delimiter row: the last text of the header before it, or the first
  // text of the body after it.
  const delimiter = at('| --- |', 3);
  assert.equal(caret(delimiter), at('Head B', 6));
  assert.deepEqual(target(delimiter, at('one', 3)), [at('one'), at('one', 3)]);
  // A header cell keeps its text.
  assert.equal(caret(at('Head A', 2)), at('Head A', 2));
});

await test('a row with no text gives the point of an empty cell', () => {
  const doc = '|  |  |\n| --- | --- |\n| a | b |\n|  |  |\n| c | d |';
  const state = parsedWhole(
    EditorState.create({
      doc,
      extensions: [noteMarkdownExtensions({ headless: true })],
    }),
  );
  const table = tableAt(state, 0);
  assert.ok(table !== null);
  const [header, , , empty] = table.rows;
  assert.ok(header !== undefined && empty !== undefined);
  const first = (row: typeof header) => row.cells[0]?.textFrom ?? -1;
  const last = (row: typeof header) => row.cells.at(-1)?.textFrom ?? -1;
  const caret = (pos: number) =>
    measurableRange(state, EditorSelection.cursor(pos)).head;
  // The point of an empty cell stays.
  assert.equal(caret(first(header)), first(header));
  // The pipe at the start of an empty row: the point of its last empty cell,
  // backward, for a caret.
  assert.equal(caret(empty.lineFrom), last(empty));
  // A whole empty row as a range: its first and last empty cells.
  const range = measurableRange(
    state,
    EditorSelection.range(empty.lineFrom, empty.to),
  );
  assert.deepEqual([range.anchor, range.head], [first(empty), last(empty)]);
  // The delimiter row after an empty header: the point of its last cell.
  const delimiter = doc.indexOf('| --- |') + 3;
  assert.equal(caret(delimiter), last(header));
});
