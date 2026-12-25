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
import {
  type TableEdit,
  addColumnEdit,
  addRowEdit,
  alignColumnEdit,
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
    header.map(() => random.pick(words)),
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
): Uint8Array {
  const spec = tableEditSpec(state, edit, pos);
  assert.ok(spec);
  const session = openDocumentSession(start);
  const { text } = editorBinding(session);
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

const pairs: readonly (readonly [string, TableEdit, TableEdit])[] = [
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
        const state = stateOf(source);
        const spots = (tableAt(state, 3)?.rows ?? [])
          .filter((row) => row.kind !== 'delimiter')
          .flatMap((row) => row.cells.map((cell) => cell.textFrom));
        const start = startDocument(source);
        const session = openDocumentSession(
          edited(start, state, first, spots[random.below(spots.length)] ?? 0),
        );
        session.applyRemote(
          edited(start, state, second, spots[random.below(spots.length)] ?? 0),
        );
        const merged = session.text();
        session.destroy();
        assert.ok(
          tableAt(stateOf(merged), merged.indexOf('|')),
          `round ${round}\n${source}\n=>\n${merged}`,
        );
      }
    });
