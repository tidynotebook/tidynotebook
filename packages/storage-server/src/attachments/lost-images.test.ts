import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownDigest, type DigestObject } from './lost-images.ts';

const used: DigestObject = { id: 'used', state: 'finalized', inUse: true };
const loose: DigestObject = { id: 'loose', state: 'finalized', inUse: false };
const deleted: DigestObject = {
  id: 'gone',
  state: 'unavailable',
  inUse: false,
};
const waiting: DigestObject = { id: 'new', state: 'temporary', inUse: false };

await test('a digest that a note uses, or that waits for one, has an object', () => {
  assert.equal(knownDigest([]), null);
  for (const objects of [[used], [deleted, waiting, used], [loose, used]])
    assert.deepEqual(knownDigest(objects), { kind: 'named', objectId: 'used' });
  assert.deepEqual(knownDigest([waiting]), { kind: 'named', objectId: 'new' });
});

await test('a digest that somebody deleted, or that no note took, does not come back', () => {
  for (const objects of [
    [deleted],
    [loose],
    [waiting, deleted],
    [loose, waiting],
  ])
    assert.deepEqual(knownDigest(objects), { kind: 'gone' });
});
