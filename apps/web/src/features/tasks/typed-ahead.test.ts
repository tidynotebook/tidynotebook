import assert from 'node:assert/strict';
import test from 'node:test';
import { firstTyped, joinTyped, typedAfter } from './typed-ahead.ts';

await test('each Enter in the typed text ends one task', () => {
  assert.deepEqual(firstTyped('Buy milk'), { line: 'Buy milk', rest: null });
  assert.deepEqual(firstTyped('Buy milk\n'), { line: 'Buy milk', rest: '' });
  assert.deepEqual(firstTyped('Buy milk\nCall Bob\nPay'), {
    line: 'Buy milk',
    rest: 'Call Bob\nPay',
  });
});

await test('an Enter with no words before it adds no task', () => {
  assert.deepEqual(firstTyped('\n \nBuy milk'), {
    line: 'Buy milk',
    rest: null,
  });
  assert.deepEqual(firstTyped('\n'), { line: '', rest: null });
});

await test('the next task gets only the text after the saved line', () => {
  assert.equal(typedAfter('Alpha one', 'Alpha oneBravo'), 'Bravo');
  assert.equal(typedAfter('Alpha one', 'Alpha one'), '');
  assert.equal(typedAfter('Alpha one', 'Alpha on'), '');
  assert.equal(typedAfter('Alpha one', 'Alpha one\nBravo\n'), '\nBravo\n');
});

await test('a save that failed keeps all the words in one line', () => {
  assert.equal(joinTyped('Alpha', 'Bravo\nCharlie\n'), 'Alpha Bravo Charlie');
  assert.equal(joinTyped('Alpha', ''), 'Alpha');
});
