import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState, Text } from '@codemirror/state';
import { foldedSections, foldActionSpec, foldsOf } from './heading-fold.ts';
import { noteMarkdown, parsedWhole } from './language.ts';
import { openingPlace, placeKey, placeOfKey } from './place-memory.ts';

const note = [
  '# Garden',
  '',
  'Herbs near the wall.',
  '',
  '- water',
  '- cut',
  '',
  'Hedge and roses.',
  '',
  '- water',
  '- cut',
  '',
  'Tulips in spring.',
  '',
  '',
].join('\n');

const textOf = (text: string): Text => Text.of(text.split('\n'));

/** The note after a change of another device, with a mark at the kept place. */
function reopened(position: number, changed: string): string {
  const at = placeOfKey(textOf(changed), placeKey(textOf(note), position));
  return `${changed.slice(0, at)}‸${changed.slice(at)}`;
}

const marked = (text: string, before: string): string =>
  text.replace(before, `‸${before}`);

await test('each place of the same note comes back', () => {
  const doc = textOf(note);
  for (let at = 0; at <= note.length; at += 1)
    if (note.slice(0, at).trim() !== '')
      assert.equal(placeOfKey(doc, placeKey(doc, at)), at);
  assert.equal(placeKey(doc, 0), '');
  assert.equal(placeOfKey(doc, ''), 0);
});

await test('a place moves with its line when another device changes the note', () => {
  const roses = note.indexOf('roses');
  const second = note.lastIndexOf('cut');
  const longer = `Plan of the year\n\n${note.replace('- cut', '- cut\n- dig\n- sow')}`;
  assert.equal(reopened(roses, longer), marked(longer, 'roses'));
  const at = longer.lastIndexOf('cut');
  assert.equal(
    reopened(second, longer),
    `${longer.slice(0, at)}‸${longer.slice(at)}`,
  );
  const shorter = note.slice(note.indexOf('Hedge'));
  assert.equal(reopened(roses, shorter), marked(shorter, 'roses'));
});

await test('a place stays in a line that another device changed or removed', () => {
  const roses = note.indexOf('roses');
  const edited = `New\n\n${note.replace('Hedge and roses.', 'Hedge.')}`;
  const line = edited.indexOf('Hedge.');
  const at = reopened(roses, edited).indexOf('‸');
  assert.ok(at >= line && at <= line + 'Hedge.\n'.length);
  const other = 'One\n\nTwo';
  assert.equal(reopened(roses, other), `${other}‸`);
  assert.equal(reopened(roses, ''), '‸');
});

await test('the key holds no words, and a damaged key is the start', () => {
  const key = placeKey(textOf(note), note.indexOf('wall'));
  assert.match(key, /^\d+\.\d+\.[\da-z]{1,7}\.[\da-z]{1,7}$/);
  for (const damaged of ['x', '1.2', '-4.1.a.b', '1.2.a.b.c'])
    assert.equal(placeOfKey(textOf(note), damaged), 0);
});

await test('a place in a closed section is its heading', () => {
  const doc = '# Garden\nHerbs\n\n## Beds\nRoses\n\n# House\nRoof';
  const open = parsedWhole(
    EditorState.create({
      doc,
      selection: { anchor: doc.indexOf('Roses') },
      extensions: [noteMarkdown(), foldedSections()],
    }),
  );
  const key = placeKey(open.doc, doc.indexOf('Roses') + 2);
  const closing = foldActionSpec(open, 'section');
  assert.ok(closing);
  const closed = open.update(closing).state;
  const { selection, scrollTo } = openingPlace(closed, [key, key]);
  assert.ok(selection && scrollTo);
  const next = closed.update(selection).state;
  assert.equal(next.selection.main.head, doc.indexOf('## Beds') + 7);
  assert.equal(foldsOf(next).length, 1);
  assert.deepEqual(openingPlace(closed, []), { selection: null });
});
