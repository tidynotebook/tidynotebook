import assert from 'node:assert/strict';
import test from 'node:test';
import { filterBeingTyped, inFolder, readFilters } from './filters.ts';

const now = new Date(2026, 11, 25, 9, 30).getTime();
const read = (query: string) => readFilters(query, now);
const at = (year: number, month: number, day: number) =>
  new Date(year, month - 1, day).getTime();

await test('the words stay in order and the filters leave them', () => {
  assert.deepEqual(read('oven in:Home kitchen tag:#house'), {
    text: 'oven kitchen',
    filters: [
      { kind: 'in', folder: 'home', not: false },
      { kind: 'tag', name: 'house', not: false },
    ],
    open: [],
  });
});

await test('a value in quotes holds spaces, also before the quote is closed', () => {
  for (const query of ['in:"My Projects/"', 'in:"My Projects'])
    assert.deepEqual(read(query).filters, [
      { kind: 'in', folder: 'my projects', not: false },
    ]);
});

await test('a phrase and a word with a colon stay text', () => {
  for (const query of [
    '"slow is smooth"',
    '12:30',
    'https://a.example/b',
    'note: milk',
    'c++ -',
    'well-known',
    '--',
  ])
    assert.deepEqual(read(query), { text: query, filters: [], open: [] });
});

await test('a minus leaves out a word, a phrase or a filter', () => {
  assert.deepEqual(read('plan -Draft -"to do" -tag:old -in:Archive'), {
    text: 'plan',
    filters: [
      { kind: 'text', text: 'draft', phrase: false, not: true },
      { kind: 'text', text: 'to do', phrase: true, not: true },
      { kind: 'tag', name: 'old', not: true },
      { kind: 'in', folder: 'archive', not: true },
    ],
    open: [],
  });
});

await test('a date is a year, a month, a day or a distance from today', () => {
  const start = (query: string) => {
    const [filter] = read(query).filters;
    assert.equal(filter?.kind, 'changed');
    return filter.kind === 'changed' ? [filter.from, filter.to] : [];
  };
  assert.deepEqual(start('before:2026'), [-Infinity, at(2026, 1, 1)]);
  assert.deepEqual(start('before:2026-05'), [-Infinity, at(2026, 5, 1)]);
  assert.deepEqual(start('after:2026-5-9'), [at(2026, 5, 9), Infinity]);
  assert.deepEqual(start('after:today'), [at(2026, 12, 25), Infinity]);
  assert.deepEqual(start('after:yesterday'), [at(2026, 12, 24), Infinity]);
  assert.deepEqual(start('after:7d'), [at(2026, 12, 18), Infinity]);
});

await test('a filter with no complete value does not count', () => {
  assert.deepEqual(read('plan tag: has:im before:2026-02-31'), {
    text: 'plan',
    filters: [],
    open: [
      { name: 'tag', value: '' },
      { name: 'has', value: 'im' },
      { name: 'before', value: '2026-02-31' },
    ],
  });
});

await test('has and is take one word or its plural', () => {
  assert.deepEqual(read('has:tasks HAS:Image is:todo').filters, [
    { kind: 'has', content: 'task', not: false },
    { kind: 'has', content: 'image', not: false },
    { kind: 'is', state: 'todo', not: false },
  ]);
});

await test('the filter at the end of a query is the one that a person types', () => {
  const typed = (query: string) => filterBeingTyped(query);
  assert.deepEqual(typed('plan in:Pro'), {
    name: 'in',
    value: 'Pro',
    not: false,
    from: 5,
  });
  assert.equal(typed('-tag:')?.not, true);
  assert.equal(typed('in:"My Pro')?.value, 'My Pro');
  assert.equal(typed('in:Home '), null);
  assert.equal(typed('in:Home oven'), null);
  assert.equal(typed('note:'), null);
});

await test('a folder is a whole name at any level, with the folders below it', () => {
  assert.equal(inFolder('work/projects/a.md', 'projects'), true);
  assert.equal(inFolder('work/projects/a.md', 'work'), true);
  assert.equal(inFolder('work/projects/a.md', 'work/projects'), true);
  assert.equal(inFolder('work/projects/a.md', 'project'), false);
  assert.equal(inFolder('projects.md', 'projects.md'), false);
});
