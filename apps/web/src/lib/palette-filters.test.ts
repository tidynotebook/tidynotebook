import assert from 'node:assert/strict';
import test from 'node:test';
import {
  emptyFilterHint,
  filterChoices,
  needsDevice,
  openFilterHint,
} from './palette-filters.ts';
import { rankNotes, type PaletteNote } from './palette-items.ts';

const notes = [
  'Work/Projects/Launch.md',
  'Work/Projects/Budget.md',
  'Work/Old projects/Budget 2024.md',
  'Home/Budget.md',
  'Ideas.md',
].map((path, day): PaletteNote => ({
  fileId: path,
  path,
  updatedAt: `2026-12-0${String(day + 1)}T10:00:00Z`,
}));
const tags = [
  { name: 'area', key: 'area', fileIds: ['a', 'b', 'c'] },
  { name: 'area/Topic', key: 'area/topic', fileIds: ['a'] },
  { name: 'idea', key: 'idea', fileIds: ['a', 'b'] },
];
const now = new Date(2026, 11, 25).getTime();
const offer = (query: string) => filterChoices(query, notes, tags, now);
const labels = (query: string) =>
  offer(query)?.choices.map(({ label }) => label);

await test('a folder filter offers the folders, the largest first', () => {
  assert.deepEqual(labels('in:'), [
    'Work',
    'Work/Projects',
    'Work/Old projects',
    'Home',
  ]);
  assert.deepEqual(labels('in:proj'), ['Work/Projects', 'Work/Old projects']);
  assert.equal(offer('in:')?.choices[0]?.detail, '3 notes');
});

await test('a choice writes its value after the words before it', () => {
  assert.equal(
    offer('budget -in:old')?.choices[0]?.query,
    'budget -in:"Work/Old projects" ',
  );
  assert.equal(offer('in:"Work/Pro')?.choices[0]?.query, 'in:Work/Projects ');
  assert.equal(offer('tag:#id')?.choices[0]?.query, 'tag:idea ');
});

await test('a value that is complete says so and offers the ones like it', () => {
  assert.equal(offer('tag:Area')?.exact, true);
  assert.deepEqual(labels('tag:area'), ['#area/Topic']);
  assert.equal(offer('tag:are')?.exact, false);
  assert.deepEqual(labels('is:'), ['todo', 'done']);
  assert.equal(offer('has:task ')?.exact, undefined);
  assert.equal(offer('budget'), null);
});

await test('a tag with another accent is still a value to take', () => {
  const accents = ['café', 'straße', 'øl'].map((name) => ({
    name,
    key: name,
    fileIds: ['a'],
  }));
  for (const [typed, name] of [
    ['cafe', 'café'],
    ['strasse', 'straße'],
    ['ol', 'øl'],
  ]) {
    const offered = filterChoices(`tag:${typed ?? ''}`, notes, accents, now);
    assert.equal(offered?.exact, false);
    assert.deepEqual(
      offered.choices.map(({ query }) => query),
      [`tag:${name ?? ''} `],
    );
  }
  const whole = filterChoices('tag:Café', notes, accents, now);
  assert.deepEqual(whole, { exact: true, choices: [] });
});

await test('a folder with a twin at a lower level takes a slash', () => {
  const twins = ['Projects/A.md', 'Archive/Projects/B.md', 'Home/C.md'].map(
    (path): PaletteNote => ({ fileId: path, path, updatedAt: '2026-12-01' }),
  );
  const offered = (query: string) => filterChoices(query, twins, [], now);
  assert.deepEqual(
    offered('in:')?.choices.map(({ label }) => label),
    ['/Projects', 'Archive', 'Archive/Projects', 'Home'],
  );
  assert.equal(offered('in:Projects')?.exact, true);
  assert.equal(offered('in:Projects')?.choices[0]?.query, 'in:/Projects ');
  assert.equal(offered('in:/projects')?.choices[0]?.label, 'Archive/Projects');
  const found = (query: string) =>
    rankNotes(query, twins, [], 10).map(({ path }) => path);
  assert.deepEqual(found('in:/Projects'), ['Projects/A.md']);
  assert.equal(found('in:Projects').length, 2);
});

await test('a folder with a quote in its name is no choice', () => {
  const quoted = ['A "b"/1.md', 'A “b”/2.md', 'A «b»/3.md'].map(
    (path): PaletteNote => ({ fileId: path, path, updatedAt: '2026-12-01' }),
  );
  assert.deepEqual(filterChoices('in:', quoted, [], now)?.choices, []);
});

await test('a filter that cannot be read says so, also between words', () => {
  const hint = (query: string) => openFilterHint(query, offer(query));
  assert.equal(hint('budget is:open'), 'Type is:todo or is:done.');
  assert.equal(hint('is:open budget'), 'Type is:todo or is:done.');
  assert.equal(hint('is:open in:Wor'), 'Type is:todo or is:done.');
  assert.match(hint('budget after:tomorrow') ?? '', /^Type a day/);
  assert.match(hint('budget after:2026-02-30') ?? '', /^Type a day/);
  for (const query of ['budget', 'budget is:', 'is:to', 'after:20', 'tag:none'])
    assert.equal(hint(query), null, query);
});

await test('a folder filter reads the path and takes the words of the query', () => {
  const found = (query: string) =>
    rankNotes(query, notes, [], 10).map(({ path }) => path);
  assert.deepEqual(found('budget in:projects'), ['Work/Projects/Budget.md']);
  assert.deepEqual(found('budget -in:work'), ['Home/Budget.md']);
  assert.deepEqual(found('in:projects'), [
    'Work/Projects/Budget.md',
    'Work/Projects/Launch.md',
  ]);
  assert.deepEqual(found('tag:'), []);
  assert.equal(found('budget tag:').length, 3);
});

await test('only the hits answer a filter on what a note holds', () => {
  const hit = { fileId: 'Ideas.md', path: 'Ideas.md', excerpt: [] };
  assert.deepEqual(rankNotes('budget is:todo', notes, [hit], 10), [
    { ...hit, excerpt: null },
  ]);
  assert.deepEqual(rankNotes('budget is:todo', notes, [], 10), []);
  assert.equal(
    needsDevice([{ kind: 'in', folder: 'work', not: false }]),
    false,
  );
  assert.equal(
    needsDevice([{ kind: 'has', content: 'link', not: false }]),
    true,
  );
});

await test('an empty list says what is wrong with the filter', () => {
  const hint = (query: string) => emptyFilterHint(query, offer(query));
  assert.equal(hint('tag:none'), 'No tag matches.');
  assert.equal(hint('in:none'), 'No folder matches.');
  assert.match(hint('before:20-1') ?? '', /^Type a day/);
  assert.match(hint('has:x') ?? '', /^Type has:task/);
  for (const query of ['before:2020', 'has:tasks', 'in:home', 'tag:idea x'])
    assert.equal(hint(query), 'No notes match.', query);
  assert.equal(hint('budget'), null);
});
