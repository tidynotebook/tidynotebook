import assert from 'node:assert/strict';
import test from 'node:test';
import { signOutQuestion, type Waiting } from './sign-out-question.ts';

const loss =
  'An image is not in its note yet. A sign-out removes it from this device.';

await test('the question names an image that a sign-out loses, also with no choice to remove', () => {
  for (const waiting of [
    'unsent',
    'shared',
    'unwritten',
    'unknown',
  ] satisfies Waiting[]) {
    const { lines, losesWork } = signOutQuestion(waiting, ['unkept']);
    assert.equal(lines.at(-1), loss, waiting);
    assert.equal(losesWork, true, waiting);
  }
  assert.deepEqual(signOutQuestion('unkept', ['unkept']).lines, [loss]);
});

await test('other work that stays is named only beside the choice to remove it', () => {
  assert.equal(signOutQuestion('unsent', ['image', 'shared']).lines.length, 3);
  assert.equal(signOutQuestion('unknown', ['image']).lines.length, 1);
  assert.equal(signOutQuestion('unsent', ['image']).losesWork, false);
});
