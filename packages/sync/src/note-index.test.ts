import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultSearchLimit, type SearchHit } from '@tidynotebook/core';
import { rankedQueries, searchCorpus } from '../test-data/search-corpus.ts';
import {
  createNoteIndex,
  maxParsesPerQuery,
  type LocalSearchFile,
  type NoteIndex,
} from './note-index.ts';

/** An index of these notes with every text parsed. */
function indexOf(files: readonly LocalSearchFile[]): NoteIndex {
  const index = createNoteIndex();
  for (const file of files) index.put(file);
  while (index.readNext());
  return index;
}

function searchLocal(
  query: string,
  files: readonly LocalSearchFile[],
): readonly SearchHit[] {
  return indexOf(files).search(query);
}

/** The excerpt as one string, for a readable assertion. */
function excerptText(excerpt: readonly { readonly text: string }[]): string {
  return excerpt.map((part) => part.text).join('');
}

await test('local search requires all words and returns bounded excerpts', () => {
  const hits = searchLocal('offline plan', [
    {
      fileId: 'one',
      path: 'plans/one.md',
      revisionId: 'revision-one',
      text: 'The offline plan keeps work safe.',
    },
    {
      fileId: 'two',
      path: 'other.md',
      revisionId: 'revision-two',
      text: 'Offline only.',
    },
  ]);
  assert.deepEqual(
    hits.map((hit) => hit.fileId),
    ['one'],
  );
  assert.match(excerptText(hits[0]?.excerpt ?? []), /offline plan/i);
});

await test('the excerpt marks every matched word and nothing else', () => {
  const hits = searchLocal('queue', [
    {
      fileId: 'one',
      path: 'one.md',
      revisionId: 'revision-one',
      text: 'The queue keeps the queue safe.',
    },
  ]);
  assert.deepEqual(hits[0]?.excerpt, [
    { text: 'The ', marked: false },
    { text: 'queue', marked: true },
    { text: ' keeps the ', marked: false },
    { text: 'queue', marked: true },
    { text: ' safe.', marked: false },
  ]);
});

await test('the excerpt is the plain text of the note, with no Markdown', () => {
  // Issue 253. The window was cut from the Markdown of the note, so a palette
  // result showed `**` marks and whole link addresses.
  const hits = searchLocal('portage', [
    {
      fileId: 'one',
      path: 'trips/Canoe.md',
      revisionId: 'revision-one',
      text: '# Canoe\n\nThe **portage** route is in [the trip plan](https://maps.example.com/routes/trail).\n',
    },
  ]);
  // The first heading repeats the name the excerpt is shown under, so it
  // goes.
  assert.deepEqual(hits[0]?.excerpt, [
    { text: 'The ', marked: false },
    { text: 'portage', marked: true },
    { text: ' route is in the trip plan.', marked: false },
  ]);
});

await test('a heading of another name stays as its own block', () => {
  const hits = searchLocal('portage', [
    {
      fileId: 'one',
      path: 'trips/Canoe.md',
      revisionId: 'revision-one',
      text: '# Routes\n\nThe **portage** route.\n',
    },
  ]);
  assert.equal(
    (hits[0]?.excerpt ?? []).map((part) => part.text).join(''),
    'Routes · The portage route.',
  );
});

await test('a name match ranks above a match in the text alone', () => {
  const hits = searchLocal('kayak', [
    {
      fileId: 'body',
      path: 'a/Boats.md',
      revisionId: 'revision-body',
      text: 'A kayak is a boat. A kayak is not a canoe.',
    },
    {
      fileId: 'name',
      path: 'z/Kayak.md',
      revisionId: 'revision-name',
      text: 'Nothing about boats here.',
    },
  ]);
  assert.deepEqual(
    hits.map((hit) => hit.fileId),
    ['name', 'body'],
  );
});

await test('a later draft replaces the accepted state of one file', () => {
  const hits = searchLocal('draft-only', [
    {
      fileId: 'one',
      path: 'one.md',
      revisionId: 'accepted',
      text: 'accepted-only',
    },
    {
      fileId: 'one',
      path: 'renamed.md',
      revisionId: 'draft',
      text: 'draft-only',
    },
  ]);
  assert.deepEqual(hits, [
    {
      fileId: 'one',
      path: 'renamed.md',
      revisionId: 'draft',
      excerpt: [{ text: 'draft-only', marked: true }],
    },
  ]);
  assert.deepEqual(
    searchLocal(
      'accepted-only',
      hits.map(() => ({
        fileId: 'one',
        path: 'renamed.md',
        revisionId: 'draft',
        text: 'draft-only',
      })),
    ),
    [],
  );
});

await test('a word only in a link address finds nothing, as on the server', () => {
  // The device reads the same readable text that the server index holds, so
  // both answer one query alike.
  const hits = searchLocal('hidden', [
    {
      fileId: 'one',
      path: 'Links.md',
      revisionId: 'revision-one',
      text: 'Read [the guide](https://example.com/hidden/guide) today.\n',
    },
  ]);
  assert.deepEqual(hits, []);
});

await test('a word that the Markdown writes in parts is found as a reader reads it', () => {
  // A filter over the raw Markdown dropped a note before its readable text was
  // read, so an entity, an escape and a mark inside a word were found by the
  // server index and not here.
  const files = [
    {
      fileId: 'one',
      path: 'a/One.md',
      revisionId: 'r1',
      text: 'AT&amp;T bought it.\n',
    },
    {
      fileId: 'two',
      path: 'a/Two.md',
      revisionId: 'r2',
      text: 'Call foo\\_bar first.\n',
    },
    {
      fileId: 'three',
      path: 'a/Three.md',
      revisionId: 'r3',
      text: 'It was un**believ**able.\n',
    },
  ];
  const index = indexOf(files);
  const found = (query: string) => index.search(query).map((hit) => hit.fileId);
  assert.deepEqual(found('at&t'), ['one']);
  assert.deepEqual(found('foo_bar'), ['two']);
  assert.deepEqual(found('unbelievable'), ['three']);
});

/** A workspace of `count` short notes that no query word below matches. */
function workspace(count: number): readonly LocalSearchFile[] {
  return Array.from({ length: count }, (_, index) => ({
    fileId: `file-${String(index)}`,
    path: `notes/note-${String(index).padStart(5, '0')}.md`,
    revisionId: `revision-${String(index)}`,
    text: `# Note ${String(index)}\n\nA line of text.\n`,
  }));
}

await test('a query before the warm up parses the notes that hold its words', () => {
  const index = createNoteIndex();
  for (const file of workspace(5000)) index.put(file);
  index.put({
    fileId: 'late',
    path: 'zz/Late.md',
    revisionId: 'r',
    text: 'The zebra sleeps.',
  });
  assert.deepEqual(
    index.search('zebra').map((hit) => hit.fileId),
    ['late'],
  );
  assert.equal(index.parses(), 1);
  assert.equal(index.search('line').length, defaultSearchLimit);
  assert.equal(index.parses(), 1 + maxParsesPerQuery);
  assert.equal(index.complete(), false);
  while (index.readNext());
  assert.equal(index.complete(), true);
  assert.equal(index.parses(), 5001);
});

await test('a changed, a moved and a removed note leave no old words', () => {
  const file = { fileId: 'a', path: 'Boat.md', revisionId: 'r', text: 'alpha' };
  const index = indexOf([file]);
  const found = (query: string) => index.search(query).map((hit) => hit.path);
  index.put({ ...file, text: 'beta' });
  while (index.readNext());
  assert.deepEqual(found('alpha'), []);
  assert.deepEqual(found('beta'), ['Boat.md']);
  index.put({ ...file, path: 'Ship.md', text: 'beta' });
  while (index.readNext());
  assert.deepEqual(found('boat'), []);
  assert.deepEqual(found('ship'), ['Ship.md']);
  index.replace([]);
  assert.deepEqual(found('beta'), []);
});

await test('a symbol and a part of a word find the notes that hold them', () => {
  const texts = [
    'We won 🎉 today',
    'left → right',
    'done ✔\ufe0f',
    'c++ daily',
    'c# daily',
    'about #project here',
    'call foo_bar now',
    'ask bob@example.com',
    'costs €45',
    'about 50% done',
    'the .net runtime',
    '초등학교',
    'H2O',
  ];
  const near = 'c foo bar project bob 45 50 net food 2ok';
  const index = indexOf([
    ...Array.from({ length: 80 }, (_, at) => ({
      fileId: `near-${String(at)}`,
      path: `a/${String(at)}.md`,
      revisionId: 'r',
      text: near,
    })),
    ...texts.map((text) => ({
      fileId: text,
      path: `z/${String(texts.indexOf(text))} x.md`,
      revisionId: 'r',
      text,
    })),
  ]);
  const queries =
    '🎉 → ✔ c++ c# #project foo_bar bob@ €45 50% .net 학교 h2o'.split(' ');
  for (const [at, query] of queries.entries())
    assert.equal(index.search(query)[0]?.fileId, texts[at], query);
  assert.equal(index.search('c++').length, 1);
  assert.equal(index.search('foo-bar', 100).length, 81);
  assert.deepEqual(
    index.search('c++')[0]?.excerpt.filter((part) => part.marked),
    [{ text: 'c++', marked: true }],
  );
});

await test('two letters inside a word find it below the words that start so', () => {
  const file = { revisionId: 'r', text: 'Notes.' };
  const index = indexOf([
    { ...file, fileId: 'gui', path: 'a/GUI.md' },
    { ...file, fileId: 'text', path: 'b/Design.md', text: 'The ui kit.' },
  ]);
  assert.deepEqual(
    index.search('ui').map((hit) => hit.fileId),
    ['text', 'gui'],
  );
});

await test('a symbol and a suffix in the path of a note find it', () => {
  const index = indexOf([
    { fileId: 'a', path: '🏠 Home/Costs.md', revisionId: 'r', text: 'rent' },
    { fileId: 'b', path: 'R&D/Costs.md', revisionId: 'r', text: 'budget' },
    { fileId: 'c', path: 'c/Plan.md', revisionId: 'r', text: 'rent, not R&D' },
  ]);
  const found = (query: string) => index.search(query).map((hit) => hit.fileId);
  assert.deepEqual(found('🏠 rent'), ['a']);
  assert.deepEqual(found('r&d budget'), ['b']);
  assert.deepEqual(found('plan.md rent'), ['c']);
});

await test('a quoted text with a symbol has its mark in a note with an apostrophe', () => {
  const file = {
    fileId: 'symbols',
    path: 'Symbols.md',
    revisionId: 'r1',
    text: "It's `c++ (a [b a.b x\\y foo( 1* a) $5 [x]` and axb\n",
  };
  const symbols = ['c++', '(a', '[b', 'a.b', 'x\\y', 'x\\'];
  for (const typed of [...symbols, 'foo(', '1*', 'a)', '$5', '[x]'])
    assert.deepEqual(
      searchLocal(`"${typed}"`, [file])[0]?.excerpt.filter(
        (part) => part.marked,
      ),
      [{ text: typed, marked: true }],
      typed,
    );
  assert.equal(searchLocal('"c++', [file]).length, 1);
});

await test('a word with an apostrophe has a mark in the excerpt', () => {
  const file = {
    fileId: 'a',
    path: 'A.md',
    revisionId: 'r',
    text: "So it's on",
  };
  for (const query of ["it's", 'its'])
    assert.deepEqual(
      searchLocal(query, [file])[0]?.excerpt.filter((part) => part.marked),
      [{ text: "it's", marked: true }],
      query,
    );
});

await test('a removed note is gone at once and its words go in later steps', () => {
  const files = workspace(50);
  const index = indexOf(files);
  for (const file of files.slice(1)) index.remove(file.fileId);
  assert.equal(index.search('line').length, 1);
  assert.equal(index.complete(), false);
  while (index.readNext());
  assert.equal(index.complete(), true);
  assert.equal(index.search('line').length, 1);
});

await test('a note that moves to another folder needs no new parse', () => {
  const file = { fileId: 'a', path: 'Old/A.md', revisionId: 'r', text: 'kelp' };
  const index = indexOf([file]);
  index.put({ ...file, path: 'New/A.md' });
  assert.equal(index.complete(), true);
  assert.equal(index.parses(), 1);
  assert.equal(index.search('old').length, 0);
  assert.equal(index.search('new kelp')[0]?.path, 'New/A.md');
});

await test('the earlier versions of a note do not count as notes', () => {
  const file = { fileId: 'a', path: 'Boat.md', revisionId: 'r', text: '' };
  const index = createNoteIndex();
  for (const text of [
    'apointment',
    'apointment a',
    'apointment b',
    'appointment',
  ]) {
    index.put({ ...file, text });
    while (index.readNext());
  }
  assert.equal(index.search('apointment').length, 1);
});

await test('a long note waits until the others are read', () => {
  const index = createNoteIndex();
  const long = `harbour ${'word '.repeat(50_000)}`;
  index.put({ fileId: 'long', path: 'L.md', revisionId: 'r', text: long });
  index.put({ fileId: 'a', path: 'A.md', revisionId: 'r', text: 'harbour' });
  const found = () => index.search('harbour').map((hit) => hit.fileId);
  assert.deepEqual(found(), ['a']);
  assert.equal(index.complete(), false);
  while (index.readNext());
  assert.deepEqual(found().toSorted(), ['a', 'long']);
});

await test('many changes keep the answers right', () => {
  const files = workspace(100);
  const index = indexOf(files);
  for (let round = 0; round < 40; round += 1)
    for (const file of files)
      index.put({ ...file, text: `round${String(round)} text` });
  while (index.readNext());
  assert.equal(index.search('round38').length, 0);
  assert.equal(index.search('round39', 200).length, 100);
});

await test('each query of the ranking set finds its note first', () => {
  const files = searchCorpus(1200);
  const now = Date.parse('2026-12-20T09:00:00Z');
  const index = createNoteIndex(() => now);
  index.replace(files);
  index.use(
    new Map(
      files.map((file) => [
        file.fileId,
        { changedAt: Date.parse(file.updatedAt), openedAt: null, opens: 0 },
      ]),
    ),
  );
  while (index.readNext());
  for (const { query, first, about } of rankedQueries)
    assert.equal(index.search(query)[0]?.path ?? '', first, about);
});

await test('a typing error finds the short name before the long one', () => {
  const file = { revisionId: 'r', text: 'Sand it.' };
  const index = indexOf([
    { ...file, fileId: 'long', path: 'A/A renovation of a kitchen table.md' },
    { ...file, fileId: 'short', path: 'B/Kitchen renovation.md' },
  ]);
  assert.equal(index.search('kichen renovation')[0]?.fileId, 'short');
});

await test('a note that a person opens often comes before its twin', () => {
  const now = Date.parse('2026-12-20T09:00:00Z');
  const index = createNoteIndex(() => now);
  const twin = { path: 'a/Roadmap.md', revisionId: 'r', text: 'Goals.' };
  index.put({ ...twin, fileId: 'first' });
  index.put({ ...twin, fileId: 'opened', path: 'b/Roadmap.md' });
  index.use(
    new Map([
      ['opened', { changedAt: null, openedAt: now - 3_600_000, opens: 9 }],
    ]),
  );
  assert.deepEqual(
    index.search('roadmap').map((hit) => hit.fileId),
    ['opened', 'first'],
  );
});

await test('the excerpt keeps its marks right in a text that a fold makes longer', () => {
  const [hit] = searchLocal('strasse bridge', [
    {
      fileId: 'one',
      path: 'One.md',
      revisionId: 'r',
      text: `${'ß'.repeat(20)} Große Straße and a bridge.`,
    },
  ]);
  assert.deepEqual(
    (hit?.excerpt ?? []).filter((part) => part.marked),
    [
      { text: 'Straße', marked: true },
      { text: 'bridge', marked: true },
    ],
  );
});

await test('a note whose HTML nests too deep is found by its source and fails no search', () => {
  // Review of the audit of 2026-10-02. The plain text read the HTML of a
  // note with no bound, so 5000 nested elements threw a RangeError, which
  // this search threw again, and the search of the whole device failed. The
  // grammar now refuses the note with its limit error, as the renderer
  // does, and the note is searched as it is written.
  const files: readonly LocalSearchFile[] = [
    {
      fileId: 'deep',
      path: 'Deep.md',
      revisionId: 'r1',
      text: `Lighthouse log\n\n${'<div>'.repeat(5000)}x\n`,
    },
    {
      fileId: 'plain',
      path: 'Plain.md',
      revisionId: 'r2',
      text: 'The lighthouse keeper.\n',
    },
  ];
  assert.deepEqual(
    searchLocal('lighthouse', files)
      .map((hit) => hit.fileId)
      .toSorted(),
    ['deep', 'plain'],
  );
});

await test('a note of a hundred thousand web addresses fails no search', () => {
  // The review of 2026-10-03. The step of GFM that finds web addresses put
  // every address of one text into one call and ran out of stack, so the
  // plain text of the note threw an error that is no limit, and the search
  // of the whole device failed with it.
  const files: readonly LocalSearchFile[] = [
    {
      fileId: 'addresses',
      path: 'Addresses.md',
      revisionId: 'r1',
      text: `Lighthouse links\n\n${' :www.a.b'.repeat(100_000)}\n`,
    },
    {
      fileId: 'plain',
      path: 'Plain.md',
      revisionId: 'r2',
      text: 'The lighthouse keeper.\n',
    },
  ];
  assert.deepEqual(
    searchLocal('lighthouse', files)
      .map((hit) => hit.fileId)
      .toSorted(),
    ['addresses', 'plain'],
  );
});
