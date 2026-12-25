import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorSelection, EditorState } from '@codemirror/state';
import { noteMarkdown, parsedWhole } from './language.ts';
import { cellsBeforeComposition, selectionInput } from './selection-input.ts';
import { tableGridEditing } from './table-grid.ts';

const table = [
  '| Day | Work | Who |',
  '| --- | ---- | --- |',
  '| Mon | Dig  | Ann |',
  '| Tue | Rest | Bob |',
].join('\n');

function written(
  doc: string,
  [anchor, head]: readonly [anchor: number, head: number],
  change: readonly [from: number, to: number],
  text: string | null = 'N',
): string | null {
  const state = parsedWhole(
    EditorState.create({
      doc,
      selection: { anchor, head },
      extensions: [noteMarkdown({ headless: true }), tableGridEditing()],
    }),
  );
  const [from, to] = change;
  const spec = selectionInput(state, { from, to }, text);
  return spec === null
    ? null
    : state.update(spec, { userEvent: 'input.type' }).state.doc.toString();
}

await test('text in place of full lines keeps the next line apart', () => {
  const doc = 'one two\nfour five\nsix';
  const end = doc.indexOf('\nsix');
  assert.equal(written(doc, [0, end], [0, end + 1]), 'N\nsix');
  assert.equal(written(doc, [end, 0], [0, end + 1]), 'N\nsix');
  assert.equal(written(doc, [2, end], [3, end + 1], 'n'), 'onn\nsix');
});

await test('text in place of cells changes no other cell', () => {
  const row = table.indexOf('Mon');
  const last = table.indexOf('Ann') + 3;
  assert.equal(
    written(table, [row, last], [row, table.length]),
    table.replace('| Mon | Dig  | Ann |', '| N   |      |     |'),
  );
  assert.equal(
    written(
      table,
      [table.indexOf('ay'), table.indexOf('rk')],
      [table.indexOf('ay'), table.length],
    ),
    table.replace('| Day | Work |', '| DN  | rk   |'),
  );
});

await test('text in place of a full table keeps no mark and is not selected', () => {
  const replaced = (
    doc: string,
    selection: readonly [anchor: number, head: number],
  ): string => {
    const state = parsedWhole(
      EditorState.create({
        doc,
        selection: { anchor: selection[0], head: selection[1] },
        extensions: [noteMarkdown({ headless: true }), tableGridEditing()],
      }),
    );
    const { from, to } = state.selection.main;
    const spec = selectionInput(state, { from, to }, 'N');
    assert.ok(spec);
    const next = state.update(spec, { userEvent: 'input.type' }).state;
    const { head, empty } = next.selection.main;
    assert.ok(empty);
    return `${next.sliceDoc(0, head)}‸${next.sliceDoc(head)}`;
  };
  const between = `one\n\n${table}\n\ntwo`;
  const start = between.indexOf('|');
  assert.equal(replaced(table, [0, table.length]), 'N‸');
  assert.equal(replaced(table, [table.length, 0]), 'N‸');
  assert.equal(replaced(`${table}\n\ntwo`, [0, table.length + 5]), 'N‸');
  assert.equal(
    replaced(between, [start, start + table.length]),
    'one\n\nN‸\n\ntwo',
  );
  assert.equal(replaced(between, [start, between.length]), 'one\n\nN‸');
  assert.equal(replaced(between, [1, start + table.length]), 'oN‸\n\ntwo');
});

await test('an input method starts in the first cell of a cleared selection', () => {
  const started = (from: string, to: string): string | null => {
    const state = parsedWhole(
      EditorState.create({
        doc: table,
        selection: { anchor: table.indexOf(to), head: table.indexOf(from) },
        extensions: [noteMarkdown({ headless: true }), tableGridEditing()],
      }),
    );
    const spec = cellsBeforeComposition(state);
    if (spec === null) return null;
    const next = state.update(spec).state;
    const { from: at, empty } = next.selection.main;
    assert.ok(empty);
    return `${next.sliceDoc(0, at)}‸${next.sliceDoc(at)}`;
  };
  assert.equal(
    started('ay', 'rk'),
    table.replace('| Day | Work |', '| D‸   | rk   |'),
  );
  assert.equal(started('ork', 'k'), null);
  assert.equal(started('ig', 'est'), null);
});

await test('each other input stays as the page shows it', () => {
  const doc = 'one two\nfour five';
  assert.equal(written(doc, [0, doc.length], [0, doc.length]), null);
  assert.equal(written(doc, [3, 3], [2, 4]), null);
  assert.equal(written(doc, [4, 6], [4, 7]), null);
  assert.equal(written(doc, [0, 7], [0, 8], null), null);
});

await test('each selection gets the text', () => {
  const doc = 'one\ntwo\nsix';
  const state = EditorState.create({
    doc,
    extensions: [EditorState.allowMultipleSelections.of(true)],
    selection: EditorSelection.create([
      EditorSelection.range(0, 7),
      EditorSelection.range(8, 11),
    ]),
  });
  const spec = selectionInput(state, { from: 0, to: 8 }, 'N');
  assert.ok(spec);
  assert.equal(state.update(spec).state.doc.toString(), 'N\nN');
});
