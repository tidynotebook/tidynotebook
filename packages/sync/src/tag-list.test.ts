import assert from 'node:assert/strict';
import test from 'node:test';
import { extractTags } from '@tidynotebook/markdown';
import { createNoteIndex } from './note-index.ts';
import { tagList } from './tag-list.ts';

const note = (fileId: string, text: string) => ({
  fileId,
  tags: extractTags(text),
});

await test('a note with a tag also belongs to each level above it', () => {
  assert.deepEqual(
    tagList([note('one', '#area/topic and #area/other'), note('two', '#area')]),
    [
      { key: 'area', name: 'area', fileIds: ['one', 'two'] },
      { key: 'area/other', name: 'area/other', fileIds: ['one'] },
      { key: 'area/topic', name: 'area/topic', fileIds: ['one'] },
    ],
  );
});

await test('a tag shows in the spelling that most notes use', () => {
  const notes = [note('a', '#work'), note('b', '#Work'), note('c', '#Work')];
  assert.deepEqual(
    tagList(notes).map(({ key, name }) => [key, name]),
    [['work', 'Work']],
  );
});

await test('a tag starts with the words of the tag above it', () => {
  const notes = [note('a', '#work'), note('b', '#work'), note('c', '#Work/Q1')];
  assert.deepEqual(
    tagList(notes).map(({ name }) => name),
    ['work', 'work/Q1'],
  );
});

await test('a note counts one time for the spelling of a tag', () => {
  // The same notes and names as in the test of `notesapp_tags`.
  const notes = [
    note('a', '#Area/Topic #Area/Topic #Area/Other'),
    note('b', '#area/topic'),
    note('c', '#area/new'),
    note('d', '#Zeta/Low'),
    note('e', '#zeta/low'),
    note('f', '#Émile'),
    note('g', '#émile'),
  ];
  assert.deepEqual(
    tagList(notes)
      .map(({ name, fileIds }) => `${name} ${String(fileIds.length)}`)
      .toSorted(),
    [
      'Zeta 2',
      'Zeta/Low 2',
      'area 3',
      'area/Other 1',
      'area/Topic 2',
      'area/new 1',
      'Émile 2',
    ],
  );
});

await test('the order of the notes does not change a name', () => {
  const notes = [note('a', '#work'), note('b', '#Work')];
  assert.equal(tagList(notes)[0]?.name, tagList(notes.toReversed())[0]?.name);
});

await test('a tag comes right before the tags below it', () => {
  assert.deepEqual(
    tagList([note('a', '#a-b #a/b #a #b10 #b9 #a/b/c')]).map(({ key }) => key),
    ['a', 'a/b', 'a/b/c', 'a-b', 'b9', 'b10'],
  );
});

await test('the index knows the tags of the notes that it parsed', () => {
  const index = createNoteIndex();
  const file = (fileId: string, path: string, text: string) => ({
    fileId,
    path,
    revisionId: 'r1',
    text,
  });
  index.put(file('one', 'one.md', '---\ntags: [plan]\n---\n#area/topic\n'));
  index.put(file('two', 'two.md', '`#code` and #plan\n'));
  assert.deepEqual(index.tags(), []);
  while (index.readNext());
  assert.deepEqual(
    index.tags().map(({ key, fileIds }) => [key, fileIds]),
    [
      ['area', ['one']],
      ['area/topic', ['one']],
      ['plan', ['one', 'two']],
    ],
  );

  index.put(
    file('one', 'other/one.md', '---\ntags: [plan]\n---\n#area/topic\n'),
  );
  assert.equal(index.tags().length, 3);
  index.remove('one');
  assert.deepEqual(
    index.tags().map(({ key, fileIds }) => [key, fileIds]),
    [['plan', ['two']]],
  );
});
