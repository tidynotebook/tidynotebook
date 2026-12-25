import assert from 'node:assert/strict';
import test from 'node:test';
import { RequestContractError } from '../plugins/problem.ts';
import { readNames } from './tag-renames.ts';

await test('a rename takes both names with or without the number sign', () => {
  assert.deepEqual(readNames('body', { from: ' #Area ', to: '#Field/one' }), {
    from: { name: 'Area', key: 'area' },
    to: { name: 'Field/one', key: 'field/one' },
  });
  // The front matter can name a tag that reads as a colour in the text.
  assert.equal(readNames('query', { from: 'fff', to: 'x' }).from.key, 'fff');
});

await test('a rename refuses a name that no text can hold, and the same name', () => {
  for (const [from, to] of [
    ['area', 'two words'],
    ['area', '12'],
    ['#', 'field'],
    ['area', '#area'],
  ])
    assert.throws(() => readNames('body', { from, to }), RequestContractError);
});
