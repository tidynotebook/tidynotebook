import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { foundPlace, markOfPlace } from './found-place.ts';

function markedIn(state: EditorState): readonly string[] {
  const texts: string[] = [];
  state.field(foundPlace, false)?.between(0, state.doc.length, (from, to) => {
    texts.push(state.sliceDoc(from, to));
  });
  return texts;
}

function mark(state: EditorState, from: number, to: number): EditorState {
  const change = markOfPlace(state, { from, to });
  assert.ok(change);
  return state.update(change).state;
}

await test('a found place has a mark until the caret moves or the text changes', () => {
  const first = mark(EditorState.create({ doc: 'The budget of May' }), 4, 10);
  assert.deepEqual(markedIn(first), ['budget']);
  assert.equal(first.selection.main.head, 4);
  assert.deepEqual(markedIn(first.update({}).state), ['budget']);
  const moved = first.update({ selection: { anchor: 0 } }).state;
  assert.deepEqual(markedIn(moved), []);
  const second = mark(moved, 14, 17);
  assert.deepEqual(markedIn(second), ['May']);
  const edited = second.update({ changes: { from: 0, insert: 'x' } }).state;
  assert.deepEqual(markedIn(edited), []);
});

await test('a place past the end of the note marks nothing', () => {
  const state = EditorState.create({ doc: 'Short' });
  assert.equal(markOfPlace(state, { from: 40, to: 46 }), null);
});
