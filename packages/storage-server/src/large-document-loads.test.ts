import assert from 'node:assert/strict';
import test from 'node:test';
import {
  setLargeDocumentObserver,
  tellLargeLoad,
  type LargeDocumentLoad,
} from './large-document-loads.ts';

await test('a large document is told one time in an hour', () => {
  const seen: LargeDocumentLoad[] = [];
  setLargeDocumentObserver((load) => seen.push(load));
  const one = { fileId: 'one', work: 5 };
  const two = { fileId: 'two', work: 6 };
  tellLargeLoad(one, 0);
  tellLargeLoad(one, 1_000);
  tellLargeLoad(two, 1_000);
  assert.deepEqual(seen, [one, two]);
  tellLargeLoad(one, 60 * 60_000);
  assert.deepEqual(seen, [one, two, one]);
  setLargeDocumentObserver(null);
  tellLargeLoad({ fileId: 'three', work: 7 }, 0);
  assert.equal(seen.length, 3);
});
