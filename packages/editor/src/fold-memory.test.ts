/** The closed sections of a note, kept from one opening to the next. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { closedSections, closeSectionsSpec } from './fold-memory.ts';
import { foldActionSpec, foldedSections, foldsOf } from './heading-fold.ts';
import { noteMarkdown, parsedWhole } from './language.ts';

const note = [
  '---',
  'tags: garden',
  '---',
  '# Garden',
  'Plan',
  '',
  '## Notes',
  'Herbs',
  '',
  'House',
  '=====',
  'Roof',
  '',
  '## Notes',
  'Door',
].join('\n');

const opened = (doc: string, anchor = 0): EditorState =>
  parsedWhole(
    EditorState.create({
      doc,
      selection: { anchor },
      extensions: [noteMarkdown({ headless: true }), foldedSections()],
    }),
  );

function closedAt(doc: string, ...places: string[]): EditorState {
  return places.reduce((state, place) => {
    const at = state.update({ selection: { anchor: doc.lastIndexOf(place) } });
    const spec = foldActionSpec(at.state, 'section');
    assert.ok(spec);
    return at.state.update(spec).state;
  }, opened(doc));
}

function again(doc: string, keys: readonly string[]): EditorState {
  const state = opened(doc);
  const spec = closeSectionsSpec(state, keys);
  return spec === null ? state : state.update(spec).state;
}

const hidden = (state: EditorState): readonly string[] =>
  foldsOf(state).map(({ from, to }) => state.sliceDoc(from, to).trim());

await test('the same sections close again, also one of two equal headings', () => {
  const keys = closedSections(closedAt(note, 'Door'));
  assert.equal(keys.length, 1);
  assert.deepEqual(hidden(again(note, keys)), ['Door']);
});

await test('a closed section keeps a closed section in it', () => {
  const first = closedAt(note, 'Door', 'House');
  assert.equal(foldsOf(first).length, 2);
  assert.deepEqual(hidden(again(note, closedSections(first))), hidden(first));
});

await test('the memory has no words of the note', () => {
  const [key] = closedSections(closedAt(note, 'Plan'));
  assert.match(key ?? '', /^1-[0-9a-z]+-1$/);
});

await test('text around a heading keeps it closed, and a new name opens it', () => {
  const keys = closedSections(closedAt(note, 'Roof'));
  const longer = note.replace('Plan', 'Plan\n\nWater').replace('Roof', 'Wall');
  assert.deepEqual(hidden(again(longer, keys)), ['Wall\n\n## Notes\nDoor']);
  assert.deepEqual(hidden(again(note.replace('House', 'Home'), keys)), []);
});

await test('nothing closes with no memory', () => {
  const state = opened(note);
  assert.deepEqual(closedSections(state), []);
  assert.equal(closeSectionsSpec(state, []), null);
  assert.equal(closeSectionsSpec(state, ['1-gone-1']), null);
  assert.equal(closeSectionsSpec(opened(''), ['1-gone-1']), null);
});
