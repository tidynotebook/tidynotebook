import assert from 'node:assert/strict';
import test from 'node:test';
import { searchAddress, searchOfHash } from './search-address.ts';

const partsOf = (address: string): readonly [string, string] => {
  const at = address.indexOf('#');
  return at < 0 ? [address, ''] : [address.slice(0, at), address.slice(at)];
};

await test('an address brings its query and its order back', () => {
  for (const query of ['', 'budget in:"My notes" -"to do"', 'c++ & 100% #café'])
    for (const sort of ['match', 'changed', 'name'] as const) {
      const [page, hash] = partsOf(searchAddress('w1', { query, sort }));
      assert.equal(page, '/w/w1/search');
      assert.deepEqual(searchOfHash(hash), { query, sort });
    }
});

await test('a broken escape in an address stays as it is', () => {
  assert.equal(searchOfHash('#q=100%').query, '100%');
});

await test('an order that does not exist is the best match', () => {
  assert.equal(searchOfHash('#q=a&sort=size').sort, 'match');
});
