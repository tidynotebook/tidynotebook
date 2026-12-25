/** The properties of a note: where they stand and the command that makes them. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { extractTags } from '@tidynotebook/markdown';
import {
  frontMatterRange,
  propertiesCommand,
  propertiesSpec,
} from './front-matter.ts';
import { noteMarkdown, parsedWhole } from './language.ts';
import { slashChoiceSpec } from './slash-menu.ts';

function stateOf(text: string): EditorState {
  return parsedWhole(
    EditorState.create({
      doc: text.replace('‸', ''),
      selection: { anchor: Math.max(0, text.indexOf('‸')) },
      extensions: [noteMarkdown()],
    }),
  );
}

/** The note after `/properties` at the caret, with `‸` at the new caret. */
function chosen(text: string): string {
  const state = stateOf(text.replace('‸', '/properties‸'));
  const { head } = state.selection.main;
  const from = head - '/properties'.length;
  const next = state.update(
    slashChoiceSpec(state, from, head, propertiesCommand),
  ).state;
  const caret = next.selection.main.head;
  return `${next.sliceDoc(0, caret)}‸${next.sliceDoc(caret)}`;
}

await test('the command makes the properties at the start of the note', () => {
  assert.equal(chosen('‸'), '---\ntags: ‸\n---\n\n');
  assert.equal(
    chosen('# Plan\n\nText ‸\n'),
    '---\ntags: ‸\n---\n\n# Plan\n\nText \n',
  );
});

await test('the command goes to the properties that are there', () => {
  assert.equal(
    chosen('---\ntitle: A\n---\n\nText ‸'),
    '---\ntitle: A‸\n---\n\nText ',
  );
  assert.equal(
    chosen('---\n---\nBody‸'),
    '---\ntags: ‸\n---\nBody',
    'an empty block gets the property',
  );
});

await test('the command makes no second block above one that the lists read', () => {
  for (const [note, moved] of [
    ['--- \ntags: a\n---\nText‸', '--- \ntags: a‸\n---\nText'],
    ['---\ntags: a\n---\t\nText‸', '---\ntags: a‸\n---\t\nText'],
    ['\uFEFF---\ntags: a\n---\nText‸', '\uFEFF---\ntags: a‸\n---\nText'],
    ['---\ntags: a\n---‸', null],
  ] as const) {
    if (moved !== null) assert.equal(chosen(note), moved);
    assert.deepEqual(
      extractTags(note.replace('‸', '')).map(({ name }) => name),
      ['a'],
    );
  }
  assert.equal(chosen('\uFEFFText‸'), '\uFEFF---\ntags: ‸\n---\n\nText');
  assert.equal(
    chosen('----\na\n---\n‸'),
    '---\ntags: ‸\n---\n\n----\na\n---\n',
  );
});

await test('the command finds the properties of a note with no grammar', () => {
  const state = EditorState.create({ doc: '---\ntags: a\n---\nText' });
  assert.deepEqual(propertiesSpec(state), { selection: { anchor: 11 } });
});

await test('a tag typed in the new properties is a tag of the note', () => {
  const note = chosen('Text ‸').replace('‸', 'garden');
  assert.deepEqual(
    extractTags(note).map(({ name }) => name),
    ['garden'],
  );
});

await test('a line of dashes with no second one starts no properties', () => {
  assert.equal(frontMatterRange(stateOf('---\ntags: a\n')), null);
  assert.equal(frontMatterRange(stateOf('Text\n\n---\na: b\n---\n')), null);
  assert.deepEqual(frontMatterRange(stateOf('---\na: b\n---\n')), {
    from: 0,
    to: 9,
  });
});
