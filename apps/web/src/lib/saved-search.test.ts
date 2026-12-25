import assert from 'node:assert/strict';
import test from 'node:test';
import {
  maxSavedSearch,
  renamedSearch,
  savedSearchOf,
} from './saved-search.ts';

await test('a query becomes one plain line, with itself as its name', () => {
  assert.deepEqual(savedSearchOf('  tag:idea\t is:todo '), {
    kind: 'search',
    query: 'tag:idea  is:todo',
    name: 'tag:idea  is:todo',
  });
  for (const query of ['', '  ', '\ud800', 'a'.repeat(maxSavedSearch + 1)])
    assert.equal(savedSearchOf(query), null);
  assert.ok(savedSearchOf('a'.repeat(maxSavedSearch)));
});

await test('a new name keeps the query, and no name shows the query again', () => {
  const search = { kind: 'search', query: 'is:todo', name: 'Open' } as const;
  assert.deepEqual(renamedSearch(search, ' My list '), {
    ...search,
    name: 'My list',
  });
  assert.deepEqual(renamedSearch(search, ' '), { ...search, name: 'is:todo' });
  assert.equal(renamedSearch(search, 'a'.repeat(maxSavedSearch + 1)), null);
});
