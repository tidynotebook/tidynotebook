import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeTagKnowledge, encodeTagKnowledge } from './tag-knowledge.ts';

const day = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 0, 5, 12);

await test('a yes stays and a no holds for its day', () => {
  assert.equal(
    decodeTagKnowledge(encodeTagKnowledge('yes', now), now + 90 * day),
    'yes',
  );
  assert.equal(decodeTagKnowledge(encodeTagKnowledge('no', now), now), 'no');
  assert.equal(
    decodeTagKnowledge(encodeTagKnowledge('no', now), now + day),
    'unknown',
  );
});

await test('an open question stays open', () => {
  assert.equal(
    decodeTagKnowledge(encodeTagKnowledge('unknown', now), now),
    'unknown',
  );
});

await test('no record and a record of another shape are unknown', () => {
  assert.equal(decodeTagKnowledge(null, now), 'unknown');
  assert.equal(decodeTagKnowledge('true', now), 'unknown');
});
