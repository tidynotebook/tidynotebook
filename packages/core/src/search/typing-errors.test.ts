import assert from 'node:assert/strict';
import test from 'node:test';
import { editsBetween, typingErrors } from './typing-errors.ts';

await test('one edit is one letter or two neighbours in the wrong order', () => {
  assert.equal(editsBetween('kichen', 'kitchen', 2), 1);
  assert.equal(editsBetween('recieve', 'receive', 2), 1);
  assert.equal(editsBetween('house', 'mouse', 2), 1);
  assert.equal(editsBetween('kitten', 'sitting', 2), 3);
});

await test('a short word is not read as another word', () => {
  assert.deepEqual(typingErrors('car', ['cat', 'bar']), []);
  assert.deepEqual(typingErrors('paln', ['plan', 'palm', 'pan', 'planet']), [
    { word: 'palm', edits: 1 },
    { word: 'pan', edits: 1 },
    { word: 'plan', edits: 1 },
  ]);
});
