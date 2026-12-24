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

await test('a minus takes whole words in quotes out, in the text and in the path', () => {
  assert.deepEqual(found('has:link -"draft"'), ['Ideas']);
  assert.deepEqual(found('in:work -"draft"'), ['Notes']);
  assert.deepEqual(found('oven -"garden"'), ['Kitchen', 'Notes']);
  assert.deepEqual(found('oven -"of the"'), ['Kitchen', 'Notes']);
});

await test('a command with a minus finds the note that holds it', () => {
  const notes = createNoteIndex(() => now);
  const file = { revisionId: 'r' };
  notes.put({ ...file, fileId: 'a', path: 'a.md', text: 'Run `rm -rf build`' });
  notes.put({ ...file, fileId: 'b', path: 'b.md', text: '`git push --force`' });
  notes.put({ ...file, fileId: 'c', path: 'c.md', text: 'It was -5 outside' });
  notes.put({ ...file, fileId: 'd', path: 'd.md', text: 'Other words' });
  while (notes.readNext());
  const paths = (query: string) => notes.search(query).map(({ path }) => path);
  assert.deepEqual(paths('rm -rf'), ['a.md']);
  assert.deepEqual(paths('git push --force'), ['b.md']);
  assert.deepEqual(paths('--force'), ['b.md']);
  assert.deepEqual(paths('-5'), ['c.md']);
});

await test('the dates and the zone can come after the notes', () => {
  const instant = Date.parse('2026-12-24T21:30:00Z');
  const notes = createNoteIndex(() => instant);
  notes.put({ fileId: 'a', path: 'a.md', revisionId: 'r', text: 'Words' });
  assert.equal(notes.search('after:today').length, 0);
  const changedAt = Date.parse('2026-12-24T12:00:00Z');
  const signals = new Map([['a', { changedAt, openedAt: null, opens: 0 }]]);
  notes.use(signals, 'UTC');
  assert.equal(notes.search('after:today').length, 1);
  notes.use(signals, 'Asia/Kolkata');
  assert.equal(notes.search('after:today').length, 0);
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
