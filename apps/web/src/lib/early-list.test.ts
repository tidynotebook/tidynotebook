import assert from 'node:assert/strict';
import test from 'node:test';
import { askEarly, earlyFor } from './early-list.ts';

await test('an early answer serves only the account that it was asked for', () => {
  const early = askEarly('first', () => 'list');
  assert.equal(earlyFor(early, 'first'), 'list');
  assert.equal(earlyFor(early, 'second'), null);
  assert.equal(earlyFor(null, 'first'), null);
});

await test('a page that expects no account asks for nothing early', () => {
  let reads = 0;
  assert.equal(
    askEarly(null, () => (reads += 1)),
    null,
  );
  assert.equal(reads, 0);
});
