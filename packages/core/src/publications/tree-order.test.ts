import assert from 'node:assert/strict';
import test from 'node:test';
import { byTreeOrder } from './tree-order.ts';

await test('the notes of a folder link have the order of the sidebar', () => {
  const paths = [
    'Trip/food/soup.md',
    'Trip/Food/Day 1.md',
    'Trip/hotels/list.md',
    'Trip/apple.md',
    'Trip/Banana.md',
    'Trip/Day 2.md',
    'Trip/day 10.md',
    'Trip/Day.md',
    'Trip/Day one.md',
    'Zoo.md',
  ];
  const expected = [
    'Trip/Food/Day 1.md',
    'Trip/food/soup.md',
    'Trip/hotels/list.md',
    'Trip/apple.md',
    'Trip/Banana.md',
    'Trip/Day.md',
    'Trip/Day 2.md',
    'Trip/day 10.md',
    'Trip/Day one.md',
    'Zoo.md',
  ];
  assert.deepEqual(paths.toSorted(byTreeOrder), expected);
  assert.deepEqual(paths.toReversed().toSorted(byTreeOrder), expected);
});
