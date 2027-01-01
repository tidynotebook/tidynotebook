import assert from 'node:assert/strict';
import test from 'node:test';
import { noteCount } from './note-count.ts';
import {
  hasNoTags,
  missingNotes,
  missingNotesText,
  tagAbove,
  tagAddress,
  tagTextOfHash,
  tagsBelow,
} from './tags.ts';

await test('the address of a tag gives the tag back', () => {
  for (const key of ['plan', 'area/topic', 'été', '東京/駅', '🏴󠁧󠁢󠁳󠁣󠁴󠁿']) {
    const address = tagAddress('w1', key);
    assert.ok(address.startsWith('/w/w1/tags#'));
    assert.equal(tagTextOfHash(address.slice(address.indexOf('#'))), key);
  }
});

await test('an address with no tag names none, and a broken one stays as it is', () => {
  assert.equal(tagTextOfHash(''), null);
  assert.equal(tagTextOfHash('#'), null);
  assert.equal(tagTextOfHash('#%E0%A4%A'), '%E0%A4%A');
});

await test('the tags below a tag are one level below it', () => {
  const tag = (key: string) => ({ key, name: key, fileIds: [] });
  const tags = ['a', 'a/b', 'a/b/c', 'ab', 'ab/c'].map(tag);
  assert.deepEqual(
    tagsBelow(tags, 'a').map(({ key }) => key),
    ['a/b'],
  );
  assert.equal(tagAbove('a/b/c'), 'a/b');
  assert.equal(tagAbove('a'), null);
});

await test('counts read as words', () => {
  assert.equal(noteCount(1), '1 note');
  assert.equal(noteCount(1200), '1,200 notes');
  assert.equal(missingNotesText(0), null);
  assert.match(missingNotesText(1) ?? '', /^1 note is /);
  assert.match(missingNotesText(2) ?? '', /^2 notes are /);
});

await test('a workspace has no tags only when no note is missing', () => {
  const notes = [{ fileId: 'a' }, { fileId: 'b' }];
  assert.equal(hasNoTags(0, missingNotes(notes, new Set(['a', 'b']))), true);
  assert.equal(hasNoTags(0, missingNotes(notes, new Set(['a']))), false);
  assert.equal(hasNoTags(1, missingNotes(notes, new Set(['a', 'b']))), false);
});
