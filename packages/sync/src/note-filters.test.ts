import assert from 'node:assert/strict';
import test from 'node:test';
import { createNoteIndex } from './note-index.ts';

const day = 86_400_000;
const now = new Date(2026, 11, 25, 12).getTime();

const texts: Readonly<Record<string, string>> = {
  'Home/Kitchen.md': '# Kitchen\n\n- [ ] Buy an oven #house/kitchen\n',
  'Home/Garden.md': 'The oven of the garden. #house\n\n- [x] Paint\n',
  'Work/Projects/Launch.md': 'Draft of [the plan](https://a.example). #idea\n',
  'Work/Notes.md': '![A chart](chart.png) and the drafts of an oven\n',
  'Ideas.md': 'See [[Launch]] and `#idea`\n',
};

function index(read = true) {
  const notes = createNoteIndex(() => now);
  for (const [path, text] of Object.entries(texts))
    notes.put({ fileId: path, path, revisionId: 'r', text });
  notes.use(
    new Map(
      Object.keys(texts)
        .slice(0, -1)
        .map((path, at) => [
          path,
          { changedAt: now - at * 10 * day, openedAt: null, opens: 0 },
        ]),
    ),
  );
  while (read && notes.readNext());
  return notes;
}

const all = index();
const found = (query: string) =>
  all.search(query).map(({ path }) => path.replace(/^.*\/|\.md$/g, ''));

await test('a filter alone lists the notes that pass, the last changed first', () => {
  assert.deepEqual(found('in:home'), ['Kitchen', 'Garden']);
  assert.deepEqual(found('in:projects'), ['Launch']);
  assert.deepEqual(found('tag:house'), ['Kitchen', 'Garden']);
  assert.deepEqual(found('tag:House/Kitchen'), ['Kitchen']);
  assert.deepEqual(found('tag:idea'), ['Launch']);
  assert.deepEqual(found('has:tag'), ['Kitchen', 'Garden', 'Launch']);
  assert.deepEqual(found('has:link'), ['Launch', 'Ideas']);
  assert.deepEqual(found('has:image'), ['Notes']);
  assert.deepEqual(all.search('in:home')[0]?.excerpt, []);
});

await test('is:done is a note whose to-dos are all done', () => {
  assert.deepEqual(found('has:task'), ['Kitchen', 'Garden']);
  assert.deepEqual(found('is:todo'), ['Kitchen']);
  assert.deepEqual(found('is:done'), ['Garden']);
});

await test('words and filters must both hold', () => {
  assert.deepEqual(found('oven in:work'), ['Notes']);
  assert.deepEqual(found('oven -in:work').toSorted(), ['Garden', 'Kitchen']);
  assert.deepEqual(found('oven tag:'), found('oven'));
});

await test('a minus takes a whole word out, in the text and in the path', () => {
  assert.deepEqual(found('has:link -draft'), ['Ideas']);
  assert.deepEqual(found('in:work -draft'), ['Notes']);
  assert.deepEqual(found('oven -garden'), ['Kitchen', 'Notes']);
  assert.deepEqual(found('oven -"of the"'), ['Kitchen', 'Notes']);
});

await test('a note without a date is neither before nor after a day', () => {
  assert.deepEqual(found('after:15d'), ['Kitchen', 'Garden']);
  assert.deepEqual(found('before:15d'), ['Launch', 'Notes']);
  assert.deepEqual(found('-after:15d'), ['Launch', 'Notes']);
});

await test('a filter answers before the warm up from the notes that can pass', () => {
  const early = index(false);
  assert.deepEqual(
    early.search('in:home is:todo').map(({ path }) => path),
    ['Home/Kitchen.md'],
  );
  assert.equal(early.parses(), 2);
  assert.equal(early.search('in:work').length, 2);
  assert.equal(early.parses(), 2);
  assert.equal(early.complete(), false);
});
