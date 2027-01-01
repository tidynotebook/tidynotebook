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

/** The document after new text over a selection, with `‸` at the caret. */
function written(
  doc: string,
  [anchor, head]: readonly [anchor: number, head: number],
  text: string | null = 'N',
): string | null {
  const state = parsedWhole(
    EditorState.create({
      doc,
      selection: { anchor, head },
      extensions: [noteMarkdown({ headless: true }), tableGridEditing()],
    }),
  );
  const spec = selectionInput(state, text);
  if (spec === null) return null;
  const next = state.update(spec, { userEvent: 'input.type' }).state;
  const { from, empty } = next.selection.main;
  assert.ok(empty);
  return `${next.sliceDoc(0, from)}‸${next.sliceDoc(from)}`;
}

await test('text in place of full lines keeps the next line apart', () => {
  const doc = 'one two\nfour five\nsix';
  const end = doc.indexOf('\nsix');
  assert.equal(written(doc, [0, end]), 'N‸\nsix');
  assert.equal(written(doc, [end, 0]), 'N‸\nsix');
  assert.equal(written(doc, [2, end], 'n'), 'onn‸\nsix');
});

await test('text in place of list items adds no line', () => {
  const list = '- one\n- two';
  assert.equal(written(list, [0, list.length - 1]), 'N‸o');
  assert.equal(written(list, [0, list.length]), 'N‸');
  assert.equal(written(`one\n\n${list}`, [0, list.length + 4]), 'N‸o');
});

await test('text in place of cells changes no other cell', () => {
  assert.equal(
    written(table, [table.indexOf('Mon'), table.indexOf('Ann') + 3]),
    table.replace('| Mon | Dig  | Ann |', '| N‸   |      |     |'),
  );
  assert.equal(
    written(table, [table.indexOf('ay'), table.indexOf('rk')]),
    table.replace('| Day | Work |', '| DN‸  | rk   |'),
  );
});

await test('text in place of a full table keeps no mark', () => {
  const between = `one\n\n${table}\n\ntwo`;
  const start = between.indexOf('|');
  const end = start + table.length;
  assert.equal(written(table, [0, table.length]), 'N‸');
  assert.equal(written(table, [table.length, 0]), 'N‸');
  assert.equal(written(between, [start, end]), 'one\n\nN‸\n\ntwo');
  assert.equal(written(between, [start, between.length]), 'one\n\nN‸');
  assert.equal(written(between, [1, end]), 'oN‸\n\ntwo');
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
  assert.equal(written(doc, [3, 3]), null);
  assert.equal(written(doc, [4, 6]), null);
  assert.equal(written(doc, [0, doc.length], null), null);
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
  const spec = selectionInput(state, 'N');
  assert.ok(spec);
  assert.equal(state.update(spec).state.doc.toString(), 'N\nN');
});
