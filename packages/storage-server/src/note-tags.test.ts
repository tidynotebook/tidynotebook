import assert from 'node:assert/strict';
import test from 'node:test';
import { indexedTags, mostTagsPerNote } from './note-tags.ts';
import { searchableNote } from './search-text.ts';

await test('a note gives each tag and each level above it one time', () => {
  const { tags } = searchableNote(
    '---\ntags: [Home]\n---\nSee #Area/Topic, #area/other and #HOME.\n',
    'Note.md',
  );
  assert.deepEqual(tags, [
    { key: 'home', name: 'Home' },
    { key: 'area', name: 'Area' },
    { key: 'area/topic', name: 'Area/Topic' },
    { key: 'area/other', name: 'area/other' },
  ]);
});

await test('the index keeps a bounded number of tags of one note', () => {
  const tags = Array.from({ length: mostTagsPerNote }, (_, index) => {
    const name = `top/n${String(index)}`;
    return { name, key: name };
  });
  const kept = indexedTags(tags);
  assert.equal(kept.length, mostTagsPerNote);
  assert.equal(kept[0]?.key, 'top');
  assert.equal(new Set(kept.map(({ key }) => key)).size, mostTagsPerNote);
});
