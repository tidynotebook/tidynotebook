import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorSelection, EditorState } from '@codemirror/state';
import { inputWithBreak } from './break-after-selection.ts';

const doc = 'one two\nfour five\nsix';
const endOfSecond = doc.indexOf('\nsix');

function written(
  anchor: number,
  head: number,
  change: readonly [from: number, to: number, text: string],
): string | null {
  const state = EditorState.create({ doc, selection: { anchor, head } });
  const spec = inputWithBreak(state, ...change);
  if (spec === null) return null;
  const next = state.update(spec).state;
  const { from, to } = next.selection.main;
  assert.equal(from, to);
  return `${next.sliceDoc(0, from)}‸${next.sliceDoc(from)}`;
}

await test('new text in place of full lines keeps the next line apart', () => {
  const taken = endOfSecond + 1;
  assert.equal(written(0, endOfSecond, [0, taken, 'N']), 'N‸\nsix');
  assert.equal(written(endOfSecond, 0, [0, taken, 'N']), 'N‸\nsix');
  assert.equal(written(8, endOfSecond, [8, taken, 'N']), 'one two\nN‸\nsix');
});

await test('letters that the old and the new text share stay', () => {
  assert.equal(
    written(0, endOfSecond, [2, endOfSecond + 1, 'ion']),
    'onion‸\nsix',
  );
});

await test('each other input stays as it is', () => {
  assert.equal(written(0, endOfSecond, [0, endOfSecond, 'N']), null);
  assert.equal(written(0, 3, [0, 4, 'N']), null);
  assert.equal(
    written(endOfSecond, endOfSecond, [endOfSecond, endOfSecond + 1, '']),
    null,
  );
  assert.equal(written(0, doc.length, [0, doc.length, 'N']), null);
});

await test('each selection gets the new text', () => {
  const state = EditorState.create({
    doc,
    extensions: [EditorState.allowMultipleSelections.of(true)],
    selection: EditorSelection.create([
      EditorSelection.range(0, 7),
      EditorSelection.range(18, 21),
    ]),
  });
  const spec = inputWithBreak(state, 0, 8, 'N');
  assert.ok(spec);
  assert.equal(state.update(spec).state.doc.toString(), 'N\nfour five\nN');
});
