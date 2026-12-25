/**
 * Two people edit one table at the same time.
 *
 * Each case makes random tables, lets two sessions edit the same start text,
 * and brings the second edit into the first session. The result must stay a
 * table: with one cell too many in the dash line, all rows become plain text.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import {
  openDocumentSession,
  startDocument,
} from '@tidynotebook/note-document';
import { editorBinding } from '@tidynotebook/note-document/editor-bridge';
import { seededRandom } from '../../markdown/test-data/random.ts';
import { noteMarkdown, parsedWhole } from './language.ts';
import { repairTableSpec } from './repair-table.ts';
import {
  type TableEdit,
  addColumnEdit,
  addRowEdit,
  alignColumnEdit,
  moveColumnEdit,
  removeColumnEdit,
  tableAt,
  tableEditSpec,
  writeTable,
} from './table-grid.ts';

const words = ['', 'a', 'bcd', 'efgh ij', 'a much longer cell'] as const;

const stateOf = (text: string): EditorState =>
  parsedWhole(EditorState.create({ doc: text, extensions: [noteMarkdown()] }));

function randomTable(
  random: ReturnType<typeof seededRandom>,
  dashes: string | null,
): string {
  const columns = 2 + random.below(4);
  const header = Array.from({ length: columns }, (_, index) => `H${index}`);
  const body = Array.from({ length: 2 + random.below(6) }, () =>
    header.map((name) => {
      const word = random.pick(words);
      return word === '' ? '' : `${word} ${name}`;
    }),
  );
  if (dashes === null)
    return writeTable({
      alignments: header.map(() => null),
      header,
      body,
      lead: '',
    }).text;
  const space = dashes.startsWith(' ') ? ' ' : '';
  const line = (cells: readonly string[]): string =>
    `|${cells.map((cell) => `${space}${cell}${space}`).join('|')}|`;
  return [
    line(header),
    `|${header.map(() => dashes).join('|')}|`,
    ...body.map(line),
  ].join('\n');
}

function edited(
  start: Uint8Array,
  state: EditorState,
  edit: TableEdit,
  pos: number,
  client: number,
): Uint8Array {
  const spec = tableEditSpec(state, edit, pos);
  // A column that is already in its new place gives no change.
  if (spec === null) return start;
  const session = openDocumentSession(start);
  const { text } = editorBinding(session);
  assert.ok(text.doc);
  text.doc.clientID = client;
  let moved = 0;
  state.update(spec).changes.iterChanges((from, to, _fromB, _toB, insert) => {
    if (to > from) text.delete(from + moved, to - from);
    if (insert.length > 0) text.insert(from + moved, insert.toString());
    moved += insert.length - (to - from);
  });
  const update = session.encode();
  session.destroy();
  return update;
}

/**
 * The merged text after two people edit a random cell of one table.
 *
 * The client numbers decide the order of two inserts at one place, so they come
 * from the seed too. A run is then the same each time.
 */
function mergedEdits(
  source: string,
  random: ReturnType<typeof seededRandom>,
  first: TableEdit,
  second: TableEdit,
): string {
  const state = stateOf(source);
  const spots = (tableAt(state, 3)?.rows ?? [])
    .filter((row) => row.kind !== 'delimiter')
    .flatMap((row) => row.cells.map((cell) => cell.textFrom));
  const start = startDocument(source);
  const by = (edit: TableEdit, client: number): Uint8Array =>
    edited(
      start,
      state,
      edit,
      spots[random.below(spots.length)] ?? 0,
      client + 2 * random.below(1000),
    );
  const session = openDocumentSession(by(first, 1));
  session.applyRemote(by(second, 2));
  const merged = session.text();
  session.destroy();
  return merged;
}

type Pair = readonly [string, TableEdit, TableEdit];

const pairs: readonly Pair[] = [
  ['add row and add row', addRowEdit, addRowEdit],
  ['add column and add row', addColumnEdit, addRowEdit],
  ['add column and add column', addColumnEdit, addColumnEdit],
  ['delete column and add row', removeColumnEdit, addRowEdit],
  ['align column and add row', alignColumnEdit('right'), addRowEdit],
  ['center column and add column', alignColumnEdit('center'), addColumnEdit],
];

for (const [name, first, second] of pairs)
  for (const dashes of [null, ' --- ', ' - ', '---', '-'])
    void test(`${name} of two people keep a table with ${dashes === null ? 'aligned columns' : `|${dashes}|`}`, () => {
      const random = seededRandom(5);
      for (let round = 0; round < 60; round++) {
        const source = `T\n\n${randomTable(random, dashes)}\n\nEnd`;
        const merged = mergedEdits(source, random, first, second);
        assert.ok(
          tableAt(stateOf(merged), merged.indexOf('|')),
          `round ${round}\n${source}\n=>\n${merged}`,
        );
      }
    });

/** The dash line after a change of the columns by two people can be wrong. */
const columnPairs: readonly Pair[] = [
  ['delete and delete', removeColumnEdit, removeColumnEdit],
  ['delete and add', removeColumnEdit, addColumnEdit],
  ['delete and move', removeColumnEdit, moveColumnEdit(0)],
  ['move and move', moveColumnEdit(0), moveColumnEdit(1)],
  ['center and delete', alignColumnEdit('center'), removeColumnEdit],
  ['align and move', alignColumnEdit('right'), moveColumnEdit(0)],
  ['center and align', alignColumnEdit('center'), alignColumnEdit('right')],
];

/** Two moves can mix the columns or write a cell two times. */
const canMixColumns = 'move and move';

/** The text of each cell between two pipes, row by row, without the dash line. */
const cellTexts = (
  state: EditorState,
  pos: number,
): readonly (readonly string[])[] =>
  (tableAt(state, pos)?.rows ?? [])
    .filter((row) => row.kind !== 'delimiter')
    .map((row) =>
      row.cells
        .filter(({ to }) => to < row.to)
        .map(({ textFrom, textTo }) => state.sliceDoc(textFrom, textTo)),
    );

for (const [name, first, second] of columnPairs)
  void test(`a repair makes the table again after ${name} of two people`, () => {
    let repaired = 0;
    for (const dashes of [null, '---']) {
      const random = seededRandom(9);
      for (let round = 0; round < 60; round++) {
        const source = `T\n\n${randomTable(random, dashes)}\n\nEnd`;
        const merged = mergedEdits(source, random, first, second);
        const at = merged.indexOf('H');
        const broken = stateOf(merged);
        if (at < 0 || tableAt(broken, at) !== null) continue;
        const spec = repairTableSpec(
          broken.update({ selection: { anchor: at } }).state,
        );
        assert.ok(spec, merged);
        const state = parsedWhole(broken.update(spec).state);
        const change = `round ${round}\n${merged}\n=>\n${state.doc.toString()}`;
        assert.ok(tableAt(state, at), change);
        const withoutDashes = (text: string): string =>
          text.replace(/^[|:\- ]*-[|:\- ]*$/m, '');
        assert.equal(
          withoutDashes(state.doc.toString()),
          withoutDashes(merged),
        );
        const [header = [], ...rows] = cellTexts(state, at);
        const [, ...before] = cellTexts(stateOf(source), 3);
        assert.equal(rows.length, before.length, change);
        for (const [y, row] of rows.entries()) {
          const shown = row.slice(0, header.length);
          for (const cell of before[y] ?? [])
            assert.ok(
              shown.includes(cell) ||
                !header.some((title) => title !== '' && cell.endsWith(title)),
              `${cell} is lost in ${change}`,
            );
          if (name !== canMixColumns)
            assert.ok(
              row.every(
                (cell, x) => cell === '' || cell.endsWith(header[x] ?? '?'),
              ),
              change,
            );
        }
        repaired += 1;
      }
    }
    assert.ok(repaired > 0);
  });
