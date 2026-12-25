import assert from 'node:assert/strict';
import test from 'node:test';
import { readingTime } from './reading-time.ts';

await test('a note of half a minute or more has a reading time', () => {
  assert.equal(readingTime(0), '');
  assert.equal(readingTime(114), '');
  assert.equal(readingTime(115), ', 1 min read');
  assert.equal(readingTime(2300), ', 10 min read');
});
