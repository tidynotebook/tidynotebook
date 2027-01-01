import assert from 'node:assert/strict';
import test from 'node:test';
import { draftOf } from './shared-draft.ts';

const file = (name: string, text = name) => new File([text], name);
const item = {
  id: '1-a',
  owner: 'ann',
  saved: 0,
  edit: null,
  title: '',
  text: '',
  url: '',
  files: [file('a.md'), file('b.txt'), file('c.zip')],
};

await test('each text file becomes a note, and a saved one does not come again', async () => {
  const draft = await draftOf(item);
  assert.equal(draft.first.name, 'a');
  assert.deepEqual(
    draft.others.map((note) => note.name),
    ['b'],
  );
  assert.deepEqual(draft.refused, ['c.zip']);
  const rest = await draftOf({ ...item, saved: 1 });
  assert.equal(rest.first.name, 'b');
  assert.deepEqual(rest.others, []);
});

await test('the images go with the first note only', async () => {
  const shared = {
    ...item,
    text: 'words',
    files: [file('a.png'), file('b.md')],
  };
  assert.equal((await draftOf(shared)).images.length, 1);
  const rest = await draftOf({ ...shared, saved: 1 });
  assert.equal(rest.first.name, 'b');
  assert.equal(rest.images.length, 0);
});

await test('a text file that no note can hold is named and stays out', async () => {
  const large = file('large.txt', 'x'.repeat(1_100_000));
  const draft = await draftOf({ ...item, files: [large, file('b.md')] });
  assert.deepEqual(draft.refused, ['large.txt']);
  assert.equal(draft.first.name, 'b');
});

await test('an item of files that no note can hold has nothing to save', async () => {
  const photo = file('photo.heic');
  assert.equal((await draftOf({ ...item, files: [photo] })).isEmpty, true);
  assert.equal(
    (await draftOf({ ...item, files: [photo], title: 'photo' })).isEmpty,
    true,
  );
  assert.equal(
    (await draftOf({ ...item, files: [photo], text: 'words' })).isEmpty,
    false,
  );
  assert.equal((await draftOf(item)).isEmpty, false);
});

await test('the typed words come back for the part that they are for', async () => {
  const edit = { saved: 0, name: 'Mine', text: 'typed' };
  const draft = await draftOf({ ...item, edit });
  assert.deepEqual(draft.first, { name: 'Mine', text: 'typed' });
  const rest = await draftOf({ ...item, edit, saved: 1 });
  assert.equal(rest.first.name, 'b');
});
